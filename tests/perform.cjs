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
  const base={name:'Ink',width:960,height:540,duration:12,fps:30,layers:[
    {id:'dot',shape:'disc',size:64,color:'#ffffcc',keys:[
      {field:'x',time:0,value:0,ease:'linear'},{field:'x',time:11,value:0,ease:'linear'},
      {field:'roll',time:1,value:20}
    ]}]};
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const pause=()=>p.evaluate(()=>Tessera.studio.pause());
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-'+label+'.png')});};
  let step='start';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open(base);
    await p.evaluate(()=>Tessera.studio.seek(1));
    const r=await p.locator('#view').boundingBox();
    const drag=(x,y,n=1)=>p.mouse.move(r.x+r.width*x,r.y+r.height*y,{steps:n});
    step='record';
    await go('take');await drag(.5,.5);await p.mouse.down();
    await drag(.65,.25,6);
    await p.waitForTimeout(140);await shot('take');
    await drag(.75,.35,5);await drag(.82,.75,5);
    await p.mouse.up();await pause();
    const first=await read();
    const keys=first.layers[0].keys;
    const x=keys.filter(k=>k.field==='x'),y=keys.filter(k=>k.field==='y');
    assert.ok(x.length>4&&y.length>3,'Take has independently timed keys '+JSON.stringify(keys));
    assert.ok(x.some(k=>k.time===1)&&x.some(k=>k.time===0)&&x.some(k=>k.time===11));
    assert.ok(Math.abs(y.at(-1).value-135)<1.5);
    assert.ok(Math.abs(x.at(-1).value-307.2)<1.5);
    assert.ok(keys.some(k=>k.field==='roll'&&k.time===1));
    step='undo and redo';
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].keys.length,3);
    await p.evaluate(()=>Tessera.studio.redo());
    assert.deepEqual((await read()).layers[0].keys,keys);
    step='cancel';
    await go('take');await drag(.5,.5);await p.mouse.down();await drag(.4,.1,3);
    await p.keyboard.press('Escape');await p.mouse.up();
    await p.waitForFunction(n=>JSON.parse(Tessera.studio.save()).layers[0].keys.length===n,keys.length);
    assert.deepEqual((await read()).layers[0].keys,keys);
    step='blank project';
    await open({...base,layers:[]});
    await p.keyboard.press('r');
    await drag(.2,.8);await p.mouse.down();
    await drag(.4,.5,6);await drag(.5,.5,4);await p.mouse.up();await pause();
    assert.equal((await read()).layers.length,1);
    assert.ok((await read()).layers[0].keys.length>3);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers.length,0);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'live take, timed pause, interval splicing, undo, redo, abort and blank comet');
  } catch(e) {
    console.error(name,step,errors);await shot('record-error');throw e;
  } finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
