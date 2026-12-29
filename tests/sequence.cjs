'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const runtime=path.resolve(process.env.TESSERA_RUNTIME||path.join(__dirname,'../build/tessera.js'));
require(runtime);
const T=globalThis.Tessera;
const specs=[
  {name:'Earth',width:320,height:180,duration:20,fps:24,background:'#124585',layers:[]},
  {name:'Air',width:90,height:160,duration:10,fps:30,background:'#f7a622',layers:[]},
  {name:'Water',duration:10,fps:48,background:'#a20053',layers:[]}
];
const base=T.cutList(specs,{width:320,height:180,fps:60,overlap:22});
function timing(){
  const raw=JSON.parse(T.serialize(base));
  const s=new T.Schedule(raw),count=1200+600+600-44;
  assert.equal(s.scene.frames,count);assert.equal(s.scene.duration,count/60);
  assert.throws(()=>s.frame(count),/outside/);
  assert.throws(()=>s.at(NaN),/seconds/);
  assert.deepEqual(Array.from(s.frame(1178)),[0,0,1178/60,1,1,0,0,0]);
  assert.equal(s.frame(1199)[7],1);
  assert.equal(s.count,2);assert.equal(s.frame(1200)[2],22/60);
  for(const key of ['num','phase','frames','overlap','in_frame','den']){
    const bad=structuredClone(raw);bad.clips[0][key]=-1;
    assert.throws(()=>s.set(bad),T.SceneError);
    assert.equal(s.scene.frames,count);
  }
  for(const patch of [{source:'missing'},{id:'c2'},{frames:1201},{num:4},{overlap:2},{reverse:1},
    {transition:'no'},{ease:'no'},{phase:1},{den:0}]){
    const bad=structuredClone(raw);
    Object.assign(bad.clips[0],patch);
    assert.throws(()=>s.set(bad),T.SceneError);
    assert.equal(s.frame(1200)[2],22/60);
  }
  const short=structuredClone(raw);
  short.clips[1].frames=30;
  assert.throws(()=>s.set(short),/overlapping/);
  const c=structuredClone(raw);
  c.clips[0].frames=490;c.clips[1].num=0;
  Object.assign(c.clips[2],{reverse:true,frames:235,num:3,den:4,in_frame:12,phase:13});
  s.set(c);
  assert.equal(s.frame(108)[2],1.8);
  assert.equal(s.frame(829)[2],0);
  assert.equal(s.frame(s.scene.frames-1)[2],12/48+13*3/240);
  let samples=0;
  for(let i=0;i<s.scene.frames;i++){
    const a=Array.from(s.frame(i));
    assert.deepEqual(Array.from(s.frame(i*2,120)),a);
    const b=Array.from(s.at(i/60));
    for(let k=0;k<8;++k)assert.ok(Math.abs(a[k]-b[k])<1e-10,'frame '+i+' '+k);
    samples++;
  }
  // 3:33 at 60 fps, random access to a hold beginning 0.2 s after a cut.
  const film={version:2,kind:'sequence',fps:60,sources:[raw.sources[0]],clips:[
    {id:'a',source:'s1',frames:1234,num:0},{id:'b',source:'s1',frames:500},
    {id:'c',source:'s1',frames:12780-1734,num:0}]};
  s.set(film);
  assert.equal(s.frame(1246)[2],.2);assert.equal(s.at(1246/60)[2],.2);
  assert.equal(s.frame(12779)[0],2);assert.equal(s.scene.duration,213);
  const large={...film,clips:Array.from({length:32768},(_,i)=>({id:'c'+i,source:'s1',frames:6}))};
  s.set(large);
  for(let n=0;n<32768;n+=109)assert.equal(s.frame(6*n+3)[0],n);
  assert.equal(s.frame(32768*6-1)[2],5/60);
  assert.equal(s.scene.sources.length,1);
  s.dispose();
  console.log('PASS schedule, subframes, exact 1246/60 hold, validation rollback, '+samples+' mixed-rate addresses and 32,768 clips');
}
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try{
    const page=await b.newPage();
    await page.addScriptTag({path:runtime});
    const result=await page.evaluate(async doc=>{
      const T=Tessera,verify=(x,msg)=>{if(!x)throw Error(msg);};
      const canvas=()=>document.createElement('canvas');
      const w=321,h=181,video=T.viewer(canvas(),doc),cpu=T.viewer(canvas(),doc,{software:true});
      const g=video.backend.gl;
      if(!g)throw Error('Requires WebGL 2');
      video.resize(w,h);cpu.resize(w,h);
      const aligned=canvas();aligned.width=w;aligned.height=h;
      const ctx=aligned.getContext('2d',{willReadFrequently:true});
      function image(c){ctx.clearRect(0,0,w,h);ctx.drawImage(c,0,0);return ctx.getImageData(0,0,w,h).data;}
      function error(a,b){
        let e=0;
        for(let i=0;i<a.length;i++)e+=Math.abs(a[i]-b[i]);
        return e/(a.length*.75);
      }
      const worst={},stats={};
      const input=JSON.parse(doc);
      for(const effect of T.transitions){
        input.clips[1].transition=effect;input.clips[2].transition=effect;
        video.set(input);cpu.set(input);
        let max=0;
        for(const n of [0,1177,1178,1179,1183,1184,1189,1194,1198,1199,1200,1757,1766,1775,1800,1192]){
          const a=await video.frame(n,60,{aa:true});
          const b=await cpu.frame(n);
          const pixels=image(video.canvas),reference=image(cpu.canvas),err=error(pixels,reference);
          if(g.getError())throw Error('GL '+effect+' '+n);
          if(err>1.3)throw Error('MAE '+effect+' '+n+' '+err);
          if(n===1200){
            verify(pixels[3]===255&&pixels[0]===0,'pillarbox');
            verify(pixels[4*(90*w+160)]===247,'portrait content');
          }
          max=Math.max(max,err);
          verify(video.cache.size<=2&&cpu.cache.size<=2,'oversized source pool');
          verify(!a.warnings.length&&!b.warnings.length,'warnings');
        }
        worst[effect]=max;
      }
      // A repeated source must sample two different times during the join.
      const moving={width:320,height:180,duration:6,background:'#ffffff',layers:[
        {id:'m',shape:'disc',size:50,color:'#c50041',keys:[{field:'x',time:0,value:-100},{field:'x',time:4,value:100}]}]};
      const edit={kind:'sequence',version:2,width:320,height:180,fps:30,sources:[{id:'one',project:moving}],clips:[
        {id:'X',source:'one',frames:120},{id:'Y',source:'one',frames:60,overlap:11}]};
      cpu.set(edit);video.set(edit);
      for(const device of [cpu,video]){
        const settings={aa:true};device.resize(w,h);
        await device.frame(114,30,settings);
        const first=image(device.canvas);
        verify(device.cache.size===1,'same source duplicated');
        verify(first[(90*w+62)*4+1]<230 && first[(90*w+259)*4+1]<230,'missing title side');
        for(const t of [0,.4,4.7,2.1])await device.render(t,settings);
        await device.frame(114,30,settings);
        verify(error(first,image(device.canvas))===0,'random seek');
        let cancelled=false;
        const superseded=device.frame(111,30).catch(e=>{if(e.name==='AbortError')cancelled=true;else throw e;});
        await device.frame(13,30);await superseded;
        verify(cancelled,'superseded seek');
        stats[device.kind]={slots:device.cache.size,bytes:device.bytes};
      }
      // Premultiplied transparent frames remain transparent across joins.
      const transparent=structuredClone(input);
      for(const s of transparent.sources){s.project.transparent=true;s.project.width=320;s.project.height=180;}
      for(const effect of T.transitions){
        transparent.clips[1].transition=effect;
        for(const device of [cpu,video]){
          device.set(transparent);await device.frame(1189);
          const pixels=image(device.canvas);
          verify(!pixels.some(x=>x),'alpha '+device.kind+' '+effect);
        }
      }
      cpu.dispose();video.dispose();
      return {worst,stats};
    },T.serialize(base));
    console.log('PASS',browser,'six transitions, portrait fit, reuse, alpha, MSAA, seeking and cancellation',result);
  }finally{await b.close();}
}
(async()=>{timing();for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await check(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
