'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const types=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
const dir=resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
async function test(name){
  const b=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(5400);
  p.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
  const q=s=>p.locator(s).first();
  const go=k=>q('[data-go="'+k+'"]:visible').click();
  const data=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()).layers);
  const press=k=>p.keyboard.press(k);
  const step=async()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  let phase='';
  try{
    for(const lang of ['en','ru']){
      phase=lang+' gallery';
      await p.goto(pathToFileURL(source).href+'#stilltest'+lang);await p.reload();
      await p.waitForFunction(()=>window.Tessera?.studio);
      await p.evaluate(()=>Tessera.studio.open({name:'Title',layers:[]}));
      await go('scenes');
      await p.locator('[data-example]').filter({hasText:'Cathode'}).first().click();
      await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).name==='Cathode');
      await step();
      phase=lang+' double-click type';
      const box=await q('#canvas').boundingBox();
      await p.mouse.dblclick(box.x+box.width/2,box.y+box.height/2);
      await step();
      const bounds=await p.evaluate(()=>{
        const e=document.activeElement,r=e.getBoundingClientRect();
        return [e.id,e.value?.slice(e.selectionStart,e.selectionEnd),r.top>50&&r.bottom<innerHeight];
      });
      assert.deepEqual(bounds,['text-entry','SIGNAL',true]);
      await p.keyboard.type('dust');
      await press('Escape');await step();
      assert.equal(await q('#dialog').isVisible(),false);
      assert.equal((await data()).at(-1).text,'dust');
      await p.evaluate(()=>Tessera.studio.undo());await step();
      assert.equal((await data()).at(-1).text,'SIGNAL');
      phase=lang+' drawing undo on tab';
      await press('d');
      await q('#loft-apply:enabled').waitFor();
      await q('#loft-clear').click();await step();
      assert.ok(await q('#loft-apply').isDisabled());
      await press('Control+z');await step();
      assert.ok(await q('#loft-apply').isEnabled());
      await press('Control+Shift+z');await step();
      assert.ok(await q('#loft-apply').isDisabled());
      await press('Meta+z');await step();
      assert.ok(await q('#loft-apply').isEnabled());
      await press('Escape');
      assert.equal((await data()).at(-1).text,'SIGNAL');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'double-click on the title and enter text, scene undo and local drawing undo · EN / RU');
  }catch(e){
    console.error(name,phase);
    await p.screenshot({path:join(dir,name+'-entry-failure.png')});throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
