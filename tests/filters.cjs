'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const assert=require('node:assert/strict');
const types=require('playwright');
const dir=resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
async function test(name) {
  const b=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const p=await b.newPage({viewport:{width:960,height:720}});
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await p.addScriptTag({path:join(__dirname,'../build/tessera.js')});
    const result=await p.evaluate(async scene=>{
      const T=Tessera,canvas=document.createElement('canvas'),out=document.createElement('canvas');
      const engine=new T.Engine(canvas,{layers:[]});
      if(engine.kind!=='webgl2')throw new Error('No WebGL 2');
      const gl=engine.backend.gl;
      const stats=[];
      const shot=(t,aa)=>{
        engine.render(t,{aa});
        const data=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
        const err=gl.getError();
        if(err)throw new Error('GL '+err);
        return data;
      };
      const difference=(a,b)=>{
        let n=0;
        for(let i=0;i<a.length;i++)n+=Math.abs(a[i]-b[i]);
        return n/a.length;
      };
      const filter={shape:'shader',backdrop:true,screen:true,size:1080,sx:1920/1080,shader:'fluted',color:'#94ffff',end_color:'#ffa233'};
      const id='void mainImage(out vec4 c,in vec2 p){c=texture(iChannel0,p/iResolution.xy);}';
      const invert='void mainImage(out vec4 c,in vec2 p){c=vec4(1.-texture(iChannel0,gl_FragCoord.xy/iViewport).rgb,1.);}';
      engine.useShader(id);engine.useShader(invert);
      Object.assign(scene,{bloom:0,grain:0,vignette:0});
      for(const size of [[480,270],[651,369]]){
        engine.resize(...size);
        for(const aa of [false,true]){
          await engine.open(scene);
          const baseline=shot(.57,aa);
          await engine.open({...scene,layers:[...scene.layers,{...filter,source:id}]});
          const second=shot(.57,aa);
          await engine.open({...scene,layers:[...scene.layers,{...filter,source:invert},{...filter,source:invert}]});
          const third=shot(.57,aa);
          await engine.open({...scene,layers:[...scene.layers,filter]});
          const first=shot(.57,aa);
          const moving=shot(.89,aa);
          stats.push({size,aa,identity:difference(second,baseline),dual:difference(third,baseline),impact:difference(first,baseline),
            delta:difference(first,moving),seek:difference(first,shot(.57,aa))});
        }
      }
      out.width=960;out.height=720;
      const context=out.getContext('2d');
      let j=0;
      engine.resize(480,240);
      for(const shader of ['fluted','plates','etch']){
        for(const t of [.4,2.4]){
          await engine.open({...scene,layers:[...scene.layers,{...filter,shader,p1:.25}]});
          shot(t,true);
          context.drawImage(canvas,j%2*480,Math.floor(j/2)*240);
          j++;
        }
      }
      const pic=document.createElement('canvas');pic.width=12;pic.height=8;
      const ctx=pic.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(0,0,12,8);
      ctx.fillStyle='#0000ff';ctx.fillRect(0,0,12,4);
      const source='void mainImage(out vec4 c,in vec2 p){c=vec4(texture(iChannel1,vec2(.5,.2)).r, iChannelResolution[0].y/240.,iChannelResolution[1].x/24.,1.);}';
      await engine.open({...scene,layers:[{...filter,source,asset:'src'}],assets:[{id:'src',kind:'image',data:pic.toDataURL()}]});
      engine.useShader(source);
      const channels=Array.from(shot(.5,true).slice(0,4));
      const layer={shape:'image',size:1080,sx:1920/1080/1.5,color:'#ffffff',end_color:'#ffffff',asset:'src'};
      await engine.open({...scene,layers:[layer],assets:engine.scene.assets});
      const normalPixels=shot(.5,false);
      await engine.open({...scene,layers:[{...filter,source:id,asset:'src',backdrop:false}],assets:engine.scene.assets});
      const texturePixels=shot(.5,false);
      const flip=difference(normalPixels,texturePixels);
      const bottom=normalPixels[120*4+480*32*4],top=normalPixels[120*4+480*208*4+2];
      engine.dispose();
      return {stats,channels,flip,bottom,top,image:out.toDataURL().split(',')[1]};
    },JSON.parse(fs.readFileSync(join(__dirname,'../examples/08-folio.tessera'),'utf8')));
    fs.writeFileSync(join(dir,name+'-filters.png'),Buffer.from(result.image,'base64'));
    for(const row of result.stats){
      assert.ok(row.identity<1.6&&row.dual<1.6&&row.impact>2&&row.delta>2&&row.seek===0,JSON.stringify(row));
    }
    assert.ok(result.channels[0]===255&&result.channels[1]===255&&Math.abs(result.channels[2]-128)<2,JSON.stringify(result.channels));
    assert.ok(result.flip<1 && result.bottom>245 && result.top>245,JSON.stringify([result.flip,result.bottom,result.top]));
    const url=require('node:url').pathToFileURL(resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html')));
    await p.goto(url.href+'#stilltesten');
    p.setDefaultTimeout(7500);
    await p.waitForFunction(()=>window.Tessera?.studio);
    const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
    const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
    await p.evaluate(()=>Tessera.studio.open({name:'Inputs',layers:[{shape:'disc',size:500}]}));
    await go('layer');await go('newFilter');
    assert.equal((await read()).layers[1].backdrop,true);
    await p.locator('[data-pick=shader]').selectOption('etch');
    assert.equal(await p.locator('[data-row=p1] .legend').textContent(),'Grid');
    const file=await Promise.all([p.waitForEvent('filechooser'),go('texture')]);
    await file[0].setFiles(join(dir,name+'-filters.png'));
    await p.waitForSelector('[data-pick=channel1]');
    const state=await read();
    assert.equal(state.layers[1].asset,state.assets[0].id);
    await p.locator('[data-pick=channel1]').selectOption('');
    assert.ok(!(await read()).layers[1].asset);
    await p.locator('[data-pick=channel]').selectOption('asset-'+state.assets[0].id);
    assert.ok(!(await read()).layers[1].backdrop);
    await go('editShader');
    await p.locator('#shader-source').fill('// @knobs Warp | Grain | <svg> | Rate\nvoid mainImage(out vec4 c,in vec2 p){c=texture(iChannel0,p/iResolution.xy);}');
    await p.locator('#dialog button[type=submit]').click();
    await p.locator('#dialog').waitFor({state:'hidden'});
    assert.equal(await p.locator('[data-row=p1] .legend').textContent(),'Warp');
    assert.equal(await p.locator('[data-row=p3] .legend').textContent(),'<svg>');
    const modified=await read();
    assert.match(modified.layers[1].source,/@knobs/);
    await p.reload();
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(data=>Tessera.studio.open(data),modified);
    await p.waitForSelector('#inspector .notice');
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'AA and non-AA backdrop, identity, double negative, channels, time, seek',result.stats.map(s=>s.identity.toFixed(3)));
  } finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
