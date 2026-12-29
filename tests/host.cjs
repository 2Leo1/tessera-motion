// Keep the unsaved indicator truthful across a native Save dialog.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const engines=require('playwright');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(__dirname,'../build/Tessera.html'));
async function test(browser){
  const b=await engines[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const p=await b.newPage({offline:true,viewport:{width:1366,height:800}});
    const errors=[];
    p.on('pageerror',err=>errors.push(String(err)));
    await p.addInitScript(()=>{
      window.__TesseraDesktop=1;
      window.files=[];
      HTMLAnchorElement.prototype.click=function(){window.files.push([this.href,this.download]);};
    });
    await p.goto(pathToFileURL(source).href+'#stilltestens');
    await p.waitForFunction(()=>window.Tessera?.studio);
    const dirty=()=>p.evaluate(()=>Tessera.studio.unsaved);
    const finish=ok=>p.evaluate(ok=>Tessera.studio.downloaded(ok),ok);
    const save=()=>p.keyboard.press('Control+s');
    const count=()=>p.evaluate(()=>files.length);
    const command=async key=>p.locator('[data-go="'+key+'"]:visible').first().click();
    const edit=async n=>{
      const input=p.locator('input.value[data-field="size"]:visible').first();
      await input.fill(String(n));await input.press('Enter');await input.blur();
    };
    assert.equal(await dirty(),false);
    assert.equal(await finish(true),false);
    await edit(6);
    assert.equal(await dirty(),true);
    await save();await save();
    assert.equal(await count(),1,'one outstanding native file at a time');
    assert(await finish(false));assert(await dirty());
    await save();
    await edit(13);
    assert(await finish(true));assert(await dirty(),'a later edit was hidden');
    await command('save');
    assert(await dirty());
    assert(await finish(true));assert(!(await dirty()));
    assert.equal(await count(),3);
    await p.keyboard.press('k');assert(await dirty());
    await command('close');assert(!(await dirty()));
    await p.keyboard.press('b');await p.waitForFunction(()=>Tessera.studio.film);
    await save();
    assert(await dirty());
    assert.equal(await count(),4);
    assert(await finish(true));
    assert(!(await dirty()));
    await save();assert(await dirty());
    assert(await finish(false));assert(!(await dirty()));
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'native dialog, cancel, queue, later edits, drawing, sequence');
  }finally{await b.close();}
}
(async()=>{
  const names=process.argv.slice(2);
  for(const name of names.length?names:['chromium'])await test(name);
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
