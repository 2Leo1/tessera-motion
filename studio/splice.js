const joinNames=()=>[L('Dissolve','Наплыв'),L('Iris','Диафрагма'),L('Curtain','Занавес'),
  L('Push','Сдвиг'),L('Prism','Призма'),L('Cards','Плитки')];
function filmButton(id,glyph,label,caption='',css='',extra=''){
  return '<button type="button" class="'+css+'" id="film-'+id+'" data-cut="'+id+'" title="'+esc(label)+
    '" aria-label="'+esc(label)+'" '+extra+'>'+icon(glyph,17)+(caption?'<span>'+esc(caption)+'</span>':'')+'</button>';
}
function montageBody(){
  const b=filmButton,add=L('Add scene','Добавить сцену');
  return '<div class="film-head"><div class="cluster">'+
    b('exit','backArrow',L('Back to Studio','В редактор'),tr('story'))+'<i class="divider"></i>'+
    b('history','undo',tr('undo'))+b('future','redo',tr('redo'))+'</div>'+
    '<button type="button" class="film-name" data-cut="settings" title="'+esc(tr('settings'))+'"><i id="film-changed"></i>'+
    '<span id="film-title"></span><small id="film-res"></small>'+icon('down',14)+'</button>'+
    '<div class="cluster">'+b('help','help',tr('help'))+b('open','open',tr('open'))+
    b('save','save',tr('save'),tr('save'))+b('export','export',tr('export'),tr('export'),'primary')+'</div></div>'+
    '<div id="film-stage"><canvas id="film-preview"></canvas>'+
      '<div id="film-warning" class="limit-card" role="alert" hidden></div>'+
      '<div id="film-note" role="status" hidden></div></div>'+
    '<div id="film-inspect" aria-label="'+esc(tr('props'))+'"></div>'+
    '<div class="film-time"><div class="film-controls"><div class="cluster">'+
    b('add','plus',add,add,'soft')+b('insert','down',L('More sources','Другие источники'))+'<i class="divider"></i>'+
    b('audio','music',tr('audio'))+b('split','split',L('Split at playhead · S','Разрезать здесь · S'))+
    b('copy','duplicate',tr('copy'))+b('delete','trash',tr('remove'))+'</div>'+
    '<div class="cluster">'+b('home','start',tr('start'))+b('prev','leftStep',tr('previous'))+
    b('play','play',tr('play'))+b('next','rightStep',tr('next'))+b('loop','loop',tr('loop'))+'</div>'+
    '<div class="cluster"><button type="button" class="num" id="film-clock" data-cut="time" title="'+esc(tr('time'))+'"></button>'+
    '<span class="slash">/</span><span class="num muted" id="film-end"></span><i class="divider"></i>'+
    b('less','minus',tr('zoomOut'))+b('fit','fit',tr('fit'))+b('more','plus',tr('zoomIn'))+'</div></div>'+
    '<div id="film-scroll" tabindex="0" aria-label="'+esc(L('Montage timeline','Шкала монтажа'))+'">'+
    '<div id="film-rail"><canvas id="film-scale"></canvas><div id="film-cards"></div>'+
    '<canvas id="film-wave"></canvas><div id="film-needle"></div><div id="film-drop" hidden></div></div></div></div>'+
    '<input type="file" id="film-file" hidden>'+
    b('props','layers',tr('props'),tr('props'),'soft');
}
// Keep targets stable across blur/change. A pointer can already be down
// over an adjacent control when the previous field commits its value.
function updateFilmFields(parent,fresh){
  let node=parent.firstChild;
  for(const next of Array.from(fresh.childNodes)){
    const after=node?.nextSibling;
    if(!node || node.nodeType!==next.nodeType || node.nodeName!==next.nodeName ||
      node.id!==next.id || node.dataset?.cut!==next.dataset?.cut){
      if(node)node.replaceWith(next);else parent.appendChild(next);
    }else if(next.nodeType===3){
      if(node.data!==next.data)node.data=next.data;
    }else{
      for(const a of Array.from(node.attributes))if(!next.hasAttribute(a.name))node.removeAttribute(a.name);
      for(const a of Array.from(next.attributes))if(node.getAttribute(a.name)!==a.value)node.setAttribute(a.name,a.value);
      if(next.nodeName==='INPUT'){
        if(node.value!==next.value)node.value=next.value;
        node.checked=next.checked;
      }else if(next.nodeName==='SELECT'){
        const value=next.value;
        if(node.innerHTML!==next.innerHTML)node.replaceChildren(...Array.from(next.childNodes));
        if(node.value!==value)node.value=value;
      }else updateFilmFields(node,next);
    }
    node=after;
  }
  while(node){const old=node;node=node.nextSibling;old.remove();}
}
function inspectFilm(r){
  const c=r.clip(),p=r.project(),i=r.index,b=filmButton,clips=r.doc.clips;
  const shared=clips.reduce((n,x)=>n+Number(x.source===c.source),0);
  const maxJoin=T.cuts.maxJoin(clips,i);
  const rate=c.num+'/'+c.den;
  const rates=['0/1','1/4','1/2','3/4','1/1','5/4','3/2','2/1','3/1','4/1'];
  if(!rates.includes(rate))rates.push(rate);
  const lead=c.in_frame+c.phase*p.fps*c.num/(r.doc.fps*c.den);
  const speedLabel=L('Speed','Скорость'),from=L('First source frame','Начало в исходнике');
  const duration=L('Length in frames','Длина в кадрах');
  const box=el('film-inspect'),scroll=box.scrollTop;
  const join=T.transitions.indexOf(c.transition),names=joinNames();
  const field=(id,text,value,min,max)=>formRow(text,numField('film-'+id,value,min,max,1));
  const reference=T.visibleLayers(p).some(l=>l.source&&!shadeStore.has(l.source));
  const fresh=document.createElement('template');
  fresh.innerHTML='<div class="film-selected"><div><small>'+L('Clip','Клип')+' '+(i+1)+' / '+clips.length+'</small>'+
    '<h2 title="'+esc(p.name)+'">'+esc(p.name)+'</h2></div>'+b('dismiss','close',tr('close'))+'</div>'+
    '<div class="film-link">'+b('edit','edit',L('Edit source scene','Править сцену'),L('Edit scene','Править сцену'),'soft')+
    b('earlier','backArrow',L('Move earlier','Сдвинуть влево'),'','',!i?'disabled':'')+
    b('later','backArrow',L('Move later','Сдвинуть вправо'),'','',i+1===clips.length?'disabled':'')+'</div>'+
    '<div class="film-touch-row">'+b('touch-split','split',L('Split','Разрезать'),L('Split','Разрезать'),'soft')+
      b('touch-copy','duplicate',tr('copy'))+b('touch-delete','trash',tr('remove'),'','',clips.length===1?'disabled':'')+'</div>'+
    (shared>1?'<div class="film-linked">'+icon('stack',15)+'<span>'+L('Linked clips','Связанных клипов')+' · '+shared+'</span>'+
      '<button data-cut="separate">'+L('Unlink','Отделить')+'</button></div>':'')+
    (reference?'<button class="soft film-review" data-cut="review">'+esc(L('Review GLSL','Проверить GLSL'))+'</button>':'')+
    '<div class="film-section"><h3>'+L('Timing','Время')+'</h3>'+
    field('in',from,Math.floor(lead+1e-8),0,T.clipsToFrames(p,p.fps)-1)+
    field('length',duration,c.frames,1,T.cuts.maxFrames(r.doc,i))+
    formRow(speedLabel,dropdown('id="film-speed"',rates.map(k=>{
      const [a,d]=k.split('/').map(Number);
      return option(k,a?+(a/d).toFixed(3)+'×':L('Freeze','Стоп-кадр'),k===rate);
    }).join(''),speedLabel))+
    '<div class="film-direction">'+checkField('film-reverse',L('Reverse','Обратно'),c.reverse)+
    '<span class="num muted">'+(c.frames/r.doc.fps).toFixed(2)+' '+L('s','с')+'</span></div></div>'+
    '<div class="film-section"><h3>'+L('Transition in','Входящий переход')+'</h3>'+
    (maxJoin?'<div class="film-joins">'+T.transitions.map((key,k)=>
       '<button type="button" data-cut="transition" data-kind="'+key+'" class="'+(c.overlap&&k===join?'on':'')+'" aria-pressed="'+(!!c.overlap&&k===join)+'">'+
       '<i class="'+key+'"></i><span>'+names[k]+'</span></button>').join('')+'</div>'+
       field('join',L('Frames','Кадров'),c.overlap,0,maxJoin)+
       (c.overlap?formRow(tr('ease'),dropdown('id="film-ease"',choices('eases',c.ease),tr('ease')))+
        '<div class="row">'+b('test','play',tr('preview'),tr('preview'),'soft')+
        '<button type="button" data-cut="cut">'+L('Remove','Убрать')+'</button></div>':
        '<small>'+L('No transition. Choose a tile to try one.','Склейка без перехода. Выбери эффект выше.')+'</small>'):
      '<p>'+esc(!i?L('Add a second clip to blend scenes.','Добавь второй клип, чтобы соединить сцены.'):
        L('Leave at least three frames on both sides.','Нужно хотя бы три свободных кадра с каждой стороны.'))+'</p>')+
    '</div>';
  updateFilmFields(box,fresh.content);
  box.scrollTop=scroll;
  el('film-delete').disabled=clips.length===1;
  el('film-copy').disabled=clips.length>=32768;
}
function joinPreview(){
  const f=film,c=f.clip(),r=f.range();
  const gap=Math.round(f.doc.fps*.32);
  if(!c.overlap)return;
  if(hiddenMotion){f.seek(r.start+Math.floor(c.overlap/2));return;}
  f.play(Math.max(0,r.start-gap),Math.min(f.doc.frames,r.start+c.overlap+gap),true);
}
function changeClip(field,value){
  const f=film,i=f.index,doc=f.doc;
  let next=T.cuts.draft(doc);
  const c=next.clips[i];
  const check=(v,lo,hi)=>{
    if(!Number.isInteger(v)||v<lo||v>hi)throw new RangeError(L('Enter a whole number between ','Введи целое число от ')+lo+L(' and ',' до ')+hi);
    return v;
  };
  if(field==='speed'){
    next=T.cuts.speed(doc,i,...value.split('/').map(Number));
  }else if(field==='reverse')c.reverse=value;
  else if(field==='length'){
    c.frames=check(value,1,T.cuts.maxFrames(doc,i));T.cuts.repair(next.clips);
  }else if(field==='in'){
    const p=f.project();
    c.in_frame=check(value,0,T.clipsToFrames(p,p.fps)-1);
    c.phase=0;c.frames=Math.min(c.frames,T.cuts.maxFrames(next,i));T.cuts.repair(next.clips);
  }else if(field==='join'||field==='transition'||field==='ease'){
    const max=T.cuts.maxJoin(next.clips,i);
    if(field==='transition'){
      c.transition=value;
      if(!c.overlap)c.overlap=Math.min(max,Math.max(2,Math.round(doc.fps*.55)));
    }else if(field==='join'){
      c.overlap=check(value,0,max);
      if(value===1)throw new RangeError(L('Use 0 for a cut or at least 2 frames','Введи 0 для склейки или хотя бы 2 кадра'));
    }else c.ease=value;
    f.install(next);
    if(c.overlap)joinPreview();
    return;
  }else return;
  f.install(next);
}
function addSceneToFilm(input,existing=''){
  const f=film,next=T.cuts.draft(f.doc),i=f.index+1;
  const project=existing?next.sources.find(s=>s.id===existing).project:T.project(input);
  const id=existing||uid('src');
  if(!existing)next.sources.push({id,project});
  const clip={source:id,id:uid('c'),frames:T.clipsToFrames(project,next.fps),overlap:0};
  next.clips.splice(i,0,clip);T.cuts.repair(next.clips);
  f.install(next,i);
  if(!hiddenMotion)f.play();
}
function chooseForFilm(type){
  const input=el('film-file');
  input.value='';
  input.accept=type==='sound'?accepted.audio:accepted.open;
  input.onchange=async()=>{
    try{
      const file=input.files[0];if(!file)return;
      if(type==='sound'){
        const data=await T.decodeSound(file);
        film.setMusic(data,file.name);film.top();film.note(file.name);return;
      }
      await importForFilm(file,type==='open');
    }catch(e){movieIssue(e);}
  };
  input.click();
}
async function importForFilm(file,replace=false){
  if(file.size>128*1024*1024)throw new Error(L('This file exceeds 128 MB','Файл больше 128 МБ'));
  const model=JSON.parse(await file.text());
  if(model?.kind==='sequence')film.replace(T.sequence(model));
  else if(replace)film.replace(T.cutList([model]),true);
  else addSceneToFilm(model);
}
function filmSources(){
  const more=(key,symbol,text,small='')=>'<button type="button" class="soft" data-insert="'+key+'">'+icon(symbol,16)+esc(text)+
    (small?'<small>'+esc(small)+'</small>':'')+'</button>';
  modal(L('Add to montage','Добавить в монтаж'),'<div class="dialogActions film-sources">'+
    more('gallery','scenes',tr('scenes'))+more('current','frame',L('Current Studio scene','Текущая сцена'),scene.name)+
    more('file','open',L('From file…','Из файла…'),'.tessera')+
    '<h3>'+L('Open another montage','Открыть другой монтаж')+'</h3>'+
    more('new','plus',L('Start from the current scene','Начать с текущей сцены'),L('Can undo','Можно отменить'))+
    more('demo','play',tr('filmDemo'),'Signal garden')+
    '<h3>'+L('Reuse a scene','Повторить сцену')+'</h3>'+
    film.doc.sources.map((s,i)=>more(i,'stack',s.project.name,s.project.duration.toFixed(2)+'s')).join('')+'</div>');
  for(const node of $all('[data-insert]',dialog))node.onclick=()=>{
    try{
      dismiss(false);
      const key=node.dataset.insert;
      if(key==='file')chooseForFilm('insert');
      else if(key==='new'){
        const name=scene.name.slice(0,480)+' · '+tr('story');
        film.replace(T.cutList([scene],{name}));
        if(track){film.setMusic(track.buffer,soundName,muted);film.top();}
      }
      else if(key==='demo')playShowcase();
      else if(key==='current')addSceneToFilm(scene);
      else if(key==='gallery')gallery(p=>addSceneToFilm(p));
      else addSceneToFilm(null,film.doc.sources[+key].id);
    }catch(e){movieIssue(e);}
  };
}
function filmSound(){
  const f=film;
  modal(L('Montage soundtrack','Звук монтажа'),
    '<p>'+esc(f.music?f.sound:L('One local track runs through all the cuts.','Одна локальная дорожка на весь монтаж.'))+'</p>'+
    '<p class="muted">'+esc(L('The film file stores the scenes. Reattach audio after reopening.','В файле остаются сцены. Звук при повторном открытии нужно подключить заново.'))+'</p>'+
    '<div class="dialogActions"><button class="soft" id="film-audio-add">'+icon('music')+tr('importAudio')+'</button>'+
    (f.music?'<button class="soft" id="film-audio-mute">'+(f.muted?L('Unmute','Включить звук'):tr('mute'))+'</button>'+
      '<button class="soft" id="film-audio-remove">'+tr('forget')+'</button>':'')+'</div>');
  el('film-audio-add').onclick=()=>{dismiss(false);chooseForFilm('sound');};
  if(f.music){
    el('film-audio-mute').onclick=()=>{f.muted=!f.muted;f.top();f.strip.window(true);dismiss(false);};
    el('film-audio-remove').onclick=()=>{f.setMusic(null);f.top();dismiss(false);};
  }
}
function filmSettings(){
  const f=film,d=f.doc;
  form(tr('story'),formRow(tr('title'),stringField('film-name',d.name))+
    formRow(tr('width'),numField('film-width',d.width,16,8192,1))+
    formRow(tr('height'),numField('film-height',d.height,16,8192,1))+
    formRow(tr('fps'),numField('film-fps',d.fps,1,240,1))+
    '<p class="muted">'+esc(L('Different aspect ratios fit without stretching.','Пропорции исходных сцен сохраняются.'))+'</p>',()=>{
      const fps=+el('film-fps').value;
      const next=fps===d.fps?T.cuts.draft(d):T.cuts.retime(d,fps);
      next.width=+el('film-width').value;next.height=+el('film-height').value;
      next.name=el('film-name').value.trim()||tr('story');
      f.install(next,f.index,Math.round(f.pos*fps/d.fps));
    });
}
function reviewFilmShader(){
  const sources=[...new Set(T.visibleLayers(film.project()).filter(l=>l.shape==='shader'&&l.source&&!shadeStore.has(l.source)).map(l=>l.source))];
  if(!sources.length)return;
  form(L('Review shader','Проверить шейдер'),'<p>'+esc(L('Run only code you trust. This applies to this session.','Запускай только доверенный код. Разрешение действует в этом сеансе.'))+'</p>'+
    sources.map(s=>'<textarea class="film-shader" readonly aria-label="GLSL">'+esc(s)+'</textarea>').join(''),()=>{
      for(const src of sources)film.viewer.useShader(src);
      film.refresh();
    },{ok:L('Enable','Разрешить')});
}
function filmGuide(){
  modal(tr('story'),'<div class="guide">'+[
    [L('Collect scenes','Собери сцены'),L('Add a scene with +. The arrow opens files and the current Studio scene. Reuse an existing scene to keep it linked.',
      'Кнопка «+» добавит пример. По стрелке можно взять файл, текущую сцену или повторно использовать уже загруженную.')],
    [L('Arrange and cut','Монтаж'),L('Drag a card to reorder it. Drag on the ruler to seek. S splits at the playhead. Brackets trim the start and end. Alt + arrows move a clip.',
      'Перетаскивай карточки для смены порядка, а по линейке — для перемотки. S разрежет клип. Клавиши [ и ] подрежут начало и конец. Alt и стрелки двигают клип.')],
    [L('Blend clips','Соедини клипы'),L('Select the second clip, then try a tile in Transition in. Each transition overlaps two clips and shortens the edit.',
      'Выбери второй клип и нажми на плитку в разделе «Входящий переход». Переход накладывает два клипа друг на друга и сокращает хронометраж.')],
    [L('Return to the layers','Вернись к слоям'),L('Edit scene opens its layers. Update film applies the change to every linked cut. Unlink first to edit just one.',
      '«Править сцену» открывает слои. «В монтаж» обновит связанные клипы. Отдели копию перед правкой, если нужен один клип.')]
  ].map(([t,msg])=>'<h3>'+t+'</h3><p>'+msg+'</p>').join('')+'</div>');
}
async function filmAction(key,button){
  const r=film;
  if(!r||!montage.open||dialog.open)return;
  if(key.startsWith('touch-'))key=key.slice(6);
  const skipPause=['play','loop','props','dismiss','more','less','fit'].includes(key);
  if(!skipPause)r.pause();
  const i=r.index,d=r.doc,clip=r.clip(),range=r.range();
  switch(key){
    case 'exit':r.hide();return;
    case 'props':montage.classList.add('props');return;
    case 'dismiss':montage.classList.remove('props');return;
    case 'history':return r.history();
    case 'future':return r.history(true);
    case 'settings':return filmSettings();
    case 'help':return filmGuide();
    case 'open':return chooseForFilm('open');
    case 'save':return r.save();
    case 'export':return exportDialog({document:d,time:r.pos/d.fps,frame:r.pos,track:r.music,muted:r.muted});
    case 'add':return gallery(p=>addSceneToFilm(p));
    case 'insert':return filmSources();
    case 'audio':return filmSound();
    case 'home':r.seek(0,true);return r.strip.reveal();
    case 'prev':case 'next':r.seek(r.pos+(key==='next'?1:-1),true);return r.strip.reveal();
    case 'time':return form(tr('time'),formRow(tr('frame'),numField('film-frame',r.pos,0,d.frames-1,1)),()=>{
      r.seek(+el('film-frame').value,true);r.strip.reveal();
    });
    case 'play':return r.playing?r.pause():r.play();
    case 'loop':{
      const live=r.playing;r.pause();r.loop=!r.loop;r.top();if(live)r.play();return;
    }
    case 'less':case 'more':case 'fit':return r.strip.scale(key==='fit'?1:r.zoom*(key==='more'?2:.5));
    case 'edit':return editSource();
    case 'review':return reviewFilmShader();
    case 'test':return joinPreview();
    case 'cut':return changeClip('join',0);
    case 'transition':return changeClip('transition',button.dataset.kind);
    case 'earlier':case 'later':{
      const to=i+(key==='earlier'?-1:1);
      if(to>=0&&to<d.clips.length)r.install(T.cuts.move(d,i,to),to);
      return;
    }
    case 'separate':{
      const next=T.cuts.draft(d),id=uid('src'),p=r.project();
      next.sources.push({id,project:{...p,name:p.name.slice(0,487)+' · '+L('Copy','Копия')}});
      next.clips[i].source=id;
      return r.install(next,i,r.pos);
    }
    case 'copy':{
      const next=T.cuts.draft(d);
      next.clips.splice(i+1,0,{...clip,id:uid('c'),overlap:0});
      T.cuts.repair(next.clips);
      return r.install(next,i+1);
    }
    case 'delete':
      if(d.clips.length>1)return r.install(T.cuts.remove(d,i),Math.min(i,d.clips.length-2));
      return;
    case 'trimIn':case 'trimOut':{
      const pos=r.pos-range.start;
      if(pos<0||pos>=clip.frames)return;
      return r.install(T.cuts.trim(d,i,key==='trimIn'?pos:0,key==='trimIn'?clip.frames:pos+1),i);
    }
    case 'split':{
      let row=i;
      if(r.pos<range.start||r.pos>=range.end)row=r.at(r.pos);
      const offset=r.pos-r.viewer.plan.ranges[row].start;
      if(!T.cuts.canSplit(d,row,offset)){
        r.note(L('Move the playhead inside the clip, away from a transition.',
          'Перемести указатель внутрь клипа за границу перехода.'));return;
      }
      return r.install(T.cuts.split(d,row,offset,uid('c')),row+1,r.pos);
    }
  }
}
function filmCommand(key,button){
  return filmAction(key,button).catch(movieIssue);
}
montage.addEventListener('cancel',e=>{
  e.preventDefault();
  if(montage.classList.contains('props'))montage.classList.remove('props');
  else film.hide();
});
montage.addEventListener('click',e=>{
  const button=e.target.closest('[data-cut]');
  if(button&&!button.disabled)filmCommand(button.dataset.cut,button);
  else if(e.target.closest('#film-stage')){
    if(montage.classList.contains('props'))montage.classList.remove('props');
    else filmCommand('play');
  }
});
montage.addEventListener('change',ev=>{
  const node=ev.target;
  if(!node.closest('#film-inspect')||!node.id.startsWith('film-'))return;
  try{
    if(node.type==='number'&&!node.value)throw new Error(L('Enter a number','Нужно число'));
    changeClip(node.id.slice(5),node.type==='checkbox'?node.checked:node.type==='number'?+node.value:node.value);
  }catch(error){film.invalidField=true;inspectFilm(film);movieIssue(error);}
});
// Replacing inspector fields can return focus to body in Chromium.
document.addEventListener('keydown',e=>{
  if(e.isComposing||dialog.open||!montage.open||!film)return;
  const mod=e.metaKey||e.ctrlKey;
  const letter=e.code.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
  if(mod && ['s','o','e'].includes(letter)){
    e.preventDefault();e.stopImmediatePropagation();
    film.invalidField=false;
    if(!e.repeat&&finishField(e.target)&&!film.invalidField)
      filmCommand(({s:'save',o:'open',e:'export'})[letter]);
    return;
  }
  if(e.target.type==='checkbox'&&e.key===' ')return;
  if(e.target.closest('input:not([type=checkbox]),select,textarea,[contenteditable=true]')){
    if(e.key==='Enter'&&e.target.type==='number'){e.preventDefault();e.target.blur();}
    if(e.key==='Escape'){e.preventDefault();inspectFilm(film);el('film-play').focus({preventScroll:true});}
    return;
  }
  if(e.key==='Escape' || e.key==='Tab')return;
  const key=mod?({z:e.shiftKey?'future':'history',y:'future',d:'copy'})[letter]:
    ({s:'split',b:'exit',g:'add',delete:'delete',backspace:'delete',home:'home',' ':'play','?':'help',
      arrowleft:e.altKey?'earlier':'prev',arrowright:e.altKey?'later':'next','=':'more','+':'more','-':'less','0':'fit'})[letter]||
    ({BracketLeft:'trimIn',BracketRight:'trimOut'})[e.code];
  if(key){
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat&&!['prev','next'].includes(key))return;
    if((key==='prev'||key==='next')&&e.shiftKey){
      film.seek(film.pos+(key==='next'?10:-10),true);film.strip.reveal();
    }else filmCommand(key);
  }else if(!mod&&e.key==='End'){e.preventDefault();film.seek(film.doc.frames-1,true);film.strip.reveal();}
});
montage.addEventListener('dragover',e=>e.preventDefault());
montage.addEventListener('drop',e=>{
  e.preventDefault();e.stopPropagation();
  if(dialog.open)return;
  const file=e.dataTransfer.files[0];if(!file)return;
  film.pause();
  if(fileType(file)==='audio'){
    T.decodeSound(file).then(data=>{film.setMusic(data,file.name);film.top();film.note(file.name);}).catch(movieIssue);
  }else importForFilm(file).catch(movieIssue);
});
