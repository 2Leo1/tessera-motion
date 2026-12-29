'use strict';
// Exercise the desktop keyboard path. No mouse clicks or testing-only model writes.
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1366,height:810},reducedMotion:'reduce',acceptDownloads:true});
  p.setDefaultTimeout(18000);
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Unexpected request');});
  const data=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const playing=()=>p.evaluate(()=>Tessera.studio.playing);
  const press=key=>p.keyboard.press(key);
  const active=q=>p.evaluate(q=>document.activeElement?.matches(q),q);
  const save=async()=>{
    const [download]=await Promise.all([p.waitForEvent('download'),press('Control+s')]);
    assert.match(download.suggestedFilename(),/\.tessera$/);
    return JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  };
  const chooser=async()=>{
    const [dialog]=await Promise.all([p.waitForEvent('filechooser'),press('Control+o')]);
    await dialog.setFiles([]);
  };
  const find=async query=>{
    await press('Control+k');
    await p.locator('#searchBox:focus').waitFor();
    await p.keyboard.insertText(query);
    assert.ok(await p.locator('#found [aria-selected=true]').count(),'no results for '+query);
    await press('Enter');
  };
  const edit=async (selector,value)=>{
    const field=p.locator(selector);
    await field.fill(String(value));
    assert.ok(await active(selector),selector+' lost focus during input');
  };
  const exportDialog=async()=>{
    await press('Control+e');
    await p.locator('#format').waitFor();
    await press('Escape');
    await p.locator('#dialog').waitFor({state:'hidden'});
  };
  let step='loading';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru'+(process.env.TESSERA_SOFTWARE?'software':''));
    await p.waitForFunction(()=>window.Tessera?.studio);
    assert.equal(await playing(),false);
    assert.equal(await p.locator('html').getAttribute('lang'),'ru');
    for(const button of ['menu','scenes','save','export','story','select','play','layer','perform']){
      await p.locator('[data-go="'+button+'"]:visible').first().waitFor();
      const label=await p.locator('[data-go="'+button+'"]:visible').first().getAttribute('aria-label');
      assert.ok(label&&/[а-яё]/i.test(label),'Missing Russian label for '+button);
    }
    step='choose a scene with arrows';
    await press('g');await p.locator('[data-example="1"]').waitFor();
    await press('Home');await press('ArrowRight');
    assert.ok(await active('[data-example="1"]'));
    await press('Enter');
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).name==='China blue');
    assert.equal(await playing(),false,'reduced motion after a gallery choice');
    step='play, pause, edit text, use a motion idea';
    await press('Space');await p.waitForFunction(()=>Tessera.studio.playing);await press('Space');
    assert.equal(await playing(),false);
    await press('t');await p.locator('#text-entry:focus').waitFor();
    await p.keyboard.insertText('ЛЁД');
    await press('Escape');
    assert.equal((await data()).layers.at(-1).text,'ЛЁД');
    await find('Идеи движения');
    await p.locator('[data-idea="1"]').waitFor();
    await press('Home');await press('ArrowRight');await press('Enter');
    assert.equal(await playing(),false);
    step='Ctrl+S commits a numeric inspector field before serialization';
    await find('Seed');
    const seed='input[data-meta="seed"]';
    assert.ok(await active(seed));
    await edit(seed,7341);
    const saved=await save();
    assert.equal(saved.layers.at(-1).seed,7341);
    assert.deepEqual(saved,await data());
    assert.equal(await p.locator('#dirty.changed').count(),0);
    step='Ctrl+K, Ctrl+E and Ctrl+O after a number edit';
    await edit(seed,7342);await find('Размер');
    assert.equal((await data()).layers.at(-1).seed,7342);
    assert.ok(await active('input.value[data-field="size"]'));
    await edit(seed,7343);await exportDialog();
    assert.equal((await data()).layers.at(-1).seed,7343);
    await edit(seed,7344);await chooser();
    assert.equal((await data()).layers.at(-1).seed,7344);
    step='Montage keyboard commands from a focused number';
    await press('Escape');await press('b');await p.locator('#film-length').waitFor();
    await edit('#film-length',83);
    assert.equal((await save()).clips[0].frames,83);
    await edit('#film-length',72);await exportDialog();
    assert.equal((await data()).clips[0].frames,72);
    await edit('#film-length',64);await chooser();
    assert.equal((await data()).clips[0].frames,64);
    step='Escape leaves the montage number field, preserving the previous value';
    await edit('#film-length',99);await press('Escape');
    assert.ok(await active('#film-play'));
    assert.equal((await data()).clips[0].frames,64);
    assert.equal(await p.locator('#film-loop').getAttribute('aria-pressed'),'true');
    await press('Escape');
    await p.locator('#film-play').waitFor({state:'hidden'});
    assert.equal(await p.locator('[data-go=loop]').getAttribute('aria-pressed'),'true');
    await find('пауза');
    assert.equal(await playing(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'keyboard scene, motion idea, text, reduced motion, field commits and file shortcuts');
  }catch(e){
    console.error(browser,step,errors,await p.evaluate(()=>document.activeElement?.outerHTML.slice(0,200)).catch(()=>null));
    throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
