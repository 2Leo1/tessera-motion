// Author timing in the same logical coordinates as T.pick(). The stroke
// itself is ephemeral. Only the time and direction per copy travel with the
// scene. Existing paint must never bias where a replacement stroke lands.
(function(T){
  'use strict';
  function tracePath(motion,id,time,stroke,{radius=0,reverse=false,append=false}={}){
    if(!Number.isFinite(time)||!Number.isFinite(radius)||radius<0||radius>1e6||
       !stroke?.length||stroke.length>1536||stroke.length%3)throw new RangeError('Time brush input');
    let t=0;
    for(let i=0;i<stroke.length;i+=3){
      const x=stroke[i],y=stroke[i+1],u=stroke[i+2];
      if(![x,y,u].every(Number.isFinite)||Math.abs(x)>1e6||Math.abs(y)>1e6||u<t||u>1)
        throw new RangeError('Expected [x, y, increasing fraction] from 0 to 1');
      t=u;
    }
    const scene=motion.scene;
    const sample=motion.sample(id,time,false,false,true);
    if(!sample)return null;
    const inv=scene.projection==='ortho'?0:1/(1.6*Math.max(scene.width,scene.height));
    const len=3*sample.count;
    return T.work(motion,4*(len+stroke.length),(ptr,buf)=>{
      const dest=ptr+stroke.length*4;
      new Float32Array(buf,ptr,stroke.length).set(stroke);
      const n=motion.e.tm_trace_path(inv,radius,motion.ptr+motion.dstAt,16*sample.count,
        ptr,stroke.length,dest,len);
      if(n!==sample.count)throw new RangeError('Invalid brush stroke');
      const stored=sample.layer.trace,values=new Float32Array(buf,dest,len);
      const trace=new Array(len);
      let touched=0;
      for(let i=0;i<len;i+=3){
        if(values[i]<0){
          if(append&&i<stored.length){
            trace[i]=stored[i];trace[i+1]=stored[i+1];trace[i+2]=stored[i+2];
          }else{
            trace[i]=-1;trace[i+1]=trace[i+2]=0;
          }
          continue;
        }
        ++touched;
        trace[i]=Math.round((reverse?1-values[i]:values[i])*1e6)/1e6;
        for(let j=1;j<=2;j++)trace[i+j]=Math.round(values[i+j]*(reverse?-1e6:1e6))/1e6;
      }
      // An animated count can be smaller than the original painted field.
      if(append)for(let i=len;i<stored.length;i++)trace.push(stored[i]);
      return {trace,touched,count:sample.count};
    });
  }
  T.tracePath=tracePath;
})(globalThis.Tessera);
