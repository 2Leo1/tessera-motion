// Start with an unmodified launch, using the same keyboard and pointer events as an artist.
'use strict';
const pw = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join,resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const out = resolve(__dirname, '../build/editing');
const src = pathToFileURL(resolve(process.env.TESSERA_STUDIO||join(out,'../Tessera.html'))).href;
fs.mkdirSync(out,{recursive:true});
async function run(host) {
  const b=await pw[host].launch({args:host==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    for(const lang of ['ru','en']){
      const p=await b.newPage({offline:true,locale:lang==='ru'?'ru-RU':'en-US',viewport:{width:1366,height:768}});
      const errors=[];
      p.on('pageerror',err=>errors.push(err.message));
      p.setDefaultTimeout(7500);
      const snap=name=>process.env.SHOTS?p.screenshot({path:join(out,host+'-'+lang+'-'+name+'.png')}):Promise.resolve();
      const state=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()));
      const click=k=>p.locator(k).first().click();
      await p.goto(src+'#still'+lang);
      await p.waitForFunction(()=>window.Tessera?.studio);
      await p.evaluate(()=>Tessera.studio.pause());
      for(const width of [741,800,860,940,981,1030,1111,1170,1171,1210,1366]) {
        await p.setViewportSize({width,height:768});
        const gap=await p.evaluate(()=>{
          const head=document.querySelector('#top'), q=s=>head.querySelector(s).getBoundingClientRect();
          return Math.min(q('#project').left-q('#begin').right,q('[data-go=story]').left-q('#project').right,
            innerWidth-q('[data-go=export]').right);
        });
        assert(gap>=-0.1, [host,width,lang,gap].join(' '));
      }
      await snap('welcome');
      await click('#begin');
      await p.waitForFunction(()=>!JSON.parse(Tessera.studio.save()).layers.length);
      assert.equal(await p.locator('#begin').isVisible(),false);
      await snap('blank');
      await click('.first-tools[data-go=pen]');
      const box=await p.locator('#canvas').boundingBox();
      const move=(u,v)=>p.mouse.move(box.x+box.width*u,box.y+box.height*v);
      await move(.18,.67);await p.mouse.down();
      for(let i=1;i<=16;i++)await move(.18+.64*i/16,.67-.42*Math.sin(i*Math.PI/16));
      await p.mouse.up();
      const line=(await state()).layers[0];
      assert(line.track&&line.path.length>0&&line.keys.filter(k=>k.field==='path_t').length===2);
      assert.equal(await p.locator('.first-tools').count(),0);
      await click('#top [data-go=scenes]');
      await click('[data-example]:has-text("Heliotrope")');
      await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).name==='Heliotrope');
      await p.evaluate(()=>Tessera.studio.pause());
      for(const [key,entry] of [['pipe','0,095'],['ripple','0,35'],['pipe','0.06'],['ripple','-0,21']]){
        const a=p.locator('input[type=number][data-field="'+key+'"]').first();
        if(!(await a.isVisible()))await a.evaluate(n=>n.closest('details').open=true);
        await a.click();await a.selectText();
        await a.pressSequentially(entry);
        await a.press('Enter');
        const want=Number(entry.replace(',','.'));
        const got=(await state()).layers.find(l=>l.name==='Porcelain')[key];
        assert(Math.abs(got-want)<.00001, [host,lang,entry,key,got].join(' '));
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',host,lang,'start, one-stroke animation, comma and point decimals, width sweep');
      await p.close();
    }
  }finally{await b.close();}
}
(async()=>{for(const t of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await run(t);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
