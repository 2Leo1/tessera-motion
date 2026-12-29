'use strict';
// Exercise real blur, click, storage and reload events. No direct writes
// to the draft or inspector, including in the discard/new-document case.
const path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(__dirname,'../build/Tessera.html'));
const scene={name:'Ink',width:320,height:180,duration:4,fps:30,layers:[
  {id:'seed',shape:'cube',name:'Seed',size:64,color:'#ffb36b',ry:20,rx:25}
]};
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:858},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(18000);
  p.setDefaultNavigationTimeout(35000);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const state=()=>p.evaluate(()=>Tessera.studio.film);
  const draft=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tessera.montage.v2')));
  const go=key=>p.click('#film-'+key);
  const ready=()=>p.waitForFunction(()=>window.Tessera?.studio);
  const reload=async()=>{await p.reload();await ready();};
  let step='create a first draft';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru'+(process.env.TESSERA_SOFTWARE?'software':''));
    await ready();
    await p.evaluate(s=>Tessera.studio.open(s),scene);
    await p.keyboard.press('b');
    await go('insert');await p.click('[data-insert=current]');
    await p.fill('#film-length','88');await p.click('#film-reverse');
    const changed=(await read()).clips[1];
    assert.equal(changed.frames,88);
    assert.equal(changed.reverse,true,'click after number change');
    await p.click('[data-kind=prism]');
    await p.fill('#film-join','20');await p.click('[data-kind=iris]');
    const clip=(await read()).clips[1];
    assert.equal(clip.overlap,20);
    assert.equal(clip.transition,'iris','click after overlap change');
    step='selection follows playback';
    await p.evaluate(()=>{Tessera.studio.seek(3.44);Tessera.studio.play();});
    await p.waitForFunction(()=>Tessera.studio.frame>122);
    await go('play');
    assert.equal((await state()).index,1,'pause selects clip under playhead');
    assert.equal((await state()).playing,false);
    await go('delete');
    assert.equal((await read()).clips[0].frames,120,'remove the visible clip');
    await go('history');
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('tessera.montage.v2'))?.clips?.[1]?.transition==='iris');
    const original=await draft();
    step='start fresh without editing';
    await reload();
    await p.keyboard.press('b');
    await go('fresh');
    await p.waitForTimeout(1100);
    assert.equal((await read()).clips.length,1);
    assert.deepEqual(await draft(),original);
    step='demo, new and undo';
    await reload();
    await p.click('[data-go=scenes]');await p.click('#gallery-film');
    const edits=require('node:fs').readFileSync(path.resolve(__dirname,'../examples/film/signal-garden.tessera'),'utf8');
    assert.equal((await state()).frames,JSON.parse(edits).clips.reduce((n,c)=>n+c.frames-(c.overlap||0),0));
    assert.equal((await read()).name,'Signal garden');
    await p.waitForTimeout(1100);
    assert.deepEqual(await draft(),original);
    await go('insert');await p.click('[data-insert=new]');
    assert.equal((await read()).clips.length,1);
    await go('history');
    assert.equal((await read()).name,'Signal garden');
    await p.waitForTimeout(1100);
    assert.deepEqual(await draft(),original);
    step='recover and edit';
    await reload();
    await p.keyboard.press('b');await go('restore');
    assert.equal((await state()).dirty,true);
    assert.deepEqual((await read()).clips,original.clips);
    await go('copy');
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('tessera.montage.v2'))?.clips.length===3);
    await go('exit');
    step='large preview warning and retry';
    const heavy={...scene,layers:Array.from({length:520},(_,i)=>({id:'i'+i,name:'Dot '+i,shape:'disc',size:4}))};
    await p.evaluate(s=>Tessera.studio.open(s),heavy);
    await p.waitForSelector('#preview-limit');
    assert.equal(await p.isVisible('#view'),false);
    await p.click('#try-full');
    await p.waitForSelector('#preview-limit',{state:'hidden'});
    assert.equal(await p.isVisible('#view'),true);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'adjacent actions, pause, draft survives fresh/demo, recovery and preview warning');
  }catch(e){
    console.error(browser,step,errors,await state().catch(()=>null),await p.locator('#film-note').textContent({timeout:300}).catch(()=>''));throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
