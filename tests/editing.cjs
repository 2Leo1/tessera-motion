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
  const p=await b.newPage({viewport:{width:1440,height:910},acceptDownloads:true});
  p.setDefaultTimeout(7500);
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Unexpected request');});
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const get=selector=>p.locator(selector).first();
  const go=key=>get('[data-go="'+key+'"]:visible').click();
  const data=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const current=async()=>(await data()).layers.at(-1);
  const open=scene=>p.evaluate(scene=>Tessera.studio.open(scene),scene);
  const seek=t=>p.evaluate(t=>Tessera.studio.seek(t),t);
  const set=async(selector,n)=>{
    const a=get(selector);
    await a.fill(String(n));
    await a.press('Enter');
  };
  const drag=async(selector,from,to)=>{
    const r=await get(selector).boundingBox();
    assert.ok(r?.width);
    const xy=a=>[r.x+r.width*a[0],r.y+r.height*a[1]];
    await p.mouse.move(...xy(from));
    await p.mouse.down();
    await p.mouse.move(...xy(to),{steps:10});
    await p.mouse.up();
  };
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-'+label+'.png')});};
  let step='boot';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltesten');
    await p.waitForFunction(()=>window.Tessera?.studio);
    const base={name:'Trial <&> / frame',width:960,height:540,duration:3,fps:30,layers:[
      {id:'dot',shape:'disc',size:102,color:'#ffffcc'}]};
    await open(base);
    step='Russian shortcuts and save recovery';
    await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyT',key:'е',bubbles:true})));
    await get('#text-entry').fill('version A');
    await get('#text-entry').blur();
    await p.waitForTimeout(1000);
    await get('#text-entry').fill('version B');
    await get('#text-entry').blur();
    const [file]=await Promise.all([p.waitForEvent('download'),go('save')]);
    assert.ok(file.suggestedFilename().endsWith('.tessera'));
    // Local file URLs have implementation-defined storage policies.
    if(await p.evaluate(()=>{try{return !!localStorage.getItem('tessera.draft.v1');}catch{return false;}})){
      await p.reload();
      await p.waitForFunction(()=>window.Tessera?.studio);
      await go('restore');
      await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.at(-1)?.text==='version B');
      assert.equal(await get('#status').evaluate(e=>e.classList.contains('visible')),false);
    }
    await open(base);
    step='fractional precision';
    await set('input.value[data-field="size"]',1.73);
    assert.ok(Math.abs((await get('input.range[data-field="size"]').inputValue())-1.73)<.0001);
    await open(base);
    step='move on stage';
    await drag('#view',[.5,.5],[.7,.3]);
    const moved=await current();
    assert.ok(Math.abs(moved.x-192)<2 && Math.abs(moved.y+108)<2);
    await go('undo');
    await p.waitForFunction(()=>!JSON.parse(Tessera.studio.save()).layers[0].x);
    step='camera and inherited drag';
    await open({...base,layers:[
      {id:'base',shape:'disc',enabled:false,rz:90},
      {id:'art',shape:'disc',parent:'base',size:80},
      {id:'cam',shape:'camera',scale:2,rz:180}
    ]});
    await drag('#view',[.5,.5],[.6,.6]);
    const art=(await data()).layers[1];
    assert.ok(Math.abs(art.y-48)<2 && Math.abs(art.x+27)<2, JSON.stringify([art.x,art.y]));
    await go('layer');await go('newCamera');
    await go('viewPath');await go('orbitShot');
    assert.equal((await current()).keys.at(-1).value,360);
    await shot('camera');
    await open(base);
    step='last key and shared-key drafts';
    await open({...base,layers:[{...base.layers[0],keys:[{field:'size',time:0,value:100},
      {field:'size',time:3,value:280},{field:'x',time:3,value:80}]}]});
    await get('.key[data-keyindex="1"]').press('Enter');
    await p.waitForSelector('#key-plot');
    await p.keyboard.press('Escape');
    assert.equal(await get('#clock').innerText(),'00:03:00');
    assert.equal(await get('.value[data-field="size"]').inputValue(),'280');
    await set('.value[data-field="size"]',260);
    assert.equal((await current()).keys.length,3);
    await get('.key[data-keyindex="1"]').click();
    await get('#key-number').fill('69');
    await get('#key-prop').selectOption('1');
    await get('#key-number').fill('85');
    await get('#key-prop').selectOption('0');
    assert.equal(await get('#key-number').inputValue(),'69');
    await get('#form button[type=submit]').click();
    assert.deepEqual((await current()).keys.map(k=>[k.time,k.value]),[[0,100],[3,69],[3,85]]);
    step='zoomed timeline follows keyboard';
    await go('moreTime');await go('moreTime');
    for (const key of ['Home','End','Home']) {
      await p.keyboard.press(key);
      const isVisible=await p.evaluate(()=>{
        const x=document.querySelector('#playhead').getBoundingClientRect().x;
        return x>=document.querySelector('#tracks').getBoundingClientRect().right-1 &&
          x<document.querySelector('#sheet').getBoundingClientRect().right;
      });
      assert.ok(isVisible,key+' playhead');
    }
    step='delete keeps authored value';
    await open(base);
    await get('button[data-key="size"]').click();
    await set('input.value[data-field="size"]',15);
    await p.keyboard.press('Delete');
    const after=await current();
    assert.equal(after.size,15);assert.ok(!after.keys?.length);
    await open(base);
    step='animate and edit curve';
    await get('button[data-key="size"]').click();
    await seek(1.5);
    await set('input.value[data-field="size"]',280);
    const keys=(await current()).keys;
    assert.deepEqual(keys.map(k=>[k.time,k.value]),[[0,102],[1.5,280]]);
    await get('.key[data-keyindex="0"]').click();
    await get('#key-ease').selectOption('bezier');
    await drag('#key-plot',[.25,.78],[.4,.15]);
    await shot('curve');
    await get('#form button[type=submit]').click();
    const a=(await current()).keys[0];
    assert.equal(a.ease,'bezier');
    assert.ok(a.x1>.36 && a.x1<.44 && a.y1>1);
    step='modifiers';
    await get('details[data-group=stack] summary').click();
    await go('addMod');await go('mod-flow');
    await set('input.value[data-mod-field="amount"]',.85);
    await go('addMod');await go('mod-tornado');
    await get('[data-mod="1"] button[data-mod-action="up"]').click();
    let mods=(await current()).mods;
    assert.deepEqual(mods.map(m=>m.kind),['tornado','flow']);
    assert.equal(mods[1].amount,.85);
    await get('[data-mod="0"] button[data-mod-action="toggle"]').click();
    await shot('stack');
    assert.equal((await current()).mods[0].enabled,false);
    step='signals';
    await get('.range[data-field="size"]').click({button:'right'});
    await get('#binding-source').selectOption('pointerX');
    await get('#binding-target').selectOption('x');
    await get('#form button[type="submit"]').click();
    assert.equal((await current()).bindings[0].source,'pointerX');
    step='guide path';
    await open(base);
    await go('pen');
    await drag('#view',[.1,.2],[.86,.8]);
    await p.waitForFunction(()=>Tessera.studio.playing);
    await go('play');
    const followed=await current();
    assert.ok(followed.track && followed.path.length>=576 && followed.keys.length===2);
    step='gallery';
    await go('scenes');
    await get('[data-example="1"]').click();
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).name==='China blue');
    await go('play');
    step='shader';
    await go('layer');await go('newShader');
    await go('editShader');
    const code='void mainImage(out vec4 c, in vec2 p){ c=vec4(.9,.1,.5,1.); }';
    await get('#shader-source').fill(code);
    await get('#form button[type=submit]').click();
    assert.equal((await current()).source,code);
    step='GLSL import permissions';
    await open({...base,layers:[{shape:'shader',source:code+'  '}]});
    assert.ok(await p.evaluate(()=>Tessera.studio.render().warnings.includes('shaderPermission')));
    step='image';
    await open(base);
    await go('layer');await go('newImage');
    const dataURL=await get('#canvas').evaluate(a=>a.toDataURL());
    await get('#file').setInputFiles({name:'<photo>.png',mimeType:'image/png',buffer:Buffer.from(dataURL.split(',')[1],'base64')});
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.length===2);
    assert.ok((await data()).assets[0].data.startsWith('data:image/png;base64,'));
    step='OBJ';
    await go('layer');await go('newMesh');
    await get('#file').setInputFiles(resolve(__dirname,'../examples/obj/iris.obj'));
    await p.waitForFunction(()=>JSON.parse(Tessera.studio.save()).layers.length===3);
    await shot('obj');
    assert.equal((await current()).shape,'mesh');
    step='exported HTML';
    await open({...base,layers:[{shape:'text',text:'</script><script>window.injected=true</script>'}]});
    await go('export');
    await get('#format').selectOption('html');
    const [download]=await Promise.all([p.waitForEvent('download'),get('#form button[type=submit]').click()]);
    const destination=join(dir,name+'-player.html');
    await download.saveAs(destination);
    const player=await b.newPage();
    player.on('pageerror',e=>errors.push(e.message));
    await player.goto(pathToFileURL(destination).href);
    await player.waitForFunction(()=>document.querySelector('canvas')?.width===960);
    assert.ok(!await player.evaluate(()=>window.injected));
    await player.close();
    const reduced=await b.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
    reduced.on('pageerror',e=>errors.push(e.message));
    await reduced.goto(pathToFileURL(destination).href);
    const control=reduced.locator('button');
    await control.waitFor({state:'visible',timeout:7500});
    await control.click();
    assert.ok(!await control.isVisible());
    await reduced.keyboard.press('Space');
    assert.ok(await control.isVisible());
    await reduced.close();
    step='mobile layouts';
    await p.setViewportSize({width:844,height:390});
    await p.waitForFunction(()=>document.querySelector('#view').offsetHeight>=165);
    await shot('landscape');
    for (const width of [320,375,430,810,1024,1440]) {
      await p.setViewportSize({width,height:750});
      const result=await p.evaluate(()=>[document.body.scrollWidth,innerWidth]);
      assert.ok(result[0]<=result[1]+1,'Horizontal overflow '+result.join('/'));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',name,'drag, key, custom curve, ordered stack, signal, path, gallery, GLSL permissions, image, OBJ, player, layout');
  } catch(e) {
    console.error(name,step,errors);
    await p.screenshot({path:join(dir,name+'-failure.png')}).catch(()=>{});
    throw e;
  } finally {await b.close();}
}
(async()=>{for(const name of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await test(name);})()
  .catch(e=>{console.error(e);process.exit(1)});
