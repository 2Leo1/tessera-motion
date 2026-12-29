// Signal Mono is generated once per distinct block, before the frame borrows
// any WASM instance buffers. Geometry can be shared by multiple layers.
(function(T){
  'use strict';
  function typeMesh(motion,{text,extrusion=.16,tracking=0,leading=1.25}){
    const bytes=new TextEncoder().encode(text),offset=Math.max(16,16*Math.ceil(bytes.length/16));
    if(bytes.length>16384)throw new RangeError('Signal Mono · UTF-8 16 KiB');
    function build(n){
      return T.work(motion,offset+n*32+20,(p,buf)=>{
        const geom=p+offset,meta=geom+n*32;
        new Uint8Array(buf,p,bytes.length).set(bytes);
        const count=motion.e.tm_type(p,bytes.length,extrusion,tracking,leading,geom,n*8,meta,5);
        if(count===-4)return null;
        const ru=globalThis.document?.documentElement?.lang==='ru';
        if(count===-3) throw new RangeError('Signal Mono · '+(ru?'слишком длинная надпись':'title too long'));
        if(count<=0 || count>300000 || count%3)throw new RangeError('Signal Mono · '+count);
        if(!n)return count;
        const mem=motion.e.memory.buffer;
        const [width,height,lines,columns,fallbacks]=new Float32Array(mem,meta,5);
        return {width,height,lines,columns,fallbacks,vertices:new Float32Array(mem,geom,count*8).slice()};
      });
    }
    const count=build(0);
    return count?build(count):null;
  }
  const typeKey=l=>[l.extrusion,l.tracking,l.leading,l.text].join('/');
  Object.assign(T,{typeMesh,typeKey});
})(globalThis.Tessera);
