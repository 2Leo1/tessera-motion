// Construct an ordinary keyed layer, then audition just that layer locally.
// Nothing in the active project changes until the user accepts the result.
const destinations=['sphere','torus','heart','trefoil','galaxy','dna','cloud','fern','butterfly','helix','hilbert','hopf','shell','snowflake','grid','ring','cube','vortex'];
function morphRecipe(a,b,n,style,face,shape='path'){
  let path=a,path2=shape==='path'?b:[];
  // Keep the procedural layout in index order when possible. The user can
  // still change its turns or replace it with any other shape in the inspector.
  if(shape==='path')path2=T.pair(engine.motion,a,b);
  else path=T.pair(engine.motion,b,a);
  // Decimal quantization belongs to this editor preset only. The runtime
  // pairing API preserves all original float32 coordinates.
  path=path.map(x=>Math.round(x*1e6)/1e6);
  path2=path2.map(x=>Math.round(x*1e6)/1e6);
  const props={
    direct:{},
    tide:{sweep:'horizontal',stagger:.59,arc_y:.078,arc_z:.084},
    fountain:{sweep:'outward',stagger:.48,arc_y:.22,arc_z:.2},
    rain:{sweep:'random',stagger:.76,arc_y:-.11,arc_z:.29},
    orbit:{sweep:'vertical',stagger:-.28,arc_z:.17}
  }[style];
  // Bound both silhouettes, including the perspective denominator. Large
  // ascenders, narrow phone projects and single-letter masks all fit.
  let x=.05,y=.05,z=0;
  for(const p of [a,b])for(let i=0;i<p.length;i+=3){
    x=Math.max(x,Math.abs(p[i]));
    y=Math.max(y,Math.abs(p[i+1]));
    z=Math.max(z,p[i+2]);
  }
  y+=Math.abs(props.arc_y||0);
  z+=props.arc_z||0;
  if(style==='orbit')x=z=Math.hypot(x,z);
  const d=scene.duration,lens=scene.projection==='ortho'?Infinity:Math.max(scene.width,scene.height)*1.6;
  const r=Math.min(scene.width*.417/(x+scene.width*.417*z/lens),
    scene.height*.389/(y+scene.height*.389*z/lens),4096);
  const keys=[];
  const series=(field,values)=>values.forEach(([f,value])=>keys.push({field,time:d*f,value,ease:'sine'}));
  series('mix',[[0,0],[.11,0],[.42,1],[.6,1],[.93,0],[1,0]]);
  series('hue',[[0,0],[.11,0],[.42,28],[.6,28],[.93,0],[1,0]]);
  if(style==='orbit')series('ry',[[0,0],[.11,0],[.42,360],[.6,360],[.93,720],[1,720]]);
  keys.sort((a,b)=>a.time-b.time);
  const bg=parseInt(scene.background.slice(1),16);
  const light=(bg>>16)*.2126+(bg>>8&255)*.7152+(bg&255)*.0722>153 && !scene.transparent;
  return {name:face,layout:'path',target:shape,path,path2,shape:'disc',count:n,
    size:clamp(r/Math.sqrt(n)*.51,.5,40),radius:r,
    color:light?'#1643a0':'#64dafa',end_color:light?'#ce3410':'#ffb071',palette:'gradient',
    blend:light?'normal':'screen',keys,...props};
}
function sculpt(img=null){
  const origin=selected(),images={a:img,b:null},fonts=origin?.font||'sans-serif';
  const from=['letters','text'].includes(origin?.shape)?origin.text.slice(0,96):'TESSERA';
  const source=(side,title,type,text)=>{
    const ops=option('word',tr('newType'),type==='word')+option('image',L('Image','Изображение'),type==='image')+
      choices('layouts','',destinations);
    const id=side==='a'?'ink-source':'ink-target';
    return '<div class="ink-part">'+formRow(title,dropdown('id="'+id+'"',ops,title))+
      '<label class="ink-text"><span class="sr">'+tr(side==='a'?'stampA':'stampB')+'</span>'+
      stringField('word-'+side,text,96)+'</label>'+
      '<div class="ink-image" id="image-'+side+'" hidden>'+
      '<input type="file" accept="image/png,image/jpeg,image/webp" id="ink-file-'+side+'" hidden>'+
      '<button class="soft" type="button" id="ink-open-'+side+'">'+icon('image',14)+'<span>'+
      L('Choose…','Выбрать…')+'</span></button>'+
      dropdown('id="ink-mode-'+side+'"',option('1',L('Lights','Свет'),true)+
        option('2',L('Darks','Тени'))+option('0',L('Alpha','Альфа')),L('Mask','Маска'))+'</div></div>';
  };
  const names=[['tide',L('Wave','Волна')],['direct',L('Direct','Напрямую')],
    ['fountain',L('Fountain','Фонтан')],['rain',L('Rain','Дождь')],['orbit',L('Turn','Оборот')]];
  let timer=0,raf=0,renderer=null,config=null,pending=false,closed=false,running=!hiddenMotion;
  let u=hiddenMotion?0:.04,lastTime=0;
  const progress=L('Scrub the transition','Прокрутить переход');
  form(tr('sculpt').replace(/…$/,''),'<div class="ink-panel"><div class="ink-screen"><canvas id="ink-screen"></canvas>'+
    '<div class="ink-transport"><button type="button" id="ink-play"></button><input id="ink-time" class="range" type="range" '+
    'min="0" max="1" step=".001" aria-label="'+progress+'"></div>'+
    '<p class="muted" id="ink-message" role="status"></p></div><div class="ink-controls">'+
    source('a',L('From','Из'),img?'image':'word',from)+source('b',L('To','В'),'word','MOTION')+
    formRow(L('Travel','Переход'),dropdown('id="ink-style"',names.map(([k,v])=>option(k,v,k==='tide')).join(''),tr('morph')))+
    formRow(L('Particles','Частицы'),numField('ink-count',3600,1,65536,1))+
    '</div></div>',()=>{
      if(pending&&!rebuild())return false;
      if(!config)return false;
      edit(()=>{
        if(origin?.shape==='text'&&!origin.locked && el('ink-source').value==='word')origin.enabled=false;
        addLayer(config);
        expanded.add('layout');
        frame=0;
      });
      wasPlaying=!hiddenMotion;
    },{ok:tr('create'),wide:true});
  dialog.classList.add('sculpt');
  const paper=el('ink-screen'),knob=el('ink-time'),run=el('ink-play'),msg=el('ink-message');
  const submit=el('form').querySelector('[type=submit]');
  renderer=new T.Engine(paper,{layers:[]},{software:true});
  const fit=Math.min(680/scene.width,396/scene.height);
  renderer.resize(Math.max(1,Math.round(scene.width*fit)),Math.max(1,Math.round(scene.height*fit)));
  dialogExit=()=>{
    closed=true;clearTimeout(timer);cancelAnimationFrame(raf);renderer.dispose();
  };
  function render(now=performance.now()){
    raf=0;
    if(closed||!config)return;
    if(running && lastTime)u=(u+Math.max(0,now-lastTime)/4500)%1;
    lastTime=now;
    knob.value=u;
    knob.style.setProperty('--progress',100*u+'%');
    renderer.render(Math.min(scene.duration-1e-8,scene.duration*u),{quality:'draft'});
    if(running)raf=requestAnimationFrame(render);
  }
  function updateButton(){
    run.innerHTML=icon(running?'pause':'play',16);
    run.setAttribute('aria-label',tr(running?'pause':'play'));
  }
  function request(){
    cancelAnimationFrame(raf);lastTime=0;updateButton();
    raf=requestAnimationFrame(render);
  }
  run.onclick=()=>{running=!running;request();};
  knob.oninput=()=>{running=false;u=+knob.value;request();};
  function show(side){
    const type=el(side==='a'?'ink-source':'ink-target').value;
    const word=el('word-'+side);
    word.closest('label').hidden=word.disabled=type!=='word';
    el('image-'+side).hidden=type!=='image';
  }
  function sampleSide(side,n){
    const type=el(side==='a'?'ink-source':'ink-target').value;
    const text=el('word-'+side).value.trim();
    if(type==='word'&&!text)throw new Error(L('Type a word to continue.','Введи слово.'));
    if(type==='image'&&!images[side])throw new Error(L('Choose the image to sample.','Выбери изображение.'));
    if(!['word','image'].includes(type))return {points:T.cloud(engine.motion,type,n),name:optionLabel('layouts',type),type};
    const mask=type==='word'?T.textMask(text,fonts,200):images[side];
    const mode=type==='word'?0:+el('ink-mode-'+side).value;
    const points=T.ink(engine.motion,mask,{count:n,mode,seed:side==='a'?42:1});
    return {points,name:type==='word'?text:L('Image','Фото'),type:'path'};
  }
  function rebuild(){
    if(closed)return false;
    clearTimeout(timer);
    pending=false;
    try{
      const n=+el('ink-count').value;
      if(!Number.isInteger(n)||n<1||n>65536)throw new Error('1 – 65 536');
      const a=sampleSide('a',n),b=sampleSide('b',n);
      config=morphRecipe(a.points,b.points,n,el('ink-style').value,a.name+' → '+b.name,b.type);
      renderer.motion.set(T.project({width:scene.width,height:scene.height,duration:scene.duration,
        projection:scene.projection,background:scene.background,layers:[config]}));
      msg.textContent=L('Drag to inspect the paths. Change timing later with the Mix keys.',
        'Потяни ползунок для просмотра. Время перехода можно изменить ключами смешивания.');
      submit.disabled=false;request();return true;
    }catch(error){
      submit.disabled=true;
      msg.textContent=error.message==='Empty mask'?L('No pixels in that mask. Try another channel.',
        'Маска пустая. Попробуй другой канал.'):error.message;
      config=null;
      paper.getContext('2d').clearRect(0,0,paper.width,paper.height);
      return false;
    }
  }
  function later(){
    pending=true;clearTimeout(timer);submit.disabled=false;timer=setTimeout(rebuild,95);
  }
  for(const side of ['a','b']){
    const kind=el(side==='a'?'ink-source':'ink-target');
    const file=el('ink-file-'+side),open=el('ink-open-'+side);
    show(side);
    kind.onchange=()=>{show(side);later();};
    el('word-'+side).oninput=later;
    el('ink-mode-'+side).onchange=later;
    open.onclick=()=>{file.value='';file.click();};
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      open.disabled=true;
      try{
        if(f.size>64*1024*1024 || !/^image\/(png|jpeg|webp)$/.test(f.type))throw new Error('PNG · JPEG · WebP ≤ 64 MiB');
        const image=await T.imageData(await rawFile(f));
        if(closed)return;
        images[side]=image;
        open.querySelector('span').textContent=f.name;
        rebuild();
      }catch(e){if(!closed)msg.textContent=e.message;}
      finally{open.disabled=false;}
    };
  }
  el('ink-count').oninput=later;
  el('ink-style').onchange=later;
  rebuild();
}
