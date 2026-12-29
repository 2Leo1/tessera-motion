'use strict';
// Draw with the real pen, inspect a rotating model, add a hole and reload
// both native and editable assets. No browser extension or server required.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
const cli=path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=Tessera;
const base={name:'Atelier',width:640,height:360,duration:3,layers:[{name:'Marker',id:'ref',shape:'rect',x:-140,size:13}]};
const svg={name:'Ring.svg',mimeType:'image/svg+xml',buffer:Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H120V120H0 Z M35 35H85V85H35 Z"/></svg>')};
function runtime(){
  const m=new T.Motion(T.project(base));
  try{
    assert.throws(()=>T.layer({facets:4.5}));
    const outline=[-1,-1,0,1,-1,0,1,1,0,-1,1,0];
    const hole=outline.map(v=>v*.4);
    const mesh=T.extrude(m,[{points:outline},{points:hole}],.24);
    const obj=T.toOBJ(mesh);
    assert.ok(mesh.length>24*12);
    assert.equal(T.decodeObj(obj,m).length,mesh.length);
    assert.throws(()=>T.extrude(m,[outline],0));
    assert.throws(()=>T.extrude(m,[outline.map(v=>2*v)]));
    assert.throws(()=>T.extrude(m,[[0,0,0,1,0,0]]));
    assert.throws(()=>T.extrude(m,[['0',0,0,0,1,0,1,1,0]]));
    assert.throws(()=>T.extrude(m,[]));
    assert.throws(()=>T.extrude(m,[outline],Infinity));
    console.log('PASS extrude, hole, OBJ round trip, validation');
  }finally{m.dispose();}
}
async function test(browser,soft){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>{console.error(err.message);faults.push(err.message);});
  p.on('request',req=>{if(/^https?:/.test(req.url()))faults.push(req.url());});
  const q=s=>p.locator(s).first(),btn=k=>q('#loft-'+k),key=s=>p.keyboard.press(s);
  const scene=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()));
  const tab=s=>q('[data-volume="'+s+'"]');
  const step=async()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const open=doc=>p.evaluate(doc=>Tessera.studio.open(doc),doc);
  const ready=async()=>{
    await step();
    if(await q('#loft-info.warn').count())throw Error(await btn('info').innerText());
    await q('#loft-apply:enabled').waitFor();
  };
  const go=k=>q('[data-go="'+k+'"]:visible').click();
  const start=async()=>{await key('d');await ready();};
  const move=async(id,list)=>{
    const r=await btn(id).boundingBox();
    const pt=v=>[r.x+v[0]*r.width,r.y+v[1]*r.height];
    await p.mouse.move(...pt(list[0]));await p.mouse.down();
    for(const v of list.slice(1))await p.mouse.move(...pt(v),{steps:3});
    await p.mouse.up();await ready();
  };
  const change=async(k,v)=>{
    await btn(k).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},v);await ready();
  };
  const shot=async n=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-draw-'+n+(soft?'-cpu':'')+'.png')});};
  const download=async button=>{
    const [f]=await Promise.all([p.waitForEvent('download'),button.click()]);
    assert.match(f.suggestedFilename(),/\.obj$/);
    const data=fs.readFileSync(await f.path(),'utf8');
    assert.match(data,/^f /m);
    const m=new T.Motion(T.project(base));
    try{assert.ok(T.decodeObj(data,m).length>24);}finally{m.dispose();}
    return data;
  };
  const checkUI=async()=>{
    const errs=await p.evaluate(()=>{
      const root=document.querySelector('dialog.loft-dialog'),errors=[];
      const box=root.getBoundingClientRect();
      if(root.scrollWidth>root.clientWidth+1)errors.push('horizontal overflow');
      for(const node of root.querySelectorAll('button,select,input,canvas')){
        const r=node.getBoundingClientRect();
        if(!r.width)continue;
        if(r.left<box.left-1||r.right>box.right+1||node.tagName==='BUTTON'&&node.scrollWidth>r.width+1)
          errors.push(node.outerHTML.slice(0,110));
      }
      return errors;
    });
    assert.deepEqual(errs,[]);
  };
  let phase='open';
  try{
    await p.goto(pathToFileURL(source).href+(soft?'#stilltestsoftwareru':'#stilltesten'));
    await p.waitForFunction(()=>window.Tessera?.studio);
    if(soft)assert.equal(await p.evaluate(()=>Tessera.studio.renderer),'software');
    await open(base);
    const before=await scene();
    await start();await checkUI();
    assert.equal(await btn('closed').isChecked(),true);
    for(const id of ['pipe','depth','facets','ripple'])assert.ok(await btn(id).getAttribute('aria-label'));
    await shot('knot');await download(btn('obj'));
    const img=()=>btn('view').evaluate(c=>c.toDataURL());
    const model=await img();
    await move('view',[[.5,.4],[.7,.74]]);
    assert.ok((await img())!==model);
    await btn('reset').click();await step();assert.ok((await img())===model);
    await btn('clear').click();await step();
    assert.ok(await btn('apply').isDisabled());
    await btn('undo').click();await ready();
    assert.equal(await btn('closed').isChecked(),true);
    await tab('lathe').click();await ready();await shot('vase');
    await key('Escape');assert.deepEqual(await scene(),before);
    phase='tube';
    await start();
    await move('draw',[[.1,.4],[.3,.13],[.52,.62],[.78,.44],[.91,.73]]);
    assert.equal(await btn('closed').isChecked(),false);
    await change('pipe',.125);await change('ripple',.14);
    await btn('material').selectOption('chrome');
    await btn('anim').selectOption('drawOn');await ready();
    await btn('apply').click();await step();
    const after=await scene(),layer=after.layers.at(-1);
    assert.equal(layer.shape,'tube');assert.equal(layer.material,'chrome');
    assert.equal(layer.pipe,.125);assert.equal(layer.ripple,.14);
    assert.ok(layer.profile.length>=15);assert.equal(layer.motion,'drawOn');
    const control=q('details[data-group="drawing3d"]');
    assert.ok(await control.isVisible());
    await download(control.locator('[data-go=exportMesh]'));
    await go('editDrawing');await ready();
    await tab('lathe').click();await ready();
    await move('draw',[[.64,.1],[.68,.22],[.69,.46],[.92,.68],[.73,.91]]);
    await btn('apply').click();await step();
    const vase=(await scene()).layers.at(-1);
    assert.equal(vase.motion,'drawOn');assert.equal(vase.shape,'lathe');assert.equal(vase.id,layer.id);
    assert.deepEqual(vase.keys,layer.keys);assert.notDeepEqual(vase.profile,layer.profile);
    await p.evaluate(()=>Tessera.studio.undo());await step();
    assert.deepEqual(await scene(),after);
    phase='solid';
    await start();await tab('solid').click();await ready();await shot('solid');
    await move('draw',[[.1,.1],[.89,.1],[.88,.88],[.12,.88],[.1,.1]]);
    const one=await download(btn('obj'));
    await btn('add').click();
    await move('draw',[[.32,.37],[.61,.3],[.66,.62],[.32,.71],[.32,.37]]);
    const two=await download(btn('obj'));
    assert.notEqual(one,two);
    await btn('undo').click();await ready();assert.equal(await download(btn('obj')),one);
    await btn('redo').click();await ready();assert.equal(await download(btn('obj')),two);
    await btn('anim').selectOption('still');await btn('apply').click();await step();
    const withSolid=await scene();
    assert.equal(withSolid.assets.length,0);
    assert.equal(withSolid.layers.at(-1).shape,'solid');
    assert.equal(withSolid.layers.at(-1).contours.length,2);
    await open(withSolid);assert.deepEqual(await scene(),withSolid);
    await go('editDrawing');await ready();
    assert.equal(await btn('anim').inputValue(),'still');
    assert.equal(await download(btn('obj')),two);
    await change('depth',.63);await btn('apply').click();await step();
    assert.equal((await scene()).layers.at(-1).extrusion,.63);
    assert.deepEqual((await scene()).layers.at(-1).contours,withSolid.layers.at(-1).contours);
    const f=path.join(dir,browser+'-volume.tessera');
    fs.writeFileSync(f,T.serialize(withSolid));execFileSync(cli,['validate',f]);
    const png=execFileSync(cli,['frame',f,'-','--time','1.65']);
    assert.ok(png.length>1200);
    phase='SVG';
    await go('layer');await go('newSvg');await q('#file').setInputFiles(svg);
    await q('#outline-3d').click();await ready();
    assert.equal(await tab('solid').getAttribute('aria-pressed'),'true');
    await change('depth',.76);await shot('imported');
    await btn('apply').click();await step();assert.equal((await scene()).layers.at(-1).contours.length,2);
    phase='mobile';
    await p.setViewportSize({width:375,height:720});await start();
    for(const k of ['tube','lathe','solid']){
      await tab(k).click();await ready();await checkUI();
    }
    await shot('mobile');
    await key('Escape');
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,soft?'CPU':'default','freehand 3D, history, file, holes, gestures, OBJ, mobile');
  }catch(e){
    await p.screenshot({path:path.join(dir,browser+'-volume-failure.png')});
    console.error(browser,phase,await p.locator('#loft-info,.error:visible').allTextContents());
    throw e;
  }finally{await b.close();}
}
(async()=>{
  runtime();
  const browsers=process.argv.slice(2);
  for(const name of browsers.length?browsers:['chromium'])await test(name,false);
  await test(browsers[0]||'chromium',true);
})().catch(err=>{console.error(err);process.exit(1);});
