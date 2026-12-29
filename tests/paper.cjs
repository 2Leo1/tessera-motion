// Check alignment of the tracing layer against independently placed marks.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'build/editing');
const src=path.resolve(process.env.TESSERA_STUDIO||path.join(root,'build/Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
const dot=(x,y)=>({strokes:[[x,y,1]]});
const paper={width:640,height:360,duration:3,background:'#131722',layers:[
  {id:'reference',shape:'rect',size:23,color:'#fd5206',x:44,y:28},
  {id:'drawing',shape:'sketch',name:'Flight',size:240,x:44,y:-32,rz:90,pose:1,nib:.4,
    hold_cels:true,loop_cels:true,keys:[1,2,3,4,5,6,7].map((value,i)=>({time:i*.5,field:'pose',value,ease:'hold'})),
    cels:[dot(.5,0),dot(-.5,0),dot(0,.3)],color:'#62fe82'}
]};
async function test(browser,soft=false){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({offline:true,viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const errors=[];
  let phase='';
  try {
    p.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
    p.setDefaultTimeout(7500);
    const q=s=>p.locator(s).first();
    const draw=q('#ipad-draw'),plate=q('#ipad-plate');
    const step=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const click=async selector=>{phase=selector;await q(selector).click();await step();};
    const pad=s=>click('#ipad-'+s);
    const save=()=>p.evaluate(()=>Tessera.studio.save());
    const pixels=()=>plate.evaluate(c=>{
      const ctx=c.getContext('2d',{willReadFrequently:true});
      const a=ctx.getImageData(0,0,c.width,c.height).data;
      let n=0,x=0,y=0,ink=0,empty=0;
      for(let j=0;j<a.length;j+=4){
        if(!a[j+3])empty++;
        if(a[j+1]>178&&a[j+1]>a[j]*1.3)ink++;
        if(a[j]>220&&a[j+1]<110&&a[j+2]<40){
          n++;x+=j/4%c.width+.5;y+=Math.floor(j/4/c.width)+.5;
        }
      }
      return {x:x/n/c.width,y:y/n/c.height,ink,empty,n};
    });
    const check=async(x,y,hasGhost)=>{
      const r=await pixels();
      assert(Math.abs(r.x-x)<.004&&Math.abs(r.y-y)<.004&&r.n>50,JSON.stringify({x,y,r}));
      assert.equal(!!r.ink,hasGhost);
      return r;
    };
    await p.goto(pathToFileURL(src).href+'#stillen'+(soft?'software':''));
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(doc=>Tessera.studio.open(doc),paper);
    await step();
    const base=await save();
    await click('#inspector [data-go=editInk]');
    await pad('reference');
    assert(await plate.isVisible());
    // rz=90 maps x=.5 into (0,+60). The target drawing must not occlude the mark.
    await check(.5+.25*.94,.5,false);
    await pad('reference');
    assert(!(await plate.isVisible()));
    for(const [width,height] of [[375,667],[667,375],[844,390],[932,430]]){
      phase=width+' x '+height;
      await p.setViewportSize({width,height});await step();
      const bounds=await draw.boundingBox();
      const footer=await q('.ipad-footer').boundingBox();
      const extra=await q('#dialog').evaluate(n=>n.scrollWidth-n.clientWidth);
      assert(Math.abs(bounds.height-bounds.width)<2&&bounds.y>=0&&bounds.y+bounds.height<=footer.y+1&&extra<2,
        JSON.stringify({width,bounds,footer,extra}));
      if(process.env.SHOTS&&width===667)await p.screenshot({path:path.join(dir,browser+'-ink-landscape.png')});
    }
    await p.setViewportSize({width:1280,height:720});
    await click('#dialog .heading [data-go=close]');
    assert.equal(await save(),base);
    // A new centered layer can show the entire composition, including the previous drawing.
    await p.keyboard.press('k');await step();await pad('reference');await pad('full');
    const r=await pixels();
    assert(r.ink>0&&r.empty>0&&r.n===0,'new artwork should include the drawing on top of its reference '+JSON.stringify(r));
    await click('#dialog .heading [data-go=close]');
    // The full stage omits the edited drawing, and restores normal visibility on cancel.
    await p.evaluate(doc=>{doc.layers.pop();return Tessera.studio.open(doc);},paper);
    await p.keyboard.press('k');await step();await pad('reference');await pad('full');
    const wide=await check(.5+.94*44/640,.5+.94*28/640,false);
    assert(wide.empty>150000,'short side must have empty space outside the frame');
    await click('#dialog .heading [data-go=close]');
    await p.evaluate(doc=>Tessera.studio.open(doc),paper);
    const select=q('select[data-pick=shape]');
    await select.selectOption('disc');await step();
    const stored=await save();
    await p.evaluate(s=>Tessera.studio.open(s),stored);
    await select.selectOption('sketch');await step();
    assert.deepEqual(JSON.parse(await save()).layers.at(-1).cels,paper.layers[1].cels);
    await p.evaluate(()=>Tessera.studio.seek(1.5));await step();
    assert.match(await q('#cel-counter').textContent(),/1 \/ 3.*2$/);
    await click('#inspector [data-go=editInk]');
    await click('[data-cel="2"]');
    await q('#ipad-seek').evaluate(e=>{e.value='.12';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await step();
    assert.equal(await q('[data-cel="0"]').getAttribute('aria-pressed'),'true');
    await pad('delete');await pad('apply');
    const kept=JSON.parse(await save()).layers.at(-1);
    assert.deepEqual(kept.cels,paper.layers[1].cels.slice(1));
    assert.deepEqual(kept.keys.map(k=>k.value),[1,2,3,4,5]);
    // A long strip must keep the actual pose in sight even while scrubbing on a phone.
    await click('#inspector [data-go=editInk]');
    await p.setViewportSize({width:375,height:667});
    for(let i=0;i<9;i++)await pad('copy');
    const onStrip=()=>q('#ipad-strip').evaluate(strip=>{
      const active=strip.querySelector('[aria-pressed=true]');
      const a=active.getBoundingClientRect(),b=strip.getBoundingClientRect();
      return {pose:+active.dataset.cel,visible:a.left>=b.left-1&&a.right<=b.right+1};
    });
    assert((await onStrip()).visible);
    await q('#ipad-seek').evaluate(e=>{e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await step();
    assert.deepEqual(await onStrip(),{pose:0,visible:true});
    await q('#ipad-seek').evaluate(e=>{e.value='.45';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await step();
    const current=await onStrip();
    assert(current.visible&&current.pose>=7,JSON.stringify(current));
    await p.setViewportSize({width:330,height:667});await step();
    assert.deepEqual(await onStrip(),current);
    await click('#dialog .heading [data-go=close]');
    // Enter at t=1 s, scrub, draw, and return without changing stage time.
    await p.setViewportSize({width:1280,height:720});
    await p.evaluate(async doc=>{
      doc.layers[0].keys=[{time:0,field:'y',value:-32,ease:'linear'},{time:3,field:'y',value:88}];
      await Tessera.studio.open(doc);
      Tessera.studio.seek(1);
    },paper);
    await step();
    await click('#inspector [data-go=editInk]');
    await pad('reference');
    const atTime=async t=>{
      const s=await q('#ipad-time').textContent();
      assert.equal(Number.parseFloat(s),t,s);
      await check(.5+40*t*.94/240,.5,false);
    };
    await atTime(1);
    await q('#ipad-seek').evaluate(e=>{e.value='.60';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await step();await atTime(1.8);
    await pad('return');await atTime(1.8);
    await click('[data-cel="1"]');await atTime(2);
    await click('[data-cel="2"]');await atTime(2.5);
    await click('#dialog .heading [data-go=close]');
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,soft?'CPU':'GPU','aligned underlay, landscape, recovery after shape switch, held exposure editing');
  }catch(err){
    console.error(browser,phase,err.message);
    await p.screenshot({path:path.join(dir,browser+'-ink-debug.png')});
    throw err;
  }finally{await b.close();}
}
(async()=>{
  const browsers=process.argv.slice(2);
  for(const name of browsers.length?browsers:['chromium'])await test(name);
  await test(browsers[0]||'chromium',true);
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
