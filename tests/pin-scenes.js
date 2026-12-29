'use strict';
// A synthetic 3:2 photograph with fine lines, soft gradients and transparency.
const {PNG}=require('pngjs');
const width=96,height=64,data=Buffer.alloc(width*height*4);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const j=(y*width+x)*4;
  data[j]=x%12===0?255:Math.round(255*x/width);
  data[j+1]=y%16===0?0:Math.round(255*y/height);
  data[j+2]=(x-61)**2+(y-38)**2<12**2?16:184;
  data[j+3]=(x-28)**2+(y-27)**2<10**2?0:255;
}
const file=PNG.sync.write({width,height,data});
const image={id:'img',kind:'image',name:'Proof',data:'data:image/png;base64,'+file.toString('base64')};
const field=[.25,.25,0,0,.4,0,0,.53,.44,.037,.081,.47,-.15,.011,.71,.64,-.069,.016,.3,.04,.021];
const clip=(q={})=>({name:'Pinned',width:192,height:108,transparent:true,duration:3,fps:24,assets:[image],layers:[
  {id:'postcard',shape:'image',asset:'img',color:'#ffffff',size:94,warp:field,...q}
]});
function frames(T){
  const cases=T.catalog.warps.map(k=>[clip({warp_mode:k}),.85]);
  const key={field:'warp_mix',time:.9,value:-.9};
  cases.push([clip({warp_free:true,warp:[.94,.37,.11,-.03,.47,0,0,.18,.82,.039,.12,.6,0,.011]}),.82],
    [clip({warp_mode:'manual',keys:[{...key,time:0,value:0},key]}),.55],
    [clip({warp_mode:'orbit',ry:16,rx:9,rz:12,opacity:.8,warp_rate:2,warp_phase:.04}),1.1],
    [clip({warp_mode:'swing',bindings:[{field:'warp_mix',source:'sine',amount:.3}],
      echoes:3,shutter:.2,warp_phase:.91,size:55,x:29}),1.2],
    [clip({warp_mode:'ripple',warp_phase:.6,size:24,layout:'ring',count:14,radius:36}),.26]);
  const mask=clip({enabled:false});
  mask.layers.push({id:'cut',shape:'rect',size:200,color:'#e6ab83',matte:'postcard',mask_mode:'luma'});
  cases.push([mask,.83]);
  return cases;
}
module.exports={file,field,clip,frames};
