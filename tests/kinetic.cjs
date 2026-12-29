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
  const p=await b.newPage({viewport:{width:1380,height:910}});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const go=id=>p.locator('[data-go="'+id+'"]:visible').first().click();
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-kinetic-'+label+'.png')});};
  let step='start';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    step='UI';
    await open({name:'Title',width:960,height:540,layers:[
      {shape:'text',name:'Type',text:'WAVE\nВОЛНА',size:380,color:'#ffb984',end_color:'#ffe33e',keys:[{field:'x',value:1,time:0}]}
    ]});
    await go('typeIdeas');
    assert.equal(await p.locator('[data-typecard]').count(),9);
    await p.locator('[data-variant=both]').click();
    await p.waitForFunction(()=>Array.from(document.querySelectorAll('.cards canvas.still')).every(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return a.some((x,i)=>i%4===0&&x>89);
    }));
    await shot('cards');
    await p.locator('[data-typecard="2"]').click();
    await p.evaluate(()=>Tessera.studio.pause());
    let d=await read();
    assert.equal(d.layers[0].keys.length,5);
    assert.equal(d.layers[0].lettering,'hinge');
    assert.equal(d.layers.length,1);
    await p.locator('[data-pick=text_unit]').selectOption('word');
    await p.locator('#text-entry').fill('NORTH SEA\nМОРЕ 25');
    await p.locator('#text-entry').blur();
    await p.evaluate(()=>Tessera.studio.seek(.65));
    d=await read();
    assert.equal(d.layers[0].text_unit,'word');
    assert.equal(d.layers[0].text,'NORTH SEA\nМОРЕ 25');
    await shot('preview');
    await open(d);
    await p.locator('[data-pick=lettering]').selectOption('typewriter');
    assert.equal((await read()).layers[0].overlap,0);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].lettering,'hinge');
    await open({name:'Solid',layers:[{shape:'letters',size:85,text:'ДВА 03',material:'satin'}]});
    await p.locator('[data-pick=lettering]').selectOption('waveIn');
    assert.equal((await read()).layers[0].keys.length,2);
    step='determinism, groups and streaming cache';
    const result=await p.evaluate(async()=>{
      const T=Tessera,results=[];
      const film=document.createElement('canvas'),ctx=film.getContext('2d',{willReadFrequently:true});
      film.width=1200;film.height=4*180;
      function hash(c,col,row){
        ctx.drawImage(c,col*300,row*180);
        const d=ctx.getImageData(col*300,row*180,300,180).data;
        let h=0,n=0;
        for(let i=0;i<d.length;i+=4){
          if(d[i]>80)n++;
          h=(Math.imul(h,31)+d[i])|0;
        }
        return [h,n];
      }
      const grapheme=T.atlas(T.layer({text:'é ё 👩‍💻\nA',shape:'text',lettering:'rise'}));
      if(Intl.Segmenter&&grapheme.units!==4)throw new Error('Bad combining characters '+grapheme.units);
      for(const [j,software] of [false,true].entries()){
        const c=document.createElement('canvas'),e=new T.Engine(c,{layers:[]},{software});
        e.resize(300,180);
        for(const [k,shape] of ['text','letters'].entries()){
          const desc={width:900,height:540,duration:3,background:'#101220',layers:[
            {id:'a',text:'FOLD\nСЛОВО',size:k?120:364,shape,lettering:'hinge',color:'#ffad85',end_color:'#00ffff',
              keys:[{field:'typeset',time:0,value:0,ease:'linear'},{field:'typeset',time:2,value:1,ease:'linear'}]}
          ]};
          await e.open(desc);
          const r=j*2+k;
          function draw(t,col){e.render(t);return hash(c,col,r);}
          const empty=draw(0,0);
          const a=draw(.65,0),b=draw(1.05,1),c1=draw(1.45,2),end=draw(2,3);
          if(empty[1]||end[1]<500||a[1]<=0||b[1]<=0||c1[1]<=0||a[0]===end[0])throw new Error(JSON.stringify({shape,software,empty,a,b,c1,end}));
          for(const [t,col,want] of [[.65,0,a],[1.45,2,c1],[1.05,1,b],[2,3,end]]){
            if(draw(t,col)[0]!==want[0])throw new Error('nondeterministic '+[software,shape,t]);
          }
          if(!T.pick(e,0,0,2,{slop:70})&&shape==='text'&&!T.pick(e,-105,-85,2,{slop:0})) {
            throw new Error('No glyph hit');
          }
          if(T.pick(e,0,0,0))throw new Error('Hidden letter hit');
          const start=e.backend.geometries?.size,bytes=e.motion.e.memory.buffer.byteLength;
          for(let t=0;t<42;t++){
            e.render(.45+t*.03);
            if(!software && e.backend.gl.getError())throw new Error('WebGL stream error');
          }
          if(e.backend.geometries?.size!==start || bytes!==e.motion.e.memory.buffer.byteLength)throw new Error('unbounded frame cache');
          results.push({shape,software,n:[a[1],b[1],c1[1],end[1]]});
        }
        const variants=T.catalog.entrances.slice(1).map((lettering,i)=>({lettering,shape:i%2?'text':'letters',text:'OK 77',
          text_unit:['word','glyph','line'][i%3],typeset:.59,rx:23,ry:45,size:42,y:i*41-170,echoes:1}));
        await e.open({layers:variants});
        e.render(.6);
        for(const layer of e.scene.layers)layer.text='     ';
        await e.compile();
        e.render(1.2);
        e.dispose();
      }
      return {results,image:film.toDataURL().split(',')[1]};
    });
    fs.writeFileSync(join(dir,name+'-kinetic.png'),Buffer.from(result.image,'base64'));
    for(let i=0;i<2;i++)for(let j=0;j<4;j++){
      const lo=result.results[i].n[j],hi=result.results[i+2].n[j];
      assert.ok(Math.abs(lo-hi)/Math.max(lo,hi)<.17,JSON.stringify(result.results));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'kinetic editor, 9 styles, Unicode runs, undo, seeks, GPU/CPU',result.results.map(x=>x.n));
  }catch(err){
    await p.screenshot({path:join(dir,name+'-kinetic-fail.png')}).catch(()=>{});
    console.error(name,step,errors);throw err;
  }finally{await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
