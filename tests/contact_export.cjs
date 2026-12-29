'use strict';
// Export real native frames, then compare them to the independent Studio
// device and alpha PNG export in each browser. Compare associated color
// because straight color is not uniquely defined at zero coverage.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {PNG}=require('pngjs');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
const cli=process.env.TESSERA_CLI||path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera,w=192,h=108;
const clip=(mode,patch={},tip={})=>({duration:3,fps:24,width:w,height:h,transparent:true,
  background:'#005599',performance:[0,0,0,0,1.5,.9,-.6,1,3,0,0,0],
  layers:[
    {id:'carrier',enabled:false,layout:'ring',count:3,radius:12,
      bindings:[{field:'x',source:'pointerX',amount:44},{field:'rz',source:'sine',amount:95,rate:2}]},
    {id:'tip',enabled:false,shape:'disc',size:4,count:15,layout:'ring',x:-14,radius:20,parent:'carrier',pin:2,
      bindings:[{field:'y',source:'pointerY',amount:12}],...tip},
    {id:'art',shape:'disc',count:225,layout:'grid',radius:87,flatness:.54,
      size:4.2,opacity:.69,color:'#e84836',end_color:'#89d8ee',contact:'tip',
      contact_mode:mode,contact_radius:55,contact_time:.79,wrap_trails:true,contact_pin:5,...patch}
  ]
});
const scenes=T.catalog.contacts.map(k=>[clip(k),1.375]);
scenes.push([clip('reveal',{contact_depth:true,z:22,contact_delay:.33}),.35],
  [clip('part',{contact_depth:true,echoes:3,shutter:.4,links:'chain',stroke:1.75}),.1],
  [clip('lift',{size:6,parent:'carrier',pin:2,contact_delay:.12},{start:.37,end:1.1}),1.16],
  [clip('drag',{links:'grid',stroke:1,contact_pin:120,contact_delay:.47},{count:144,simulation:'cloth',radius:38}),1.79]);
const plate=(color,opacity)=>({width:w,height:h,transparent:true,duration:1,fps:24,
  layers:[{shape:'disc',size:84,color,opacity}]});
for(const transition of T.transitions){
  const film=T.cutList([plate('#ff2000',.87),plate('#0077ff',.23)],{fps:24,overlap:12,transition});
  scenes.push([JSON.parse(T.serialize(film)),18/24]);
}
const traceStart=scenes.length;
const tiles={id:'slats',shape:'hexagon',color:'#bd4417',end_color:'#ecb9f1',size:10,
  layout:'grid',count:81,radius:70,flatness:.55,rx:11,opacity:.91,links:'chain',stroke:.82,
  trace_length:.93,trace_span:1.75,trace_start:.12,trace_lift:24,trace_loop:true,echoes:1,falloff:.55};
const field={width:w,height:h,duration:3,fps:24,transparent:true,layers:[tiles]};
const tracing=new T.Motion(T.project(field));
tiles.trace=T.tracePath(tracing,tiles.id,.5,[-68,-24,0,-13,36,.37,45,-21,.79,72,23,1]).trace;
tracing.dispose();
for(const trace_mode of T.catalog.traces)scenes.push([{...field,layers:[{...tiles,trace_mode}]},1.059]);
const pictureStart=scenes.length;
scenes.push(...require('./pin-scenes.js').frames(T));
const volumeStart=scenes.length;
const model={id:'volume',shape:'tube',rx:-23,ry:29,color:'#729aec',material:'satin',facets:17,size:81};
const volume=(changes,time=1,assets=[])=>[{width:w,height:h,duration:4,transparent:true,assets,layers:[{...model,...changes}]},time];
const custom=[-.95,-.51,0,-.55,.18,.1,-.28,.6,.7,.21,.6,.8,.69,.1,.76,.61,-.77,0];
scenes.push(volume({}),volume({shape:'lathe',facets:32}),volume({profile:custom,pipe:.3,ripple:.18}),
  volume({profile_closed:true,ripple:.12,pipe:.34,keys:[{field:'growth',time:0,value:0},{field:'growth',time:2,value:1}]},1.6),
  volume({growth:0,links:'chain',layout:'ring',count:6,radius:36,stroke:1.75}),
  volume({shape:'lathe',material:'ink',growth:.62,profile:[0,-1,0,.8,-.4,0,.64,-.1,0,.9,.61,0,.64,1,0]}),
  volume({shape:'lathe',facets:20,material:'satin',ripple:.1,opacity:.8,echoes:2,shutter:.3},1.2),
  volume({shape:'lathe',material:'flat',decal:'img',color:'#ffffff'},.7,require('./pin-scenes.js').clip().assets));
const masked=volume({enabled:false,pipe:.42});
masked[0].layers.push({id:'cut',shape:'rect',size:210,color:'#da6f42',matte:'volume'});
scenes.push(masked);
const contours=[
  [-1,-.8,0,.92,-.9,0,.65,.1,0,.76,.9,0,-.8,.7,0],
  [-.52,.23,0,.3,.44,0,.25,-.53,0,-.14,-.2,0]
];
scenes.push(volume({shape:'solid',contours,extrusion:.37,motion:'turntable',opacity:.88},1.53),
  volume({shape:'solid',contours,extrusion:1.26,motion:'breathe',ry:19,rx:-6},1.79),
  volume({shape:'tube',motion:'drawOn',pipe:.23},.91),
  volume({shape:'lathe',motion:'drawOn',speed:-2.0},.17));
const drawings=[
  {strokes:[[-.65,-.61,.3,.2,-.55,.7,.92,.44,.95],[-.9,.45,.75,.2,.7,.28],[.77,-.67,1]]},
  {strokes:[[.42,-.39,.9,-.66,-.2,.8,-.81,.96,.6],[.74,.61,.8,.42,.71,.67]]},
  {strokes:[[-.8,-.8,.7,0,-.8,1,.75,-.12,.92,.71,.7,1,-.8,-.8,.7]]}
];
const sketch={shape:'sketch',cels:drawings,nib:.16,pointed:.46,material:'flat',rx:0,ry:0};
const drawn=volume({...sketch,enabled:false,pose:1.75});
drawn[0].layers.push({id:'cut',shape:'rect',size:196,color:'#56c3ad',matte:'volume'});
const inkStart=scenes.length;
scenes.push(volume(sketch),volume({...sketch,pose:1.35}),volume({...sketch,pose:1.35,hold_cels:true}),
  volume({...sketch,pose:3.37,loop_cels:true,match_strokes:false,rz:14,opacity:.67}),
  volume({...sketch,pose:2.33,ry:19,rx:-28,material:'satin',opacity:.8,echoes:3,shutter:.65},.52),
  volume({...sketch,pose:3,motion:'drawOn',pointed:.9},.73),volume({...sketch,growth:0}),
  volume({...sketch,material:'chrome',keys:[{time:0,value:1,field:'pose'},{time:4,value:3,field:'pose'}]},2.67),
  drawn);
const decode=buf=>PNG.sync.read(buf).data;
function err(a,b){
  assert.equal(a.length,b.length);
  let largest=0,sum=0;
  for(let i=0;i<a.length;i+=4){
    const l=a[i+3],r=b[i+3];
    for(let k=0;k<4;k++){
      const delta=k===3?Math.abs(l-r):Math.abs(a[i+k]*l-b[i+k]*r)/255;
      sum+=delta;largest=Math.max(largest,delta);
    }
  }
  return {mean:sum/a.length,largest};
}
const refs=scenes.map(([scene,time],i)=>{
  const src=path.join(dir,'contact-'+i+'.tessera');
  fs.writeFileSync(src,JSON.stringify(scene));
  return decode(execFileSync(cli,['frame',src,'-','--time',String(time)]));
});
for(let i=volumeStart;i<refs.length;i++){
  const drawn=refs[i].some((v,j)=>j%4===3&&v>0);
  assert.equal(drawn,i!==inkStart+6,'unexpected alpha coverage in geometry frame '+i);
}
assert.deepEqual(refs[inkStart],refs[inkStart+2],'held cel must remain stationary');
assert(err(refs[inkStart],refs[inkStart+1]).mean>1,'pose must change visible ink');
assert(refs.at(-1).some((v,i)=>i%4===3&&v),'ink remains a live matte');
assert.ok(refs[0].some((v,i)=>i%4===3&&v>0&&v<255),'test needs partial alpha');
assert.ok(refs.slice(1,6).every(b=>err(refs[0],b).mean>.1),'each response must affect the native scene');
assert.ok(refs.slice(traceStart+1,pictureStart).every(b=>err(refs[traceStart],b).mean>.1),
  'the six time brush modes must affect native pixels');
assert.ok(refs.slice(pictureStart+1,pictureStart+5).every(b=>err(refs[pictureStart],b).mean>.1),
  'the five pin modes must be distinct');
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:858},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(22000);
  p.on('pageerror',err=>faults.push(err.message));
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestsoftware');
    await p.waitForFunction(()=>window.Tessera?.studio);
    assert.equal(await p.evaluate(()=>Tessera.studio.renderer),'software');
    const renderings=await p.evaluate(async ({scenes,w,h})=>{
      const all=[];
      for(const software of [true,false]){
        let engine;
        const out=[];
        const c=document.createElement('canvas'),outCanvas=document.createElement('canvas');
        for(const [doc,t] of scenes){
          if(!engine||engine.scene.version!==(doc.version||1)){
            engine?.dispose();
            engine=Tessera.viewer(doc.version===2?outCanvas:c,doc,{software,preserve:true});
            engine.resize(w,h);
          }else if(doc.version===2)engine.set(doc);
          else await engine.open(doc);
          await engine.ready;
          if(!software&&engine.kind!=='webgl2')throw Error('GL unavailable');
          const stats=await engine.render(t,{aa:false});
          if(stats.warnings.length)throw Error(stats.warnings);
          let raw='';
          if(software&&doc.version!==2){
            engine.render(t,{aa:false,receive:bytes=>{
              let str='';
              for(let i=0;i<bytes.length;i+=4096)str+=String.fromCharCode(...bytes.subarray(i,i+4096));
              raw=btoa(str);
            }});
          }
          out.push({raw,png:engine.canvas.toDataURL('image/png').split(',')[1]});
        }
        engine.dispose();
        all.push(out);
      }
      return all;
    },{scenes,w,h});
    for(const [api,frames]of renderings.entries()){
      const errors=frames.map(({png,raw},i)=>{
        if(raw){
          const bytes=Buffer.from(raw,'base64');
          assert.ok(bytes.equals(refs[i]),'raw WASM vs native '+i+' '+JSON.stringify(err(refs[i],bytes)));
        }
        return err(refs[i],decode(Buffer.from(png,'base64')));
      });
      const v=Math.max(...errors.map(e=>e.mean));
      console.log(browser,api?'GPU':'software',frames.length,'alpha frames, peak mean error',v.toFixed(5));
      if(process.env.DEBUG_CONTACT)console.log(errors);
      // A Canvas2D backing store may round each channel when associating
      // and unassociating color. Bound every pixel on the software path.
      // A 55 px sheet ends on two pixel-center rows. GL and the native
      // top-left convention may include opposite edges (2 × 83 pixels).
      // The 14 small cards shrink a fine 96 px pattern by ~3×. GL uses
      // mipmaps there, unlike native bilinear filtering. All software bytes
      // above still have to match before either display tolerance applies.
      errors.forEach(({mean,largest},i)=>{
        const id=i-pictureStart;
        const tolerance=id===8?1.5+255*2*83/(w*h):id===9?4:1.5;
        assert.ok(api?mean<tolerance:largest<=1.5,JSON.stringify({browser,api,i,mean,largest}));
      });
    }
    await p.evaluate(async ([s,t])=>{await Tessera.studio.open(s);Tessera.studio.seek(t);},scenes[0]);
    await p.click('[data-go=export]');await p.selectOption('#format','png');
    const [download]=await Promise.all([p.waitForEvent('download'),p.click('#form button[type=submit]')]);
    assert.ok(err(refs[0],decode(fs.readFileSync(await download.path()))).largest<=1.5);
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,'software PNG workflow, six transparent transitions, time brush, motion pins, 3D drawings and ink');
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await check(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
