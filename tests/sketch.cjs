// Real stylus, mouse and touch editing plus the shared numerical API.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const src=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
const cli=process.env.TESSERA_CLI||path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera;
function api(){
  const ink={shape:'sketch',id:'s',nib:.102,pointed:.8};
  const a={strokes:[[-.85,0,1,.85,0,.4],[0,-.8,1]]};
  const b={strokes:[[0,-.5,.4],[.85,.5,.4,-.85,.5,1]]};
  for(const cels of [[],[{}],[{strokes:[]}],[{strokes:[[0,1]]}],[{strokes:[[0,0,-.1]]}],
      [{strokes:[[0,0,1.1]]}],[{strokes:[[1.01,0,1]]}],[{strokes:Array(129).fill([0,0,1])}],
      Array(33).fill(b),Array(9).fill({strokes:[Array(4096*3).fill(.5)]})]){
    assert.throws(()=>T.layer({...ink,cels}));
  }
  const doc=T.project({layers:[{...ink,cels:[a,b],loop_cels:true}]});
  const m=new T.Motion(doc),l=doc.layers[0];
  const values=pose=>{
    l.pose=pose;m.patch(l);
    return T.geometry(m,null,m.sample(l.id,0),'auto').slice();
  };
  assert.deepEqual(values(1),values(3));
  assert.deepEqual(values(2.5),values(4.5));
  assert.notDeepEqual(values(2),values(2.5));
  l.hold_cels=true;assert.deepEqual(values(1.9),values(1));
  assert.deepEqual(values(1.999999),values(2));
  l.hold_cels=false;
  const half=T.tween(m,a,b,.5);
  assert.equal(half.strokes.length,2);
  assert(Math.abs(half.strokes[0][1]-.25)<.001);
  assert(Math.abs(half.strokes[0][0]+.85)<.001,'endpoint orientation should follow a');
  assert.equal(T.nearestStroke(m,half.strokes,0,.25,.02),0);
  assert.equal(T.nearestStroke(m,half.strokes,0,-.65,.02),1);
  assert.equal(T.nearestStroke(m,half.strokes,0,.99,.02),-1);
  const x=T.fitStroke(m,a.strokes[0],{step:.02});
  assert(x.length>240&&x.length<280);
  assert.deepEqual(T.pullStrokes(m,[x],0,0,0,0),[x]);
  const drag=T.pullStrokes(m,[x],0,0,.1,.6);
  assert.deepEqual(drag[0].slice(0,3),x.slice(0,3));
  assert(Math.max(...drag[0].filter((_,i)=>i%3===1))>.59);
  assert.throws(()=>T.fitStroke(m,[-1,0,1.1]));
  assert.throws(()=>T.tween(m,a,b,1.1));
  const before=values(1);
  l.cels=[b,a];assert.notDeepEqual(values(1),before);
  const size=m.bytes;
  for(let i=0;i<80;i++)values(1+i/80);
  assert.equal(m.bytes,size,'mesh arena grew during playback');
  assert.deepEqual(half,T.tween(m,a,b,.5),'tween result must own its points');
  m.dispose();
  console.log('PASS ink validation, arc length, pressure, pull, alignment, direct seek and stable arena');
}

async function test(name){
  const b=await pw[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  let phase='';
  try {
    const p=await b.newPage({offline:true,viewport:{width:1366,height:768},reducedMotion:'reduce'});
    p.setDefaultTimeout(7500);
    const errors=[];
    p.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
    const step=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const q=s=>p.locator(s).first();
    const pad=s=>q('#ipad-'+s);
    const click=async name=>{phase=name;await pad(name).click();await step();};
    const save=()=>p.evaluate(()=>Tessera.studio.save());
    const get=async()=>T.project(await save()).layers.at(-1);
    const strip=()=>p.locator('[data-cel]').count();
    const snap=tag=>process.env.SHOTS?p.screenshot({path:path.join(dir,name+'-ink-'+tag+'.png')}):Promise.resolve();
    const width=async()=>await q('#dialog').evaluate(n=>[n.scrollWidth-n.clientWidth,n.scrollHeight-n.clientHeight]);
    const drag=async(a,b)=>{
      const box=await pad('draw').boundingBox();
      const move=([u,v],steps=1)=>p.mouse.move(box.x+box.width*u,box.y+box.height*v,{steps});
      await move(a);await p.mouse.down();await move(b,17);await p.mouse.up();await step();
    };
    phase='open';
    await p.goto(pathToFileURL(src).href+'#stillru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await q('#begin').click();
    await p.waitForFunction(()=>!JSON.parse(Tessera.studio.save()).layers.length);
    await p.keyboard.press('k');await q('.ipad-dialog').waitFor();
    assert.deepEqual(await width(),[0,0]);
    assert(await pad('apply').isDisabled());
    await drag([.12,.43],[.88,.43]);
    assert(!(await pad('apply').isDisabled()));
    await click('copy');
    assert.equal(await strip(),2);
    assert.equal(await q('[data-cel="1"]').getAttribute('aria-label'),'Рисунок 2');
    assert.equal(await pad('mode').inputValue(),'swing');
    await drag([.5,.43],[.5,.19]);
    await click('mid');assert.equal(await strip(),3);
    await click('undo');assert.equal(await strip(),2);
    await click('redo');assert.equal(await strip(),3);
    await click('erase');await drag([.17,.43],[.3,.43]);
    assert(await pad('play').isDisabled());
    await click('undo');
    await click('ghost');assert.equal(await pad('ghost').getAttribute('aria-pressed'),'false');
    await click('play');assert.equal(await pad('play').getAttribute('aria-label'),'Пауза');
    await click('play');
    await click('return');await snap('manual');
    await click('apply');await q('#dialog').waitFor({state:'hidden'});
    const edited=await get();
    assert.equal(edited.shape,'sketch');assert.equal(edited.cels.length,3);
    assert(edited.keys.some(k=>k.field==='pose'&&k.value===3));
    const peak=i=>Math.min(...edited.cels[i].strokes[0].filter((_,i)=>i%3===1));
    assert(peak(0)>peak(1)&&peak(1)>peak(2));
    const original=await save();
    const file=path.join(dir,name+'-manual.tessera');
    fs.writeFileSync(file,original);
    execFileSync(cli,['validate',file]);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal(await get(),undefined);
    await p.evaluate(()=>Tessera.studio.redo());await step();
    assert.deepEqual((await get()).cels,edited.cels);
    await p.evaluate(source=>Tessera.studio.open(source),original);
    await q('#inspector [data-go=editInk]').click();
    assert.equal(await pad('mode').inputValue(),'keep');
    await click('apply');assert.deepEqual((await get()).keys,edited.keys);
    // Adding the last pose after reload must include it in subsequent motion.
    phase='reopen generated timing';
    await p.evaluate(()=>Tessera.studio.seek(1.5));
    await q('#inspector [data-go=editInk]').click();
    await q('[data-cel="2"]').click();
    await click('copy');
    assert.equal(await pad('mode').inputValue(),'swing');
    assert.equal(await pad('loops').inputValue(),'2');
    await click('apply');
    const fourth=await get();
    assert.equal(fourth.cels.length,4);
    assert.deepEqual(fourth.keys.filter(k=>k.field==='pose').map(k=>k.value),[1,4,1,4,1]);
    // Unlike a generated track, a moved key has to remain at its exact time.
    phase='custom timing';
    const custom=T.project(original);
    const ks=custom.layers[0].keys;
    ks[1].time=1.09;ks[2].ease='expo';
    await p.evaluate(source=>Tessera.studio.open(source),T.serialize(custom));
    await q('#inspector [data-go=editInk]').click();
    await click('copy');
    assert.equal(await pad('mode').inputValue(),'fit');
    await click('apply');
    const adjusted=await get();
    assert.deepEqual(adjusted.keys.map(k=>[k.time,k.ease]),ks.map(k=>[k.time,k.ease]));
    assert.equal(adjusted.keys[1].value,4);
    await p.evaluate(source=>Tessera.studio.open(source),original);
    // Pause on an exact subframe and bake that pose rather than a fixed 50% blend.
    phase='insert exact exposure';
    await q('#inspector [data-go=editInk]').click();
    await pad('seek').evaluate(a=>{a.value='.18';a.dispatchEvent(new Event('input',{bubbles:true}));});
    await step();
    await click('mid');await click('apply');
    const result=await get();
    assert.equal(result.cels.length,4);
    const sample=new T.Motion(T.project(original));
    const at=sample.at(sample.scene.layers[0].id,6*.18,true)[T.P.pose];
    assert(at>2&&at<3);
    const expected=T.tween(sample,edited.cels[1],edited.cels[2],at-2);
    sample.dispose();
    assert.deepEqual(result.cels[2].strokes.map(x=>x.map(n=>Math.round(n*1e5)+0)),
      expected.strokes.map(x=>x.map(n=>Math.round(+n.toFixed(6)*1e5)+0)));
    await p.evaluate(source=>Tessera.studio.open(source),original);
    phase='studies';
    await p.keyboard.press('k');
    for(const choice of ['tide','lace','wings']){
      await q('[data-study="'+choice+'"]').click();await step();
      assert.equal(await strip(),choice==='tide'?4:choice==='wings'?3:1);
      await snap(choice);
    }
    await p.setViewportSize({width:375,height:667});await step();
    assert.equal((await width())[0],0);
    await snap('mobile');
    await pad('mode').selectOption('hold');await step();
    await click('apply');const held=await get();
    assert(held.hold_cels&&held.loop_cels&&held.keys.every(k=>k.ease==='hold'));
    await p.evaluate(()=>Tessera.studio.undo());await step();
    assert.deepEqual(await get(),edited);
    await p.setViewportSize({width:1280,height:720});
    await p.keyboard.press('k');await step();
    await pad('draw').evaluate(canvas=>{
      const r=canvas.getBoundingClientRect();
      // Untrusted events cannot be captured, so drive the synthetic pen
      // sequence through a no-op capture shim and restore it afterwards.
      Object.defineProperty(canvas,'setPointerCapture',{value:()=>{},configurable:true});
      const packet=(type,u,pressure)=>canvas.dispatchEvent(new PointerEvent(type,{
        clientX:r.x+r.width*u,clientY:r.y+r.height*.33,bubbles:true,pointerType:'pen',pointerId:17,
        isPrimary:true,buttons:type==='pointerup'?0:1,button:0,pressure}));
      packet('pointerdown',.17,.25);packet('pointermove',.61,1);packet('pointerup',.9,.45);
      delete canvas.setPointerCapture;
    });await step();
    await click('apply');
    const ink=await get();
    const press=ink.cels[0].strokes[0].filter((_,i)=>i%3===2);
    assert(Math.max(...press)>.82&&Math.min(...press)<.3);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'draw, pull, insert, erase, previews, history, reload, studies, narrow window and stylus pressure');
  }catch(err){
    console.error(name,phase,err.message);throw err;
  }finally{await b.close();}
}
api();
(async()=>{for(const t of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(t);})()
  .catch(err=>{console.error(err.stack);process.exitCode=1;});
