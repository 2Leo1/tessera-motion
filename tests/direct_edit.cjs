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
      phase=lang+' fit to canvas';
      const original={width:1920,height:1080,duration:3,layers:[{shape:'text',name:'Title',text:'FOLD',
        size:178.2,x:-241,y:52,keys:[{time:0,value:191.5,field:'size'}],bindings:[{field:'size',source:'sine',amount:13}]}]};
      const setSize=async(w,h,rescale=true)=>{
        await go('size');
        await q('#w').fill(String(w));await q('#h').fill(String(h));
        if(!rescale)await q('#rescale').uncheck();
        await q('#form button[type=submit]').click();
        await step();
        const raw=await p.evaluate(()=>Tessera.studio.save());
        await p.evaluate(s=>Tessera.studio.open(s),raw);await step();
        return JSON.parse(raw);
      };
      await p.evaluate(s=>Tessera.studio.open(s),original);await step();
      for(const [w,h,f] of [[1080,1920,.5625],[1280,720,2/3],[1080,1080,.5625],[1080,1920,.5625],[1920,1080,1]]){
        const d=await setSize(w,h),l=d.layers[0],close=(x,y)=>assert.ok(Math.abs(x-y*f)<1e-8,x+' ≈ '+y*f);
        assert.equal(d.fit_aspect||0,w/h===16/9?0:16/9);
        close(l.size,178.2);close(l.x,-241);close(l.y,52);close(l.keys[0].value,191.5);close(l.bindings[0].amount,13);
      }
      const leave=await setSize(1080,1920,false);
      assert.ok(!leave.fit_aspect);
      assert.ok(Math.abs(leave.layers[0].size-178.2)<1e-8);
      phase=lang+' double tap after resize';
      await p.setViewportSize({width:375,height:667});
      await p.evaluate(()=>Tessera.studio.open({layers:[{shape:'text',size:178,text:'Vacation'}]}));
      await press('Escape');await step();
      const boundsPhone=await q('#canvas').boundingBox();
      const tx=boundsPhone.x+boundsPhone.width/2,ty=boundsPhone.y+boundsPhone.height/2;
      await p.mouse.click(tx,ty);await step();await p.mouse.click(tx,ty);await step();
      assert.equal(await p.evaluate(()=>document.activeElement.id),'text-entry');
      await p.keyboard.type('holiday');await press('Escape');await step();
      assert.equal((await data())[0].text,'holiday');
      await p.setViewportSize({width:1280,height:720});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'double-click on the title and enter text, local undo and reversible portrait / landscape changes · EN / RU');
  }catch(e){
    console.error(name,phase);
    await p.screenshot({path:join(dir,name+'-entry-failure.png')});throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
