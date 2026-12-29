// A sequence keeps a single device and a two-source working set. Random
// access, reverse playback and subrange export use the same Blood schedule.
(function(T){
  'use strict';
  function fitViewport(project,sequence,w,h){
    const sw=project.width,sh=project.height;
    if(sw*sequence.height===sh*sequence.width)return null;
    const k=Math.min(w/sw,h/sh);
    const width=Math.max(1,Math.round(k*sw)),height=Math.max(1,Math.round(k*sh));
    if(width===w&&height===h)return null;
    return {width,height,x:Math.floor((w-width)/2),y:Math.floor((h-height)/2)};
  }
  function retire(entry){
    entry.assets.revision++;
    entry.ready.then(()=>entry.motion.dispose(),()=>entry.motion.dispose());
  }
  class Movie {
    constructor(canvas,source,options={}){
      this.plan=new T.Schedule(source);
      this.canvas=canvas;
      this.trusted=options.trusted||new Set();
      this.options={...options,trusted:this.trusted};
      const gl=options.software?null:T.getContext(canvas,options);
      this.backend=gl?new T.GPU(canvas,gl,this.options):new T.Software(canvas);
      this.cache=new Map();
      this.live=false;this.pose=[0,0,0];
      this.ticket=this.scratch=this.bytes=0;
      this.ready=Promise.resolve(this);
    }
    get scene(){return this.plan.scene;}
    get kind(){return this.backend.kind;}
    resize(w=this.scene.width,h=this.scene.height){
      return T.Engine.prototype.resize.call(this,w,h);
    }
    useShader(s){return T.Engine.prototype.useShader.call(this,s);}
    liveInput(on=true){this.live=!!on;return this;}
    pointer(x,y,down=false){
      this.pose[0]=T.clamp(x,-1,1);this.pose[1]=T.clamp(y,-1,1);
      this.pose[2]=T.clamp(Number(down)||0,0,1);
      return this;
    }
    set(raw){
      this.plan.set(raw);
      this.ticket++;
      const keep=new Set(this.scene.sources.map(x=>x.project));
      for(const [p,entry] of this.cache)if(!keep.has(p)){retire(entry);this.cache.delete(p);}
      return this;
    }
    async prepare(index,other){
      const p=this.scene.sources[index].project;
      const active=this.scene.sources[other]?.project;
      let slot=this.cache.get(p);
      if(slot)this.cache.delete(p);
      else {
        for(const [old,entry] of this.cache)if(this.cache.size>=2&&old!==active){
          retire(entry);this.cache.delete(old);
        }
        const assets=new T.Assets(),motion=new T.Motion(p);
        try{slot={motion,assets,ready:assets.load(p,motion)};}
        catch(err){motion.dispose();throw err;}
      }
      this.cache.set(p,slot);
      try{await slot.ready;}
      catch(err){
        if(this.cache.get(p)===slot){this.cache.delete(p);retire(slot);}
        throw new T.SceneError(p.name,err.message||'Cannot load scene');
      }
      return slot;
    }
    render(time=0,options){
      return this.sample(this.plan.at(time),options);
    }
    frame(index,rate=this.scene.fps,options){
      return this.sample(this.plan.frame(index,rate),options);
    }
    paint(slot,time,options,side,receive){
      const {motion,assets}=slot;
      motion.livePointer=this.live;
      motion.pointer.set(this.pose);
      const viewport=fitViewport(motion.scene,this.scene,this.canvas.width,this.canvas.height);
      const settings={...options,viewport,side,receive};
      if(options.preview)return T.preview(this.backend,motion,assets,time,settings);
      return this.backend.render(motion,assets,time,settings);
    }
    // CPU side buffers live in the schedule instance, separate from the
    // scene's own arena. A renderer may grow its memory between shots.
    softwareBuffers(kind){
      const e=this.plan.e,{width:w,height:h}=this.canvas;
      const size=w*h*4,extra=e.tm_edit_bytes(kind,w,h,4);
      const need=Math.ceil((size*2+extra)/16)*16;
      if(this.bytes<need){
        if(this.scratch)e.blood_free(this.scratch,this.bytes);
        this.bytes=this.scratch=0;
        const ptr=e.blood_alloc(need,16)>>>0;
        if(!ptr)throw new RangeError('Cannot allocate transition buffers');
        this.scratch=ptr;this.bytes=need;
      }
      const p=this.scratch;
      const pixels=i=>new Uint8ClampedArray(e.memory.buffer,p+i*size,size);
      let hasAlpha=false;
      const receive=(i,slot)=>{
        if(slot.motion.scene.transparent)hasAlpha=true;
        const rect=fitViewport(slot.motion.scene,this.scene,w,h);
        if(!rect)return bytes=>pixels(i).set(bytes);
        return bytes=>{
          const dest=pixels(i);
          new Uint32Array(dest.buffer,dest.byteOffset,w*h).fill(0xff000000);
          const stride=rect.width*4;
          for(let y=0;y<rect.height;y++)
            dest.set(bytes.subarray(y*stride,(y+1)*stride),((rect.y+y)*w+rect.x)*4);
        };
      };
      return {receive,show:progress=>{
        // tm_edit_mix interpolates associated color. ImageData expects
        // straight color. Opaque pairs need neither conversion.
        if(hasAlpha && (!e.tm_associate(p,size,1)||!e.tm_associate(p+size,size,1)))
          throw new Error('Cannot prepare transition alpha');
        if(!e.tm_edit_mix(kind,w,h,4,progress,p,size,p+size,size,p+2*size,extra))throw new Error('Transition failed');
        if(hasAlpha&&!e.tm_associate(p+size,size,0))throw new Error('Cannot resolve transition alpha');
        this.backend.ctx.putImageData(new ImageData(pixels(1),w,h),0,0);
      }};
    }
    async sample(out,options={}){
      // Copy the eight scalars before awaiting a decode. A later seek
      // invalidates any earlier asynchronous frame without presenting it.
      const [,a,ta,,b,tb,kind,progress]=out,paired=this.plan.count===2;
      const ticket=++this.ticket;
      const current=()=>{
        if(ticket!==this.ticket)throw new DOMException('Superseded frame','AbortError');
      };
      if(!paired||progress<=0||progress>=1){
        const useB=paired&&progress>=1;
        const slot=await this.prepare(useB?b:a);
        current();
        return this.paint(slot,useB?tb:ta,options,-1);
      }
      const first=await this.prepare(a,b);
      current();
      const last=a===b?first:await this.prepare(b,a);
      current();
      const cpu=this.kind==='software'?this.softwareBuffers(kind):null;
      const x=this.paint(first,ta,options,0,cpu?.receive(0,first));
      const y=this.paint(last,tb,options,1,cpu?.receive(1,last));
      if(cpu)cpu.show(progress);
      else this.backend.join(kind,progress);
      return {batches:x.batches+y.batches,count:x.count+y.count,segments:x.segments+y.segments,
        vertices:(x.vertices||0)+(y.vertices||0),warnings:[...new Set([...x.warnings,...y.warnings])],
        transition:T.transitions[kind],progress};
    }
    dispose(){
      this.ticket++;
      for(const entry of this.cache.values())retire(entry);
      this.cache.clear();
      if(this.scratch)this.plan.e.blood_free(this.scratch,this.bytes);
      this.bytes=this.scratch=0;
      this.plan.dispose();
      this.backend.dispose();
    }
  }
  function viewer(canvas,source,options){
    const spec=typeof source==='string'?JSON.parse(source):source;
    return spec?.kind==='sequence'?new Movie(canvas,spec,options):new T.Engine(canvas,spec,options);
  }
  // Masks can be hidden in the layer list and still run a custom shader.
  function visibleLayers(project){
    const mattes=new Set(project.layers.filter(l=>l.enabled&&l.matte).map(l=>l.matte));
    return project.layers.filter(l=>l.enabled||mattes.has(l.id));
  }
  function outputProjects(scene){
    if(scene.kind!=='sequence')return [scene];
    const used=new Set(scene.clips.map(c=>c.source));
    return scene.sources.filter(s=>used.has(s.id)).map(s=>s.project);
  }
  Object.assign(T,{Movie,viewer,fitViewport,visibleLayers,outputProjects});
})(globalThis.Tessera);
