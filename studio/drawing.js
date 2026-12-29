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
  function pick(engine,x,y,time,{slop=3,skip=[]}={}) {
    const {scene,motion,assets}=engine;
    const lens=scene.projection==='ortho'?0:1.6*Math.max(scene.width,scene.height);
    for (let i=scene.layers.length-1;i>=0;i--) {
      const layer=scene.layers[i];
      if (!layer.enabled || layer.locked || skip.includes(layer.id)) continue;
      const shot=motion.sample(layer.id,time,false);
      if (!shot) continue;
      const geo=T.geometry(motion,assets,shot,'auto');
      if (!geo) continue;
      const hit=(ptr,buf)=>{
        new Float32Array(buf,ptr,geo.length).set(geo);
        return motion.e.tm_hit(motion.ptr+motion.valuesAt,T.WIDTH,motion.ptr+motion.dstAt,shot.count*16,
          ptr,geo.length,x,y,lens,slop);
      };
      const index=geo.buffer===motion.e.memory.buffer?motion.e.tm_hit(motion.ptr+motion.valuesAt,T.WIDTH,
          motion.ptr+motion.dstAt,shot.count*16,geo.byteOffset,geo.length,x,y,lens,slop):
          geo.length<=65536*8 ? hit(motion.ptr+motion.meshAt,motion.e.memory.buffer)
                                      : work(motion,geo.byteLength,hit);
      if (index) {
        const pos=motion.dstAt/4+(index-1)*16;
        const basis=motion.grabBasis(layer.id,motion.f32[pos+11],lens);
        return {id:layer.id,index:index-1,basis,x:motion.f32[pos+3],y:motion.f32[pos+7],z:motion.f32[pos+11]};
      }
    }
    return null;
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
  Object.assign(T,{ink,path,pick,take,work});
})(globalThis.Tessera);
