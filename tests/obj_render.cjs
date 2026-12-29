// Optional browser integration test. Usage after tools/build.py:
// node tests/obj_render.cjs chromium webkit firefox
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const assert=require('node:assert/strict');
const playwright=require('playwright');
const source=fs.readFileSync(join(__dirname,'../examples/obj/iris.obj'),'utf8');
const runtime=resolve(process.env.TESSERA_JS || join(__dirname,'../build/tessera.js'));
async function run(browserName) {
  const b=await playwright[browserName].launch({
    args:browserName==='chromium'?['--enable-unsafe-swiftshader']:[],
    ...(browserName==='firefox'?{firefoxUserPrefs:{'webgl.force-enabled':true,'webgl.disabled':false}}:{})
  });
  const errors=[];
  try {
    const page=await b.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.addScriptTag({path:runtime});
    const result=await page.evaluate(async data=>{
      const T=Tessera, n=480;
      const scene={width:n,height:n,background:'#000000',
        layers:[{id:'rotor',shape:'mesh',asset:'iris',size:385,material:'satin',color:'#f9a15f',
          tilt:12,turn:-23,motion:'tumble'}],
        assets:[{id:'iris',kind:'obj',data}]};
      const make=()=>document.createElement('canvas');
      const surface=make();
      surface.width=surface.height=n;
      const ctx=surface.getContext('2d',{willReadFrequently:true});
      const logs=[];
      const frames=[];
      for(const software of [true,false]) {
        const c=make();
        const e=new T.Engine(c,scene,{software});
        await e.ready;
        e.resize(n,n);
        e.render(.25);
        ctx.drawImage(c,0,0);
        const first=ctx.getImageData(0,0,n,n).data;
        frames.push(first);
        const selected=T.pick(e,0,0,.25);
        let reason;
        try {
          await e.open({...scene,assets:[{id:'iris',kind:'obj',data:'v 0 0 0\nf 1 1 2'}]});
        } catch(err) { reason=[err.name,err.line]; }
        e.render(.8);
        ctx.drawImage(c,0,0);
        const second=ctx.getImageData(0,0,n,n).data;
        const vertices=e.assets.vertices('iris');
        e.render(.25);
        ctx.drawImage(c,0,0);
        const again=ctx.getImageData(0,0,n,n).data;
        let error=0,difference=0,painted=0;
        for(let i=0;i<first.length;i+=4) {
          error+=Math.abs(first[i]-again[i]);
          difference+=Math.abs(first[i]-second[i]);
          if (first[i]>25) painted++;
        }
        logs.push({error,difference,painted,reason,kind:e.kind,hit:selected?.id,
          length:vertices.length,glError:e.backend.gl?.getError()||0});
        e.dispose();
      }
      let diff=0;
      for(let i=0;i<frames[0].length;i+=4)diff+=Math.abs(frames[0][i]-frames[1][i]);
      return {logs,mean:diff/(n*n)};
    },source);
    assert.deepEqual(errors,[]);
    for (const log of result.logs) {
      assert.equal(log.hit,'rotor');
      assert.equal(log.error,0);
      assert.equal(log.glError,0);
      assert.equal(log.length,98*24);
      assert.ok(log.painted>15000);
      assert.ok(log.difference>500000);
      assert.deepEqual(log.reason,['ObjError',2]);
    }
    assert.ok(result.mean<2,'Mean red difference '+result.mean);
    if(process.env.REQUIRE_GL==='1') assert.equal(result.logs[1].kind,'webgl2');
    console.log('PASS OBJ',browserName,...result.logs.map(x=>x.kind),result.mean);
  } finally { await b.close(); }
}
(async()=>{
  for (const browser of process.argv.length>2?process.argv.slice(2):['chromium']) await run(browser);
})().catch(err=>{console.error(err);process.exit(1);});
