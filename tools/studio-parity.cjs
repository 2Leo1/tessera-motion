'use strict';
// Run with NODE_PATH pointing to Playwright, from the Tessera checkout.
// node studio-parity.cjs old.html new.html [webkit firefox chromium]
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const [before,after,...browsers]=process.argv.slice(2);
const examples=process.env.TESSERA_EXAMPLES||resolve('examples');
const openFile=f=>JSON.parse(fs.readFileSync(join(examples,f),'utf8'));
const pose={name:'Drag test',duration:8,fps:60,width:640,height:360,projection:'ortho',bloom:.1,layers:[
  {id:'orbit',shape:'disc',layout:'ring',motion:'orbit',radius:130,size:8,count:330,links:'rays',color:'#fa6a51',echoes:2},
  {id:'front',shape:'rect',size:128,color:'#aec4ee',keys:[{time:0,field:'x',value:0},{time:5,field:'x',value:0}]},
]};
const growth={name:'Capacity',duration:8,fps:60,width:640,height:360,layers:[
  {id:'dots',shape:'disc',layout:'ring',radius:120,count:3,size:10,color:'#f49530',
    keys:[{time:0,field:'count',value:3},{time:4,field:'count',value:3}]}
]};
async function run(b,path,reference){
  const page=await b.newPage({viewport:{width:1440,height:920},reducedMotion:'reduce'});
  page.setDefaultTimeout(20000);
  const errors=[],frames=new Map();
  page.on('pageerror',e=>errors.push(String(e)));
  const twoPaints=()=>page.evaluate(async()=>{for(let i=0;i<2;++i)await new Promise(requestAnimationFrame);});
  const read=()=>page.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const current=async()=>(await read()).layers.at(-1);
  async function capture(label){
    const value=await page.evaluate(()=>{
      const s=Tessera.studio, stats=s.render(),c=s.canvas,g=c.getContext('webgl2');
      if(!g||s.previewRenderer!=='webgl2')throw Error('Requires WebGL 2');
      const buf=new Uint8Array(c.width*c.height*4);
      g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,buf);
      if(g.getError()!==g.NO_ERROR)throw Error('WebGL readback failed');
      let binary='';
      for(let i=0;i<buf.length;i+=32768)binary+=String.fromCharCode(...buf.subarray(i,i+32768));
      return [btoa(binary),[c.width,c.height,stats?.count,stats?.vertices,stats?.segments]];
    });
    const data=Buffer.from(value[0],'base64');
    assert.ok(data.some(v=>v!==0),'blank capture '+label);
    if(reference){
      const ref=reference.get(label);
      assert.deepEqual(value[1],ref.stats,'dimensions and counts '+label);
      if(!data.equals(ref.data)){
        const index=data.findIndex((v,i)=>v!==ref.data[i]);
        throw Error(label+' image differs at byte '+index+' '+data[index]+' vs '+ref.data[index]);
      }
    }
    frames.set(label,{data,stats:value[1]});
    return data;
  }
  async function open(scene){
    await page.evaluate(async src=>{
      const s=Tessera.studio;s.pause();await s.open(src);s.pause();s.seek(1.25);
    },scene);
    await twoPaints();
  }
  async function seek(t){
    await page.evaluate(value=>Tessera.studio.seek(value),t);
    await twoPaints();
    const error=await page.evaluate(()=>{
      const s=Tessera.studio,ruler=document.querySelector('#ruler'),head=document.querySelector('#playhead');
      const duration=JSON.parse(s.save()).duration;
      return Math.abs(parseFloat(head.style.left)-ruler.offsetLeft-ruler.offsetWidth*s.time/duration);
    });
    assert.ok(error<.08,'playhead drift '+error);
  }
  async function change(field,v,final=false){
    await page.evaluate(([field,v,final])=>{
      const a=document.querySelector('input.range[data-field="'+field+'"]');
      if(!a)throw Error('missing slider '+field);
      a.value=String(v);
      a.dispatchEvent(new Event('input',{bubbles:true}));
      if(final)a.dispatchEvent(new Event('change',{bubbles:true}));
    },[field,v,final]);
    await twoPaints();
  }
  try{
    await page.goto(pathToFileURL(resolve(path)).href+'#stilltesten');
    await page.waitForFunction(()=>window.Tessera?.studio);
    await open(pose);
    const original=await current();
    const start=await capture('at rest');
    const box=await page.locator('#view').boundingBox();
    const x=box.x+box.width*.5,y=box.y+box.height*.5;
    await page.mouse.move(x,y);await page.mouse.down();
    for(const delta of [37,93,-27]){
      await page.mouse.move(x+delta,y+32,{steps:5});
      await twoPaints();
      const f=await current(),keys=f.keys.filter(k=>k.field==='x');
      assert.equal(keys.length,3,'insert once and update in place');
      assert.ok(Math.abs(keys.at(-1).value-delta*640/box.width)<2,'drag X');
      assert.ok(Math.abs(f.y-32*360/box.height)<2,'base Y');
      assert.equal(await page.locator('.track[data-id="front"] .key').count(),3,'visible timeline keys');
      assert.ok(!start.equals(await capture('drag '+delta)),'stale drag');
    }
    await page.mouse.up();
    const moved=await current();
    await page.evaluate(()=>Tessera.studio.undo());await twoPaints();
    assert.deepEqual(await current(),original,'drag undo');
    await capture('undone');
    await page.evaluate(()=>Tessera.studio.redo());await twoPaints();
    assert.deepEqual(await current(),moved,'drag redo');
    await capture('redone');
    await seek(1.25);
    await change('x',60);await capture('existing key');
    await change('x',-75,true);await capture('changed key');
    await seek(2.5);
    await change('x',85);await change('x',90,true);
    assert.equal((await current()).keys.length,4,'slider key inserted once');
    await capture('new key');
    await page.setViewportSize({width:1250,height:800});
    await seek(3.2);
    await page.click('#tracks [data-time="detail"]');await seek(4.3);
    await page.setViewportSize({width:1440,height:920});
    await twoPaints();await seek(5.5);
    await open(growth);
    for(const count of [8,225,12,171]){
      await change('count',count,count===171);
      await capture('count '+count);
      assert.equal(frames.get('count '+count).stats[2],count,'instance capacity');
    }
    for(const name of ['01-solar-silk','09-deep-listening','11-snow-line','12-moon-jelly','13-golden-current','14-kingfisher']){
      await open(openFile(name+'.tessera'));
      for(const t of [.125,2.4,6.675]){
        await seek(t);
        await capture(name+' '+t);
      }
    }
    assert.deepEqual(errors,[]);
    return frames;
  }finally{await page.close();}
}
(async()=>{
  for(const name of browsers.length?browsers:['webkit','firefox','chromium']){
    const b=await pw[name].launch({args:name!=='chromium'?[]:process.platform==='darwin'?
      ['--enable-gpu','--use-angle=metal']:['--enable-unsafe-swiftshader']});
    try{
      const baseline=await run(b,before);
      const verify=await run(b,after,baseline);
      console.log('PASS',name,'drag, undo, redo, keyed sliders, counts, timeline zoom, resize,',
        verify.size,'pixel-identical frames,',[...verify.values()].reduce((s,v)=>s+v.data.length,0),'bytes');
    }finally{await b.close();}
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
