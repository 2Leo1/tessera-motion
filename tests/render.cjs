'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const types = require('playwright');

async function run(name) {
  const browser = await types[name].launch({
    args:name==='chromium' ? ['--enable-unsafe-swiftshader'] : [],
    ...(name==='firefox'?{firefoxUserPrefs:{'webgl.force-enabled':true,'webgl.disabled':false}}:{})
  });
  const errors = [];
  try {
    const page = await browser.newPage({viewport:{width:960,height:540}});
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (process.env.DEBUG_GL) console.log(m.text().slice(0,200)); if (m.type()==='error') errors.push(m.text()); });
    await page.setContent('<style>*{margin:0}canvas{display:block;width:480px}</style>');
    await page.addScriptTag({path:path.resolve(__dirname,'../build/tessera.js')});
    const result = await page.evaluate(async () => {
      const T=Tessera, scene={width:960,height:540,background:'#13121c',layers:[
        {shape:'disc',layout:'torus',motion:'orbit',count:350,size:5,links:'chain',
          stroke:1,color:'#80cfff',end_color:'#887aed',flatness:0.66,radius:420},
        {shape:'ring',layout:'ring',radius:173,count:10,size:58,stroke:3,echoes:4,motion:'orbit'},
        {shape:'sphere',material:'satin',x:-260,y:120,size:150},
        {shape:'cube',material:'chrome',tilt:40,turn:40,x:245,y:-130,size:120},
        {shape:'text',color:'#f9fafb',size:48,text:'TESSERA'}
      ]};
      const logs=[];
      for (const software of [true,false]) {
        const c = document.body.appendChild(document.createElement('canvas'));
        const eng = new T.Engine(c,scene,{software});
        await eng.ready;
        eng.resize();
        for (const s of Object.keys(T.glsl).filter(k=>k.endsWith('.toy'))) {
          if (eng.kind==='webgl2') eng.backend.shader(T.glsl[s]);
        }
        const scratch=document.createElement('canvas');
        scratch.width=c.width;
        scratch.height=c.height;
        const ctx=scratch.getContext('2d',{willReadFrequently:true});
        function rgba() {
          ctx.clearRect(0,0,c.width,c.height);
          ctx.drawImage(c,0,0);
          return ctx.getImageData(0,0,c.width,c.height).data;
        }
        const stats=eng.render(0.75,{aa:true});
        const a=rgba();
        eng.render(2.4,{aa:true});
        const b=rgba();
        eng.render(0.75,{aa:true});
        const d=rgba();
        let delta=0,staticError=0,lit=0;
        for (let i=0;i<a.length;i+=4) {
          delta+=Math.abs(a[i]-b[i]);
          staticError+=Math.abs(a[i]-d[i]);
          if (a[i+1]>80) lit++;
        }
        const log={kind:eng.kind,stats,lit,delta,staticError};
        if (eng.kind==='webgl2') {
          const source='void mainImage(out vec4 c, in vec2 p){ c=vec4(0.,1.,0.,1.); }';
          await eng.open({...scene,layers:[{shape:'shader',size:1200,source}]});
          log.safe=eng.render(0).warnings.includes('shaderPermission');
          eng.useShader(source);
          eng.render(0);
          log.green=rgba()[1];
          try { eng.useShader('not a shader'); } catch { log.rejected=true; }
          for (const shape of T.catalog.shapes.slice(0,18)) {
            await eng.open({...scene,layers:[{shape,material:'glass',size:320,tilt:23,ry:27}]});
            eng.render(0);
          }
          await eng.open({...scene,bloom:.5,mirror:5,fringe:2,grain:.25,
            layers:[...scene.layers,{shape:'shader',shader:'riso',size:840}]});
          eng.render(.5,{aa:true});
          log.error=eng.backend.gl.getError();
          await eng.open(scene);
          eng.render(0.75,{aa:true});
        }
        logs.push(log);
        eng.dispose();
      }
      return logs;
    });
    if (process.env.SHOTS) {
      fs.mkdirSync(process.env.SHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.SHOTS,'comparison-'+name+'.png'),clip:{x:0,y:0,width:480,height:540}});
    }
    assert.equal(result[0].kind,'software');
    for (const x of result) {
      assert.equal(x.staticError,0,'Seek dependence in ' + x.kind);
      assert.ok(x.lit>8000 && x.lit<300000);
      assert.ok(x.delta>100000);
      assert.equal(x.stats.batches,9);
      if (x.kind==='webgl2') {
        assert.ok(x.safe && x.rejected);
        assert.equal(x.green,255);
        assert.equal(x.error,0);
      }
    }
    if (process.env.REQUIRE_GL==='1') assert.equal(result[1].kind,'webgl2');
    assert.deepEqual(errors,[]);
    console.log('PASS',name,...result.map(x=>x.kind+' '+x.lit+' lit pixels'));
  } finally { await browser.close(); }
}
(async () => {
  for (const name of process.argv.length>2?process.argv.slice(2):['chromium']) await run(name);
})().catch(err=>{console.error(err);process.exit(1)});
