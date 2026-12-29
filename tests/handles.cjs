'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
const dir=resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
const approx=(a,b,tol=.01)=>assert.ok(Math.abs(a-b)<tol,'expected '+a+' ≈ '+b);
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1290,height:840},reducedMotion:'reduce'});
  const press=k=>p.keyboard.press(k),mouse=p.mouse;
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()).layers.at(-1));
  const paint=()=>p.evaluate(()=>{Tessera.studio.render();});
  const undo=()=>p.evaluate(()=>Tessera.studio.undo());
  const frame=()=>p.locator('#handles .footprint').boundingBox();
  const go=k=>p.locator('[data-go='+k+']:visible').first().click();
  const base={name:'Draw',width:960,height:540,duration:4,fps:30,projection:'ortho',background:'#0f1622',layers:[
    {id:'a',shape:'disc',x:190,y:91,size:80,color:'#ffd891',locked:true},
    {id:'b',shape:'rect',x:-139,y:-73,size:124,color:'#6db9df'}]};
  const open=async src=>{
    await p.evaluate(s=>Tessera.studio.open(s),src);
    await press('e');await paint();
  };
  const drag=async(selector,dx,dy,mods=[],keep=false)=>{
    const hit=await p.locator(selector).last().boundingBox();assert.ok(hit,'missing handle '+selector);
    const x=hit.x+hit.width/2,y=hit.y+hit.height/2;
    await mouse.move(x,y);
    for(const k of mods)await p.keyboard.down(k);
    await mouse.down();
    await mouse.move(x+dx,y+dy,{steps:5});await paint();
    if(!keep)await mouse.up();
    for(const k of mods)await p.keyboard.up(k);
  };
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,browser+'-'+label+'.png')});};
  let step='start';
  try{
    await p.goto(pathToFileURL(source).href+'#stillru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='standalone projected geometry and snapping';
    const result=await p.evaluate(async scene=>{
      const T=Tessera,e=new T.Engine(document.createElement('canvas'),scene,{software:true});
      await e.ready;
      const m=T.measure(e,'b',0);
      const n=T.measure(e,'a',1);
      const s=T.snap(e.motion,m.box,[-480,-270,480,270,...n.box],136,166,4.5);
      const hit=T.pick(e,-139,-73,0);
      const answer=[...m.box,...n.box,...m.pivot,...m.basis,s.mask,s.dx,s.dy,s.targetX,s.targetY,hit.id];
      e.dispose();return answer;
    },base);
    assert.deepEqual(result,[-201,-135,-77,-11,150,51,230,131,-139,-73,1,0,0,0,1,0,3,139,164,0,1,'b']);
    step='toggle selection and projected dimensions';
    await open(base);
    assert.equal(await p.locator('#handles').isVisible(),true);
    const view=await p.locator('#view').boundingBox(),scale=view.width/base.width;
    const init=await frame();
    approx(init.width,124*scale,.15);
    approx(init.x,view.x+279*scale,.1);
    step='snap to canvas center and locked layer center';
    await drag('[data-grip=move]',137*scale,166*scale,[],true);
    const snap=await read();
    approx(snap.x,0);approx(snap.y,91);
    assert.equal(await p.locator('#snap-x').isVisible(),true);
    assert.equal(await p.locator('#snap-y').isVisible(),true);
    await shot('snapped');
    await mouse.up();await paint();
    assert.equal(await p.locator('#snap-y').isVisible(),false);
    await undo();await paint();approx((await read()).x,-139);
    step='bypass, axis lock, escape and undo';
    await drag('[data-grip=move]',136*scale,25*scale,['Control','Shift']);
    approx((await read()).x,-3,1.3);approx((await read()).y,-73);
    await undo();await paint();
    await drag('[data-grip=move]',38,27,[],true);
    await press('Escape');await mouse.up();
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.at(-1).x===-139);
    assert.ok(await p.locator('#handles').isVisible());
    step='corners, rotation and tilt';
    await drag('[data-grip=scale]',init.width/2,init.height/2,['Shift']);
    approx((await read()).scale,2);await undo();await paint();
    await drag('[data-grip=rotate]',90,80,['Shift']);
    const angle=(await read()).rz;
    assert.ok(angle>65&&angle<155);approx(angle%15,0);
    await undo();await paint();
    await drag('[data-grip=tumble]',45,25,['Shift']);
    approx((await read()).ry,30);approx((await read()).rx,-15);
    await undo();await paint();
    step='keyboard transformation, alignment, playback and escape';
    await press('ArrowRight');await press('Shift+ArrowUp');
    approx((await read()).x,-138);approx((await read()).y,-83);
    await p.locator('details[data-group=transform]>summary').click();
    await go('alignR');await go('alignB');
    approx((await read()).x,418);approx((await read()).y,208);
    await go('alignBoth');
    approx((await read()).x,0);approx((await read()).y,0);
    await p.locator('[data-grip=rotate]').focus();
    await press('Shift+ArrowRight');approx((await read()).rz,15);
    await p.evaluate(()=>Tessera.studio.play());
    assert.equal(await p.locator('#handles').isVisible(),false);
    await p.evaluate(()=>Tessera.studio.pause());await paint();
    await press('Escape');await paint();
    assert.equal(await p.locator('#handles').isVisible(),false);
    step='keyframes survive a continuous edit';
    await open({...base,layers:[{...base.layers[1],keys:[{field:'scale',time:0,value:1},{field:'scale',time:3,value:1}]}]});
    await p.evaluate(()=>Tessera.studio.seek(1));await paint();
    await drag('[data-grip=scale]',init.width/2,init.height/2,['Shift']);
    const keys=(await read()).keys;
    assert.equal(keys.length,3);approx(keys.find(k=>k.time===1).value,2);
    await undo();assert.equal((await read()).keys.length,2);
    step='camera and attached object';
    await open({...base,projection:'perspective',layers:[
      {id:'cam',shape:'camera',rz:12,scale:1.2},
      {id:'a',shape:'disc',x:0,y:0,size:38,rz:47},
      {id:'b',shape:'sphere',material:'satin',parent:'a',size:150,x:122,y:0,z:100,color:'#80d2eb'}]});
    const old=await frame();
    await drag('[data-grip=move]',51,-30,['Control']);await paint();
    const moved=await frame();
    approx(moved.x-old.x,51,1.5);approx(moved.y-old.y,-30,1.5);
    await shot('handles-3d');
    step='locked layer and mobile layout';
    await open({...base,layers:[{...base.layers[0],locked:true}]});
    assert.equal(await p.locator('#handles').isVisible(),false);
    await p.setViewportSize({width:320,height:680});await open(base);
    await shot('handles-mobile');
    assert.equal(await p.evaluate(()=>document.querySelector('#tools').scrollWidth<=320),true);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'selection, camera, scale, tilt, rotate, alignment, snap, keyboard, escape, auto key and undo');
  }catch(e){
    await shot('handles-failure');
    console.error(browser,step,errors,await read().then(l=>[l?.id,l?.shape,l?.x,l?.y]).catch(()=>null));
    throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
