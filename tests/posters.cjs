'use strict';
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(__dirname,'../build/Tessera.html'));
const dir=path.resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1380,height:910}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  try{
    await p.addInitScript(()=>{
      window.contexts=0;
      const orig=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(...args){
        if(args[0]==='webgl2')window.contexts++;
        return orig.apply(this,args);
      };
    });
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(()=>Tessera.studio.open({name:'Still',layers:[]}));
    const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
    for(const reduced of [true,false]){
      await p.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
      await p.reload();
      await p.waitForFunction(()=>window.Tessera?.studio);
      await p.evaluate(()=>Tessera.studio.open({name:'Still',layers:[]}));
      const before=await p.evaluate(()=>window.contexts);
      await go('scenes');
      const elapsed=await p.evaluate(async()=>{
        const t=performance.now();
        const all=[...document.querySelectorAll('.cards .still')];
        if(all.length<8)throw new Error('Empty gallery');
        const ok=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===0&&x>89);
        while(!all.every(ok)){
          if(performance.now()-t>4000)throw new Error('Missing posters');
          await new Promise(resolve=>requestAnimationFrame(resolve));
        }
        return Math.round(performance.now()-t);
      });
      assert.equal(await p.evaluate(()=>window.contexts),before,'should not start GL for posters');
      if(process.env.SHOTS&&!reduced)await p.screenshot({path:path.join(dir,browser+'-posters.png')});
      const card=i=>p.locator('[data-example="'+i+'"]');
      await card(1).hover();
      if(reduced){
        await p.waitForTimeout(300);
        assert.equal(await p.locator('.cards .live').count(),0);
      }else{
        await card(1).locator('.live').waitFor();
        await card(0).hover();
        await card(0).locator('.live').waitFor();
        assert.equal(await p.locator('.cards .live').count(),1);
        assert.equal(await p.evaluate(()=>window.contexts),before+1);
      }
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('.cards .live:visible').count(),0);
      console.log('PASS',browser,reduced?'still':'hover',elapsed+' ms from click receipt to all posters, no extra WebGL contexts');
    }
    await p.emulateMedia({reducedMotion:'reduce'});
    await go('scenes');
    for(const width of [320,390,500,642,667,701,820,914,1366]){
      await p.setViewportSize({width,height:750});
      const [play,close]=await p.evaluate(()=>['#gallery-film','.heading [data-go=close]'].map(id=>{
        const r=document.querySelector(id).getBoundingClientRect();
        return [r.left,r.right,r.width,r.y+r.height/2];
      }));
      assert.ok(play[0]>0 && play[2]>20 && play[1]<=close[0] && close[1]<=width && close[2]<55 &&
        Math.abs(play[3]-close[3])<=3,JSON.stringify({width,play,close}));
      if(process.env.SHOTS&&width===390)await p.screenshot({path:path.join(dir,browser+'-posters-mobile.png')});
    }
    await p.click('.heading [data-go=close]');
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
