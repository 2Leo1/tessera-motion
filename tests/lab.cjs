'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {PNG}=require('pngjs');
const build=resolve(__dirname,'../build');
const dir=join(build,'editing');
const source=resolve(process.env.TESSERA_STUDIO||join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
require(join(build,'tessera.js'));
const T=globalThis.Tessera;
const scenes=T.catalog.simulations.slice(1).map((simulation,i)=>{
  const count=[56,16,144,80,150,225][i];
  return {background:'#0c101b',width:320,height:240,duration:4,layers:[
    {id:'lab',simulation,count,radius:103,shape:'disc',size:i===1?22:5,seed:0xff00f00d,
      links:i===2?'grid':i===3?'chain':'none',stroke:1.75,ry:i>1?24:0,
      color:'#48a3ef',end_color:'#ffc061'},
    {id:'marker',shape:'ring',size:19,color:'#fffff0',parent:'lab',pin:count-1}
  ]};
});
for(const raw of scenes){
  const scene=T.project(raw),l=scene.layers[0],m=new T.Motion(scene);
  const a=m.sample(l.id,1.25).instances.slice();
  assert.ok(a.every(Number.isFinite));
  const b=m.sample('marker',1.25).instances.slice();
  for(const key of [3,7,11])assert.equal(a[a.length-16+key],b[key]);
  const run=m.byId.get(l.id).run;
  m.set(scene);
  assert.equal(m.byId.get(l.id).run,run);
  for(const t of [3.99,.00001,2.1,3.8,0,.7]){
    const s=m.sample(l.id,t);
    assert.ok(s.instances.every(Number.isFinite));
    assert.notDeepEqual(s.instances,a);
  }
  assert.deepEqual(m.sample(l.id,1.25).instances,a);
  l.lab_auto=false;l.lab_time=1.25/4;m.patch(l);
  assert.deepEqual(m.sample(l.id,.8).instances,a);
  l.lab_mix=0;m.patch(l);
  assert.equal(m.sample(l.id,2.7).instances[3],0);
  l.lab_mix=1;l.seed++;m.patch(l);
  assert.notEqual(m.byId.get(l.id).run,run);
  assert.notDeepEqual(m.sample(l.id,.8).instances,a);
  const twin=T.layer({...l,id:'twin'});scene.layers.push(twin);m.set(scene);
  assert.equal(m.runs.size,1);
  assert.equal(m.byId.get(l.id).run,m.byId.get(twin.id).run);
  twin.count=300;m.patch(twin);
  assert.equal(m.runs.size,2);
  assert.equal(m.byId.get(twin.id).run.len,241*256*3);
  assert.equal(m.sample('twin',3.3).count,300);
  const high=T.project({layers:Array.from({length:200},(_,i)=>({id:'layer'+i,simulation:l.simulation,count:256,seed:i}))});
  assert.throws(()=>m.set(high),/128 MiB/);
  assert.equal(m.sample('twin',3.3).count,300);
  m.dispose();assert.equal(m.runs.size,0);
}
console.log('PASS six solvers, seek, pin, manual time, mix, sharing, density, 32-bit seed and 128 MiB budget');
const cli=join(build,process.platform==='win32'?'tessera.exe':'tessera');
const frames=scenes.map((raw,i)=>{
  const scene=join(dir,'physics-'+i+'.tessera');
  fs.writeFileSync(scene,JSON.stringify(raw));
  const out=execFileSync(cli,['frame',scene,'-','--time','1.25']);
  fs.writeFileSync(join(dir,'physics-'+i+'.png'),out);
  return PNG.sync.read(out).data;
});
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1380,height:840}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  let step='start';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='random access in native, CPU, GPU';
    const data=await p.evaluate(async scenes=>{
      const output=[];
      for(const software of [true,false]){
        const c=document.createElement('canvas'),e=new Tessera.Engine(c,{layers:[]},{software});
        const pad=document.createElement('canvas');pad.width=320;pad.height=240;
        const ctx=pad.getContext('2d');
        if(!software && e.kind!=='webgl2')throw new Error('need GL');
        e.resize(320,240);
        for(const spec of scenes){
          await e.open(spec);
          e.render(2.5);
          e.render(1.25);
          if(!software && e.backend.gl.getError())throw new Error('GL error');
          ctx.drawImage(c,0,0);
          output.push(pad.toDataURL().split(',')[1]);
        }
        e.dispose();
      }
      return output;
    },scenes);
    const diff=data.map((url,i)=>{
      const pix=PNG.sync.read(Buffer.from(url,'base64')).data;
      const native=frames[i%scenes.length];
      let mae=0;
      for(let j=0;j<pix.length;j++)mae+=Math.abs(pix[j]-native[j]);
      return +(mae/pix.length).toFixed(6);
    });
    console.log(browser,'per channel MAE against native, software then WebGL',diff);
    for(const n of diff.slice(0,scenes.length))assert.ok(n<.01);
    for(const n of diff.slice(scenes.length))assert.ok(n<1);
    step='presets';
    await p.evaluate(()=>Tessera.studio.open({name:'At sea',width:960,height:540,layers:[]}));
    await go('layer');await go('newLab');
    assert.equal(await p.locator('[data-lab]').count(),6);
    await p.waitForFunction(()=>Array.from(document.querySelectorAll('.cards canvas.still')).every(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return a.some((x,i)=>i%4===0&&x>89);
    }));
    if(process.env.SHOTS)await p.screenshot({path:join(dir,browser+'-physics.png')});
    await p.locator('[data-lab="2"]').click();
    await p.evaluate(()=>Tessera.studio.pause());
    let l=(await read()).layers[0];
    assert.equal(l.simulation,'cloth');assert.equal(l.count,144);assert.equal(l.links,'grid');
    step='manual controls';
    await p.evaluate(()=>Tessera.studio.seek(1.5));
    await p.locator('[data-meta=lab_auto]').uncheck();
    l=(await read()).layers[0];
    assert.equal(l.lab_auto,false);assert.equal(l.lab_time,.25);
    await go('labReverse');await p.evaluate(()=>Tessera.studio.pause());
    l=(await read()).layers[0];
    assert.deepEqual(l.keys.map(k=>[k.time,k.value]),[[0,1],[6,0]]);
    await go('labLoop');await p.evaluate(()=>Tessera.studio.pause());
    l=(await read()).layers[0];
    assert.deepEqual(l.keys.map(k=>[k.time,k.value]),[[0,0],[3,1],[6,0]]);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].keys.length,2);
    step='ball sizing';
    await p.locator('[data-pick=simulation]').selectOption('billiards');
    await go('labFit');
    const before=(await read()).layers[0].size;
    const copies=p.locator('input.value[data-field=count]');
    await copies.fill('16');await copies.press('Enter');
    l=(await read()).layers[0];
    assert.ok(l.size>before);
    await go('labSeed');
    assert.equal((await read()).layers[0].seed,2);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'presets, controls, reverse, loop, contacts and undo');
  }catch(err){
    await p.screenshot({path:join(dir,browser+'-physics-fail.png')}).catch(()=>{});
    console.error(browser,step,errors);throw err;
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
