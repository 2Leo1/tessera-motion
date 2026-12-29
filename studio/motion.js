// Blood owns the numerical path. This adapter lends typed regions of one arena
// to the renderer. Views are valid up to the next sample or resize.
(function (T) {
  'use strict';
  const {P,WIDTH} = T;
  const align = bytes => Math.ceil(bytes/16)*16;
  const inst = 16, limit = 65536;
  let module;
  function getModule() {
    if (!module) {
      const bytes = typeof T.binary === 'string'
        ? Uint8Array.from(atob(T.binary), c => c.charCodeAt(0)) : T.binary;
      module = new WebAssembly.Module(bytes);
    }
    return module;
  }
  class Motion {
    constructor(scene) {
      this.e = new WebAssembly.Instance(getModule(),{}).exports;
      this.e.__wasm_call_ctors?.();
      this.bytes = 0;
      this.extra = 0;
      this.ptr = 0;
      this.pointer = new Float32Array(3);
      this.meshCache = new Map();
      this.set(scene);
    }
    set(scene, extra = this.extra) {
      this.scene = scene;
      T.graph(scene.layers);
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
      this.cameras = [];
      this.camera = null;
      this.audioAt = chunk(4*scene.analyzer.length);
      this.cuesAt = chunk(8*scene.cues.length);
      let capacity = 1, needLinks = false;
      const records = [];
      for (const layer of scene.layers) {
        const tracks = T.tracks(layer), mods = T.stack(layer.mods);
        const row = {layer, base:chunk(WIDTH*4), tracks:chunk(8*tracks.length), len:tracks.length,
          path:chunk(4*layer.path.length), points:layer.path.length,
          path2:chunk(4*layer.path2.length), points2:layer.path2.length, mods:chunk(16*12*4), modLen:mods.length, parent:null};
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
      this.meshAt = chunk(8*limit*4);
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
      for (const {row,tracks,mods} of records) {
        const {layer} = row;
        row.parent = this.byId.get(layer.parent);
        T.pack(layer,this.f32.subarray(row.base/4,row.base/4+WIDTH));
        this.f64.set(tracks,row.tracks/8);
        this.f32.set(layer.path,row.path/4);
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
      this.meshCache.clear();
      this.byId.clear();
      this.scene = this.f32 = this.f64 = this.signals = this.values = this.e = null;
    }
    // A non-structural edit can skip allocation and only update a single base block.
    patch(layer) {
      const row = this.byId.get(layer.id);
      if (!row || (layer.shape==='camera')!==this.cameras.includes(row) || row.layer !== layer || layer.count > this.capacity ||
          row.parent !== this.byId.get(layer.parent) || layer.path.length !== row.points ||
          layer.path2.length !== row.points2 ||
          (layer.links !== 'none' && this.linksAt === this.meshAt)) {
        this.set(this.scene);
      } else {
        T.pack(layer,this.f32.subarray(row.base/4,row.base/4+WIDTH));
      }
    }
    patchModifiers(layer) {
      const row=this.byId.get(layer.id);
      if(!row || layer.mods.length>16)throw new RangeError('Modifier stack');
      const mods=T.stack(layer.mods);
      row.modLen=mods.length;
      this.f32.set(mods,row.mods/4);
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
      this.signals.set(this.pointer,4);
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
    parentFrame(row,time) {
      const e=this.e,b=this.ptr;
      if (row.parent) {
        const a = b+this.carrierAt, alt = a+inst*4;
        let child = row;
        while (child.parent) {
          const parent = child.parent;
          if (!this.channels(parent,time,this.parentAt)) return null;
          const out = child === row ? a : alt;
          if (!e.tm_pin_at(b+this.parentAt,WIDTH,b+parent.path,parent.points,b+parent.path2,parent.points2,b+parent.mods,parent.modLen,child.layer.pin,out,inst)) return null;
          if (out === alt) e.tm_attach(alt,inst,a,inst);
          child = parent;
        }
      }
      return true;
    }
    cameraAt(time) {
      const e=this.e,b=this.ptr;
      this.camera=null;
      for (const row of this.cameras) {
        if (!row.layer.enabled) continue;
        this.input(time);
        if (!this.channels(row,time,this.valuesAt) || !this.parentFrame(row,time)) continue;
        if (!e.tm_pin_at(b+this.valuesAt,WIDTH,b+row.path,row.points,b+row.path2,row.points2,b+row.mods,row.modLen,0,b+this.poseAt,inst)) continue;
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
    sample(id,time,withLinks = true,keepCamera = false) {
      if (!keepCamera) this.cameraAt(time);
      const row = this.byId.get(id);
      if (!row || row.layer.shape==='camera') return null;
      this.input(time);
      if (!this.channels(row,time,this.valuesAt)) return null;
      return this.emit(row,time,withLinks);
    }
    emit(row,time,withLinks) {
      const e = this.e, b = this.ptr, v = b+this.valuesAt, dst = b+this.dstAt;
      if (this.values[P.count] > this.capacity) throw new RangeError('Recompile after changing count');
      const count = e.tm_instances(v,WIDTH,b+row.path,row.points,b+row.path2,row.points2,b+row.mods,row.modLen,dst,this.capacity*inst);
      if (!count) return null;
      if (row.parent) {
        if (!this.parentFrame(row,time)) return null;
        e.tm_pin(b+this.carrierAt,inst,v,WIDTH,dst,count*inst);
      }
      if (this.camera && !row.layer.screen) e.tm_view(b+this.viewAt,inst,v,WIDTH,dst,count*inst);
      const segments = withLinks && this.values[P.links] !== 0
        ? e.tm_join(v,WIDTH,dst,count*inst,b+this.linksAt,2*this.capacity*inst) : 0;
      return {time, layer:row.layer, values:this.values, count, segments, opacity:1,
        instances:this.f32.subarray(this.dstAt/4,this.dstAt/4+count*inst),
        links:this.f32.subarray(this.linksAt/4,this.linksAt/4+segments*inst)};
    }
    // Draw back-to-front, oldest exposure first. Never accumulate history from playback.
    each(t, draw, {trails=true} = {}) {
      let count = 0, segments = 0, batches = 0;
      this.cameraAt(t);
      for (const row of this.byId.values()) {
        if (!row.layer.enabled || row.layer.shape==='camera') continue;
        this.input(t);
        if (!this.channels(row,t,this.valuesAt)) continue;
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
            sample.opacity = falloff * (1-i/(n+1))**2;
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
      }
      return {batches,count,segments};
    }
  }
  T.Motion = Motion;
})(globalThis.Tessera);
