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
  p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url());});
  await p.route('https://**',r=>r.abort());
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  const base={name:'Ink',width:960,height:540,duration:4,fps:30,layers:[{id:'letter',shape:'disc',size:48}]};
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-svg-'+label+'.png')});};
  let step='start';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open(base);
    step='numerical';
    const result=await p.evaluate(()=>{
      const T=Tessera,m=new T.Motion(T.project({layers:[{id:'a',x:999}]}));
      const d=T.svgDrawing(m,'M 0 0 l 50 0 m 50 0 v 50 z');
      const art=T.svgDrawing(m,'<svg xmlns="http://www.w3.org/2000/svg">'+
        '<image href="https://invalid.invalid/pixel.png"/><script>window.injected=true<\/script>'+
        '<defs><path d="M0 0L100 100Z"/></defs><rect x="1" y="3" rx="8" width="21" height="31"/>'+
        '<polyline points="0,0 40,20 10,30"/><line x2="31"/><polygon points="0,0,10,10,20,0"/>'+
        '<g transform="rotate(90 1 2) scale(2)"><path d="M20 20 H50"/></g></svg>');
      const failures=['M0 /x','M0','C0 0','M0 0','<!DOCTYPE x><svg/>','<svg><path d="not a path"/></svg>'].map(src=>{
        try { T.svgDrawing(m,src);return false; }catch{return true;}
      });
      const path=T.svg(m,'M 0 0 '+'l1 0 '.repeat(65535)).paths[0];
      const out={ends:[...d.paths[0].points],n:art.paths.length,
        closed:d.paths.map(a=>a.closed),failures,
        bytes:path.points.byteLength,retained:m.sample('a',.4).instances[3],script:!!window.injected};
      m.dispose();
      return out;
    });
    assert.deepEqual(result,{ends:[-1,-.5,0,0,-.5,0],n:5,closed:[false,true],
      failures:Array(6).fill(true),bytes:65536*3*4,retained:999,script:false});
    for(const mode of ['line','particles','comet','ride']){
      step=mode;
      await open(base);await go('layer');await go('newSvg');
      await p.locator('#file').setInputFiles(resolve(__dirname,'../examples/svg/flight.svg'));
      await p.locator('#outline-mode').selectOption(mode);
      if(mode==='line')await shot('preview');
      await p.locator('#form button[type=submit]').click();
      await p.waitForFunction(()=>!document.querySelector('dialog').open);
      await p.evaluate(()=>{Tessera.studio.seek(2);Tessera.studio.render();});
      const doc=await read(),l=doc.layers.at(-1);
      await shot(mode);
      assert.equal(doc.layers.length,{line:6,particles:2,comet:2,ride:1}[mode]);
      assert.ok(l.path.length>=12);
      if(mode==='comet'||mode==='ride')assert.ok(l.track&&l.path.length===2400);
      if(mode==='line')assert.ok(l.links==='chain'&&l.keys.length===4);
      if(mode==='particles')assert.equal(l.target,'sphere');
      await open(doc);
      assert.deepEqual(await read(),doc);
      if(name==='webkit')fs.writeFileSync(join(dir,'svg-'+mode+'.tessera'),JSON.stringify(doc));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'SVG geometry only, malformed files, 65k vertices, 4 workflows, round trip');
  } catch(e) {console.error(name,step,errors);await shot('error');throw e;} finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
