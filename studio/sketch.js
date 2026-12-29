// Sketch data is immutable between edits. Store one contiguous span per layer
// and reuse the arena's largest triangle buffer across exposures and layers.
(function(T){
  'use strict';
  function sketchPack(e,data,chunk){
    let points=0,strokes=0,capacity=0;
    const sizes=data.map(cel=>{
      const count=cel.strokes.reduce((n,path)=>n+path.length/3,0);
      strokes+=cel.strokes.length;
      points+=count;
      return count;
    });
    // The union of two arc-length knot lists and the longer stroke list
    // are sufficient even when a closing tween is enabled after packing.
    for(let i=0;i<data.length;i++){
      const j=(i+1)%data.length;
      const n=i===j?sizes[i]:Math.min(4096,sizes[i]+sizes[j]);
      capacity=Math.max(capacity,e.tm_nib_capacity(n,Math.max(data[i].strokes.length,data[j].strokes.length)));
    }
    if(!(capacity>0))throw new RangeError('Sketch capacity');
    return {data,capacity,points,strokes,
      xy:chunk(points*12),ends:chunk(strokes*4),cels:chunk(data.length*4)};
  }
  function writeSketch(f32,row){
    const u32=new Uint32Array(f32.buffer,f32.byteOffset,f32.length);
    let at=0,k=0,j=0;
    for(const cel of row.data){
      for(const path of cel.strokes){
        f32.set(path,row.xy/4+at);
        at+=path.length;
        u32[row.ends/4+k++]=at/3;
      }
      u32[row.cels/4+j++]=k;
    }
    if(at!==row.points*3||k!==row.strokes)throw new Error('Drawing changed during packing');
  }
  function flags(l){return +l.match_strokes | (+l.hold_cels<<1) | (+l.loop_cels<<2);}
  function sketchGeometry(motion,l){
    const b=motion.ptr,row=motion.byId.get(l.id).drawing;
    const n=motion.e.tm_sketch(b+motion.valuesAt,T.WIDTH,b+row.xy,row.points*3,
      b+row.ends,row.strokes,b+row.cels,row.data.length,flags(l),
      b+motion.meshAt,motion.meshFloats);
    if(n<0||n*8>motion.meshFloats)throw new RangeError('Sketch size');
    if(!n)motion.values[T.P.size]=0;
    return motion.f32.subarray(motion.meshAt/4,motion.meshAt/4+n*8);
  }
  // Drawings returned by tween are independent of WASM memory and can be
  // inserted as editable in-betweens, frozen or exported as user paths.
  function tween(motion,a,b,mix,{match=true}={}){
    if(!Number.isFinite(mix)||mix<0||mix>1||typeof match!=='boolean')throw new RangeError('Tween');
    const data=T.layer({shape:'sketch',cels:[a,b]}).cels;
    const offsets=[];
    let bytes=0;
    const reserve=n=>{const off=bytes;bytes+=n;return off;};
    for(const cel of data)offsets.push(sketchPack(motion.e,[cel],reserve));
    const pos=reserve(4096*12),strokes=reserve(128*4);
    return T.work(motion,bytes,(ptr,buf)=>{
      const f32=new Float32Array(buf,ptr,bytes/4);
      const args=[];
      for(const row of offsets){
        writeSketch(f32,row);
        args.push(ptr+row.xy,row.points*3,ptr+row.ends,row.strokes);
      }
      const n=motion.e.tm_inbetween(...args,mix,+match,ptr+pos,4096*3,ptr+strokes,128);
      if(!n||n>128)throw new RangeError('Drawing could not be interpolated');
      const ends=new Uint32Array(motion.e.memory.buffer,ptr+strokes,n);
      const values=new Float32Array(motion.e.memory.buffer,ptr+pos,4096*3);
      let prev=0;
      return {strokes:Array.from(ends,end=>{
        const line=Array.from(values.subarray(prev*3,end*3));prev=end;return line;
      })};
    });
  }
  function strokeWork(motion,strokes,n,fn){
    let total=0;
    for(const line of strokes){
      if(!line.length||line.length%3||line.length>4096*3)throw new RangeError('Expected XY pressure triples');
      total+=line.length;
      for(let i=0;i<line.length;i++){
        const v=line[i];
        if(!Number.isFinite(v)||Math.abs(v)>1||i%3===2&&v<0)throw new RangeError('Invalid pen packet');
      }
    }
    if(!total||total>4096*3)throw new RangeError('Expected 1–4096 points');
    // Callers may pass a borrowed view; a WASM heap growth would detach it.
    if(strokes.some(s=>s.buffer===motion.e.memory.buffer))strokes=strokes.map(line=>Array.from(line));
    return T.work(motion,(total+n)*4,(base,buf)=>{
      const raw=new Float32Array(buf,base,total);
      let i=0;
      for(const line of strokes){raw.set(line,i);i+=line.length;}
      return fn(base,total,base+total*4,new Float32Array(buf,base+total*4,n));
    });
  }
  const exact=x=>Math.round(x*1e6)/1e6;
  function fitStroke(motion,line,{smooth=.68,step=.027,snap=.025,limit=4096}={}){
    if(!Number.isInteger(limit)||limit<1||limit>4096||![smooth,step,snap].every(Number.isFinite))
      throw new RangeError('Pen settings');
    return strokeWork(motion,[line],limit*3,(base,len,dst,out)=>{
      const count=motion.e.tm_pen_fit(base,len,smooth,step,snap,dst,out.length);
      if(!count)throw new RangeError('Pen settings or capacity');
      return Array.from(out.subarray(0,count*3),exact);
    });
  }
  function pullStrokes(motion,strokes,x,y,dx,dy,reach=.45){
    if(![x,y,dx,dy,reach].every(Number.isFinite))throw new RangeError('Pull');
    return strokeWork(motion,strokes,4096*3,(base,len,dst,out)=>{
      const n=motion.e.tm_pen_pull(base,len,x,y,dx,dy,reach,dst,out.length);
      if(n!==len/3)throw new RangeError('Pull');
      let offset=0;
      return strokes.map(line=>{
        const start=offset;offset+=line.length;
        return Array.from(out.subarray(start,offset),exact);
      });
    });
  }
  function nearestStroke(motion,strokes,x,y,radius){
    if(!strokes.length)return -1;
    if(![x,y,radius].every(Number.isFinite)||radius<0)throw new RangeError('Eraser');
    return strokeWork(motion,strokes,0,base=>{
      let best=-1,threshold=radius*radius;
      for(let i=0;i<strokes.length;i++){
        const n=strokes[i].length;
        const d=motion.e.tm_pen_distance(base,n,x,y);
        if(d>=0&&d<=threshold){best=i;threshold=d;}
        base+=n*4;
      }
      return best;
    });
  }
  Object.assign(T,{sketchPack,writeSketch,sketchGeometry,tween,fitStroke,pullStrokes,nearestStroke});
})(globalThis.Tessera);
