'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=Tessera,amount=4,base={
  name:'Hammers',width:640,height:360,duration:4,layers:[
    {id:'under',name:'Bridge',shape:'rect',x:-140,y:110,size:20},
    {id:'untouched',name:'Seat',locked:true,y:-90,size:30},
    {id:'field',name:'Chain',layout:'line',count:amount,radius:180,size:48,shape:'hexagon',color:'#3388cc',end_color:'#ddddff'}]};
function runtime(){
  const m=new T.Motion(T.project(base));
  try{
    const path=[-180,0,0,180,0,1];
    const stamp=(p=path,options={})=>T.tracePath(m,'field',1,p,options);
    const paint=stamp();
    assert.deepEqual(paint,{count:4,touched:4,trace:[0,1,0,.333333,1,0,.666667,1,0,1,1,0]});
    const reverse=stamp(path,{reverse:true});
    assert.equal(reverse.trace[0],1);assert.equal(reverse.trace[1],-1);assert.equal(reverse.trace[9],0);
    const partial=stamp([-180,0,.2],{radius:20});
    assert.deepEqual(partial.trace,[.2,0,-1,-1,0,0,-1,0,0,-1,0,0]);
    assert.throws(()=>stamp([0,0,0,1,1,-1]));assert.throws(()=>stamp([0,Infinity,0]));
    assert.throws(()=>stamp([0,0,.3,1,1,.2]));assert.throws(()=>stamp([]));
    assert.throws(()=>stamp(path,{radius:-1}));
    assert.throws(()=>T.layer({trace:[0,0]}));assert.throws(()=>T.layer({trace:[-.001,0,0]}));
    assert.throws(()=>T.layer({trace:[0,1.001,0]}));assert.throws(()=>T.layer({trace:[1,0,NaN]}));
    const q=m.scene.layers.at(-1),positions=t=>Array.from(m.sample(q.id,t).instances);
    const untouched=positions(.14);
    Object.assign(q,{trace:paint.trace,trace_start:0,trace_span:1,trace_length:.7,trace_lift:110});
    m.patch(q);
    assert.deepEqual(stamp([-180,0,.2],{radius:20,append:true}).trace.slice(3),paint.trace.slice(3));
    const changed=positions(.14);assert.notDeepEqual(changed,untouched);
    assert.deepEqual(changed.slice(16),untouched.slice(16),'late tiles wait');
    assert.deepEqual(stamp(),paint,'repaint against unmarked positions');
    assert.deepEqual(positions(3),untouched);
    assert.deepEqual(positions(.14),changed);
    for(const mode of T.catalog.traces){
      q.trace_mode=mode;q.trace_loop=true;q.trace_start=3.82;m.patch(q);
      const frozen=positions(0);
      assert.ok(frozen.every(Number.isFinite));
      if(!['arrive','leave'].includes(mode))assert.notDeepEqual(frozen,untouched);
      assert.deepEqual(stamp(),paint);
      assert.deepEqual(positions(0),frozen);
    }
    const huge=T.project({layers:[{id:'p',count:65536,layout:'ring',radius:87}]});
    m.set(huge);
    const map=T.tracePath(m,'p',0,path);
    assert.equal(map.trace.length,3*65536);
    assert.equal(map.touched,65536);
    huge.layers[0].trace=map.trace;m.set(huge);
    const ptr=m.e.memory.buffer;
    for(let i=0;i<12;i++)assert.equal(m.sample('p',i/12).count,65536);
    assert.strictEqual(m.e.memory.buffer,ptr);
  }finally{m.dispose();}
  console.log('PASS time brush SDK, limits, reversible sampling, clip seams, 65,536 copies');
}
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>{console.error(err.message);faults.push(err.message);});
  const q=s=>p.locator(s).first(),btn=k=>q('#brush-'+k),key=s=>p.keyboard.press(s);
  const scene=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()));
  const mode=s=>q('[data-brush-effect="'+s+'"]');
  const step=async()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const open=doc=>p.evaluate(doc=>Tessera.studio.open(doc),doc);
  const start=async()=>{
    await key('w');
    await q('#brush-apply:enabled').waitFor();
    await step();
  };
  const drag=async(a,b)=>{
    const r=await btn('guide').boundingBox();
    const pt=v=>[r.x+v[0]*r.width,r.y+v[1]*r.height];
    await p.mouse.move(...pt(a));await p.mouse.down();
    await p.mouse.move(...pt(b),{steps:10});await p.mouse.up();
    await step();
  };
  const change=async(k,v)=>{
    await btn(k).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},v);await step();
  };
  const shot=async n=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-time-'+n+'.png')});};
  let phase='open';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open(base);
    const before=await scene();
    await start();
    assert.equal(await btn('target').inputValue(),'current');
    for(const k of T.catalog.traces){
      await mode(k).click();await step();
      assert.equal(await btn('wrap').isHidden(),k==='arrive'||k==='leave');
    }
    await btn('play').click();await p.waitForTimeout(140);await btn('play').click();
    assert.deepEqual(await scene(),before);
    await key('Escape');assert.deepEqual(await scene(),before);
    phase='paint';
    await start();await btn('line').click();
    await mode('arrive').click();
    await change('radius',18);
    await drag([.05,.08],[.97,.08]);
    assert.ok(await btn('apply').isDisabled());
    await drag([.12,.5],[.5,.5]);
    assert.ok(await btn('apply').isEnabled(),await btn('details').textContent());
    await drag([.91,.5],[.61,.5]);
    assert.ok(await btn('undo').isEnabled());
    await key('Control+z');
    await change('span',1.64);
    await change('length',.56);
    await btn('apply').click();
    const painted=await scene(),layer=painted.layers.at(-1);
    assert.equal(layer.trace_mode,'arrive');
    assert.equal(layer.trace_span,1.64);assert.equal(layer.trace_length,.56);
    assert.equal(layer.trace.filter((u,i)=>i%3===0&&u>=0).length,2);
    assert.ok(layer.trace[0]<layer.trace[3]);
    assert.equal(layer.trace[6],-1);
    assert.ok(await q('#inspector [data-group=timeBrush]').isVisible());
    phase='edit timing without replacing marks';
    await q('#inspector [data-go=paintTime]').click();await q('#brush-apply:enabled').waitFor();
    await mode('spring').click();await btn('wrap').check();await btn('apply').click();
    const next=(await scene()).layers.at(-1);
    assert.deepEqual(next.trace,layer.trace);assert.ok(next.trace_loop);
    await q('#inspector [data-go=eraseTime]').click();
    assert.equal((await scene()).layers.at(-1).trace.length,0);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual((await scene()).layers.at(-1),next);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await scene(),painted);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await scene(),before);
    phase='group';
    await key('l');await q('#org-all').click();
    await q('[data-org=paint]').click();await q('#brush-apply:enabled').waitFor();
    assert.equal(await btn('target').inputValue(),'marked');
    await btn('line').click();await btn('back').click();await btn('apply').click();
    const [under,locked,tile]=(await scene()).layers;
    assert.equal(under.trace.length,3);assert.equal(locked.trace.length,0);assert.equal(tile.trace.length,12);
    assert.ok(tile.trace[0]>tile.trace[9]);
    await p.evaluate(()=>Tessera.studio.undo());assert.deepEqual(await scene(),before);
    phase='starter';
    await open({name:'New',layers:[]});await start();
    assert.equal(await btn('target').inputValue(),'field');
    await btn('coil').click();await mode('turn').click();await step();
    await shot('pattern');
    for(const [width,height] of [[320,660],[375,780],[844,390],[920,670],[1280,720]]){
      await p.setViewportSize({width,height});await step();
      assert.ok(await q('#dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'width '+width);
      assert.ok(await btn('guide').evaluate(e=>e.clientWidth>150));
      await shot(width);
    }
    await btn('apply').click();
    const [draft]=(await scene()).layers;
    assert.equal(draft.trace.length,2700);assert.equal(draft.trace_mode,'turn');
    await p.evaluate(()=>Tessera.studio.undo());assert.equal((await scene()).layers.length,0);
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,'stroke, multi-paint, cancel, edit, layers, blank start, mobile, undo');
  }catch(e){console.error(browser,phase);await shot('failed');throw e;}finally{await b.close();}
}
(async()=>{runtime();for(const n of process.argv.length>2?process.argv.slice(2):['chromium'])await test(n);})().catch(err=>{console.error(err);process.exit(1);});
