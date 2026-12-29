// Cancelled freehand work stays recoverable without mutating the scene.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'build/editing');
const src=path.resolve(process.env.TESSERA_STUDIO||path.join(root,'build/Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
const source={width:640,height:360,duration:4,layers:[
  {id:'ground',name:'Stone',shape:'rect',size:220,color:'#655780'},
  {id:'step',name:'<Cloud & wave>',shape:'sketch',color:'#fcecca',size:215,
    cels:[{strokes:[[-.5,0,.4,.5,0,.8]]}]}
]};
async function test(browser,engine,lang){
  const desk={width:1280,height:720};
  const page=await browser.newPage({offline:true,viewport:desk,reducedMotion:'reduce'});
  page.setDefaultTimeout(5400);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const q=s=>page.locator(s).first();
  const pad=s=>q('#ipad-'+s);
  const click=async s=>{await pad(s).click();await step();};
  const step=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const doc=()=>page.evaluate(()=>Tessera.studio.save());
  const open=async()=>{await page.evaluate(s=>Tessera.studio.open(s),source);await step();};
  const draw=async()=>{await page.keyboard.press('k');await q('.ipad-dialog').waitFor();await step();};
  const edit=async()=>{await q('#inspector [data-go=editInk]').click();await step();};
  const count=()=>page.locator('[data-cel]').count();
  const dismiss=async()=>{
    await page.keyboard.press('Escape');
    await q('.ipad-dialog').waitFor({state:'hidden'});
    await step();
  };
  const drag=async(a,b)=>{
    const box=await pad('draw').boundingBox();
    const move=([u,v],steps=1)=>page.mouse.move(box.x+box.width*u,box.y+box.height*v,{steps});
    await move(a);await page.mouse.down();await move(b,12);await page.mouse.up();await step();
  };
  const shot=tag=>process.env.SHOTS?page.screenshot({path:path.join(dir,engine+'-'+lang+'-recover-'+tag+'.png')}):Promise.resolve();
  let phase='open';
  try{
    await page.goto(pathToFileURL(src).href+'#still'+lang);
    await page.waitForFunction(()=>window.Tessera?.studio);
    await open();
    const clean=await doc();
    await draw();await dismiss();
    assert(!(await q('#ink-reopen').isVisible()),'empty session should close quietly');
    await edit();await dismiss();
    assert(!(await q('#ink-reopen').isVisible()),'viewing an existing drawing should close quietly');

    phase='new drawing and undo history';
    await draw();
    await click('reference');await click('full');
    await drag([.12,.43],[.88,.43]);
    await click('copy');
    await drag([.5,.43],[.5,.2]);
    await click('ghost');
    await pad('mode').selectOption('cycle');
    await pad('radius').evaluate(e=>{e.value='.36';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await click('add');await click('undo');
    assert.equal(await count(),2);
    await dismiss();
    const restoreLabel=lang==='ru'?'Вернуть рисунок':'Restore drawing';
    const recall=q('#ink-reopen');
    assert.equal(await doc(),clean);
    assert.equal(await recall.textContent(),restoreLabel);
    await shot('toast');
    await recall.click();await step();
    assert.equal(await count(),2);
    assert.equal(await pad('mode').inputValue(),'cycle');
    assert.equal(await pad('radius').inputValue(),'0.36');
    assert.equal(await pad('ghost').getAttribute('aria-pressed'),'false');
    assert.equal(await pad('reference').getAttribute('aria-pressed'),'true');
    assert(await pad('full').isChecked());
    assert(await pad('redo').isEnabled());
    await click('redo');
    assert.equal(await count(),3);
    assert(await pad('apply').isDisabled());
    await q('.ipad-footer [data-go=close]').click();await step();
    assert.equal(await doc(),clean);

    phase='unfinished pose and narrow screens';
    await page.setViewportSize({width:375,height:667});await step();
    await shot('narrow-toast');
    await draw();
    assert.equal(await count(),1);
    assert(await pad('apply').isDisabled());
    assert.equal(await pad('restore').getAttribute('aria-label'),restoreLabel);
    for(const [width,height] of [[320,568],[667,375],[375,667]]){
      await page.setViewportSize({width,height});await step();
      const bounds=await q('#dialog').evaluate(n=>[n.scrollWidth-n.clientWidth,n.querySelector('.heading').scrollWidth-n.querySelector('.heading').clientWidth]);
      assert(bounds.every(x=>x<=1),JSON.stringify({width,bounds}));
      await shot(width);
    }
    await click('restore');
    assert.equal(await count(),3);
    assert(await pad('apply').isDisabled());
    await click('undo');
    assert.equal(await count(),2);
    await click('apply');
    const ink=JSON.parse(await doc()).layers.at(-1);
    assert.equal(ink.cels.length,2);
    assert.notDeepEqual(ink.cels[0],ink.cels[1]);
    assert.equal(ink.size,640);
    assert(ink.loop_cels);
    assert(!(await recall.isVisible()));
    await draw();assert(!(await pad('restore').isVisible()));await dismiss();

    phase='recover onto the original layer only';
    await page.setViewportSize(desk);await open();
    await edit();await click('copy');await click('copy');
    await q('.ipad-dialog .heading [data-go=close]').click();await step();
    assert.equal(await doc(),clean);
    await q('.track[data-id=ground] [data-go=visibility]').click();await step();
    const neighbor=await doc();
    assert.notEqual(neighbor,clean);
    await draw();await click('restore');
    assert.match(await q('#modal-title').textContent(),/<Cloud & wave>/);
    assert.equal(await count(),3);
    await shot('existing');
    await click('apply');
    const edited=JSON.parse(await doc());
    assert.equal(edited.layers.length,2);
    assert.deepEqual(edited.layers[0],JSON.parse(neighbor).layers[0]);
    assert.equal(edited.layers[1].cels.length,3);
    assert.equal(await page.evaluate(()=>Tessera.studio.current),'step');
    await page.evaluate(()=>Tessera.studio.undo());
    assert.equal(await doc(),neighbor);

    phase='discard a stale recovery offer';
    await open();await edit();await click('copy');await dismiss();
    await edit();
    assert(await pad('restore').isVisible());
    await click('copy');
    assert(!(await pad('restore').isVisible()),'do not replace active drawing with a previous session');
    await dismiss();
    await q('select[data-pick=shape]').selectOption('disc');await step();
    await draw();
    assert(!(await pad('restore').isVisible()));
    await dismiss();
    await open();await edit();await click('copy');await dismiss();
    await open();
    await edit();assert(!(await pad('restore').isVisible()));await dismiss();
    await draw();assert(!(await pad('restore').isVisible()));await dismiss();
    assert.equal(await doc(),clean);

    phase='preserve the displayed pose and respect locks';
    await edit();await click('copy');
    await pad('seek').evaluate(e=>{
      e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await step();
    await q('.ipad-dialog .heading [data-go=close]').click();await step();
    await recall.click();await step();
    assert.equal(await q('[data-cel="0"]').getAttribute('aria-pressed'),'true');
    assert.equal(Number(await pad('seek').inputValue()),0);
    await dismiss();
    const option=async action=>{
      await q('.track[data-id=step] [data-go=more]').click();
      await q('#popover [data-go='+action+']').click();await step();
    };
    await option('lock');
    await draw();assert(!(await pad('restore').isVisible()));await dismiss();
    await option('unlock');
    await draw();assert(await pad('restore').isVisible());await dismiss();
    await option('remove');
    await draw();assert(!(await pad('restore').isVisible()));await dismiss();
    assert.equal(JSON.parse(await doc()).layers.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine,lang,'recover draft, undo, blank pose, target, sibling edit, project replacement');
  }catch(err){
    console.error(engine,lang,phase,err.message,errors);
    await shot('failure');
    throw err;
  }finally{await page.close();}
}
(async()=>{
  const names=process.argv.slice(2);
  for(const name of names.length?names:['chromium']){
    const browser=await pw[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
    try{
      for(const lang of ['ru','en'])await test(browser,name,lang);
    }finally{await browser.close();}
  }
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
