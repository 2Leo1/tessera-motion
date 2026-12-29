'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pw=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));

async function test(name){
  const browser=await pw[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:960,height:620}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(pathToFileURL(source).href+'#stilltesten');
    await page.waitForFunction(()=>window.Tessera?.studio);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const backend=await page.evaluate(()=>Tessera.studio.renderer);
    if(backend!=='webgl2'){
      console.log('SKIP',name,'adaptive preview needs WebGL 2');
      return;
    }
    await page.evaluate(async()=>{
      const T=Tessera,studio=T.studio,stage=document.getElementById('canvas');
      const check=(ok,message)=>{if(!ok)throw Error(message);};
      const circle={shape:'disc',size:48,color:'#ff8a30',motion:'pulse'};
      const scene={name:'Preview',width:160,height:90,duration:8,fps:60,layers:[circle]};
      const frames=new Map(),sw=T.Software.prototype.render;
      const raf=window.requestAnimationFrame,caf=window.cancelAnimationFrame;
      const clock=Object.getOwnPropertyDescriptor(performance,'now');
      let id=0,now=performance.now(),attempts=0,warnings=[],cpu;
      // Only the editor clock is advanced here. Geometry, rendering, UI
      // actions and the downloaded PNG all use the real browser pipeline.
      Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
      window.requestAnimationFrame=fn=>{frames.set(--id,fn);return id;};
      window.cancelAnimationFrame=k=>k<0?frames.delete(k):caf.call(window,k);
      T.Software.prototype.render=function(...args){
        const result=sw.apply(this,args);
        attempts++;
        warnings.push(...result.warnings);
        return result;
      };
      function step(ms=160){
        now+=ms;
        for(const [key,fn] of [...frames])if(frames.delete(key))fn(now);
      }
      function original(label){
        check(studio.renderer==='webgl2'&&studio.previewRenderer==='webgl2',label+' renderer');
        check(studio.canvas===stage&&stage.getClientRects().length&&(!cpu||!cpu.getClientRects().length),label+' visible canvas');
      }
      function alternate(label){
        cpu=studio.canvas;
        check(studio.renderer==='webgl2'&&studio.previewRenderer==='software',label+' renderer');
        check(cpu!==stage&&cpu.getClientRects().length&&cpu.width<scene.width,label+' CPU preview');
      }
      function quality(value){
        document.getElementById('logo').click();
        document.querySelector('#popover [data-go="perf"]').click();
        document.querySelector('#popover [data-go="preview-'+value+'"]').click();
      }
      function slow(){
        studio.play();
        step(18);
        step();
        step();
      }
      try {
        await studio.open(scene);
        const initial=studio.save();
        studio.play();step(18);step();
        original('one delayed frame');
        step();alternate('two delayed frames');
        check(studio.frame===20,'preview changed the scene clock');
        studio.pause();step(17);
        original('pause');
        check(studio.canvas.width===scene.width,'paused resolution');
        slow();alternate('resume');
        quality('half');step();step();step();
        original('manual quality');
        check(studio.canvas.width===80,'manual resolution');
        quality('auto');step();step();step();
        alternate('back to auto');
        check(studio.save()===initial,'preview changed the project');
        await studio.open({...scene,name:'Replacement'});
        step(17);original('scene change');
        studio.play();
        for(let i=0;i<5;i++)step(17);
        original('normal cadence in replacement');
        // A delayed transparent scene now has a lossless alpha CPU path.
        await studio.open({...scene,transparent:true});
        slow();alternate('alpha');
        check(!stage.getClientRects().length,'visible GPU ghosts behind transparent CPU frames');
        const context=cpu.getContext('2d');
        check(!context.getImageData(0,0,1,1).data[3],'CPU corner should be transparent');
        check(context.getImageData(cpu.width>>1,cpu.height>>1,1,1).data[3]>0,'CPU layer should be visible');
        studio.pause();step(17);original('alpha pause');
        for(const [label,props] of [
          ['glow',{layers:[{...circle,glow:.75}]}],
          ['effect',{layers:[circle,{shape:'shader',shader:'fluted',backdrop:true}]}]
        ]){
          await studio.open({...scene,...props});
          attempts=0;
          slow();original(label);
          check(!attempts,label+' should not attempt a CPU frame');
        }
        // A key can introduce glow even when the authored base value is zero.
        await studio.open({...scene,layers:[{...circle,keys:[{field:'glow',time:0,value:1}]}]});
        attempts=0;warnings=[];
        slow();original('CPU warning');
        check(warnings.includes('gpuFX'),'missing real CPU warning');
        step();step();
        check(attempts===1,'repeated a rejected CPU preview');
        await studio.open(scene);
        slow();alternate('before export');
        const render=T.Engine.prototype.render;
        window.previewExports=[];
        T.Engine.prototype.render=function(t,o){
          const c=this.canvas;
          if(!c.isConnected)window.previewExports.push({
            separate:c!==stage&&c!==cpu,width:c.width,height:c.height,renderer:this.kind,aa:o.aa
          });
          return render.call(this,t,o);
        };
        document.querySelector('[data-go="export"]').click();
        step(17);
        original('export dialog');
      } finally {
        T.Software.prototype.render=sw;
        window.requestAnimationFrame=raf;
        window.cancelAnimationFrame=caf;
        if(clock)Object.defineProperty(performance,'now',clock);
        else delete performance.now;
      }
    });
    await page.locator('#format').selectOption('png');
    const [download]=await Promise.all([
      page.waitForEvent('download'),page.locator('#form button[type=submit]').click()
    ]);
    const png=fs.readFileSync(await download.path());
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[160,90]);
    assert.deepEqual(await page.evaluate(()=>window.previewExports),
      [{separate:true,width:160,height:90,renderer:'webgl2',aa:true}]);
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'adaptive preview, quality, pause, replacement, alpha, effects, CPU warning, full PNG');
  } finally {await browser.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1);});
