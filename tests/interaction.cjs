'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(__dirname,'../build/Tessera.html'));
const dir=path.resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
const base={name:'Impulse',width:960,height:540,duration:12,fps:60,layers:[
  {id:'seed',shape:'cube',name:'Seed',size:64,color:'#ffb36b',ry:20,rx:25}
]};
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1380,height:910},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(20000);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-'+label+'.png')});};
  let step='init';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open(base);
    const pristine=await read();
    const r=await p.locator('#view').boundingBox();
    const move=(x,y,n=1)=>p.mouse.move(r.x+r.width*x,r.y+r.height*y,{steps:n});
    const arm=async()=>{
      await p.click('#form button[type=submit]');
      await p.waitForSelector('body.performing');
    };
    const idle=()=>p.waitForSelector('body:not(.performing)');
    step='cancel a binding';
    await p.keyboard.press('i');
    assert.equal(await p.inputValue('#gesture-target'),'follow');
    await arm();await move(.72,.26);await p.mouse.down();
    await move(.77,.45,4);await p.keyboard.press('Escape');await p.mouse.up();await idle();
    assert.deepEqual(await read(),pristine);
    step='take';
    await p.click('#transport button[data-go=perform]');
    await p.selectOption('#gesture-target','turn');await arm();
    await move(.12,.67);await p.mouse.down();
    await move(.62,.27,7);await p.waitForTimeout(82);await shot('gesture');
    await p.mouse.up();await move(.83,.69,4);await p.waitForTimeout(70);
    await p.mouse.down();await move(.38,.72,5);await p.mouse.up();
    await p.keyboard.press('Space');await idle();
    const first=await read();
    assert.equal(first.layers[0].bindings.length,3);
    const data=first.performance;
    assert.ok(data.length>=20);assert.equal(data.length%4,0);
    assert.ok(Math.abs(data[1]+.76)<.01 && Math.abs(data[2]-.34)<.01);
    assert.equal(data[0],0);assert.equal(data[3],1);assert.equal(data.at(-1),0);
    let transitions=0;
    for(let i=4;i<data.length;i+=4){
      assert.ok(data[i]>data[i-4]);transitions+=data[i+3]!==data[i-1];
    }
    assert.equal(transitions,3);
    assert.ok(await p.isVisible('#gestureline'));
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await read(),pristine);
    await p.evaluate(()=>Tessera.studio.redo());
    assert.deepEqual(await read(),first);
    step='rerecord from here';
    const splice=Math.ceil(data.at(-4)+1);
    await p.evaluate(t=>Tessera.studio.seek(t),splice);
    await p.keyboard.press('i');
    assert.equal(await p.inputValue('#gesture-target'),'existing');
    await p.check('#gesture-here');
    await shot('gesture-rerecord');
    await arm();await move(.7,.5);await p.keyboard.press('Enter');
    await p.waitForTimeout(40);await move(.4,.1,4);await p.click('#performance-stop');
    await idle();
    const second=await read(),intro=second.performance;
    assert.equal(second.layers[0].bindings.length,3);
    assert.ok(intro.length>data.length);
    assert.deepEqual(intro.slice(0,data.length),data);
    assert.ok(intro[data.length]<=splice);
    assert.equal(intro[data.length+4],splice);
    step='erase undo redo';
    await p.keyboard.press('i');await p.click('#gesture-erase');
    assert.ok(!(await read()).performance);
    assert.equal((await read()).layers[0].bindings.length,3);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await read(),second);
    await p.evaluate(()=>Tessera.studio.redo());
    assert.ok(!(await read()).performance);
    step='auto-stop';
    await open({...base,duration:.25});
    await p.keyboard.press('i');await arm();await move(.5,.4);await p.mouse.down();await idle();await p.mouse.up();
    assert.equal((await read()).performance.at(-4),.25);
    assert.equal((await read()).performance.at(-1),0);
    step='empty';
    await open({layers:[]});
    await p.keyboard.press('i');
    assert.equal(await p.locator('#gesture-target').count(),0);
    await p.keyboard.press('Escape');
    step='playback clock';
    const result=await p.evaluate(async base=>{
      const T=Tessera,performance=[0,-1,.1,0,.2,0,.25,.5,.6,1,1,1,1,-1,0,0];
      const e=new T.Engine(document.createElement('canvas'),{...base,performance},{software:true});
      await e.ready;
      const read=t=>{e.motion.input(t);return Array.from(e.motion.signals.slice(4,7)).map(v=>+v.toFixed(5)+0);};
      const recorded=read(.2);
      e.pointer(-.25,.25,true);
      const frozen=read(.2);
      e.liveInput(true);
      const live=read(.2);
      e.liveInput(false);
      const back=read(.2);
      const points=[.65,.4,.15,-1,1,.199999999999].map(read);
      const compact=T.reducePerformance(e.motion,performance);
      const invalid=[[1],[0,1,0,0,0,1,1,1],[0,1,-2,0],[0,0,0,2],[0,null,0,0],[-1,0,0,0],[1,0,0,0,0,0,0,0]];
      for(const path of invalid){
        let caught=false;
        try{T.project({layers:[],performance:path});}catch{caught=true;}
        if(!caught)throw Error('Accepted '+JSON.stringify(path));
      }
      e.dispose();
      return {recorded,frozen,live,back,points,performance,compact};
    },base);
    assert.deepEqual(result.recorded,[0,.25,.5]);
    assert.deepEqual(result.frozen,result.back);
    assert.deepEqual(result.back,result.recorded);
    assert.deepEqual(result.live,[-.25,.25,1]);
    assert.deepEqual(result.compact,result.performance);
    assert.deepEqual(result.points,[[.75,.875,1],[.5,.625,.5],[-.25,.2125,0],[0,0,0],[-1,0,0],[0,.25,0]]);
    step='gallery';
    await p.keyboard.press('g');await p.waitForSelector('[data-example="11"]');await shot('twelve');
    await p.click('[data-example="11"]');
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).name==='Moon jelly');
    await p.keyboard.press('i');
    assert.equal(await p.inputValue('#gesture-target'),'existing');
    await arm();await move(.32,.45);await p.mouse.down();await move(.68,.53,5);await shot('jelly-press');
    await p.mouse.up();await p.keyboard.press('Space');await idle();
    assert.ok((await read()).performance.length>=8);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'record, cancel, trim, undo, pressure, restore live input, auto-stop, gesture validation and Moon jelly');
  }catch(e){
    console.error(browser,step,errors,await p.locator('#status').textContent());
    await shot('gesture-error');throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await check(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
