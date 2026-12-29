'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const types=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
const dir=resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
async function test(name) {
  const b=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  const base={name:'Ink',width:960,height:540,duration:4,fps:30,layers:[{id:'letter',shape:'disc',size:48}]};
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-'+label+'.png')});};
  const search=async q=>{
    await p.keyboard.press('Control+k');
    await p.locator('#searchBox').fill(q);
  };
  let step='start';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    const original=await read();
    step='motion ideas';
    await go('ideas');
    await p.waitForFunction(()=>[...document.querySelectorAll('.cards canvas.still')].length===6 &&
      [...document.querySelectorAll('.cards canvas.still')].every(c=>c.getContext('2d').getImageData(0,0,1,1).data[3]));
    await shot('ideas');
    await p.locator('[data-idea="0"]').click();
    await p.evaluate(()=>Tessera.studio.pause());
    assert.equal((await read()).layers.at(-1).mods.length,2);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await read(),original);
    step='colors';
    await go('ideas');await p.locator('#ideas-looks').click();await p.locator('[data-idea="4"]').click();
    await p.evaluate(()=>Tessera.studio.pause());
    assert.equal((await read()).background,'#e7ff31');
    step='search';
    await open(base);
    await search('кривая');await shot('search');await p.keyboard.press('Escape');
    await search('торнадо');
    await p.locator('#searchBox').fill('tornado');
    await p.keyboard.press('Enter');
    assert.equal((await read()).layers[0].mods[0].kind,'tornado');
    await search('радиус');
    await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(()=>document.activeElement?.dataset.field),'radius');
    await search('camera');await p.keyboard.press('Enter');
    assert.equal((await read()).layers.at(-1).shape,'camera');
    step='two languages';
    await search('английский');
    await p.locator('#searchBox').fill('language');
    await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(()=>document.documentElement.lang),'en');
    await search('камера');await p.keyboard.press('Enter');
    assert.equal((await read()).layers.filter(l=>l.shape==='camera').length,2);
    step='variations';
    for (const [shape,assign] of [['disc',{}],['text',{text:'LIVE'}],['shader',{}],['camera',{}]]){
      await open({...base,layers:[...base.layers,{shape,...assign}]});
      await go('ideas');
      await p.locator('[data-idea="2"]').click();
      const doc=await read();
      await open(doc);
      assert.equal((await read()).layers.at(-1).shape||'disc',shape);
    }
    for(const [width,height] of [[320,660],[375,780],[844,390],[920,670],[1280,720]]){
      await p.setViewportSize({width,height});
      const boxes=await p.evaluate(()=>['#tools','#top','#transport'].map(s=>{
        const el=document.querySelector(s), children=[...el.querySelectorAll(':scope>.cluster')];
        return [s,el.scrollWidth-el.clientWidth,children.at(-1).getBoundingClientRect().right-el.getBoundingClientRect().right];
      }));
      for(const row of boxes)assert.ok(row[1]<=2&&row[2]<=2,width+': '+row.join(' '));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'gallery, live variations, undo, global palette, localized search and toolbar fit');
  } catch(e) {console.error(name,step,errors);await shot('ideas-error');throw e;} finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
