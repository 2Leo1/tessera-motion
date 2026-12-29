// Blood owns the numerical path. This adapter lends typed regions of one arena
// to the renderer. Views are valid up to the next sample or resize.
(function (T) {
  'use strict';
  const {P,WIDTH} = T;
  const align = bytes => Math.ceil(bytes/16)*16;
  // Contiguous sharing is structural. Hiding a divider never silently
  // merges its neighbours, and moving the playhead cannot change the run.
  const shareSpace=l=>l.shared_depth&&!l.matte&&l.shape!=='camera'&&l.shape!=='shader'?(l.screen?2:1):0;
  const inst = 16, limit = 65536;
  const emptyRun = Object.freeze({key:'',ptr:0,len:0,bytes:0});
  const runKey = l => l.simulation==='none' ? '' :
    T.catalog.simulations.indexOf(l.simulation)+'/'+Math.min(256,l.count)+'/'+l.seed;
  let module;
  function getModule() {
    if (!module) {
      const bytes = typeof T.binary === 'string'
        ? Uint8Array.from(atob(T.binary), c => c.charCodeAt(0)) : T.binary;
      module = new WebAssembly.Module(bytes);
    }
    return module;
  }
  function kernel(){
    const e=new WebAssembly.Instance(getModule(),{}).exports;
    e.__wasm_call_ctors?.();
    return e;
  }
  class Motion {
    constructor(scene) {
      this.e = kernel();
      this.bytes = 0;
      this.extra = 0;
      this.ptr = 0;
      this.pointer = new Float32Array(3);
      this.livePointer = false;
      this.meshCache = new Map();
      this.runs = new Map();
      this.set(scene);
    }
    // Persistent runs stay outside the per-frame arena. Sharing a run between
    // solid, outline and follower layers never duplicates its positions.
    prepareRuns(layers) {
      const next=new Map(),e=this.e;
      let total=0;
      for(const l of layers){
        const key=runKey(l);
        if(!key||next.has(key))continue;
        const len=Math.min(l.count,256)*241*3;
        total+=len*4;
        if(total>128*1024*1024)throw new RangeError('Animation caches exceed 128 MiB');
        next.set(key,this.runs.get(key)||{key,ptr:0,len,bytes:align(len*4)});
      }
      try {
        for(const entry of next.values()){
          if(entry.ptr)continue;
          entry.ptr=e.blood_alloc(entry.bytes,16)>>>0;
          if(!entry.ptr)throw new RangeError('Blood simulation allocation failed');
          const [id,count,seed]=entry.key.split('/').map(Number);
          if(e.tm_bake(id,count,seed,entry.ptr,entry.len)!==entry.len)
            throw new RangeError('Simulation failed');
        }
      } catch(error) {
        for(const entry of next.values())
          if(entry.ptr&&!this.runs.has(entry.key))e.blood_free(entry.ptr,entry.bytes);
        if(this.ptr&&this.f32.buffer!==e.memory.buffer)this.refresh();
        throw error;
      }
      for(const entry of this.runs.values())if(!next.has(entry.key))e.blood_free(entry.ptr,entry.bytes);
      this.runs=next;
    }
    set(scene, extra = this.extra) {
      T.graph(scene.layers);
      this.prepareRuns(scene.layers);
      this.scene = scene;
      this.byId = new Map();
      let offset = 0;
      function chunk(bytes) {
        const at = offset;
        offset += align(bytes);
        return at;
      }
      this.valuesAt = chunk(WIDTH*4);
      this.parentAt = chunk(WIDTH*4);
      this.signalsAt = chunk(8*4);
      this.carrierAt = chunk(2*inst*4);
      this.viewAt = chunk(inst*4);
      this.poseAt = chunk(inst*4);
      this.grabAt = chunk(6*4);
      this.warpAt = chunk(64*7*4);
      this.boundsAt = chunk(4*4);
      this.snapAt = chunk((1024*4+8)*4);
      this.contactTimesAt = chunk(26*8);
      this.trailAt = chunk(52*4);
      this.tipAt = chunk(inst*4);
      this.cameras = [];
      this.hasMasks = false;
      this.camera = null;
      this.performanceAt = chunk(8*scene.performance.length);
      this.eventTime = NaN;
      this.audioAt = chunk(4*scene.analyzer.length);
      this.cuesAt = chunk(8*scene.cues.length);
      let capacity = 1, needLinks = false, meshFloats=8*limit;
      const records = [];
      let lastSpace=0,depthGroup=0;
      for (const layer of scene.layers) {
        const space=shareSpace(layer);
        if(space!==lastSpace)depthGroup=space?records.length+1:0;
        lastSpace=space;
        const tracks = T.tracks(layer), mods = T.stack(layer.mods);
        const row = {layer,space,depthGroup,run:this.runs.get(runKey(layer))||emptyRun, base:chunk(WIDTH*4), tracks:chunk(8*tracks.length), len:tracks.length,
          path:chunk(4*layer.path.length), points:layer.path.length,
          profile:chunk(4*layer.profile.length), profileLen:layer.profile.length, profileData:layer.profile,
          trace:chunk(4*layer.trace.length), traceLen:layer.trace.length, traceData:layer.trace,
          path2:chunk(4*layer.path2.length), points2:layer.path2.length, mods:chunk(16*12*4), modLen:mods.length, parent:null};
        if(layer.shape==='sketch'){
          row.drawing=T.sketchPack(this.e,layer.cels,chunk);
          meshFloats=Math.max(meshFloats,row.drawing.capacity);
        }
        this.byId.set(layer.id,row);
        if (layer.shape==='camera') this.cameras.unshift(row);
        records.push({row,tracks,mods});
        if (layer.links !== 'none') needLinks = true;
        capacity = Math.max(capacity, layer.count);
        for (const k of layer.keys) if (k.field === 'count') capacity = Math.max(capacity,k.value);
        if (layer.bindings.some(b => b.field === 'count')) capacity = limit;
      }
      // A spring or overshoot curve may move beyond both keyed counts.
      if (scene.layers.some(l => l.keys.some(k => k.field === 'count' && ['back','spring','elastic','bezier'].includes(k.ease)))) capacity = limit;
      this.capacity = capacity;
      this.dstAt = chunk(capacity*inst*4);
      this.linksAt = chunk(needLinks ? 2*capacity*inst*4 : 0);
      this.meshFloats=meshFloats;
      this.meshAt = chunk(4*meshFloats);
      this.extra = extra;
      this.scratch = chunk(extra);
      if (this.bytes < offset) {
        this.release();
        this.bytes = align(offset);
        this.ptr = this.e.blood_alloc(this.bytes,16) >>> 0;
        if (!this.ptr) throw new RangeError('Blood allocation failed (' + offset + ' bytes)');
      }
      this.refresh();
      this.signals.fill(0);
      this.f32.set(scene.analyzer,this.audioAt/4);
      this.f64.set(scene.cues,this.cuesAt/8);
      this.f64.set(scene.performance,this.performanceAt/8);
      for (const {row,tracks,mods} of records) {
        const {layer} = row;
        row.parent = this.byId.get(layer.parent);
        row.mask = this.byId.get(layer.matte);
        row.brush = this.byId.get(layer.contact);
        if(row.mask)this.hasMasks=true;
        T.pack(layer,this.f32.subarray(row.base/4,row.base/4+WIDTH));
        this.f64.set(tracks,row.tracks/8);
        this.f32.set(layer.path,row.path/4);
        this.f32.set(layer.trace,row.trace/4);
        this.f32.set(layer.profile,row.profile/4);
        if(row.drawing)T.writeSketch(this.f32,row.drawing);
        this.f32.set(mods,row.mods/4);
        this.f32.set(layer.path2,row.path2/4);
      }
      return this;
    }
    refresh() {
      const buffer = this.e.memory.buffer;
      this.f32 = new Float32Array(buffer,this.ptr,this.bytes/4);
      this.f64 = new Float64Array(buffer,this.ptr,this.bytes/8);
      this.values = this.f32.subarray(this.valuesAt/4,this.valuesAt/4+WIDTH);
      this.signals = this.f32.subarray(this.signalsAt/4,this.signalsAt/4+8);
    }
    release() {
      if (this.ptr) this.e.blood_free(this.ptr,this.bytes);
      this.ptr = 0;
      this.bytes = 0;
    }
    dispose() {
      if(this.types?.ptr)this.e.blood_free(this.types.ptr,this.types.bytes);
      this.types=null;
      this.release();
      for(const run of this.runs.values())this.e.blood_free(run.ptr,run.bytes);
      this.runs.clear();
      this.meshCache.clear();
      this.byId.clear();
      this.scene = this.f32 = this.f64 = this.signals = this.values = this.e = null;
    }
    // A non-structural edit can skip allocation and only update a single base block.
    patch(layer) {
      const row = this.byId.get(layer.id);
      if (!row || (layer.shape==='camera')!==this.cameras.includes(row) || row.layer !== layer || layer.count > this.capacity ||
          row.run.key !== runKey(layer) || row.space!==shareSpace(layer) ||
          row.brush !== this.byId.get(layer.contact) ||
          row.mask !== this.byId.get(layer.matte) || row.parent !== this.byId.get(layer.parent) || layer.path.length !== row.points ||
          (layer.shape==='sketch'?row.drawing?.data!==layer.cels:!!row.drawing) ||
          row.profileLen!==layer.profile.length || row.profileData!==layer.profile ||
          layer.path2.length !== row.points2 || row.traceData !== layer.trace || row.traceLen !== layer.trace.length ||
          (layer.links !== 'none' && this.linksAt === this.meshAt)) {
        this.set(this.scene);
      } else {
        T.pack(layer,this.f32.subarray(row.base/4,row.base/4+WIDTH));
        if(row.profileLen)this.f32.set(layer.profile,row.profile/4);
      }
    }
    // Update an existing key during a drag. A fresh key changes the
    // packed layout and adds a marker to the timeline.
    patchKeyValue(layer) {
      const row=this.byId.get(layer.id),tracks=T.tracks(layer);
      if(!row||row.layer!==layer||tracks.length!==row.len){
        this.set(this.scene);
        return false;
      }
      if(layer.keys.some(k=>k.field==='count'&&k.value>this.capacity)){
        this.set(this.scene);
      }else{
        this.patch(layer);
        if(this.byId.get(layer.id)===row)this.f64.set(tracks,row.tracks/8);
      }
      return true;
    }
    patchModifiers(layer) {
      const row=this.byId.get(layer.id);
      if(!row || layer.mods.length>16)throw new RangeError('Modifier stack');
      const mods=T.stack(layer.mods);
      row.modLen=mods.length;
      this.f32.set(mods,row.mods/4);
    }
    sheet(layer,ratio,count) {
      const pins=layer.warp;
      if(pins.length>448)throw new T.SceneError(layer.name,'Up to 64 motion pins');
      this.f32.set(pins,this.warpAt/4);
      const n=this.e.tm_image_mesh(this.ptr+this.valuesAt,WIDTH,this.ptr+this.warpAt,pins.length,
        ratio,+layer.warp_free,count,this.ptr+this.meshAt,limit*8);
      if(!n)throw new T.SceneError(layer.name,'Invalid motion pins');
      return this.f32.subarray(this.meshAt/4,this.meshAt/4+n*8);
    }
    mesh(shape, detail = 1) {
      const id = typeof shape === 'string' ? T.catalog.shapes.indexOf(shape) : shape;
      const key = id*4 + detail;
      if (this.meshCache.has(key)) return this.meshCache.get(key);
      if (id < 0 || id >= 21 || detail < 0 || detail > 3) throw new RangeError('Unknown mesh');
      const count = this.e.tm_mesh(id,detail,this.ptr+this.meshAt,limit*8);
      if (!count || count > limit) throw new RangeError('Invalid mesh');
      const vertices = this.f32.slice(this.meshAt/4,this.meshAt/4+count*8);
      this.meshCache.set(key,vertices);
      return vertices;
    }
    input(time) {
      const b = this.ptr;
      if(this.scene.performance.length&&!this.livePointer) {
        if(this.eventTime!==time){
          this.e.tm_perform(time,b+this.performanceAt,this.scene.performance.length,b+this.signalsAt+16,3);
          this.eventTime=time;
        }
      } else {
        this.signals.set(this.pointer,4);
        this.eventTime=NaN;
      }
      this.e.tm_inputs(time,b+this.audioAt,this.scene.analyzer.length,b+this.cuesAt,this.scene.cues.length,b+this.signalsAt,8);
    }
    channels(row,t,out,authored=false) {
      const {layer} = row, b = this.ptr;
      return this.e.tm_frame(t,layer.start,layer.end || this.scene.duration,this.scene.bpm,
        b+row.base,WIDTH,b+row.tracks,authored?row.len-layer.bindings.length*6:row.len,b+this.signalsAt,8,b+out,WIDTH);
    }
    at(id,t,authored=false) {
      const row = this.byId.get(id);
      this.input(t);
      return row && this.channels(row,t,this.valuesAt,authored) ? this.values : null;
    }
    poses(row,params,dst,pin=-1) {
      const b=this.ptr,one=pin>=0;
      return this.e.tm_playback(params,WIDTH,b+row.path,row.points,b+row.path2,row.points2,b+row.mods,row.modLen,
        row.run.ptr,row.run.len,one?pin:0,+one,dst,one?inst:this.capacity*inst);
    }
    parentFrame(row,time) {
      const e=this.e,b=this.ptr;
      if (row.parent) {
        const a = b+this.carrierAt, alt = a+inst*4;
        let child = row;
        while (child.parent) {
          const parent = child.parent;
          if (!this.channels(parent,time,this.parentAt)) return null;
          const out = child === row ? a : alt;
          if (!this.poses(parent,b+this.parentAt,out,child.layer.pin)) return null;
          if (out === alt) e.tm_attach(alt,inst,a,inst);
          child = parent;
        }
      }
      return true;
    }
    // Sample one pin, not a complete particle field. A brush follows the
    // authored motion of its ancestors. Effects do not recursively feed into
    // one another, so two layers can paint each other in either draw order.
    brushPath(row,time) {
      const brush=row.brush, b=this.ptr, e=this.e;
      let start=0,end=this.scene.duration;
      for(let node=brush;node;node=node.parent){
        start=Math.max(start,node.layer.start);
        if(node.layer.end)end=Math.min(end,node.layer.end);
      }
      const times=row.layer.wrap_trails && !start && end===this.scene.duration ?
        e.tm_contact_cycle : e.tm_contact_times;
      const n=times(time,start,end,this.values[P.contact_time],this.values[P.contact_delay],
        b+this.contactTimesAt,26);
      const tip=b+this.tipAt,base=this.tipAt/4;
      let used=0;
      for(let i=0;i<n;i++){
        const pair=this.contactTimesAt/8+i*2, t=this.f64[pair];
        this.input(t);
        if(!this.channels(brush,t,this.parentAt) ||
           !this.poses(brush,b+this.parentAt,tip,row.layer.contact_pin) ||
           !this.parentFrame(brush,t))continue;
        if(brush.parent)e.tm_attach(b+this.carrierAt,inst,tip,inst);
        const dst=this.trailAt/4+used;
        this.f32[dst]=this.f32[base+3];
        this.f32[dst+1]=this.f32[base+7];
        this.f32[dst+2]=this.f32[base+11];
        this.f32[dst+3]=this.f64[pair+1];
        used+=4;
      }
      if(n)this.input(time);
      return used;
    }
    cameraAt(time) {
      const e=this.e,b=this.ptr;
      this.camera=null;
      for (const row of this.cameras) {
        if (!row.layer.enabled) continue;
        this.input(time);
        if (!this.channels(row,time,this.valuesAt) || !this.parentFrame(row,time)) continue;
        if (!this.poses(row,b+this.valuesAt,b+this.poseAt,0)) continue;
        if (row.parent) e.tm_attach(b+this.carrierAt,inst,b+this.poseAt,inst);
        if (e.tm_lens(b+this.poseAt,inst,this.values[P.scale],b+this.viewAt,inst)) {
          this.camera=row.layer.id;
          break;
        }
      }
    }
    // Called immediately after the matching ray hit, before reusing the arena.
    grabBasis(id,z,lens) {
      const row=this.byId.get(id);
      const n=this.camera && !row.layer.screen ? inst : 0;
      const b=this.ptr;
      if (!this.e.tm_grab(b+this.viewAt,n,b+this.carrierAt,row.parent?inst:0,z,lens,b+this.grabAt,6)) return null;
      return this.f32.slice(this.grabAt/4,this.grabAt/4+6);
    }
    sample(id,time,withLinks = true,keepCamera = false,unpainted=false) {
      if (!keepCamera) this.cameraAt(time);
      const row = this.byId.get(id);
      if (!row || row.layer.shape==='camera') return null;
      this.input(time);
      if (!this.channels(row,time,this.valuesAt)) return null;
      return this.emit(row,time,withLinks,unpainted);
    }
    emit(row,time,withLinks,unpainted=false) {
      const e = this.e, b = this.ptr, v = b+this.valuesAt, dst = b+this.dstAt;
      if (this.values[P.count] > this.capacity) throw new RangeError('Recompile after changing count');
      const count = this.poses(row,v,dst);
      if (!count) return null;
      // Do this first so the recipient's carrier is still available for picking.
      const reacts=row.brush&&this.values[P.contact_mix]>0;
      const used=reacts?this.brushPath(row,time):0;
      if (row.parent) {
        if (!this.parentFrame(row,time)) return null;
        e.tm_pin(b+this.carrierAt,inst,v,WIDTH,dst,count*inst);
      }
      if(reacts && e.tm_contact(this.values[P.contact_mode],this.values[P.contact_radius],
          this.values[P.contact_mix],+row.layer.contact_depth,b+this.trailAt,used,dst,count*inst)!==count){
        throw new T.SceneError(row.layer.name,'Invalid contact path');
      }
      if (this.camera && !row.layer.screen) e.tm_view(b+this.viewAt,inst,v,WIDTH,dst,count*inst);
      if(!unpainted && row.traceLen && this.values[P.trace_mix]>0 &&
        e.tm_trace(time,this.scene.duration,+row.layer.trace_loop,v,WIDTH,b+row.trace,row.traceLen,dst,count*inst)!==count){
        throw new T.SceneError(row.layer.name,'Invalid time brush');
      }
      const segments = withLinks && this.values[P.links] !== 0
        ? e.tm_join(v,WIDTH,dst,count*inst,b+this.linksAt,2*this.capacity*inst) : 0;
      return {time, layer:row.layer, depthGroup:row.depthGroup, values:this.values, count, segments, opacity:1,
        instances:this.f32.subarray(this.dstAt/4,this.dstAt/4+count*inst),
        links:this.f32.subarray(this.linksAt/4,this.linksAt/4+segments*inst)};
    }
    // Draw back-to-front, oldest exposure first. Never accumulate history from playback.
    each(t, draw, {trails=true,masks=null} = {}) {
      let count = 0, segments = 0, batches = 0;
      let lastSource=null, lastLuma=-1;
      this.cameraAt(t);
      const paint=row=>{
        this.input(t);
        if (!this.channels(row,t,this.valuesAt)) return;
        const n = trails ? this.values[P.echoes] : 0;
        const shutter = this.values[P.shutter], falloff = this.values[P.falloff];
        if (n && shutter > 0 && falloff > 0) {
          for (let i=n; i>0; --i) {
            let past = t - shutter*i/n;
            if (past < row.layer.start) {
              if (!row.layer.wrap_trails) continue;
              const end=row.layer.end||this.scene.duration, span=end-row.layer.start;
              past+=span*Math.ceil((row.layer.start-past)/span);
              if(past>=end)past=row.layer.start;
            }
            const sample = this.sample(row.layer.id,past,true,true);
            if (!sample) continue;
            const weight=Math.fround(1-Math.fround(i/(n+1)));
            sample.opacity=Math.fround(Math.fround(falloff*weight)*weight);
            draw(sample);
            batches++; count += sample.count; segments += sample.segments;
          }
          this.input(t);
          this.channels(row,t,this.valuesAt);
        }
        const sample = this.emit(row,t,true);
        if (sample) {
          draw(sample);
          batches++; count += sample.count; segments += sample.segments;
        }
      };
      for (const row of this.byId.values()) {
        // Isolated previews keep parent, brush, matte and camera input.
        if(row.layer.shape==='camera'||!row.layer.enabled||(this.only&&!this.only.has(row.layer.id)))continue;
        if(!row.mask||!masks){paint(row);continue;}
        this.input(t);
        if(!this.channels(row,t,this.valuesAt))continue;
        const strength=this.values[P.mask_mix];
        if(strength<=0){paint(row);continue;}
        // One matte covers the finished batch, including intersecting copies
        // and echoes. Source visibility only affects its standalone draw.
        const mode=this.values[P.mask_mode],source=row.mask.layer;
        const reuse=source===lastSource && (mode&1)===lastLuma;
        masks.begin(mode,strength,reuse,row.layer);
        if(!reuse){
          paint(row.mask);
          masks.cover();
          lastSource=source.backdrop?null:source;
          lastLuma=mode&1;
        }
        paint(row);
        masks.end();
      }
      return {batches,count,segments};
    }
  }
  Object.assign(T,{Motion,kernel});
})(globalThis.Tessera);
