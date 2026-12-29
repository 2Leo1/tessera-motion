'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const pw=require('playwright');
const {pathToFileURL}=require('node:url');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(__dirname,'../build/Tessera.html'));
const dir=path.resolve(__dirname,'../build/editing');
fs.mkdirSync(dir,{recursive:true});
const base={name:'Ink',width:320,height:180,duration:4,fps:30,layers:[
  {id:'seed',shape:'cube',name:'Seed',size:64,color:'#ffb36b',ry:20,rx:25}
]};
async function check(browser){
  const b=await pw[browser].launch({args:browser==='chromium'?['--enable-unsafe-swiftshader']:[]});
  const p=await b.newPage({viewport:{width:1366,height:858},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(15000);
  p.setDefaultNavigationTimeout(35000);
  p.on('pageerror',err=>errors.push(err.message));
  const read=()=>p.evaluate(()=>JSON.parse(Tessera.studio.save()));
  const state=()=>p.evaluate(()=>Tessera.studio.film);
  const seek=t=>p.evaluate(t=>Tessera.studio.seek(t),t);
  const open=data=>p.evaluate(src=>Tessera.studio.open(src),data);
  const shot=async label=>{if(process.env.SHOTS)await p.screenshot({path:path.join(dir,browser+'-'+label+'.png')});};
  const go=key=>p.click('#film-'+key);
  const change=async(name,value)=>{
    const target=p.locator('#film-'+name);await target.fill(String(value));await target.press('Enter');
  };
  const submit=()=>p.click('#form button[type=submit]');
  const frame=()=>p.waitForFunction(()=>document.querySelector('#film-preview')?.dataset.frame===String(Tessera.studio.frame));
  let step='init';
  try {
    await p.goto(pathToFileURL(source).href+'#stilltestru'+(process.env.TESSERA_SOFTWARE?'software':''));
    await p.waitForFunction(()=>window.Tessera?.studio);
    await open(base);
    const pristine=await read();
    await p.keyboard.press('b');await frame();
    assert.equal((await read()).kind,'sequence');
    assert.equal((await state()).frames,120);
    step='append and transitions';
    await go('add');await p.locator('[data-example="10"]').click();
    assert.equal((await state()).index,1);
    assert.equal((await state()).frames,360);
    await p.click('[data-kind=prism]');await frame();
    assert.equal((await read()).clips[1].transition,'prism');
    assert.equal((await state()).frames,343);
    await change('join',14);await frame();
    assert.equal((await state()).frames,346);
    await shot('montage');
    await go('add');await p.click('[data-example="11"]');await p.click('[data-kind=iris]');await frame();
    assert.equal((await state()).frames,569);
    await shot('montage-iris');
    const beforeSplit=await read();
    step='timing, split and drag';
    await seek(6);assert.equal((await state()).index,1);
    await p.keyboard.press('s');
    assert.equal((await read()).clips.length,4);
    assert.equal((await state()).index,2);
    assert.equal((await state()).frames,569);
    assert.equal((await read()).clips[2].phase,74);
    await p.click('[data-cut=separate]');
    assert.equal((await read()).sources.length,4);
    await p.selectOption('#film-speed','1/2');await p.check('#film-reverse');
    assert.equal((await read()).clips[2].den,2);
    assert.equal((await read()).clips[2].reverse,true);
    await p.keyboard.press('Alt+ArrowLeft');
    assert.equal((await state()).index,1);
    const point=async n=>p.locator('[data-clip="'+n+'"]').boundingBox();
    const from=await point(1),to=await point(3);
    await p.mouse.move(from.x+8,from.y+18);await p.mouse.down();
    await p.mouse.move(to.x+20,to.y+18,{steps:10});await p.mouse.up();
    assert.equal((await state()).index,3);
    for(let i=0;i<6;i++)await go('history');
    assert.deepEqual(await read(),beforeSplit);
    await go('future');assert.equal((await read()).clips.length,4);await go('history');
    step='edit source';
    await seek(.8);
    await go('edit');
    await p.waitForSelector('body.source-editor');
    assert.deepEqual(await read(),pristine);
    await p.keyboard.press('t');assert.equal((await read()).layers.length,2);
    await p.click('[data-go="applySource"]');await frame();
    assert.equal((await read()).sources[0].project.layers.length,2);
    await go('history');assert.deepEqual(await read(),beforeSplit);
    await go('edit');await p.waitForSelector('body.source-editor');
    await p.keyboard.press('t');
    await p.click('[data-go="cancelSource"]');await frame();
    assert.deepEqual(await read(),beforeSplit);
    step='file roundtrip';
    await go('exit');assert.deepEqual(await read(),pristine);
    await p.keyboard.press('b');await frame();
    const [download]=await Promise.all([p.waitForEvent('download'),go('save')]);
    const file=path.join(dir,browser+'-movie.tessera');await download.saveAs(file);
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.deepEqual(saved,beforeSplit);
    assert.equal((await state()).dirty,false);
    await go('copy');assert.ok((await state()).dirty);
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),go('open')]);
    await chooser.setFiles(file);
    await p.waitForFunction(()=>!Tessera.studio.film.dirty);
    assert.deepEqual(await read(),saved);
    step='size, joining, replacement and playback';
    await p.click('.film-name');await p.fill('#film-fps','60');await submit();
    assert.equal((await state()).frames,1138);
    await go('history');await go('play');await p.waitForTimeout(300);
    await go('play');assert.ok((await state()).frame>0);
    await go('insert');await p.click('[data-insert=current]');
    assert.equal((await read()).clips.length,4);
    await go('delete');assert.equal((await read()).clips.length,3);
    await go('more');await go('fit');
    await seek(1.7);await frame();
    step='PNG and HTML';
    await go('export');await p.selectOption('#format','png');
    const [png]=await Promise.all([p.waitForEvent('download'),submit()]);
    const bytes=fs.readFileSync(await png.path());
    assert.equal(bytes.readUInt32BE(16),320);assert.equal(bytes.readUInt32BE(20),180);
    await go('export');await p.selectOption('#format','html');
    const [html]=await Promise.all([p.waitForEvent('download'),submit()]);
    const name=path.join(dir,browser+'-film.html');await html.saveAs(name);
    const player=await b.newPage({reducedMotion:'reduce'});
    player.on('pageerror',err=>errors.push(err.message));
    try{
      await player.goto(pathToFileURL(name).href);
      await player.waitForFunction(()=>document.querySelector('canvas')?.width===320,null,{timeout:6000});
      await player.keyboard.press('Space');await player.waitForTimeout(200);
      assert.ok(await player.locator('canvas').isVisible());
    }finally{await player.close();}
    step='narrow and wide';
    for(const [width,height]of [[1100,720],[870,780],[720,470],[393,830],[320,660],[1366,802]]){
      await p.setViewportSize({width,height});await p.waitForTimeout(90);
      if(width<=720){
        await go('props');assert.ok(await p.isVisible('#film-touch-copy'));
        await go('dismiss');
      }
      const bad=await p.evaluate(()=>{
        const buttons=[...document.querySelectorAll('.film-head button,.film-controls button')].map(b=>[b.id,b.getBoundingClientRect()]).filter(p=>p[1].width);
        return buttons.filter(([id,r],i)=>r.left<-.5||r.right>innerWidth+.5||
          buttons.some(([_,s],j)=>j>i&&s.y===r.y&&Math.min(r.right,s.right)-Math.max(r.left,s.left)>.8)).map(p=>p[0]);
      });
      assert.deepEqual(bad,[],width+'px');
    }
    await go('exit');
    await p.keyboard.press('b');await frame();
    await p.keyboard.press('Escape');
    await p.waitForFunction(()=>!Tessera.studio.film);
    assert.deepEqual(await read(),pristine);
    assert.deepEqual(errors,[]);
    console.log('PASS',browser,'assembly, editing linked sources, trim/speed, history, file, PNG, standalone film and responsive controls');
  }catch(e){
    console.error(browser,step,errors,await state().catch(()=>null),await p.locator('#film-note').textContent({timeout:300}).catch(()=>''));await shot('montage-error');throw e;
  }finally{await b.close();}
}
(async()=>{for(const n of process.argv.slice(2).length?process.argv.slice(2):['chromium'])await check(n);})()
  .catch(e=>{console.error(e);process.exit(1);});
