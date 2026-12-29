// Templates are normal projects. One reusable renderer draws every thumbnail.
function gallery() {
  let index=0,stopped=false,request=0,holder=null;
  const cards=LIBRARY.map((s,i)=>'<button data-example="'+i+'"><canvas width="480" height="270"></canvas><span>'+esc(s.name)+'</span></button>').join('');
  modal(tr('songs'),'<div class="cards">'+cards+'</div>',true,()=>{
    stopped=true;
    cancelAnimationFrame(request);
    if(holder) {
      const gl=holder.backend.gl;
      holder.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  });
  const canvas=document.createElement('canvas');
  holder=new T.Engine(canvas,{layers:[]},{software:engine.kind==='software'});
  holder.resize(480,270);
  const buttons=$all('[data-example]',dialog);
  const models=LIBRARY.map(s=>T.project(s));
  let active=-1,current=-1,hoveredAt=0,last=0;
  function paint(now) {
    if(stopped)return;
    const i=index<buttons.length ? index++ : active;
    if (i>=0 && (!last || now-last>34 || current!==i)) {
      if (current!==i) {
        holder.motion.set(models[i]);
        current=i;
      }
      const dt=active===i?Math.max(0,now-hoveredAt)/1000:0;
      holder.render((dt+models[i].duration*.18)%models[i].duration,{quality:'draft'});
      buttons[i].querySelector('canvas').getContext('2d').drawImage(canvas,0,0);
      last=now;
    }
    if(index<buttons.length || active>=0)request=requestAnimationFrame(paint);
    else request=0;
  }
  buttons.forEach((b,i)=>{
    b.onpointerenter=()=>{
      if(hiddenMotion)return;
      active=i;hoveredAt=performance.now();
      if(!request)request=requestAnimationFrame(paint);
    };
    b.onpointerleave=()=>{active=-1;};
    b.onclick=async()=>{
      dismiss(false);
      try {await replaceScene(LIBRARY[i],{play:true});}catch(e){report(e);}
    };
  });
  request=requestAnimationFrame(paint);
}
const autumn=['#ff7041','#ffe9b0','#8ee9f2','#fe799a','#e1b4ff','#9baafe','#faead7','#e8ff7e'];
const themes=[
  ['#74ddea','#ff9361'],['#bcb8ff','#baefe3'],['#a941ff','#ff639e'],['#ff3319','#f6e5c4'],
  ['#42ed9f','#f3ffb0'],['#fff2dc','#ed9b3e'],['#407ef7','#b8e4ff'],['#ffb8df','#823dff']
];
const nextColor=current=>autumn[(autumn.indexOf(current)+1)%autumn.length];
function remix(l) {
  const idx=themes.findIndex(q=>q[0]===l.color);
  const pair=themes[(idx+1)%themes.length];
  l.color=pair[0];l.end_color=pair[1];l.seed=(l.seed+12347)%16777216;
}
function newItem(type) {
  const r=Math.min(scene.width,scene.height);
  const shapeDefaults={
    newCamera:{shape:'camera',color:'#b5a7fa',start:scene.layers.some(l=>l.shape==='camera')?seconds():0},
    newShape:{shape:'disc',size:r*.19,color:'#ffa15e'},
    newType:{shape:'text',size:r*.165,text:'TESSERA',color:'#f8f2e7'},
    newParticles:{shape:'disc',layout:'phyllotaxis',count:1100,radius:r*.34,size:r*.009,
      motion:'vortex',turns:2.4,color:'#83e9ff',end_color:'#ff8a62',glow:.35,shift:1,palette:'pulse'},
    new3d:{shape:'cube',size:r*.34,material:'satin',tilt:18,turn:25,motion:'tumble',color:'#ff9c65'},
    newLines:{shape:'disc',size:3,layout:'ring',count:139,radius:r*.364,links:'skip',skip:49,
      stroke:1.75,motion:'tide',amount:.72,color:'#6ddcfd',end_color:'#ffb464',shift:1,palette:'pulse'},
    newShader:{shape:'shader',size:scene.height,sx:scene.width/scene.height,shader:'silk',
      color:'#53e0ff',end_color:'#ef784d'}
  };
  if(!shapeDefaults[type])return;
  edit(()=>addLayer({name:tr(type),...shapeDefaults[type]}));
  changeMode('select');
  if(type==='newType'){
    const input=el('text-entry');
    input.focus();input.select();
  }
}
function layerMenu(target) {
  const types=[['newShape','circle'],['newType','text'],['new3d','box'],['newParticles','spark'],['newLines','line'],
    ['newShader','shader'],['newCamera','camera'],['sculpt','flower'],'-',['newImage','image'],['newSvg','path'],['newMesh','stack']];
  popup(target,types);
}
function layerOptions(target) {
  const l=selected();if(!l)return;
  const i=scene.layers.indexOf(l);
  popup(target,[
    ['rename','edit',tr('rename'),l.locked],['copy','duplicate'],[l.locked?'unlock':'lock',l.locked?'unlock':'lock'],
    ['visibility',l.enabled?'hidden':'eye',tr(l.enabled?'hide':'show')],'-',
    ['forward','up',tr('forward'),i===scene.layers.length-1||l.locked],
    ['back','down',tr('back'),i===0||l.locked],['bind','music',tr('bind'),l.locked],
    ['accent','palette',tr('accent'),l.locked],'-',['remove','trash',tr('remove'),l.locked]
  ]);
}
function removeLayer(l) {
  if(!l||l.locked)return;
  const i=scene.layers.indexOf(l);
  edit(()=>{
    scene.layers.splice(i,1);
    for(const child of scene.layers)if(child.parent===l.id)child.parent='';
    sel=scene.layers[Math.max(0,i-1)]?.id||'';
    selectedKey=null;
    if (l.asset && !scene.layers.some(q=>q.asset===l.asset))scene.assets=scene.assets.filter(a=>a.id!==l.asset);
  });
}
function quickGuide() {
  const sections=lang==='ru'?[
    ['Начни со сцены','Открой «Сцены», выбери пример и нажми пробел. Меняй число копий, раскладку и движение. Все изменения можно отменить.'],
    ['Создай движение','Выбери слой и поставь ромб рядом с параметром. Перемести оранжевый указатель и измени значение. Нажми ромб на шкале для настройки кривой.'],
    ['Попробуй рисунок','Перо рисует траекторию. Если выбран одиночный объект, он пойдёт по линии. Для сложной группы появится новая комета. В меню «Слой» есть «Контур из частиц» для перехода между словами.'],
    ['Привяжи ритм','Кнопка с волной открывает локальное аудио и субтитры. Кликни правой кнопкой по параметру, чтобы связать его с басом, курсором или метками.'],
    ['Сохрани результат','Проект .tessera можно редактировать. Для готового видео открой «Экспорт». Выбери HTML, если движение должно реагировать на курсор.']
  ]:[
    ['Start from a scene','Open Scenes, choose a study and press Space. Try changing the copies, pattern and motion. Each edit can be undone.'],
    ['Animate a parameter','Click a diamond beside a value. Move the orange playhead and change the value. Click a diamond on the timeline to edit its easing.'],
    ['Draw motion','Use the pen to draw a path for a single shape. On a group it creates a new comet. Choose Layer → Draw with particles to turn one word into another.'],
    ['Sync a beat','The waveform button opens local audio and captions. Right-click a parameter to link it to bass, pointer movement or markers.'],
    ['Save your work','Save downloads an editable .tessera project. Export renders media. HTML keeps the interaction live.']
  ];
  modal(tr('help'),'<div class="guide">'+sections.map(([a,b])=>'<h3>'+a+'</h3><p>'+b+'</p>').join('')+
    '<h3>'+tr('shortcuts')+'</h3><div class="shortcuts">'+Object.entries(keys).filter(([k])=>k!=='pause').map(([k,v])=>'<div class="row"><span>'+tr(k)+'</span><kbd>'+v+'</kbd></div>').join('')+
    '</div></div><div class="actions">'+command('scenes','scenes',tr('songs'),'primary')+'</div>',true);
}
