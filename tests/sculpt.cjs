'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {PNG}=require('pngjs');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),build=path.join(root,'build');
const dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera,m=new T.Motion(T.project({layers:[{id:'a',layout:'sphere',count:14}]}));
const snapshot=m.sample('a',.1).instances.slice();
const triplets=p=>{
  const out=[];
  for(let i=0;i<p.length;i+=3)out.push(p[i]+' '+p[i+1]+' '+p[i+2]);
  return out.sort();
};
function cost(a,b){
  let cost=0;
  for(let i=0;i<a.length;i++)cost+=(a[i]-b[i])**2;
  return cost;
}
for(const n of [3,65,1234,65536]){
  const a=T.cloud(m,'trefoil',n),b=T.cloud(m,'sphere',n);
  const c=T.pair(m,a,b);
  assert.deepEqual(triplets(b),triplets(c));
  assert.ok(cost(a,c)<=cost(a,b));
  assert.deepEqual(m.sample('a',.1).instances,snapshot);
  if(n<10000)assert.deepEqual(T.pair(m,a,b),c);
}
assert.throws(()=>T.pair(m,[0,0,1],[1,0]));
assert.throws(()=>T.pair(m,[0,0,1],[1,0,NaN]));
assert.throws(()=>T.cloud(m,'path',6));
assert.throws(()=>T.cloud(m,'missing',2));
m.dispose();
console.log('PASS matching, large clouds, permutation, stability, scratch restoration and validation');
const bitmap=new PNG({width:64,height:64});
for(let i=0;i<4096;i++){
  const x=i%64,y=i>>6;
  bitmap.data.set([220,181,135,(x-32)**2+(y-32)**2<21*21?255:0],i*4);
}
const image={name:'disc.png',mimeType:'image/png',buffer:PNG.sync.write(bitmap)};
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:810}});
  p.setDefaultTimeout(7500);
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-cloud-'+label+'.png')});};
  const open=async()=>{await go('layer');await go('sculpt');};
  const submit=async()=>{
    await p.locator('#form [type="submit"]').click();
    await p.waitForFunction(()=>!document.querySelector('dialog').open);
    await p.evaluate(()=>Tessera.studio.pause());
    return (await read()).layers.at(-1);
  };
  let step='loading';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(()=>Tessera.studio.open({name:'Tokens',layers:[]}));
    const original=await read();
    step='live preview and scrubbing';
    await open();
    await p.locator('#ink-time').fill('0.035');
    await p.waitForFunction(()=>{
      const c=document.querySelector('#ink-screen');
      return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===0&&x>89);
    });
    await shot('words');
    await p.locator('#word-a').fill('МАЙ');
    await p.locator('#word-b').fill('MAY');
    await p.locator('#ink-count').fill('2400');
    await p.locator('#ink-style').selectOption('direct');
    await p.locator('#ink-time').fill('.29');
    const words=await submit();
    assert.equal(words.name,'МАЙ → MAY');
    assert.equal(words.path.length,7200);
    assert.equal(words.path2.length,7200);
    assert.equal(words.target,'path');
    assert.ok(!words.keys.some(k=>k.field==='ry'||k.field==='scatter'));
    assert.equal(words.keys.filter(k=>k.field==='mix').length,6);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.deepEqual(await read(),original);
    step='image to shape';
    await open();
    await p.locator('#ink-source').selectOption('image');
    await p.locator('#ink-file-a').setInputFiles(image);
    await p.waitForFunction(()=>document.querySelector('#ink-open-a span').textContent==='disc.png');
    await p.locator('#ink-target').selectOption('dna');
    await p.locator('#ink-style').selectOption('fountain');
    await p.locator('#ink-time').fill('.48');
    await p.waitForTimeout(300);
    await shot('dna');
    const dna=await submit();
    assert.equal(dna.target,'dna');assert.equal(dna.sweep,'outward');
    assert.equal(dna.path.length,10800);assert.ok(!dna.path2);
    assert.ok(dna.stagger>.3&&dna.arc_z>0);
    step='shape to image on phone';
    await p.setViewportSize({width:390,height:844});
    await open();
    await p.locator('#ink-source').selectOption('heart');
    await p.locator('#ink-target').selectOption('image');
    await p.locator('#ink-file-b').setInputFiles(image);
    await p.waitForFunction(()=>document.querySelector('#ink-open-b span').textContent==='disc.png');
    await p.locator('#ink-time').fill('.025');
    await p.waitForTimeout(250);
    await shot('phone');
    assert.ok(await p.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1;}));
    const phone=await submit();
    assert.equal(phone.path.length,10800);assert.equal(phone.path2.length,10800);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'bilingual text, preview, image to DNA, timing, phone and undo');
  }catch(err){
    await p.screenshot({path:path.join(dir,browser+'-cloud-fail.png')}).catch(()=>{});
    console.error(browser,step,errors);throw err;
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
