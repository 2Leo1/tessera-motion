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
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-letters-'+label+'.png')});};
  let step='start';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open({name:'Title',width:960,height:540,layers:[]});
    step='new letters';
    await go('layer');await go('newLetters');
    await p.locator('#text-entry').fill('СВЕТ / 4');
    await p.locator('#text-entry').blur();
    const setting=p.locator('input.value[data-type-setting=extrusion]');
    await setting.fill('.55');await setting.press('Enter');
    const doc=await read();
    assert.equal(doc.layers[0].extrusion,.55);
    assert.equal(doc.layers[0].text,'СВЕТ / 4');
    await shot('ui');
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].text,'СВЕТ / 4');
    await open(doc);
    step='perspective camera, fallback and native-size picking';
    const frames=await p.evaluate(async()=>{
      const T=Tessera,results=[];
      for(const software of [true,false]){
        const spec={width:640,height:360,projection:'ortho',background:'#000000',
          layers:[{shape:'letters',id:'a',text:'OOOOO',size:84,extrusion:.25,color:'#ffffff'}]};
        const c=document.createElement('canvas'),out=document.createElement('canvas');
        const e=new T.Engine(c,spec,{software});
        await e.ready;
        e.resize();
        const stats=e.render(1);
        const outerX=(2*.90625+.34)*84;
        const pick=T.pick(e,outerX,0,1);
        out.width=c.width;out.height=c.height;
        const ctx=out.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(c,0,0);
        const bytes=ctx.getImageData(0,0,c.width,c.height).data;
        let coverage=0;
        for(let i=0;i<bytes.length;i+=4) if(bytes[i]>127)coverage++;
        const old=e.assets.title(e.scene.layers[0]);
        await e.compile();
        const shared=e.assets.title(e.scene.layers[0])===old;
        const bad={...spec,layers:[{shape:'letters',text:'x'.repeat(513)}]};
        let rejected=false;
        try{await e.open(bad);}catch{rejected=true;}
        const same=e.scene.layers[0].id==='a';
        await e.open({...spec,layers:[{shape:'letters',text:''}]});
        e.render(.17);
        await e.open({...spec,layers:[{shape:'letters',text:'Я①∃'}]});
        const warn=e.render(0).warnings.includes('letterFallback');
        results.push({kind:e.kind,stats,coverage,rejected,same,shared,warn,pick:pick?.id,err:e.backend.gl?.getError()||0});
        e.dispose();
      }
      return results;
    });
    for(const f of frames){
      assert.ok(f.rejected&&f.same&&f.warn&&f.shared&&f.err===0,JSON.stringify(f));
      assert.ok(f.coverage>3000,JSON.stringify(f));
      assert.equal(f.pick,'a');
    }
    assert.ok(Math.abs(frames[0].coverage/frames[1].coverage-1)<.05);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'Signal Mono, Cyrillic editing, perspective, cache, failure recovery and end-glyph hit',frames.map(f=>[f.kind,f.coverage]));
  } catch(e) {console.error(name,step,errors);await shot('error');throw e;} finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
