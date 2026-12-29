'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const open=()=>p.evaluate(()=>Tessera.studio.open({name:'Recovery',layers:[
    {shape:'letters',text:'FILM',size:121,mods:[{kind:'bend',amount:.3}]}
  ]}));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()).layers[0]);
  const draft=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tessera.draft.v1')).layers[0]);
  const clean=()=>p.evaluate(()=>!document.querySelector('#dirty').classList.contains('changed'));
  const ready=()=>p.waitForFunction(()=>window.Tessera?.studio);
  const entry=p.locator('#text-entry');
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await ready();
    const storage=await p.evaluate(()=>{try{localStorage.setItem('test','1');return true;}catch{return false;}});
    await open();
    assert.ok(await clean());
    await entry.click();
    await entry.selectText();
    await p.keyboard.type('ALPHA7');
    assert.equal((await read()).text,'ALPHA7');
    assert.ok(!await clean());
    if(storage){
      await p.waitForFunction(()=>JSON.parse(localStorage.getItem('tessera.draft.v1')||'null')?.layers?.[0]?.text==='ALPHA7');
      assert.equal(await p.evaluate(()=>document.activeElement?.id),'text-entry');
    }
    await entry.blur();
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).text,'FILM');
    assert.ok(await clean());
    if(storage)assert.equal((await draft()).text,'FILM');
    await p.evaluate(()=>Tessera.studio.redo());
    assert.equal((await read()).text,'ALPHA7');
    await open();
    await entry.fill('ЖИВОЙ ТЕКСТ');
    await p.reload();
    await ready();
    if(storage){
      await p.locator('[data-go=restore]:visible').first().click();
      await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers[0].text==='ЖИВОЙ ТЕКСТ');
      assert.equal((await read()).text,'ЖИВОЙ ТЕКСТ');
    }
    await open();
    const size=p.locator('.value[data-field=size]');
    await size.fill('221');
    assert.ok(!await clean());
    await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    if(storage)assert.equal((await draft()).size,221);
    await size.blur();
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).size,121);
    await entry.fill('LAST SHOT');
    const download=p.waitForEvent('download');
    await p.keyboard.press('Control+s');
    const file=await download;
    const saved=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
    assert.equal(saved.layers[0].text,'LAST SHOT');
    assert.ok(await clean());
    await entry.fill('Z');
    assert.ok(!await clean());
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'draft on focused input, pagehide, undo and save. Storage',storage);
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
