'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {PNG}=require('pngjs');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera;
const w=320,h=180,bg='#102040',base={duration:4,background:bg,width:w,height:h};
const mask={id:'a',name:'Shape',enabled:false,shape:'disc',size:120,color:'#00ff00',opacity:.8};
const solid={id:'b',name:'Paper',shape:'rect',size:380,color:'#ff0000',matte:'a'};
const spec=(a={},b={},more=[])=>({...base,layers:[{...mask,...a},{...solid,...b},...more]});
for(const layers of [[solid],[{...mask,shape:'camera'},solid],[{...solid,matte:'b'}],[mask,{...solid,shape:'camera'}]])
  assert.throws(()=>T.project({layers}),/matte/);
const key=(field,a,b)=>[{field,time:0,value:a,ease:'linear'},{field,time:2,value:b}];
const scenes=[
  ...T.catalog.masks.map(mask_mode=>spec({},{mask_mode})),
  spec({},{count:4,mask_mix:.5}),
  spec({start:2},{}),spec({start:2},{mask_mode:'lumaInvert'}),
  spec({blend:'multiply'},{keys:key('mask_mix',0,1)}),
  spec({shape:'rect',size:94,bevel:.22,rz:-16,sx:1.55,blend:'add',opacity:1,count:3,layout:'line',radius:23},
    {color:'#08ece5',blend:'screen',count:3,opacity:.6}),
  spec({shape:'cube',material:'satin',tilt:25,turn:-28,color:'#f9edfe'},
    {mask_mode:'luma',color:'#88beda',shape:'sphere',material:'chrome',size:164}),
  spec({shape:'disc',size:7,links:'chain',stroke:4.7,simulation:'string',count:62,radius:125,echoes:4,shutter:.3},
    {blend:'add',count:3}),
  spec({shape:'letters',size:76,text:'INK',lettering:'hinge',typeset:.72,color:'#ffffff'},
    {color:'#ffeab1',opacity:.7}),
  spec({shape:'ring',size:114,keys:key('x',-75,72),stroke:16,echoes:3,shutter:.46},
    {echoes:5,keys:key('y',-68,66),size:122,color:'#ffcd11',shape:'disc',shutter:.56}),
  spec({opacity:.55},{blend:'multiply',color:'#ffffff',end_color:'#ffffff'},
    [{...solid,id:'c',size:169,color:'#00ffe1',opacity:.65,blend:'screen',mask_mode:'alphaInvert'}]),
  spec({matte:'b',opacity:.35},{count:4,mask_mode:'alphaInvert'}),
  spec({opacity:1,color:'#ff9900',blend:'add'},{mask_mix:0}),
  spec({shape:'disc',size:117,opacity:.83},{count:9,layout:'ring',radius:59,size:93,blend:'add',opacity:.35}),
  spec({shape:'star',size:153,rz:18},{mask_mode:'lumaInvert',opacity:.76},[{id:'cam',shape:'camera',scale:1.17,rx:11}]),
  spec({shape:'sphere',material:'chrome',size:122},{mask_mode:'luma',opacity:.33},[
    {...solid,id:'c',size:133,color:'#00ffe1',opacity:.65,blend:'screen',mask_mode:'lumaInvert'},
    {...solid,id:'d',size:255,color:'#11ff99',opacity:.34,mask_mode:'alpha'}
  ])
];
const cli=path.join(build,process.platform==='win32'?'tessera.exe':'tessera');
const frames=scenes.map((scene,i)=>{
  const src=path.join(dir,'matte-'+i+'.tessera');
  fs.writeFileSync(src,JSON.stringify(scene));
  const result=execFileSync(cli,['frame',src,'-','--time','1']);
  fs.writeFileSync(path.join(dir,'matte-'+i+'.png'),result);
  return PNG.sync.read(result).data;
});
const at=(buf,x,y,c=0)=>buf[4*(y*w+x)+c];
for(const [i,x,y,r] of [[0,160,90,207],[0,20,20,16],[1,160,90,153],[2,160,90,64],[3,160,90,118],
                       [4,160,90,231],[4,20,20,136],[5,160,90,16],[6,160,90,255],[7,20,20,136],[15,20,20,255]]){
  assert.ok(Math.abs(at(frames[i],x,y)-r)<=1,String([i,x,y,r,at(frames[i],x,y)]));
}
async function test(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:850}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('console',m=>{if(/GL_INVALID|GL ERROR|feedback loop/i.test(m.text()))errors.push(m.text());});
  let step='start';
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='native, direct, multisample';
    const result=await p.evaluate(async ({scenes,w,h})=>{
      const all=[],alpha=[];
      for(const software of [true,false]){
        const c=document.createElement('canvas'),out=document.createElement('canvas');
        const e=new Tessera.Engine(c,{layers:[]},{software});
        e.resize(w,h);out.width=w;out.height=h;
        const g=out.getContext('2d',{willReadFrequently:true});
        if(!software && e.kind!=='webgl2')throw new Error('need GL');
        const get=aa=>{
          e.render(1,{aa});
          if(!software&&e.backend.gl.getError())throw new Error('GL error');
          g.clearRect(0,0,w,h);g.drawImage(c,0,0);
        };
        for(const aa of software?[false]:[false,true]){
          for(const spec of scenes){
            await e.open(spec);get(aa);all.push(out.toDataURL().split(',')[1]);
          }
          const [source,top]=scenes[0].layers;
          {
            for(const mask_mode of ['alpha','luma','alphaInvert','lumaInvert']){
              await e.open({...scenes[0],transparent:true,layers:[
                {shape:'rect',size:400,color:'#0000ff',opacity:.35},source,
                {...top,mask_mode,opacity:.65}
              ]});
              get(aa);
              alpha.push([mask_mode,...g.getImageData(160,90,1,1).data,...g.getImageData(20,20,1,1).data]);
            }
          }
          if(!software){
            await e.open({...scenes[0],layers:[source,
              {...top,shape:'shader',shader:'silk',glow:.4},
              {shape:'shader',shader:'fluted',size:350,backdrop:true,matte:'a',mask_mode:'alphaInvert'}]});
            get(aa);
            await e.open({...scenes[0],layers:[{...source,shape:'shader',shader:'plates',backdrop:true},top]});
            get(aa);
          }
        }
        e.dispose();
      }
      return {all,alpha};
    },{scenes,w,h});
    const diff=result.all.map((s,i)=>{
      const bytes=Buffer.from(s,'base64'),pixels=PNG.sync.read(bytes).data,ref=frames[i%frames.length];
      let mae=0;
      for(let j=0;j<pixels.length;j++)mae+=Math.abs(pixels[j]-ref[j]);
      mae/=pixels.length;
      if(mae>1)fs.writeFileSync(path.join(dir,browser+'-matte-'+i+'.png'),bytes);
      return +mae.toFixed(5);
    });
    for(const [kind,j,lim] of [['CPU',0,.02],['WebGL',1,1.3],['MSAA',2,1.5]]){
      const sub=diff.slice(j*frames.length,(j+1)*frames.length);
      console.log(browser,kind,'maximum mean absolute error',Math.max(...sub));
      assert.ok(Math.max(...sub)<lim,JSON.stringify(sub));
    }
    if(process.env.DEBUG_MATTE)console.log(JSON.stringify(result.alpha));
    for(const [mode,r,g,blue,a,r2,g2,b2,a2] of result.alpha){
      let k=.8*(mode.startsWith('luma')?.7152:1);
      const inv=mode.endsWith('Invert');
      if(inv)k=1-k;
      const expected=k=>Math.round(255*(.35+.65*.65*k));
      assert.ok(Math.abs(a-expected(k))<=2,String([mode,'alpha',a,expected(k)]));
      assert.ok(Math.abs(a2-expected(+inv))<=2,String([mode,'alpha',a2,expected(+inv)]));
      assert.ok(Math.abs(r*a/255-k*.65*255)<3);
      assert.ok(Math.abs(blue*a/255-.35*(1-.65*k)*255)<3);
    }
    step='inspector';
    await p.evaluate(s=>Tessera.studio.open(s),{...base,layers:[{...mask,enabled:true},{...solid,matte:''}]});
    await p.locator('[data-group=masking] summary').click();
    await p.locator('[data-pick=matte]').selectOption('a');
    assert.equal((await read()).layers[0].enabled,false);
    await p.locator('[data-pick=mask_mode]').selectOption('lumaInvert');
    assert.equal((await read()).layers[1].mask_mode,'lumaInvert');
    await p.locator('[data-meta=matteVisible]').check();
    assert.notEqual((await read()).layers[0].enabled,false);
    await go('editMatte');await p.keyboard.press('Delete');
    assert.ok(!(await read()).layers[0].matte);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[1].matte,'a');
    step='six presets and editable text';
    await p.evaluate(s=>Tessera.studio.open(s),{width:1280,height:720,layers:[{
      name:'Ink',shape:'rect',size:790,sx:1.9,color:'#f38555'
    }]});
    await go('layer');await go('mattes');
    assert.equal(await p.locator('[data-mattecard]').count(),6);
    await p.waitForFunction(()=>[...document.querySelectorAll('.cards canvas.still')].every(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return a.some((x,i)=>i%4===0&&x>89);
    }));
    if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-mattes.png')});
    await p.locator('[data-mattecard="2"]').click();
    await p.evaluate(()=>Tessera.studio.pause());
    const state=await read();
    assert.equal(state.layers.length,2);
    assert.equal(state.layers[0].matte,state.layers[1].id);
    assert.equal(state.layers[1].shape,'letters');assert.equal(state.layers[1].enabled,false);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'raw masks, luma/alpha, inverses, traces, premultiplied transparency, live shaders, UI and undo');
  }catch(err){
    await p.screenshot({path:path.join(dir,browser+'-mattes-fail.png')}).catch(()=>{});
    console.error(browser,step,errors);throw err;
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
