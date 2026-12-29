'use strict';
// A single frame across a loop seam ought to look like a single normal step.
// Check relative deltas so software and hardware can use their own rasterizers.
const {join}=require('node:path');
const fs=require('node:fs');
const types=require('playwright');
const assert=require('node:assert/strict');
const root=join(__dirname,'..');
const files=fs.readdirSync(join(root,'examples')).filter(f=>f.endsWith('.tessera')).sort();
const scenes=files.map(f=>JSON.parse(fs.readFileSync(join(root,'examples',f),'utf8')));
const name=process.env.BROWSER||'webkit';
(async()=>{
  const b=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const p=await b.newPage();
    await p.addScriptTag({path:join(root,'build/tessera.js')});
    const rows=await p.evaluate(async scenes=>{
      const c=document.createElement('canvas'),out=document.createElement('canvas');
      const engine=new Tessera.Engine(c,{layers:[]});
      engine.resize(480,270);
      out.width=240;out.height=135;
      const ctx=out.getContext('2d',{willReadFrequently:true});
      const delta=(a,b)=>{
        let n=0;
        for(let i=0;i<a.length;i+=4)n+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
        return n/a.length*4/3;
      };
      function sample(t) {
        engine.render(t,{aa:true});
        ctx.drawImage(c,0,0,out.width,out.height);
        return ctx.getImageData(0,0,out.width,out.height).data;
      }
      const values=[];
      for (const scene of scenes) {
        // A BPM hit is intentionally discontinuous on beat one. Isolate
        // motion from those accents to inspect the actual loop boundary.
        await engine.open({...scene,bpm:0});
        const dt=1/engine.scene.fps,end=engine.scene.duration;
        const a=sample(end-2*dt),b=sample(end-dt),c=sample(0),d=sample(dt);
        if(delta(c,sample(0))!==0) throw new Error(scene.name+' random seek mismatch');
        const adjacent=(delta(a,b)+delta(c,d))*.5;
        values.push({name:scene.name,adjacent,seam:delta(b,c),ratio:delta(b,c)/Math.max(adjacent,.05)});
      }
      engine.dispose();
      return values;
    },scenes);
    for(const row of rows) {
      console.log(row.name,row.adjacent.toFixed(3),'→',row.seam.toFixed(3),'ratio',row.ratio.toFixed(2));
      if(['Solar silk','China blue','Undercurrent','Synapse','Cathode','Cat & Clockwork','Heliotrope','Nocturne'].includes(row.name))
        assert.ok(row.ratio<1.6 || row.seam<.7,row.name+' is not a continuous loop');
    }
  } finally {await b.close();}
})().catch(err=>{console.error(err);process.exit(1);});
