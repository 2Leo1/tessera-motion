'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const runtime=path.resolve(process.env.TESSERA_RUNTIME||path.join(__dirname,'../build/tessera.js'));
const examples=path.join(__dirname,'../examples');
const scenes=fs.readdirSync(examples).filter(file=>file.endsWith('.tessera')).sort()
  .map(file=>JSON.parse(fs.readFileSync(path.join(examples,file),'utf8')));
assert.ok(scenes.length);

async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try{
    const page=await b.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addScriptTag({path:runtime});
    const result=await page.evaluate(async scenes=>{
      const T=Tessera,verify=(ok,why)=>{if(!ok)throw new Error(why);};
      function fail(run,reason,id){
        try{run();}
        catch(e){
          verify(e instanceof T.PreviewLimit&&e instanceof RangeError&&
            e.cost===reason&&e.actual>e.limit&&e.layer===id&&e.label,
            'Expected '+reason+' from '+id+', received '+e+' @'+e.layer);
          return;
        }
        throw new Error('Expected to stop '+id+' before '+reason);
      }
      const hd={width:1920,height:1080},large={width:7680,height:4320};
      const canvas=document.createElement('canvas');
      const engine=new T.Engine(canvas,{layers:[]},{software:true});
      await engine.ready;
      // Use the real sampler, mesh detail, transforms and title atlases. Do
      // not allocate or render large framebuffers in this test.
      let phases=0;
      for(const scene of scenes){
        await engine.open(scene);
        const {motion,assets}=engine;
        for(let i=0;i<16;i++){
          const budgets=['software','webgl2'].map(kind=>new T.PreviewBudget(engine.scene,hd,kind));
          const masks={
            begin:(mode,amount,reuse,layer)=>budgets.forEach(b=>b.mask(layer,reuse)),
            cover(){},end(){}
          };
          motion.each(i*engine.scene.duration/16,s=>{
            const geo=T.geometry(motion,assets,s,'auto');
            for(const budget of budgets)budget.take(motion,assets,s,geo);
          },{masks});
          phases++;
        }
      }
      for(const scale of [0,-1,Infinity,NaN,'2']){
        let invalid=false;
        try{new T.PreviewBudget(engine.scene,hd,'software',scale);}
        catch(e){invalid=e instanceof RangeError;}
        verify(invalid,'invalid budget scale '+scale);
      }
      // A project may place many copies of a dense model. Test the default
      // threshold on the resulting stream, never submit it to a rasterizer.
      await engine.open({layers:[{id:'dense',shape:'knot',layout:'spiral',count:5000,size:2}]});
      const {motion,assets}=engine;
      const shot=motion.sample('dense',.55),geo=T.geometry(motion,assets,shot,'fast');
      const measure=scale=>new T.PreviewBudget(engine.scene,hd,'webgl2',scale).take(motion,assets,shot,geo);
      fail(()=>measure(1),'vertices','dense');
      measure(2);
      fail(()=>T.pick(engine,0,0,.55,{budget:new T.PreviewBudget(engine.scene,hd,'pick')}),'vertices','dense');
      engine.dispose();

      const exercised=[];
      for(const software of [true,false]){
        const c=document.createElement('canvas');
        const e=new T.Engine(c,{layers:[]},{software});
        await e.ready;
        e.resize(128,72);
        if(!software)verify(e.kind==='webgl2','WebGL 2 unavailable');
        exercised.push(e.kind);
        const run=options=>T.preview(e.backend,e.motion,e.assets,.65,options);
        const save=()=>T.serialize(e.scene);

        // A smaller allowance lets a modest scene exercise the retry and
        // compare it to regular rendering without any large test draw.
        await e.open({layers:[{shape:'torus',count:6,size:70,layout:'ring',radius:300,
          material:'satin',echoes:2,shutter:.16,motion:'orbit'}]});
        const saved=save(),stats=run({budgetScale:1/32});
        verify(stats.warnings.includes('previewReduced')&&stats.batches===1&&save()===saved,
          'one reduced frame, scene retained');
        const raw=e.render(.65),full=run({budgetScale:2});
        verify(raw.batches===3&&full.batches===raw.batches&&!full.warnings.includes('previewReduced'),
          'ordinary output untouched, interactive override works');

        await e.open({width:320,height:180,layers:[{id:'ink',shape:'rect',count:100,size:600}]});
        const ink=save();
        fail(()=>run({budgetScale:.01}),'coverage','ink');
        verify(save()===ink&&run().batches===1,'preserved after overdraw');

        const source={id:'window',enabled:false,shape:'disc',size:10};
        const targets=Array.from({length:8},(_,i)=>({id:'layer'+i,shape:'rect',size:14,matte:'window'}));
        await e.open({...hd,layers:[source,...targets]});
        const high=new T.PreviewBudget(e.scene,large,e.kind);
        // Initial draw covers two screens, each further resolve costs one.
        const first=Math.floor(high.limits.masks/(large.width*large.height))-1;
        fail(()=>e.render(.65,{budget:high}),'masks',targets[first].id);
        const normal=new T.PreviewBudget(e.scene,c,e.kind);
        const recovered=e.render(.65,{budget:normal});
        verify(recovered.batches===targets.length+1&&normal.masks===9*c.width*c.height,
          'hidden matte sampled once, every resolve counted, rendering restored');

        // Variable-width atlases and solid text can both leave their unit box.
        // Alternate animated and completed titles to exercise the shared arena.
        await e.open({...hd,layers:[
          {id:'flow',shape:'letters',size:55,text:'WIDE TITLE',lettering:'waveIn',typeset:.56},
          {id:'wide',shape:'text',size:55,text:'W W W W W W',lettering:'hinge',typeset:1},
          {id:'rest',shape:'letters',size:55,text:'WIDE TITLE'}
        ]});
        const measureTitles=()=>{
          const areas=[];
          for(const id of ['flow','wide','flow','rest']){
            const budget=new T.PreviewBudget(e.scene,hd,e.kind);
            const s=e.motion.sample(id,.65),geo=T.geometry(e.motion,e.assets,s,'auto');
            budget.take(e.motion,e.assets,s,geo);
            areas.push(budget.coverage);
          }
          return areas;
        };
        const a=measureTitles();
        verify(a[0]>0&&a[0]===a[2]&&a[0]!==a[3]&&a[1]>2*55**2&&a[3]>2*55**2,
          'dynamic and resting bounds '+a);
        const pixels=()=>c.toDataURL();
        e.render(.65);
        const before=pixels();
        run();
        verify(before===pixels(),'guard changed title pixels');
        const gl=e.backend.gl;
        verify(!gl||gl.getError()===gl.NO_ERROR,'WebGL state');
        e.dispose();
      }
      return {phases,exercised};
    },scenes);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'FHD scene budgets, picks, fallback, 8K matte estimates and titles',result);
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.length>2?process.argv.slice(2):['chromium'])await check(name);})()
  .catch(error=>{console.error(error);process.exitCode=1;});
