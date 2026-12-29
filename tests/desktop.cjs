// Run the actual single-file distribution in an isolated offline browser.
// No dev server, bundler, fake DOM or graphics stubs.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const types=require('playwright');
const {PNG}=require('pngjs');
const file=path.resolve(process.argv[2]||'build/Tessera.html');
const name=process.env.TESSERA_BROWSER||'chromium';
const output=path.resolve(process.env.TESSERA_OUT||'build');
const lang=process.env.TESSERA_LANG||'en';
const soft=process.env.TESSERA_SOFTWARE;
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await types[name].launch({headless:true,
    executablePath:process.env.TESSERA_CHROME||undefined,
    args:name==='chromium'?['--enable-unsafe-swiftshader',
      ...(process.platform==='win32'?['--use-angle=swiftshader','--disable-gpu-compositing']:[])]:[]});
  try {
    const page=await browser.newPage({viewport:{width:1366,height:800},acceptDownloads:true});
    page.setDefaultTimeout(20000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Network access');});
    await page.goto(pathToFileURL(file).href+'#stilltest'+lang+(soft?'software':''));
    await page.waitForFunction(()=>globalThis.Tessera?.studio);
    const info=await page.evaluate(()=>{
      const ui=Tessera.studio;
      ui.seek(1.7);
      const stats=ui.render();
      return {backend:ui.renderer,frame:ui.frame,stats,
        overflow:document.documentElement.scrollWidth>window.innerWidth,lang:document.documentElement.lang};
    });
    assert.equal(info.frame,102);
    assert.ok(info.stats.count>1000);
    assert.equal(info.overflow,false);
    assert.equal(info.lang,lang);
    if(soft)assert.equal(info.backend,'software');
    if(process.env.REQUIRE_GL==='1')assert.equal(info.backend,'webgl2');
    // Read the actual engine surface independently from the desktop compositor.
    const picture=Buffer.from(await page.locator('#canvas').evaluate(c=>c.toDataURL('image/png').split(',')[1]),'base64');
    const png=PNG.sync.read(picture);
    let screen;
    for(let i=0;i<3 && !screen;i++){
      try { screen=await page.screenshot({timeout:8000}); }
      catch(e){
        if(!e.message.includes('Unable to capture screenshot'))throw e;
        await page.waitForTimeout(500);
      }
    }
    if(!screen && name==='chromium'){
      const cdp=await page.context().newCDPSession(page);
      try {
        const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:false});
        screen=Buffer.from(data,'base64');
      } catch {
        console.warn('Desktop compositor unavailable. Archiving the independently verified canvas.');
      } finally {await cdp.detach();}
    }
    fs.writeFileSync(path.join(output,'desktop.png'),screen||picture);
    let bright=0,dark=0;
    for(let i=0;i<png.data.length;i+=4) {
      if(png.data[i]+png.data[i+1]+png.data[i+2]>320)bright++;
      if(png.data[i+1]<35)dark++;
    }
    assert.ok(bright>400&&dark>5000,'Expected a rendered canvas');
    const click=key=>page.locator('[data-go="'+key+'"]:visible').first().click();
    const scene=()=>page.evaluate(()=>JSON.parse(Tessera.studio.save()));
    const original=await scene();
    await click('layer');await click('new3d');
    assert.equal((await scene()).layers.at(-1).shape,'cube');
    await click('undo');
    await page.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.length===4);
    assert.deepEqual(await scene(),original);
    await click('layer');await click('sculpt');
    await page.locator('#word-a').fill('HELLO');
    await page.locator('#word-b').fill('МИР');
    await page.locator('#ink-count').fill('640');
    await page.locator('#form [type="submit"]').click();
    await page.waitForFunction(()=>Tessera.studio.playing && Tessera.studio.frame>0);
    await click('play');
    const edit=(await scene()).layers.at(-1);
    assert.equal(edit.path.length,1920);
    assert.equal(edit.path2.length,1920);
    assert.ok(edit.keys.length>=10);
    const [download]=await Promise.all([page.waitForEvent('download'),click('save')]);
    assert.ok(download.suggestedFilename().endsWith('.tessera'));
    const bytes=fs.readFileSync(await download.path());
    assert.deepEqual(JSON.parse(bytes),(await scene()));
    await click('menu');await click('fresh');
    await page.waitForFunction(()=>!JSON.parse(Tessera.studio.save()).layers.length);
    await click('menu');await click('open');
    await page.locator('#file').setInputFiles({name:'roundtrip.tessera',mimeType:'application/json',buffer:bytes});
    await page.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.length===5);
    assert.deepEqual(await scene(),JSON.parse(bytes));
    await click('export');
    await page.locator('#format').selectOption('png');
    await page.locator('#out-scale').selectOption('0.25');
    const [still]=await Promise.all([page.waitForEvent('download'),page.locator('#form [type=submit]').click()]);
    const image=PNG.sync.read(fs.readFileSync(await still.path()));
    assert.deepEqual([image.width,image.height],[480,270]);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,lang,info.backend,'open, edit, undo, particle type, save/load, PNG');
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
