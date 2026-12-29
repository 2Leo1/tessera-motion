'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {PNG}=require('pngjs');
const build=resolve(__dirname,'../build');
const dir=join(build,'editing');
const source=resolve(process.env.TESSERA_STUDIO||join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
const swatch=new PNG({width:64,height:64});
for(let i=0;i<64*64;i++){
  const x=i%64,y=i>>6;
  const color=y<32?(x<32?[231,51,25]:[48,210,49]):x<32?[13,33,240]:[246,197,26];
  const a=(x-32)**2+(y-32)**2<45?0:255;
  swatch.data.set([...color,a],i*4);
}
const png=PNG.sync.write(swatch);
fs.writeFileSync(join(dir,'swatch.png'),png);
const bitmap={id:'a',kind:'image',name:'CMYK',data:'data:image/png;base64,'+png.toString('base64')};
const model={id:'b',kind:'obj',name:'Proof',data:[
  'v -1 -1 0','v 1 -1 0','v 1 1 0','v -1 1 0','vt 0 0','vt 1 0','vt 1 1','vt 0 1','f 1/1 2/2 3/3 4/4'
].join('\n')};
const base={name:'Ink',width:320,height:240,duration:4,background:'#06101c',assets:[bitmap,model]};
const plain={color:'#ffffff',end_color:'#ffffff',size:192};
const scenes=[
  [{...plain,shape:'image',asset:'a'}],
  [{...plain,shape:'mesh',asset:'b',decal:'a'}],
  [{...plain,shape:'mesh',asset:'b',decal:'a',rx:34,ry:-57,rz:14}],
  [{...plain,shape:'cube',decal:'a',rx:24,ry:-45,size:134}],
  [{...plain,shape:'sphere',decal:'a',rx:24,ry:45}],
  [{...plain,shape:'letters',decal:'a',ry:20,text:'INK',lettering:'waveIn',typeset:.64,size:84}],
  [{shape:'image',asset:'a',size:165,color:'#aaeeff'},{shape:'cube',size:106,rx:25,ry:34,color:'#eef6ff',x:84}]
].map(layers=>({...base,layers}));
const cli=join(build,process.platform==='win32'?'tessera.exe':'tessera');
function run(s,i){
  const scene=join(dir,'map-'+i+'.tessera');fs.writeFileSync(scene,JSON.stringify(s));
  const result=execFileSync(cli,['frame',scene,'-','--time','1.25']);
  fs.writeFileSync(join(dir,'map-'+i+'.png'),result);
  return PNG.sync.read(result).data;
}
const natives=scenes.map(run);
function difference(a,b){
  assert.equal(a.length,b.length);
  let mae=0;
  for(let i=0;i<a.length;i++)mae+=Math.abs(a[i]-b[i]);
  return mae/a.length;
}
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1380,height:840}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  let step='start';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='orientation and arbitrary UVs';
    const data=await p.evaluate(async scenes=>{
      const output=[];
      for(const software of [true,false]){
        const c=document.createElement('canvas'),e=new Tessera.Engine(c,{layers:[]},{software});
        const pad=document.createElement('canvas');pad.width=320;pad.height=240;
        const ctx=pad.getContext('2d');
        if(!software && e.kind!=='webgl2')throw new Error('need GL');
        e.resize(320,240);
        for(const spec of scenes){
          await e.open(spec);
          e.render(1.25);
          if(!software && e.backend.gl.getError())throw new Error('GL error');
          ctx.drawImage(c,0,0);
          output.push(pad.toDataURL().split(',')[1]);
        }
        e.dispose();
      }
      return output;
    },scenes);
    const diff=data.map((url,i)=>{
      const bytes=Buffer.from(url,'base64');
      const pixels=PNG.sync.read(bytes).data;
      const idx=i%scenes.length;
      const err=difference(natives[idx],pixels);
      fs.writeFileSync(join(dir,browser+'-map-'+i+'.png'),bytes);
      if(idx<=1){
        const at=(x,y)=>Array.from(pixels.slice(4*(y*320+x),4*(y*320+x)+3));
        assert.deepEqual(at(100,60),[231,51,25]);assert.deepEqual(at(220,180),[246,197,26]);
        assert.deepEqual(at(100,180),[13,33,240]);assert.deepEqual(at(220,60),[48,210,49]);
        assert.deepEqual(at(160,120),[6,16,28]);
      }
      return +err.toFixed(5);
    });
    console.log(browser,'per channel MAE against native, software then WebGL',diff);
    for(const n of diff.slice(0,scenes.length))assert.ok(n<.01);
    for(const n of diff.slice(scenes.length))assert.ok(n<.55);
    step='surface image in Studio';
    await p.evaluate(()=>Tessera.studio.open({layers:[{shape:'cube',size:450,rx:-18,ry:29,color:'#ffffff'}]}));
    await p.locator('[data-group=colorTitle] summary').click();
    const [file]=await Promise.all([p.waitForEvent('filechooser'),p.locator('[data-go=decalImage]').click()]);
    await file.setFiles(join(dir,'swatch.png'));
    await p.waitForSelector('[data-pick=decal]');
    const state=await read();
    assert.equal(state.layers[0].decal,state.assets[0].id);
    await p.locator('[data-pick=decal]').selectOption('');
    assert.ok(!(await read()).layers[0].decal);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].decal,state.assets[0].id);
    await p.evaluate(raw=>Tessera.studio.open(raw),{...scenes[1],layers:[...scenes[1].layers,...scenes[0].layers]});
    await p.keyboard.press('Delete');
    assert.equal((await read()).assets.length,2);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'PNG sprite, OBJ, solids, type, alpha and Studio map usage');
  }catch(err){
    await p.screenshot({path:join(dir,browser+'-texture-fail.png')}).catch(()=>{});
    console.error(browser,step,errors);throw err;
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
