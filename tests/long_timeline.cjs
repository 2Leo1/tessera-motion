'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
const dir=resolve(__dirname,'../build/editing');
async function run(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(15000);
  p.on('pageerror',err=>errors.push(err.message));
  const q=s=>p.locator(s);
  const press=s=>p.keyboard.press(s);
  const open=doc=>p.evaluate(src=>Tessera.studio.open(src),doc);
  const seek=t=>p.evaluate(t=>Tessera.studio.seek(t),t);
  const frame=()=>p.evaluate(()=>Tessera.studio.frame);
  const width=()=>q('#ruler').evaluate(r=>r.offsetWidth);
  const snap=async label=>{
    if(process.env.SHOTS){
      fs.mkdirSync(dir,{recursive:true});
      await p.screenshot({path:join(dir,browser+'-long-'+label+'.png')});
    }
  };
  let step='init';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='music video length';
    const keys=[1,21,52,61,170].map((time,i)=>({time,field:'x',value:i*10}));
    const take=[0,0,0,0,3,-.4,.4,1,7,.6,.35,0,202,-.3,.5,1,207,.32,-.21,0];
    const analyzer=Array.from({length:213*240},(_,i)=>.55+.45*Math.sin(i*.27));
    await open({name:'Pulse',duration:213,fps:60,cues:[2,12.25,172,211.25],performance:take,analyzer,layers:[
      {id:'under',start:4,end:10},{id:'main',shape:'ring',keys}]});
    const fit=await width();
    assert.ok(fit<1000&&fit>500,fit);
    for(const t of [1,2,3,4,7,10,12.25,21]){
      await press('Control+ArrowRight');
      assert.equal(await frame(),Math.round(t*60),'event at '+t);
    }
    await press('Control+ArrowLeft');assert.equal(await frame(),735);
    await seek(202);await press('z');
    assert.ok(Math.abs((await width())/12780-16)<.001);
    const windows=await p.evaluate(()=>{
      const r=document.querySelector('#ruler').getBoundingClientRect();
      const head=document.querySelector('#playhead').getBoundingClientRect();
      const width=id=>document.getElementById(id).width;
      const signal=(id,offset)=>{
        const c=document.getElementById(id),box=c.getBoundingClientRect();
        const x=Math.floor((head.x+offset-box.x)*c.width/box.width);
        return c.getContext('2d').getImageData(x,0,1,c.height).data.filter((_,i)=>i%4===3).some(v=>v>0);
      };
      return {duration:r.width,time:(head.x-r.x)/r.width*213,wave:width('waveform'),gesture:width('gestureline'),
        before:signal('gestureline',-4),after:signal('gestureline',4),sound:signal('waveform',2),
        labels:[...document.querySelectorAll('#ruler b')].map(b=>b.textContent)};
    });
    assert.ok(Math.abs(windows.time-202)<.0001);
    assert.ok(windows.wave<4000&&windows.wave===windows.gesture);
    assert.ok(windows.after&&windows.sound);
    assert.ok(windows.labels.includes('03:22:00'),'subsecond labels past minute two');
    await snap('music');
    step='pointer centered zoom';
    const ratio=await p.evaluate(()=>{
      const r=document.querySelector('#ruler'),s=document.querySelector('#sheet');
      const x=s.getBoundingClientRect().right-100;
      const time=()=>{const a=r.getBoundingClientRect();return (x-a.x)/a.width*213;};
      const before=time(),w=r.offsetWidth;
      const ev=new WheelEvent('wheel',{clientX:x,deltaY:18,ctrlKey:true,cancelable:true,bubbles:true});
      r.dispatchEvent(ev);
      return {before,after:time(),factor:r.offsetWidth/w,cancelled:ev.defaultPrevented};
    });
    assert.ok(ratio.cancelled);
    assert.ok(Math.abs(ratio.before-ratio.after)<1/60/4);
    assert.ok(Math.abs(ratio.factor-.5)<.001);
    await q('[data-time=toggle]').click();
    assert.equal(await width(),fit);
    await q('[data-time=detail]').click();
    assert.ok((await width())>200000);
    await press('Shift+z');assert.equal(await width(),fit);
    step='virtual tracks and sticky labels';
    await open({duration:213,fps:60,layers:Array.from({length:1024},(_,i)=>({
      id:'L'+i,name:'Row '+i,start:0,end:212,keys:[{time:125,field:'x',value:1}]
    }))});
    assert.equal(await q('#bars .track').count(),1024);
    assert.ok((await q('#bars .track .label').count())<35);
    await q('#sheet').evaluate(s=>{s.scrollTop=s.scrollHeight;});
    await p.waitForSelector('.track[data-id=L0] button.name');
    await q('.track[data-id=L0] button.name').click();
    assert.equal(await p.evaluate(()=>Tessera.studio.current),'L0');
    await press(']');assert.equal(await frame(),125*60);
    assert.equal(await q('.track.active .key.chosen').count(),1);
    await press('z');await snap('layers');
    assert.ok((await q('#bars .track .label').count())<35);
    await press('Control+k');await q('#searchBox').fill('Row 812');await press('Enter');
    assert.equal(await p.evaluate(()=>Tessera.studio.current),'L812');
    const row=await q('.track.active .name').boundingBox();
    assert.ok(row&&row.y>0&&row.y<800);
    step='unsorted property keys, exact stepping';
    await open({fps:60,duration:213,layers:[{id:'one',keys:[
      {field:'x',time:4,value:41},{field:'size',time:3.002,value:307},
      {field:'size',time:3.001,value:306},{field:'x',time:1,value:20}
    ]}]});
    await seek(3);
    assert.equal(await q('.value[data-field=size]').inputValue(),'306');
    await seek(2);await press(']');
    assert.equal(await q('.key.chosen').getAttribute('data-keyindex'),'2');
    assert.equal(await q('.value[data-field=size]').inputValue(),'306');
    await press(']');assert.equal(await q('.key.chosen').getAttribute('data-keyindex'),'1');
    assert.equal(await q('.value[data-field=size]').inputValue(),'307');
    step='one hour at 240 fps';
    const times=await p.evaluate(async()=>{
      const keys=Array.from({length:262144},(_,i)=>({field:'x',time:(3*i+1)/240,value:i%96}));
      const s=Tessera.studio,begin=performance.now();
      await s.open({name:'Full hour',width:320,height:180,duration:3600,fps:240,layers:[{name:'Ring',shape:'ring',size:64,keys}]});
      const loaded=performance.now(),n=document.querySelectorAll('#bars .key').length;
      for(let i=0;i<20;i++)s.seek(i*170+.45);
      return {loaded:Math.round(loaded-begin),seek:+((performance.now()-loaded)/20).toFixed(2),n};
    });
    assert.ok(times.n<220);
    await seek(3141.9);await press('z');
    assert.ok(Math.abs((await width())/864000-16)<.001);
    await press(']');
    const selected=await q('.key.chosen').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return {index:+el.dataset.keyindex,x:r.x+r.width/2,y:r.y+r.height/2,head:document.querySelector('#playhead').getBoundingClientRect().x};
    });
    assert.ok(Math.abs(selected.x-selected.head)<=1.5,JSON.stringify(selected));
    assert.ok(selected.index>245000);
    assert.ok((await q('#ruler span').count())<350);
    assert.ok((await q('#bars .key').count())<250);
    await snap('hour');
    await press('ArrowRight');
    const moved=await q('#playhead').boundingBox();
    assert.ok(Math.abs(moved.x-selected.head-16)<1.5);
    step='precise large drag, cancel, undo';
    async function moveKey(cancel){
      await p.mouse.move(selected.x,selected.y);
      await p.mouse.down();
      await p.mouse.move(selected.x+16,selected.y,{steps:5});
      assert.equal(await q('.time-guide').count(),1);
      if(cancel)await press('Escape');
      await p.mouse.up();
      await p.waitForSelector('.time-guide',{state:'detached'});
    }
    const keyTime=()=>p.evaluate(i=>JSON.parse(Tessera.studio.save()).layers[0].keys[i].time,selected.index);
    await moveKey(true);
    assert.equal(await keyTime(),(selected.index*3+1)/240);
    await moveKey(false);
    assert.equal(await keyTime(),(selected.index*3+2)/240);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal(await keyTime(),(selected.index*3+1)/240);
    step='tail of long document';
    await press('End');
    assert.equal(await frame(),863999);
    const edge=await p.evaluate(()=>{
      const sheet=document.querySelector('#sheet').getBoundingClientRect();
      const h=document.querySelector('#playhead').getBoundingClientRect();
      return {visible:h.x>sheet.x+200&&h.x<sheet.right,labels:[...document.querySelectorAll('#ruler b')].map(x=>x.textContent)};
    });
    assert.ok(edge.visible&&edge.labels.includes('60:00:000'),JSON.stringify(edge));
    await press('Home');await press('z');
    assert.equal(await width(),fit);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'213s and 1h frame zoom, 1024 tracks, signals, anchors, 262144 keys and undo',times);
  }catch(e){console.error(browser,step,errors);await snap('fail');throw e;}
  finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await run(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
