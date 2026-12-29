'use strict';
// A foreground occluder is deliberately *lower* in the stack. Confirm that
// the rendered and selected surfaces agree, irrespective of seek direction.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {PNG}=require('pngjs');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
const cli=path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=Tessera,width=192,height=108;
const halfA={id:'a',name:'Near',shape:'cube',size:50,z:38,shared_depth:true,color:'#ff0000'};
const halfB={id:'b',name:'Far',shape:'rect',size:71,z:0,shared_depth:true,color:'#0000ff'};
const frames=[];
function add(a,b,winning,sep=null,{projection='ortho',t=.5,transparent=false}={}){
  const layers=[{...halfA,...a},...(sep?[{id:'divider',...sep}]:[]),{...halfB,...b}];
  frames.push({doc:{name:'Depth',width,height,duration:1,projection,transparent,layers},winning,t});
}
add({}, {},'a');
add({shared_depth:false}, {},'b');
add({}, {shared_depth:false},'b');
add({z:-6}, {z:12},'a'); // Nearer cube face at +19, despite the farther origin.
add({}, {z:64},'b');
add({shape:'rect'}, {z:38},'b');
add({}, {screen:true},'b');
add({}, {},'b',{enabled:false});
add({}, {},'b',{shape:'camera',enabled:false,shared_depth:true});
add({}, {},'a',{enabled:false,shared_depth:true});
add({}, {},'a',{shared_depth:true,start:.75,end:1});
add({}, {},'b',{start:.75,end:1});
add({}, {matte:'divider'},'b',{shared_depth:true,shape:'rect',size:84,enabled:false});
add({shape:'sphere'}, {shape:'lathe'},'a',null,{projection:'perspective',transparent:true});
add({opacity:.75},{shape:'disc'},'a',null,{transparent:true});
add({size:0}, {shape:'cube'},'b');
add({shape:'rect',size:80,ry:27}, {shape:'cube',size:43},'a',null,{projection:'perspective'});
const animated={keys:[{field:'z',time:0,value:-60,ease:'linear'},{field:'z',time:1,value:35,ease:'linear'}]};
for(const t of [.65,.08,.82,.08,.75]){
  add(animated,{},t>.4?'a':'b',null,{projection:'perspective',t});
}
function checkColor(rgba,id,tag){
  const [r,g,b,a]=rgba;
  assert.ok(a>170&&g<6&&(id==='a'?r>220&&b<5:b>220&&r<5),tag+' · '+id+' got '+[r,g,b,a]);
}
function pixel(bytes){const i=4*((height>>1)*width+(width>>1));return Array.from(bytes.subarray(i,i+4));}
const refs=[];
function numerical(){
  assert.throws(()=>T.project({layers:[{shared_depth:'false'}]}));
  const engine={motion:new T.Motion(T.project({layers:[]})),assets:new T.Assets()};
  try{
    for(const [i,{doc,t,winning}]of frames.entries()){
      const f=path.join(dir,'depth-'+i+'.tessera');
      fs.writeFileSync(f,JSON.stringify(doc));
      const bytes=PNG.sync.read(execFileSync(cli,['frame',f,'-','--time',String(t)])).data;
      refs.push(bytes);
      checkColor(pixel(bytes),winning,'native '+i);
      engine.scene=T.project(doc);
      engine.motion.set(engine.scene);
      assert.equal(T.pick(engine,.5,.5,t)?.id,winning,'pick '+i);
    }
    const l=engine.scene.layers[0],m=engine.motion;
    assert.ok(m.byId.get(l.id).depthGroup);
    l.shared_depth=false;m.patch(l);
    assert.ok(!m.byId.get(l.id).depthGroup);
    assert.equal(T.pick(engine,0,0,.9)?.id,'b');
    l.shared_depth=true;m.patch(l);
    assert.equal(T.pick(engine,0,0,.9)?.id,'a');
    assert.equal(T.pick(engine,0,0,.9,{skip:['a']})?.id,'b');
  }finally{engine.motion.dispose();}
  console.log('PASS',frames.length,'native shared-depth frames and ray intersections');
}
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>{console.error(err.message);faults.push(err.message);});
  const q=s=>p.locator(s).first(),btn=k=>q('[data-org="'+k+'"]'),press=k=>p.keyboard.press(k);
  const scene=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()));
  const step=async()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const open=doc=>p.evaluate(doc=>Tessera.studio.open(doc),doc);
  let phase='open';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    for(const mode of ['software','GPU','MSAA']){
      phase=mode;
      const actual=await p.evaluate(async ({frames,mode,width,height})=>{
        const T=Tessera,c=document.createElement('canvas'),software=mode==='software';
        const engine=new T.Engine(c,{layers:[]},{software,preserve:true});
        engine.resize(width,height);
        const out=[];
        if(!software&&engine.kind!=='webgl2')throw Error('Missing WebGL2');
        for(const {doc,t}of frames){
          await engine.open(doc);
          let data='';
          const stats=engine.render(t,{aa:mode==='MSAA',receive(bytes){
            for(let i=0;i<bytes.length;i+=4096)data+=String.fromCharCode(...bytes.subarray(i,i+4096));
          }});
          if(stats.warnings.length)throw Error(stats.warnings);
          out.push(software?btoa(data):c.toDataURL('image/png').split(',')[1]);
        }
        engine.dispose();return out;
      },{frames,mode,width,height});
      for(const [i,v]of actual.entries()){
        const raw=Buffer.from(v,'base64');
        const px=mode==='software'?raw:PNG.sync.read(raw).data;
        checkColor(pixel(px),frames[i].winning,mode+' '+i);
        if(mode==='software')assert.ok(raw.equals(refs[i]),'WASM vs native '+i);
      }
    }
    phase='editing';
    const separate=structuredClone(frames[0].doc);
    for(const l of separate.layers)l.shared_depth=false;
    await open(separate);
    await press('l');
    await q('#org-all').check();
    await btn('depth').click();await step();
    assert.ok((await scene()).layers.every(l=>l.shared_depth));
    await btn('done').click();await step();
    const box=await q('#canvas').boundingBox();
    await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
    assert.equal(await p.evaluate(()=>Tessera.studio.current),'a');
    const toggle=q('[data-meta=shared_depth]');
    assert.equal(await toggle.isChecked(),true);
    await toggle.uncheck();await step();
    assert.equal((await scene()).layers[0].shared_depth,false);
    await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
    assert.equal(await p.evaluate(()=>Tessera.studio.current),'b');
    await p.evaluate(()=>Tessera.studio.undo());await step();
    assert.ok((await scene()).layers.every(l=>l.shared_depth));
    await p.evaluate(()=>Tessera.studio.undo());await step();
    assert.ok((await scene()).layers.every(l=>!l.shared_depth));
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,'shared depth in software, GL, multisampling, selection, multi-edit and undo');
  }catch(e){
    console.error(browser,phase);
    await p.screenshot({path:path.join(dir,browser+'-depth-failure.png')});
    throw e;
  }finally{await b.close();}
}
(async()=>{
  numerical();
  const browsers=process.argv.slice(2);
  for(const n of browsers.length?browsers:['chromium'])await check(n);
})().catch(err=>{console.error(err);process.exit(1);});
