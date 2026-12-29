'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const build=path.resolve(__dirname,'../build'),dir=path.join(build,'editing');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(build,'Tessera.html'));
fs.mkdirSync(dir,{recursive:true});
require(path.join(build,'tessera.js'));
const T=globalThis.Tessera;
const base={name:'Silk',width:960,height:540,duration:5};
const receiver={id:'paper',shape:'disc',layout:'grid',count:1024,radius:180,size:4,contact:'brush',
  contact_mode:'part',contact_radius:80,contact_time:.7,wrap_trails:true};
const tip={id:'brush',parent:'holder',shape:'sphere',size:24,x:14,enabled:false};
const arm={id:'holder',bindings:[{field:'x',source:'sine',rate:1,amount:158},{field:'rz',source:'sine',rate:2,amount:125}]};
function kernel(){
  const motions=[];
  const withLayer=(obj,other={})=>{
    const m=new T.Motion(T.project({...base,layers:[{...receiver,...obj},{...tip,...other},arm]}));
    motions.push(m);
    return m;
  };
  const exposed=(m,t)=>m.sample('paper',t,true).instances.slice();
  const ordinary=withLayer({contact:''}),uncut=exposed(ordinary,.67);
  for(const mode of T.catalog.contacts){
    const m=withLayer({contact_mode:mode,color:'#ff663d'});
    const pos=exposed(m,.67);
    assert.ok(pos.every(Number.isFinite));
    assert.notDeepEqual(pos,uncut,mode);
    exposed(m,.84);exposed(m,4.27);exposed(m,0);
    assert.deepEqual(exposed(m,.67),pos,'seek idempotence');
    const seam=exposed(m,0),last=exposed(m,base.duration-1e-8);
    assert.ok(seam.every((v,i)=>Math.abs(v-last[i])<.0005),mode+' loop');
    const mute=withLayer({contact_mode:mode,contact_mix:0});
    assert.deepEqual(exposed(mute,.67),uncut);
  }
  const moving=withLayer({contact_delay:.5}),normal=withLayer({});
  assert.deepEqual(exposed(moving,1.17),exposed(normal,.67));
  const late=withLayer({contact_mode:'reveal',contact_delay:1},{start:1});
  assert.ok(exposed(late,.5).every((v,i)=>i%16!==15||v===0));
  const twoWay=withLayer({contact_mode:'part'},{contact:'paper',contact_mode:'light'});
  assert.deepEqual(exposed(twoWay,3),exposed(normal,3));
  assert.throws(()=>withLayer({contact:'paper'}),/contact/);
  assert.throws(()=>withLayer({contact:'nowhere'}),/contact/);
  assert.throws(()=>withLayer({screen:true}),/contact/);
  assert.throws(()=>withLayer({contact_pin:1.2}),/contact_pin/);
  const sparse=withLayer({contact_pin:65535},{layout:'ring',count:65536,radius:70});
  assert.equal(exposed(sparse,1.1).length,16*1024);
  for(const m of motions)m.dispose();
  console.log('PASS six response modes, random seek, wrap, delay, validation and 65,536-copy brush');
}
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:858},reducedMotion:'reduce'});
  const faults=[];
  p.setDefaultTimeout(16000);
  p.on('pageerror',err=>faults.push(err.message));
  const go=k=>p.locator('[data-go="'+k+'"]:visible').first().click();
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const current=()=>p.evaluate(()=>Tessera.studio.current);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-'+label+'.png')});};
  let step='presets';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru'+(process.env.TESSERA_SOFTWARE?'software':''));
    await p.waitForFunction(()=>window.Tessera?.studio);
    await p.evaluate(s=>Tessera.studio.open(s),{...base,layers:[]});
    await go('layer');await go('newContact');
    assert.equal(await p.locator('[data-trailcard]').count(),6);
    await p.waitForFunction(()=>Array.from(document.querySelectorAll('.cards canvas.still')).every(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return a.reduce((n,x,i)=>n+Number(i%4===0&&x>62),0)>50;
    }));
    await shot('brushes');
    await p.click('[data-trailcard="1"]');
    const made=await read();
    assert.equal(made.layers.length,2);
    const [field,sourceLayer]=made.layers;
    assert.equal(field.contact_mode,'drag');
    assert.equal(field.contact,sourceLayer.id);
    assert.equal(await current(),field.id);
    await shot('brush');
    step='properties';
    await p.locator('[data-pick=contact_mode]').selectOption('lift');
    await p.check('[data-meta=contact_depth]');
    assert.equal((await read()).layers[0].contact_depth,true);
    const radius=p.locator('input.value[data-field=contact_radius]');
    await radius.fill('235');await radius.press('Enter');
    assert.equal((await read()).layers[0].contact_radius,235);
    await go('editBrush');assert.equal(await current(),sourceLayer.id);
    await p.keyboard.press('Delete');
    assert.equal((await read()).layers.length,1);
    assert.ok(!(await read()).layers[0].contact,'no dangling id');
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers[0].contact,sourceLayer.id);
    step='paint on selected layer';
    await p.evaluate(s=>Tessera.studio.open(s),{...base,layers:[{...receiver,contact:''}]});
    await p.locator('[data-group=contactTitle]').evaluate(box=>box.open=true);
    await go('contactIdeas');
    await p.click('[data-trailcard="4"]');
    const final=await read();
    assert.equal(final.layers[0].id,'paper');
    assert.equal(final.layers[0].contact_mode,'reveal');
    assert.equal(final.layers[0].contact,final.layers[1].id);
    await p.evaluate(()=>Tessera.studio.undo());
    assert.equal((await read()).layers.length,1);
    assert.deepEqual(faults,[]);
    console.log('PASS',browser,'pair, parameter editing, source, disconnect, existing layer and undo');
  }catch(err){
    console.error(step,faults,await p.locator('#status').textContent().catch(()=>''));await shot('brush-err');throw err;
  }finally{await b.close();}
}
(async()=>{kernel();for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await check(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
