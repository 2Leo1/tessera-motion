'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const pw=require('playwright');
const runtime=path.resolve(process.env.TESSERA_RUNTIME||path.join(__dirname,'../build/tessera.js'));
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try{
    const page=await b.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addScriptTag({path:runtime});
    const result=await page.evaluate(async()=>{
      const T=Tessera,verify=(value,why)=>{if(!value)throw new Error(why);};
      const image=(id,color)=>{
        const c=document.createElement('canvas'),g=c.getContext('2d');
        c.width=8;c.height=8;
        g.fillStyle=color;g.fillRect(0,0,8,8);
        return {kind:'image',id,data:c.toDataURL()};
      };
      const a=image('a','#f00000'),b=image('b','#0077cc'),c=image('c','#ffcc00');
      const m={kind:'obj',id:'m',data:'v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3\n'};
      const raw={width:96,height:64,assets:[a,{...a,id:'a2'},b,m,{...m,id:'m2'}],layers:[
        {shape:'image',asset:'a2',size:44,x:-24,color:'#ffffff'},
        {shape:'image',asset:'b',size:44,x:24,color:'#ffffff'},
        {shape:'mesh',asset:'m2',decal:'a',size:24,x:-24,enabled:false}
      ]};
      let total=0,inflight=0,peak=0,models=0;
      const nativeImage=Image,decode=T.decodeObj;
      window.Image=function(){
        const img=new nativeImage();
        total++;peak=Math.max(peak,++inflight);
        for(const key of ['load','error'])img.addEventListener(key,()=>inflight--,{once:true});
        return img;
      };
      T.decodeObj=(...args)=>{models++;return decode(...args);};
      const out=document.createElement('canvas');
      const engine=new T.Engine(out,raw,{software:true});
      await engine.ready;
      engine.resize();
      const state=T.serialize(engine.scene),files=engine.assets.files;
      verify(total===2&&models===1&&peak===1,'decode once per distinct file, in sequence');
      verify(files.size===5&&files.get('a')===files.get('a2'),'image aliases');
      verify(engine.assets.vertices('m')===engine.assets.vertices('m2'),'OBJ aliases');
      verify(engine.assets.decodedBytes===8*8*4*2+3*8*4,'count decoded bytes once');
      verify(state===T.serialize(T.project(raw)),'IDs and scene must survive normalization');
      const frame=()=>{
        engine.render(0);
        const px=out.getContext('2d').getImageData(24,32,1,1).data;
        verify(px[0]===240&&px[1]===0&&px[2]===0,'real decoded sample');
        return out.toDataURL();
      };
      const first=frame();
      await engine.compile();
      verify(total===2&&models===1&&first===frame(),'recompile keeps decoded data and pixels');

      const assets=engine.assets,motion=engine.motion;
      const pending=new T.Assets();
      const obsolete=pending.load({layers:[],assets:[a,b]},motion);
      const replacement=pending.load({layers:[],assets:[c]},motion);
      await Promise.all([obsolete,replacement]);
      verify(peak===1&&pending.files.has('c')&&!pending.files.has('a'),'overlapping edits remain sequential');
      const broken=pending.load({layers:[],assets:[{...a,data:'data:image/png;base64,AAAA'}]},motion);
      const recovered=pending.load({layers:[],assets:[b]},motion);
      const updates=await Promise.allSettled([broken,recovered]);
      verify(updates[0].status==='rejected'&&updates[1].status==='fulfilled'&&pending.files.has('b'),
        'a failed decode does not block the next one');
      const old=assets.load({layers:[],assets:[c,{...b,id:'d'}]},motion);
      const fresh=assets.load(engine.scene,motion);
      await Promise.all([old,fresh]);
      verify(assets.files.get('a')===files.get('a')&&!assets.files.has('c'),'superseded load');
      const unchanged=assets.files;
      let failed=false;
      try{
        await engine.open({assets:[c,{...a,data:'data:image/png;base64,AAAA'}],layers:[]});
      }catch{failed=true;}
      verify(failed&&assets===engine.assets&&unchanged===engine.assets.files,'failed replacement is atomic');
      verify(T.serialize(engine.scene)===state&&first===frame(),'current project and canvas survive');

      // Real decode for the extra file. Account for four existing 4K square
      // textures using their dimensions without allocating 256 MiB in CI.
      const ledger=new T.Assets();
      const full=Array.from({length:4},(_,i)=>({id:'tile'+i,kind:'image',data:'existing'+i}));
      for(const row of full)ledger.files.set(row.id,{...row,image:{width:4096,height:4096}});
      await ledger.load({layers:[],assets:[...full,{...full[1],id:'alias'}]},motion);
      const committed=ledger.files;
      verify(ledger.decodedBytes===256*1024*1024,'exact memory boundary and aliases');
      let modelOverflow=false,imageOverflow=false;
      try{ledger.load({layers:[],assets:[...full,m]},motion);}
      catch(e){modelOverflow=e instanceof RangeError&&e.message.includes('256');}
      try{await ledger.load({layers:[],assets:[...full,a]},motion);}
      catch(e){imageOverflow=e instanceof RangeError&&e.message.includes('256');}
      verify(modelOverflow&&imageOverflow&&committed===ledger.files,'image and OBJ budgets preserve the old map');
      await ledger.load({layers:[],assets:[]},motion);
      verify(ledger.decodedBytes===0&&ledger.files.size===0,'release unused assets');
      verify(inflight===0&&peak===1,'decode queue drained');
      // Consecutive echoes and aliases can reuse the WASM tile. Switching
      // between an image and a mapped model must refresh its contents.
      const model={shape:'mesh',asset:'m',decal:'a',size:30,echoes:3,shutter:.3};
      await engine.open({...raw,layers:[model,{...model,asset:'m2',decal:'a2'},
        {shape:'image',asset:'b',size:20},model]});
      let textures=0,meshes=0;
      const uint=Uint8Array.prototype.set,float=Float32Array.prototype.set;
      Uint8Array.prototype.set=function(data,offset){
        if(this.buffer===motion.e.memory.buffer&&data instanceof Uint8ClampedArray)textures++;
        return uint.call(this,data,offset);
      };
      Float32Array.prototype.set=function(data,offset){
        if(this.buffer===motion.e.memory.buffer&&data===engine.assets.vertices('m'))meshes++;
        return float.call(this,data,offset);
      };
      try{
        const stats=engine.render(.6);
        verify(stats.batches===13&&textures===3&&meshes===2,'software tile reuse '+[stats.batches,textures,meshes]);
      }finally{
        Uint8Array.prototype.set=uint;
        Float32Array.prototype.set=float;
      }

      // A caption track should not force the software renderer to shape
      // every future or hidden label when allocating the current frame.
      await engine.open({width:96,height:64,layers:[
        ...Array.from({length:6},(_,i)=>({shape:'text',text:'subtitle'+i,start:i,end:i+1,size:16})),
        {id:'mask',shape:'text',text:'M',enabled:false,size:32},
        {shape:'disc',size:45,matte:'mask',start:1,end:2},
        {shape:'text',text:'hidden',enabled:false}
      ]});
      engine.render(0);
      verify(engine.assets.labels.size===1,'only the current caption');
      engine.render(1);
      verify(engine.assets.labels.size===3,'next caption and hidden matte on the cut');
      engine.dispose();
      return {images:total,peak,models};
    });
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'image and OBJ aliases, decode queue, transactional replacement and limits',result);
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.length>2?process.argv.slice(2):['chromium'])await check(name);})()
  .catch(error=>{console.error(error);process.exitCode=1;});
