'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const types=require('playwright');
const source=resolve(process.env.TESSERA_STUDIO||join(__dirname,'../build/Tessera.html'));
const dir=resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
async function test(name){
  const b=await types[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
  p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Network request');});
  const q=s=>p.locator(s).first(),btn=k=>q('[data-org="'+k+'"]');
  const press=k=>p.keyboard.press(k);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:join(dir,name+'-'+label+'.png')});};
  const go=k=>q('[data-go="'+k+'"]:visible').click();
  const data=()=>p.evaluate(()=>Tessera.project(Tessera.studio.save()).layers);
  const open=layers=>p.evaluate(layers=>Tessera.studio.open({name:'Review',width:320,height:180,layers}),layers);
  const current=()=>p.evaluate(()=>Tessera.studio.current);
  const seek=t=>p.evaluate(t=>Tessera.studio.seek(t),t);
  const drawn=()=>p.evaluate(()=>Tessera.studio.render().count);
  const search=text=>q('#org-query').fill(text);
  const count=()=>q('#org-list').getAttribute('aria-rowcount');
  const marked=()=>p.locator('.org-item[aria-selected="true"]').count();
  const check=(i,shift=false)=>q('#org-item-'+i+' input').click({modifiers:shift?['Shift']:[]});
  const stepBack=()=>p.evaluate(()=>Tessera.studio.undo());
  const card=async title=>{
    await go('scenes');
    await p.locator('[data-example]').filter({hasText:title}).first().click();
    await p.waitForFunction(title=>JSON.parse(Tessera.studio.save()).name===title,title);
    await p.waitForFunction(()=>!document.querySelector('#dialog').open);
  };
  let step='gallery';
  try{
    await p.goto(pathToFileURL(source).href+'#stilltestru');
    await p.waitForFunction(()=>window.Tessera?.studio);
    await go('scenes');
    await shot('gallery-entry');
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),q('#gallery-open').click()]);
    await chooser.setFiles([]);
    await go('scenes');await q('#gallery-new').click();
    await p.waitForFunction(()=>!JSON.parse(Tessera.studio.save()).layers.length);
    await card('Kingfisher');
    assert.ok((await data()).every(l=>l.id));
    let id=await current();
    assert.equal((await data()).find(l=>l.id===id).name,'Wingbeat');
    await press('Control+k');
    for(const text of ['оживить картинку','motion pins']){
      await q('#searchBox').fill(text);
      assert.match(await q('#found button').innerText(),/Оживить картинку/);
    }
    await q('#searchBox').fill('оживить фото');
    assert.match(await q('#found button').innerText(),/Оживить фото/);
    await press('Escape');
    await card('Golden current');
    id=await current();
    assert.equal((await data()).find(l=>l.id===id).name,'Gilding');
    await seek(1.13);
    await go('organize');
    assert.equal(await count(),'96');
    await shot('organize');
    await search('вода');
    assert.ok(+(await count())>0&&+(await count())<96);
    await check(0);await btn('linked').click();
    await shot('connected');
    await press('Escape');
    assert.equal(await q('#organizer').isHidden(),true);
    step='connections';
    const layers=[
      {id:'root',name:'Root',shape:'cube',x:-100},
      {id:'body',name:'Fish',shape:'star',parent:'root',x:30},
      {id:'water',name:'Water',contact:'body',shape:'rect',x:20},
      {id:'mud',name:'Mud',shape:'rect',matte:'water',x:10},
      {id:'protected',name:'Locked',locked:true},
      {id:'later',name:'Later',start:3,keys:[{time:4,value:43,field:'x'}]}
    ];
    await open(layers);await seek(1);
    await press('l');
    await search('root');assert.equal(await count(),'2','parent names');
    await search('#2');assert.equal(await count(),'1');
    await check(0);
    const before=await data(),cost=await drawn();
    await btn('solo').click();
    assert.equal(await drawn(),1,'hidden parent still places the fish');
    assert.deepEqual(await data(),before,'solo can never affect the file');
    await btn('linked').click();
    await search('');assert.equal(await marked(),4,'propagate through parent, brush and matte');
    assert.equal(await drawn(),cost-1);
    await press('Escape');assert.equal(await drawn(),cost,'closing restores preview');
    await press('l');
    await check(2);await check(5,true);assert.equal(await marked(),4,'shift extends');
    step='copy';
    await btn('copy').click();
    const copied=(await data()).slice(6);
    assert.equal(copied.length,4);
    assert.equal(copied[1].parent,copied[0].id);
    assert.equal(copied[2].contact,copied[1].id);
    assert.equal(copied[3].matte,copied[2].id);
    assert.equal(await marked(),4);
    await stepBack();assert.deepEqual(await data(),before,'one undo restores the entire group');
    assert.ok(await q('#organizer').isHidden());
    step='folders';
    await q('#tracks [data-go="organize"]').click();
    await q('#org-all').click();
    await btn('folder').click();
    const folder='حبر <img src=x> "Блики"';
    await q('#org-folder').fill(folder);
    await q('#form [type="submit"]').click();await q('#dialog').waitFor({state:'hidden'});
    const edited=await data();
    assert.equal(edited.filter(l=>l.folder===folder).length,5);
    assert.equal(edited[4].folder,'');assert.equal(await p.locator('#organizer img').count(),0);
    await q('#org-filter').selectOption('f:'+folder);assert.equal(await count(),'5');
    await btn('none').click();
    await q('#org-all').click();await btn('visibility').click();
    assert.equal((await data()).filter(l=>l.enabled).length,1);
    await btn('visibility').click();
    await btn('lock').click();assert.ok((await data()).every(l=>l.locked));
    assert.ok(await btn('remove').isDisabled());
    await btn('lock').click();
    await q('#org-filter').selectOption('locked');assert.equal(await count(),'1');
    await btn('none').click();await q('#org-filter').selectOption('');
    await search('fish');await check(1);
    assert.equal(await marked(),1);
    await btn('remove').click();await press('Escape');assert.deepEqual(await data(),edited);
    await btn('remove').click();await q('#form [type="submit"]').click();
    const removed=await data();
    assert.equal(removed.length,5);
    assert.equal(removed.find(l=>l.id==='water').contact,'');
    await stepBack();assert.deepEqual(await data(),edited);
    step='keys';
    await press('l');await q('#org-filter').selectOption('keyed');assert.equal(await count(),'1');
    await q('#org-query').press('Enter');
    assert.equal(await current(),'later');assert.equal(await p.evaluate(()=>Tessera.studio.time),3);
    await press('l');await search('#1');await press('Enter');
    assert.equal(await current(),'root');assert.equal(await p.evaluate(()=>Tessera.studio.time),3);
    step='1024';
    const big=Array.from({length:1024},(_,i)=>({id:'s'+i,name:'Струна / '+(i+1),enabled:false}));
    await open(big);
    await press('l');assert.equal(await count(),'1024');
    assert.ok(await p.locator('.org-item').count()<32);
    await q('#org-all').click();assert.ok(await btn('copy').isDisabled());
    await search('#1');await press('Enter');assert.equal(await current(),'s0');
    await press('l');assert.ok(await q('#org-item-1023').isVisible());
    await search('струна / 999');assert.equal(await count(),'1');
    await search('');await press('ArrowDown');await press('Enter');
    assert.equal(await current(),'s1022');
    step='layouts';
    await open(layers);await press('l');
    for(const [width,height] of [[1024,690],[390,844],[320,568],[740,320],[1180,720]]){
      await p.setViewportSize({width,height});
      await p.waitForTimeout(100);
      const issues=await p.evaluate(()=>{
        const org=document.getElementById('organizer');
        const nodes=[org,...org.querySelectorAll('header,footer,.org-actions,button:not([hidden]),input,select')];
        return nodes.filter(e=>e.offsetWidth&&(!e.closest('#org-list'))).filter(e=>{
          const d=e.getBoundingClientRect();
          return d.x<-.5||d.right>innerWidth+1||d.y<0||d.bottom>innerHeight+1||e.scrollWidth>e.clientWidth+2;
        }).map(e=>e.outerHTML.slice(0,95));
      });
      assert.deepEqual(issues,[],width+' × '+height);
      if(width===390)await shot('organize-mobile');
    }
    await press('Escape');
    step='shared asset retention and independent data';
    const api=await p.evaluate(()=>{
      const T=Tessera,id='brush';
      const asset={id:'pigment',kind:'image',data:'data:image/png;base64,aa=='};
      const s=T.project({layers:[{id,shape:'image',asset:asset.id,name:'☁'+'🐉'.repeat(255)+'a',path:[1,2,3],keys:[{field:'x',value:1,time:0}]},
        {id:'subject',contact:id},{id:'cover',decal:asset.id,locked:true}],assets:[asset,{...asset,id:'unused'}]});
      const a=T.cloneLayers(s,[id])[0];
      a.path[0]=6;a.keys[0].value=4;
      const n=T.dropLayers(s,[id,'cover']),count=s.assets.length;
      s.layers.at(-1).locked=false;T.dropLayers(s,['cover']);
      return [n,count,s.assets.map(a=>a.id),s.layers[0].contact,a.name.length,a.name.endsWith('🐉 2')];
    });
    assert.deepEqual(api,[1,2,['unused'],'',511,true]);
    assert.deepEqual(errors,[]);
    console.log(name+' · groups, graph copies, audition, filters and 1,024-layer navigation passed');
  }catch(e){await shot('org-failed');console.error(name,step,errors);throw e;}
  finally{await b.close();}
}
(async()=>{for(const n of process.argv.length>2?process.argv.slice(2):['chromium'])await test(n);})().catch(err=>{console.error(err);process.exit(1);});
