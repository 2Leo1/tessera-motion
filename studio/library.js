// Only the portable runtime needs the decoder. Keep it independent of the
// renderer so it can also unpack the engine itself before the opening frame.
(function (T) {
  'use strict';
  function bytes(text) {
    if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);
    const raw=atob(text),out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
    return out;
  }
  const e=new WebAssembly.Instance(new WebAssembly.Module(bytes(T.decoder)),{}).exports;
  e.__wasm_call_ctors?.();
  delete T.decoder;
  T.unpack=({size,packed})=>{
    if(!Number.isInteger(size)||size<1||size>16777216||typeof packed!=='string'||packed.length>22369624)
      throw new RangeError('Invalid embedded size');
    const data=bytes(packed),n=data.length,len=n+size;
    const ptr=e.blood_alloc(len,16)>>>0;
    if(!ptr)throw new RangeError('Cannot allocate decoder scratch space');
    try{
      new Uint8Array(e.memory.buffer,ptr,n).set(data);
      if(e.tm_library(ptr,n,ptr+n,size)!==size)throw new Error('Damaged embedded data');
      // Inflation can grow memory, and the next call will reuse the arena.
      return new Uint8Array(e.memory.buffer,ptr+n,size).slice();
    }finally{e.blood_free(ptr,len);}
  };
  T.binary=T.unpack(T.binary);
})(globalThis.Tessera);
