'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
const cli=process.env.TESSERA_CLI||path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera,{file,clip,field}=require('./pin-scenes.js');
assert.deepEqual(T.project(T.serialize(T.project(clip()))),T.project(clip()));
for(const invalid of [{warp:[.5]},{warp:Array(65).fill(field.slice(0,7)).flat()},{warp_mode:'bad'},
  {warp_free:'0'},{warp:[.5,.5,0,0,.001,0,0]},{warp:[.5,2,0,0,.5,0,0]},{warp:[0,0,0,0,1,11,0]}]){
  const doc=clip(invalid);
  assert.throws(()=>T.project(doc),T.SceneError);
  const invalidFile=path.join(dir,'invalid-pins.tessera');
  fs.writeFileSync(invalidFile,JSON.stringify(doc));
  const result=spawnSync(cli,['validate',invalidFile],{encoding:'utf8'});
  if(result.error)throw result.error;
  assert.ok(result.status>0,'accepted invalid pins');
}
const near=(x,v)=>assert.ok(Math.abs(x-v)<.008,x+' vs '+v);
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1366,height:858},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(11000);
  p.on('pageerror',err=>faults.push(err.message));
  const q=s=>p.locator(s);
  const open=()=>q('[data-go=warpEditor]').click();
  const press=s=>p.keyboard.press(s);
  const pressId=id=>q('#pins-'+id).click();
  const read=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()));
  const dropFile=async()=>{
    await q('[data-go=layer]:visible').first().click();
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),q('#popover [data-go=newPins]').click()]);
    await chooser.setFiles({name:'Lake.png',mimeType:'image/png',buffer:file});
    await q('#pins-paper').waitFor();
  };
  const drag=async(x,y,u,v,key='')=>{
    const r=await q('#pins-paper').boundingBox();
    if(key)await p.keyboard.down(key);
    await p.mouse.move(r.x+x*r.width,r.y+y*r.height);
    await p.mouse.down();await p.mouse.move(r.x+u*r.width,r.y+v*r.height,{steps:5});await p.mouse.up();
    if(key)await p.keyboard.up(key);
  };
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-'+label+'.png')});};
  let step='init';
  try{
    await p.goto(pathToFileURL(source).href+'#stillru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(()=>Tessera.studio.open({name:'Empty',width:960,height:540,layers:[]}));
    const empty=await read();
    step='cancel an upload as a single transaction';
    await dropFile();await pressId('cancel');assert.deepEqual(await read(),empty);
    step='draw and pin';
    await dropFile();
    await drag(.25,.33,.32,.4);
    await drag(.72,.58,.72,.58);
    assert.equal(await q('#pins-index option').count(),2);
    await pressId('undo');assert.equal(await q('#pins-index option').count(),1);
    await pressId('redo');
    await q('#pins-index').selectOption('0');
    await drag(.25,.33,.33,.31,'Shift');
    await q('#pins-mode').selectOption('orbit');
    await q('#pins-free').check();
    await q('#pins-depth').focus();await press('ArrowRight');
    await pressId('watch');await p.waitForSelector('#pins-fit #pins-film');
    await press('Escape');await p.waitForSelector('#pins-mini #pins-film');
    assert.deepEqual(await read(),empty);
    await shot('pins-arrow');
    await pressId('apply');
    const changed=await read(),l=changed.layers.at(-1),v=l.warp;
    assert.equal(l.warp_mode,'orbit');assert.ok(l.warp_free);
    assert.equal(v.length,14);
    near(v[0],.25);near(v[1],.33);near(v[2],.08);near(v[3],-.02);
    near(v[6],.01);near(v[7],.72);near(v[8],.58);
    assert.ok(!v[9]&&!v[10]&&!v[13]);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await read(),empty);
    await p.evaluate(()=>Tessera.studio.redo());
    assert.deepEqual(await read(),changed);
    step='presets, keyboard, scrubbing and cancel';
    await open();
    await q('#pins-preset').selectOption('wave');
    assert.equal(await q('#pins-mode').inputValue(),'ripple');
    await press('Control+z');
    assert.equal(await q('#pins-mode').inputValue(),'orbit');
    await q('#pins-preset').selectOption('banner');
    assert.equal(await q('#pins-index option').count(),8);
    await pressId('clear');await pressId('add');await press('Shift+ArrowUp');
    await press('ArrowRight');
    await q('#pins-time').focus();await press('End');
    await p.waitForFunction(()=>document.getElementById('pins-percent').textContent==='100%');
    await pressId('cancel');assert.deepEqual(await read(),changed);
    step='small screen';
    await open();
    await p.setViewportSize({width:320,height:680});await p.waitForTimeout(200);
    await shot('pins-mobile');
    assert.ok(await p.evaluate(()=>document.querySelector('#dialog').scrollWidth<=document.querySelector('#dialog').clientWidth+1));
    await pressId('hold');
    await drag(.25,.33,.25,.33);
    await pressId('apply');
    const s=await read();
    assert.deepEqual(s.layers[0].warp.slice(2,4),[0,0]);
    assert.equal(s.layers[0].warp[6],0);
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,'local image, motion pins, free edges, arrow editing, keyboard, preset, preview, discard and undo');
  }catch(e){
    await shot('pins-failure');
    console.error(browser,step,faults,await p.locator('#dialog').innerText({timeout:800}).catch(()=>null));
    throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
