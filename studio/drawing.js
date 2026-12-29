// Input adapters for Blood's stroke sampler, image particles and ray picking.
(function (T) {
  'use strict';
  function work(motion,bytes,fn) {
    const n=Math.ceil(bytes/16)*16;
    const base=motion.e.blood_alloc(n,16)>>>0;
    if (!base) throw new RangeError('Cannot reserve drawing scratch space');
    const buf=motion.e.memory.buffer;
    if (motion.f32.buffer!==buf) motion.refresh();
    try { return fn(base,buf); }
    finally { motion.e.blood_free(base,n); if(motion.f32.buffer!==motion.e.memory.buffer)motion.refresh(); }
  }
  function coords(buf,ptr,n) {
    const data=new Float32Array(buf,ptr,n*3);
    return Array.from(data,x=>Math.round(x*1e6)/1e6);
  }
  function ink(motion,canvas,{count=2000,mode=0,seed=1}={}) {
    if (!Number.isInteger(count) || count<1 || count>65536) throw new RangeError('Particle count');
    const {width:w,height:h}=canvas;
    if (w>4096 || h>4096 || !w || !h) throw new RangeError('Mask size');
    const image=canvas.getContext('2d').getImageData(0,0,w,h);
    const bytes=w*h*4;
    return work(motion,bytes+12*count,(ptr,buf)=>{
      new Uint8Array(buf,ptr,bytes).set(image.data);
      const n=motion.e.tm_ink(w,h,mode,seed,ptr,bytes,ptr+bytes,count*3);
      if (!n) throw new Error('Empty mask');
      return coords(buf,ptr+bytes,n);
    });
  }
  // Match once when authoring. Playback and exported projects contain only
  // ordinary XYZ anchors, so a client can scrub them in either direction.
  function pair(motion,source,target,quality='fine') {
    const n=source.length;
    if(!n || n!==target.length || n%3 || n>65536*3)throw new RangeError('Equal-sized XYZ clouds required');
    if(!['fast','fine'].includes(quality))throw new RangeError('Unknown matching quality');
    return work(motion,n*12,(ptr,buf)=>{
      const second=ptr+n*4,out=ptr+n*8;
      new Float32Array(buf,ptr,n).set(source);
      new Float32Array(buf,second,n).set(target);
      const written=motion.e.tm_pair(+(quality==='fine'),ptr,n,second,n,out,n);
      if(written!==n/3)throw new RangeError('Invalid point cloud');
      return Array.from(new Float32Array(motion.e.memory.buffer,out,n));
    });
  }
  function cloud(motion,layout,count,{turns=3,seed=1,path=[]}={}) {
    const proto=T.layer({layout,count,turns,seed,path,radius:1});
    if(layout==='path'&&!path.length)throw new RangeError('Missing path');
    return work(motion,(T.WIDTH+path.length+16*count)*4,(ptr,buf)=>{
      const p=ptr+T.WIDTH*4,out=p+path.length*4;
      T.pack(proto,new Float32Array(buf,ptr,T.WIDTH));
      new Float32Array(buf,p,path.length).set(path);
      const n=motion.e.tm_instances(ptr,T.WIDTH,p,path.length,0,0,0,0,out,16*count);
      if(n!==count)throw new RangeError('Invalid layout');
      const inst=new Float32Array(motion.e.memory.buffer,out,n*16),xyz=new Array(n*3);
      for(let i=0;i<n;++i){
        xyz[i*3]=inst[i*16+3];xyz[i*3+1]=inst[i*16+7];xyz[i*3+2]=inst[i*16+11];
      }
      return xyz;
    });
  }
  function path(motion,xyz,count=384) {
    if (!Number.isInteger(count) || count<2 || count>65536 || xyz.length>3*65536 || xyz.length%3) {
      throw new RangeError('Path size');
    }
    const bytes=xyz.length*4;
    return work(motion,bytes+12*count,(ptr,buf)=>{
      new Float32Array(buf,ptr,xyz.length).set(xyz);
      const n=motion.e.tm_resample(ptr,xyz.length,ptr+bytes,count*3);
      return coords(buf,ptr+bytes,n);
    });
  }
  // Geometric extents are the pre-composite footprint in the same centered
  // logical space as pick(). All returned data survives the next sample.
  function measure(engine,id,time,{budget=null}={}) {
    const {motion,scene,assets}=engine;
    const lens=scene.projection==='ortho'?0:1.6*Math.max(scene.width,scene.height);
    const shot=motion.sample(id,time,true);
    if(!shot||!shot.layer.enabled||shot.layer.shape==='shader')return null;
    const geo=T.geometry(motion,assets,shot,'auto');
    budget?.take(motion,assets,shot,geo);
    if(!geo)return null;
    const b=motion.ptr,v=shot.values,z=v[T.P.z],w=lens?1-z/lens:1;
    const pivot=w>.001?[v[T.P.x]/w,v[T.P.y]/w]:null;
    const basis=motion.grabBasis(id,z,lens);
    const result=withMesh(motion,geo,ptr=>motion.e.tm_bounds(b+motion.valuesAt,T.WIDTH,
      b+motion.dstAt,shot.count*16,ptr,geo.length,b+motion.linksAt,shot.segments*16,
      lens,b+motion.boundsAt,4));
    if(!result)return null;
    const a=motion.boundsAt/4;
    return {box:motion.f32.slice(a,a+4),pivot,basis,conservative:result===2};
  }
  // Targets are packed as [left,top,right,bottom,...]. Keep the input box
  // fixed for the duration of a drag so a snap never accumulates errors.
  function snap(motion,box,targets,dx,dy,tolerance,axes=3) {
    if(box?.length!==4||!targets||targets.length%4||targets.length>4096)
      throw new RangeError('Expected a box and up to 1024 target boxes');
    const base=motion.ptr,at=motion.snapAt,out=at+4*targets.length;
    motion.f32.set(box,motion.boundsAt/4);
    motion.f32.set(targets,at/4);
    const mask=motion.e.tm_snap(base+motion.boundsAt,4,base+at,targets.length,
      dx,dy,tolerance,axes,base+out,8);
    const a=out/4,data=motion.f32;
    return {mask,dx:data[a],dy:data[a+1],x:data[a+2],y:data[a+3],
      targetX:data[a+4],targetY:data[a+5],anchorX:data[a+6],anchorY:data[a+7]};
  }
  function withMesh(motion,geo,fn) {
    const memory=motion.e.memory.buffer;
    if(geo.buffer===memory)return fn(geo.byteOffset);
    const store=(ptr,buf)=>{
      new Float32Array(buf,ptr,geo.length).set(geo);
      return fn(ptr);
    };
    return geo.length<=65536*8?store(motion.ptr+motion.meshAt,memory):work(motion,geo.byteLength,store);
  }
  function pick(engine,x,y,time,{slop=3,skip=[],budget=null}={}) {
    const {scene,motion,assets}=engine;
    const lens=scene.projection==='ortho'?0:1.6*Math.max(scene.width,scene.height);
    let front=null,nearest=-Infinity,group=0;
    for (let i=scene.layers.length-1;i>=0;i--) {
      const layer=scene.layers[i];
      const row=motion.byId.get(layer.id);
      if(front&&group!==row.depthGroup)return front;
      if (!layer.enabled || layer.locked || skip.includes(layer.id)) continue;
      const shot=motion.sample(layer.id,time,false);
      if (!shot) continue;
      const geo=T.geometry(motion,assets,shot,'auto');
      budget?.take(motion,assets,shot,geo);
      if (!geo) continue;
      const index=withMesh(motion,geo,ptr=>motion.e.tm_hit_depth(motion.ptr+motion.valuesAt,T.WIDTH,
        motion.ptr+motion.dstAt,shot.count*16,ptr,geo.length,x,y,lens,slop,motion.ptr+motion.boundsAt,1));
      if(index){
        const hitZ=motion.f32[motion.boundsAt/4];
        if(front&&hitZ<=nearest)continue; // Equal depth honours the upper track.
        nearest=hitZ;group=row.depthGroup;
        const pos=motion.dstAt/4+(index-1)*16;
        const basis=motion.grabBasis(layer.id,motion.f32[pos+11],lens);
        front={id:layer.id,index:index-1,basis,x:motion.f32[pos+3],y:motion.f32[pos+7],z:motion.f32[pos+11]};
        if(!group)return front;
      }
    }
    return front;
  }
  // Timed simplification evaluates x/y error at each original timestamp.
  // Source and destination triples use seconds and logical pixels.
  function take(motion,input,tolerance=1.5) {
    if (!input.length || input.length%3 || input.length>65536*3)
      throw new RangeError('Recording size');
    const bytes=8*input.length;
    return work(motion,2*bytes,(ptr,buf)=>{
      new Float64Array(buf,ptr,input.length).set(input);
      const n=motion.e.tm_take(ptr,input.length,tolerance,ptr+bytes,input.length);
      if(!n || n*3>input.length) throw new RangeError('Invalid motion recording');
      return new Float64Array(motion.e.memory.buffer,ptr+bytes,n*3).slice();
    });
  }
  function reducePerformance(motion,events,tolerance=.001){
    if(!events.length)return [];
    if(events.length%4||events.length>524288*4||!Number.isFinite(tolerance)||tolerance<0)
      throw new RangeError('Pointer recording');
    const bytes=8*events.length;
    return work(motion,bytes*2,(ptr,buf)=>{
      new Float64Array(buf,ptr,events.length).set(events);
      const n=motion.e.tm_reduce_performance(ptr,events.length,tolerance,ptr+bytes,events.length);
      if(!n||n*4>events.length)throw new RangeError('Invalid pointer recording');
      return Array.from(new Float64Array(motion.e.memory.buffer,ptr+bytes,n*4));
    });
  }
  Object.assign(T,{ink,path,pick,measure,snap,take,work,pair,cloud,reducePerformance});
})(globalThis.Tessera);
