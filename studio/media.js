let pendingImport='open';
const accepted={decal:'image/png,image/jpeg,image/webp',texture:'image/png,image/jpeg,image/webp',svg:'.svg,image/svg+xml',open:'.tessera,.json,application/json',image:'image/png,image/jpeg,image/webp',mesh:'.obj',
  audio:'audio/*,.wav,.mp3,.flac,.m4a,.ogg,.opus',captions:'.srt,.vtt',stamp:'image/png,image/jpeg,image/webp'};
function chooseFile(type) {
  pendingImport=type;
  const input=el('file');
  input.value='';
  input.accept=accepted[type];
  input.click();
}
async function rawFile(f) {
  return new Promise((ok,fail)=>{
    const reader=new FileReader();
    reader.onload=()=>ok(reader.result);
    reader.onerror=()=>fail(reader.error);
    reader.readAsDataURL(f);
  });
}
function setAudio(buffer,name=''){
  track?.dispose();
  track=buffer?new T.Soundtrack(buffer):null;
  muted=false;soundName=name;
}
function playAudio(t) {
  if (!track || muted) return;
  track.play(t,{loop:loop&&tool!=='take'?scene.duration:0,end:scene.duration}).catch(err=>{
    muted=true;
    origin=performance.now();
    startSeconds=seconds();
    report(err);
  });
}
function soundDialog(){
  const hasAudio=!!track || !!scene.analyzer.length;
  const summary=track?esc(soundName)+' · '+track.duration.toFixed(2)+'s':hasAudio?
    L('Envelope saved. Reattach the local sound file to hear it.','В проекте есть огибающая. Чтобы услышать звук, снова выбери файл.'):
    L('Choose a local sound file to animate with bass, mids, treble and volume.','Открой локальный файл, чтобы привязать движение к басу, средним и высоким частотам или громкости.');
  modal(tr('audio'),'<p>'+summary+'</p><div class="dialogActions">'+
    command('importAudio','music')+command('captions','text')+
    (track?command('mute','note',muted?L('Unmute','Включить звук'):tr('mute')):'')+
    (hasAudio?command('forget','trash'):'')+
    (scene.cues.length?command('clearMarks','diamond',tr('clearMarks')+' · '+scene.cues.length):'')+
    '</div><p class="muted">'+L('Projects keep analyzed levels and markers. Audio stays in this session until you include it in a video.',
    'В проект сохраняются уровни и метки. Сам звук остаётся в этом окне, пока ты не добавишь его в видео.')+'</p>');
}
async function analyzeSound(file) {
  if(file.size>300*1024*1024)throw new RangeError(L('Maximum audio file size is 300 MB','До 300 МБ на аудиофайл'));
  const abort=new AbortController();
  const stopped=()=>abort.signal.aborted;
  modal(tr('audio'),'<p>'+esc(file.name)+'</p><progress max="1" id="analysis"></progress>');
  modalCancel=()=>{abort.abort();modalCancel=null;dismiss();};
  let buffer,info;
  try {
    buffer=await T.decodeSound(file);
    if(stopped())return;
    if(buffer.duration<.01 || buffer.duration>3600)throw new RangeError(L('Duration must be between 0.01 s and 1 h','От 0,01 секунды до часа'));
    info=await T.analyze(engine.motion,buffer,{signal:abort.signal,progress:v=>{if(!stopped())el('analysis').value=v;}});
  } catch(e) {if(!stopped()){
      modalCancel=null;
      el('analysis')?.remove();
      report(e.name==='EncodingError'||e.name==='NotSupportedError'?L('Could not decode audio. Try an uncompressed WAV.','Не удалось декодировать звук. Попробуй WAV без сжатия.'):e);
    }
    return;}
  if (stopped())return;
  modalCancel=null;
  const {analyzer,cues,bpm}=info;
  const l=selected();
  form(tr('audio'),'<p>'+esc(file.name)+' · '+buffer.duration.toFixed(2)+'s</p>'+
    checkField('fit-audio',L('Match project duration','Подогнать длину сцены'),true)+
    checkField('add-peaks',L('Use detected markers','Использовать найденные метки')+' ('+cues.length+')',!scene.cues.length)+
    (bpm?checkField('set-bpm',L('Set tempo','Установить темп')+' · '+Math.round(bpm)+' BPM',true):'')+
    (l&&!l.locked?checkField('add-bass',L('Pulse this layer with the bass','Пульсация слоя в такт басу'),!l.bindings.length):''),()=>{
      edit(()=>{
        scene.analyzer=Array.from(analyzer);
        if(el('fit-audio').checked)scene.duration=buffer.duration;
        if(el('add-peaks').checked)scene.cues=cues.slice();
        if(el('set-bpm')?.checked)scene.bpm=clamp(bpm,0,999);
        if(el('add-bass')?.checked) {
          l.bindings.push({field:'scale',source:'low',amount:.32,rate:1,phase:0});
          expanded.add('bindingTitle');
        }
        setAudio(buffer,file.name);
        frame=0;
      });
    });
}
function addCaptions(rows) {
  const size=Math.round(scene.height*.05);
  if (!rows.length) throw new Error(L('No valid captions','Не найдено ни одной реплики'));
  if(rows.length+scene.layers.length>1024)throw new Error(L('Up to 1024 layers','До 1024 слоёв в проекте'));
  const duration=Math.max(...rows.map(r=>r.end));
  if(duration>3600)throw new RangeError(L('Caption after 1 hour','Титр выходит за предел в один час'));
  const captions=rows.map(({start,end,text},i)=>T.layer({name:(i+1)+' · '+text.replace(/\s+/g,' ').slice(0,30),
    shape:'text',screen:true,size:Math.min(size,Math.max(4,scene.width*1.35/Math.max(1,...text.split('\n').map(s=>s.length)))),
    color:'#fffaf3',text,start,end,y:Math.round(scene.height*.35),id:uid('caption')}));
  edit(()=>{
    scene.layers.push(...captions);
    scene.duration=Math.max(scene.duration,duration);
    sel=captions[0].id;
    frame=clamp(Math.ceil(captions[0].start*scene.fps-1e-8),0,frames()-1);
    selectedKey=null;
  });
  status(L('Added '+rows.length+' caption layers','Слоёв с титрами добавлено — '+rows.length));
}
async function importFile(file,type) {
  if(!file || busy)return;
  if (file.size>128*1024*1024 && type!=='audio')throw new Error(L('This file exceeds 128 MB','Файл больше 128 МБ'));
  if(type==='audio')return analyzeSound(file);
  if (dialog.open)dismiss(false);
  if(type==='open') {
    const raw=await file.text();
    await replaceScene(raw,{clean:true});
    const custom=scene.layers.filter(l=>l.source&&!shadeStore.has(l.source));
    if(custom.length) status(tr('shaderPermission'),6000);
    return;
  }
  if(type==='captions')return addCaptions(T.captions(await file.text()));
  const name=file.name.replace(/\.[^.]+$/,'').slice(0,170);
  if(type==='svg'){
    if(file.size>4194304)throw new Error(L('Use an SVG under 4 MiB','Выбери SVG меньше 4 МиБ'));
    return vectors(await file.text(),name);
  }
  if(type==='image'||type==='stamp'||type==='mesh'||type==='texture'||type==='decal') {
    const target=selected();
    if(file.size>22*1024*1024) throw new Error(L('Use an asset under 22 MB','Максимальный размер ресурса — 22 МБ'));
    if(type!=='stamp' && scene.assets.length>=256)throw new Error(L('Asset limit is 256','Лимит в 256 ресурсов'));
    const mesh=type==='mesh',id=uid('asset');
    const data=mesh?await file.text():await rawFile(file);
    let shape;
    if(mesh) {
      const vertices=T.decodeObj(data,engine.motion);
      engine.assets.files.set(id,{kind:'obj',data,mesh:vertices});
      shape={shape:'mesh',size:scene.height*.56,material:'satin',tilt:-12,turn:-24,spin:0,
        keys:[{field:'ry',time:0,value:0,ease:'linear'},{field:'ry',time:scene.duration,value:360,ease:'linear'}]};
    } else {
      if(!/^data:image\/(jpeg|png|webp);base64,/.test(data))throw new Error('PNG · JPEG · WebP');
      const img=await T.imageData(data);
      if(type==='stamp')return sculpt(img);
      if(type==='texture'||type==='decal'){
        if(!target||target.locked||!scene.layers.includes(target))return;
        if(type==='texture'?target.shape!=='shader':!T.canMap(target))return;
        if(scene.assets.length>=256)throw new Error(L('Asset limit is 256','Лимит в 256 ресурсов'));
        engine.assets.files.set(id,{kind:'image',data,image:img});
        edit(()=>{
          scene.assets=[...scene.assets,{id,kind:'image',name,data}];
          if(type==='texture')target.asset=id;
          else{target.decal=id;expanded.add('colorTitle');}
        });
        return;
      }
      shape={shape:'image',size:Math.min(scene.height*.72,scene.width*.72*img.height/img.width),color:'#ffffff'};
    }
    edit(()=>{
      scene.assets=[...scene.assets,{id,kind:mesh?'obj':'image',name,data}];
      addLayer({name,asset:id,...shape});
    });
  }
}
function fileType(f) {
  if(f.type==='image/svg+xml'||/\.svg$/i.test(f.name))return 'svg';
  if (/\.(srt|vtt)$/i.test(f.name))return 'captions';
  if (/\.obj$/i.test(f.name))return 'mesh';
  if (f.type.startsWith('image/'))return 'image';
  if(f.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|opus|m4a)$/i.test(f.name))return 'audio';
  return 'open';
}
el('file').addEventListener('change',e=>importFile(e.target.files[0],pendingImport).catch(report));
window.addEventListener('dragover',e=>{ e.preventDefault();if(!dialog.open)document.body.classList.add('importing'); });
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('importing');});
window.addEventListener('drop',e=>{
  e.preventDefault();document.body.classList.remove('importing');
  if(dialog.open||!e.dataTransfer.files.length)return;
  const file=e.dataTransfer.files[0];
  importFile(file,fileType(file)).catch(report);
});
function sculpt(img=null) {
  const l=selected();
  const from=l?.shape==='text'?l.text:'TESSERA';
  const options=option('word',L('Another word','Другое слово'),true)+choices('layouts','',['sphere','torus','heart','trefoil','galaxy','dna','cloud','fern','butterfly','helix','hilbert']);
  const config=img?formRow(L('Sample','Источник'),dropdown('id="ink-mode"',
    option('1',L('Light pixels','Светлое'),true)+option('2',L('Dark pixels','Тёмное'))+option('0',L('Alpha','По альфе')),'Mask'))
    :formRow(tr('stampA'),stringField('word-a',from,96));
  form(tr('sculpt'),config+
    formRow(tr('target'),dropdown('id="ink-target"',options,tr('target')))+
    formRow(tr('stampB'),stringField('word-b','MOTION',96))+
    formRow(tr('count'),numField('ink-count',3600,1,65536,1))+
    '<p class="muted">'+L('The same particles travel between both silhouettes. Edit the timing with the Morph keys.',
      'Одни и те же частицы переходят между силуэтами. Время перехода регулируется ключами.')+'</p>',
    ()=>{
      const n=+el('ink-count').value, font=l?.font||'sans-serif',to=el('ink-target').value;
      const path=T.ink(engine.motion,img||T.textMask(el('word-a').value,font,200),
        {count:n,mode:img?+el('ink-mode').value:0,seed:42});
      const path2=to==='word'?T.ink(engine.motion,T.textMask(el('word-b').value,font,200),{count:n,seed:1}):[];
      const d=scene.duration, r=to==='word'&&!img?scene.width*.387:Math.min(scene.width,scene.height)*.391;
      const keys=[];
      for(const [field,points] of [['mix',[[0,0],[.12,0],[.43,1],[.61,1],[.94,0]]],
        ['scatter',[[0,0],[.12,0],[.265,.22],[.42,0],[.61,0],[.77,.22],[.94,0]]],
        ['ry',[[0,0],[.12,0],[.43,360],[.61,360],[.94,720]]]]) {
          for(const [t,value] of points)keys.push({field,time:d*t,value,ease:'sine'});
      }
      edit(()=>{
        if(l?.shape==='text'&&!l.locked)l.enabled=false;
        addLayer({name:L('Particle type','Текст из частиц'),layout:'path',target:to==='word'?'path':to,
          path,path2,shape:'disc',count:n,size:clamp(r/Math.sqrt(n)*.58,.5,28),radius:r,
          color:'#64dafa',end_color:'#ff9862',palette:'gradient',glow:.5,blend:'screen',keys});
        frame=0;
      });
      wasPlaying=!hiddenMotion;
    },{ok:tr('create'),extras:img?'':command('stampImage','image',L('Image','Фото'))});
  el('ink-target').onchange=()=>{
    const word=el('word-b');
    word.closest('label').hidden=word.disabled=el('ink-target').value!=='word';
  };
}
