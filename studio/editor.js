// Application state is kept separate from the portable runtime. The live
// document is a normalized scene and remains usable without the editor.
const C=T.catalog, P=T.P, clamp=T.clamp;
const el=id=>document.getElementById(id);
const $all=(selector,root=document)=>Array.from(root.querySelectorAll(selector));
const byAction=key=>document.querySelector('[data-go="'+key+'"]');
const canvas=el('canvas'), overlay=el('overlay'), ink=overlay.getContext('2d');
const matte=el('matte'),view=el('view'),timeline=el('timeline'),sheet=el('sheet'),panel=el('inspector'),dialog=el('dialog'),pop=el('popover');
const hiddenMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const compact=()=>matchMedia('(max-width:840px),(max-height:500px)').matches;
const small=()=>matchMedia('(max-width:640px)').matches;
const finite=(x,def=0)=>Number.isFinite(+x)?+x:def;
const uid=prefix=>prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
const last=a=>a[a.length-1];
const percent=t=>100*t/scene.duration+'%';
const frames=()=>Math.max(1,Math.ceil(scene.duration*scene.fps-1e-8));
// Export frames are half-open. An author may still select the key at
// duration, or any subframe event recorded by a live performance.
const cursorTime=()=>!playing&&selectedKey&&frameFor(selectedKey.time)===frame?selectedKey.time:frame/scene.fps;
const seconds=()=>frame/scene.fps;
const previewTime=()=>Math.min(cursorTime(),scene.duration-1e-9);
function clearKey() {
  if(!selectedKey)return;
  selectedKey=null;
  for(const k of $all('.key.chosen',sheet))k.classList.remove('chosen');
}
const selected=()=>scene.layers.find(l=>l.id===sel);
const frameFor=t=>clamp(Math.round(t*scene.fps),0,frames()-1);
const timeAtFrame=(f,fps=scene.fps)=>{
  const n=Math.max(0,Math.floor(f)),pad=v=>String(v).padStart(2,'0');
  return [pad(Math.floor(n/fps/60)),pad(Math.floor(n/fps)%60),String(n%fps).padStart(fps>100?3:2,'0')].join(':');
};
let engine,scene,sel='',frame=0,playing=false,loop=true,tool='select';
let zoom=1,panX=0,panY=0,preview=['auto','full','half','draft'].includes(pref('preview'))?pref('preview'):'auto';
let dirty=false,busy=false,gesture=null,track=null,soundName='',muted=false,wasPlaying=false;
let origin=0,startSeconds=0,tickRequest=0,lastPaint=-1,renderRequest=0,lastStats=null;
let menuTarget=null,dialogExit=null,interactive=false,autoKey=false,selectedKey=null;
let previous=[],future=[],batch=null,saveTimer=0,rev=0,knownClean=0,revisionCount=0;
const expanded=new Set(['shot','geometry','motion','layout','text','shader','warpTitle','inkTitle']);
const shadeStore=new Set();
const storageKey='draft.v1';

function status(message,ms=2550) {
  const box=el('status');
  clearTimeout(box._t);
  box.textContent=message;
  box.classList.add('visible');
  box._t=setTimeout(()=>box.classList.remove('visible'),ms);
}
function report(error) {
  const msg=error?.message || String(error);
  if (dialog.open) {
    let box=dialog.querySelector('.error');
    if (!box) {
      box=document.createElement('p');
      box.className='error';
      box.setAttribute('role','alert');
      dialog.append(box);
    }
    box.textContent=msg;
    box.scrollIntoView({block:'nearest'});
  } else status(msg,6000);
}
function topState() {
  document.title=scene.name+' · Tessera';
  el('filename').textContent=scene.name || L('Untitled','Без названия');
  el('res').textContent=scene.width+' × '+scene.height;
  el('fps').textContent=scene.fps+' fps';
  el('begin').hidden=rev!==0||dirty||editingSource||scene.name!==LIBRARY[0].name;
  el('dirty').classList.toggle('changed',dirty);
  el('dirty').title=dirty?tr('changed'):'';
  byAction('undo').disabled=!previous.length;
  byAction('redo').disabled=!future.length;
  byAction('loop').classList.toggle('active',loop);
  byAction('loop').setAttribute('aria-pressed',String(loop));
  byAction('perform').classList.toggle('active',!!scene.performance.length);
  byAction('audio').classList.toggle('active',!!track || !!scene.analyzer.length);
  const mark=el('gpu-status');
  mark.hidden=engine.kind!=='software' && preview==='auto';
  mark.textContent=engine.kind==='software'?'CPU':tr(preview);
  mark.title=tr('perf');
}
function translate() {
  document.documentElement.lang=lang;
  for (const e of $all('[data-l]')) e.textContent=tr(e.dataset.l);
  for (const e of $all('[data-icon]')) e.innerHTML=icon(e.dataset.icon);
  for (const b of $all('#top button[data-go],#tools button[data-go],#transport button[data-go],#showInspector')) {
    b.title=label(b.dataset.go==='size'?'canvasSize':b.dataset.go);
    b.setAttribute('aria-label',tr(b.dataset.go==='size'?'canvasSize':b.dataset.go));
  }
  describeGrips();
  playButton();
}
function updateDirty() {
  dirty=rev!==knownClean || !!batch?.inputPending;
  topState();
}
function stash(force=false) {
  if (editingSource || (!dirty&&!force) || gesture?.mode==='take' || performanceTake) return;
  const data=T.serialize(scene);
  if (data.length<=3200000 && pref(storageKey,data)) return;
  if (!el('dirty').dataset.warned) {
    el('dirty').dataset.warned='1';
    status(L('Save to a file to keep this project. Draft storage is full or unavailable.',
      'Сохрани проект в файл. Для черновика мало места или хранилище недоступно.'),5000);
  }
}
function queueDraft(force=false){
  clearTimeout(saveTimer);
  if (dirty||force) saveTimer=setTimeout(()=>stash(force),700);
}
// Text, number and scrub inputs may remain focused until the page closes.
// Persist the current model after a quiet interval, keeping one undo record
// for the whole gesture. An input may be the first change in a saved file.
function pendingInput(){
  if(!batch||busy)return;
  batch.inputPending=true;
  if(!dirty)updateDirty();
  queueDraft();
}
// The large immutable payloads of assets, drawings and envelopes are shared
// by snapshots. Dragging a slider records a single edit and no image copies.
function snapshot() {
  const shapes=scene.layers.map(l=>[l.path,l.path2,l.trace,l.profile,l.contours]);
  const flat={...scene,assets:[],analyzer:[],performance:[],layers:scene.layers.map(l=>({...l,path:[],path2:[],trace:[],profile:[],contours:[]}))};
  return {body:T.serialize(flat),shapes,assets:scene.assets,analyzer:scene.analyzer,performance:scene.performance,sel,frame,rev,
    sound:track?.buffer || null,soundName};
}
function unpack(s) {
  const raw=JSON.parse(s.body);
  raw.assets=s.assets;
  raw.analyzer=s.analyzer;
  raw.performance=s.performance;
  raw.layers.forEach((l,i)=>{[l.path,l.path2,l.trace,l.profile,l.contours]=s.shapes[i];});
  return raw;
}
function changed(a,b) {
  return a.body!==b.body || a.sound!==b.sound || a.assets!==b.assets || a.analyzer!==b.analyzer || a.performance!==b.performance ||
    a.shapes.some((q,i)=>q.some((v,j)=>v!==b.shapes[i]?.[j]));
}
// Limit history by retained bytes as well as action count. A ten-minute
// recording and a ten-character title should not imply the same memory bill.
function rememberState(stack,state){
  stack.push(state);
  if(stack.length>80)stack.shift();
  const seen=new Set();
  let total=0;
  function account(value,cost){
    if(value&&!seen.has(value)){seen.add(value);total+=cost;}
  }
  for(let i=stack.length-1;i>=0;i--){
    const s=stack[i];
    total+=2*s.body.length;
    account(s.analyzer,s.analyzer.length*8);
    account(s.performance,s.performance.length*8);
    if(s.sound)account(s.sound,s.sound.length*s.sound.numberOfChannels*4);
    for(const asset of s.assets)account(asset,asset.data.length*2);
    for(const [a,b,c,profile,contours] of s.shapes){
      account(a,a.length*8);account(b,b.length*8);account(c,c.length*8);
      account(profile,profile.length*8);account(contours,contours.length*24);
      for(const path of contours)account(path,path.length*8);
    }
    if(total>128*1024*1024){stack.splice(0,Math.min(i+1,stack.length-1));break;}
  }
}
function capture() { if (!batch && !busy) batch=snapshot(); }
function commit() {
  if (!batch) return;
  const old=batch;
  batch=null;
  if (!changed(old,snapshot())) {
    if(old.inputPending){updateDirty();queueDraft(true);}
    return;
  }
  rememberState(previous,old);
  future.length=0;
  rev=++revisionCount;
  updateDirty();
  queueDraft();
}
function apply() {
  // Compilation and bounds checks run synchronously. An invalid edit must
  // reach edit() so it can reinstate the last good snapshot before saving.
  engine.compile().then(invalidate).catch(report);
  invalidate();
}
function edit(fn,{keep=false}={}) {
  if (busy) return;
  capture();
  try {
    fn();
    apply();
    commit();
    if (!keep) refresh();
  } catch(e) {
    const old=batch;
    batch=null;
    if (old) restore(old);
    report(e);
  }
}
async function restore(s) {
  closeOrganizer();
  busy=true;
  pause();
  try {
    await engine.open(unpack(s));
    scene=engine.scene;
    sel=s.sel;frame=s.frame;rev=s.rev;
    if ((track?.buffer || null)!==s.sound) setAudio(s.sound,s.soundName);
    selectedKey=null;
    updateDirty();
    // Undoing back to the saved revision must replace a newer stale draft.
    if(!dirty)stash(true);
    queueDraft();
    refresh();revealLayer();
  } finally { busy=false; }
}
async function undo(redo=false) {
  if (busy) return;
  commit();
  const from=redo?future:previous, to=redo?previous:future;
  if (!from.length) return;
  const next=from.pop();
  rememberState(to,snapshot());
  try{await restore(next);}
  catch(err){
    from.push(next);
    to.pop();
    throw err;
  }
}
async function replaceScene(raw,{clean=false,play=false,remember=true}={}) {
  if (busy) return;
  closeOrganizer();
  commit();
  const old=snapshot();
  const resume=playing;
  busy=true;
  pause();
  try {
    await engine.open(raw);
    scene=engine.scene;
    resetPreview();
    setAudio(null);
    clearTimeout(el('status')._t);
    el('status').classList.remove('visible');
    if (remember)rememberState(previous,old);
    else previous=[];
    future=[]; batch=null;
    rev=++revisionCount;
    if (clean) knownClean=rev;
    sel=last(scene.layers)?.id||'';
    frame=0;selectedKey=null;
    zoom=1;panX=0;panY=0;timelineZoom=1;
    sheet.scrollTop=sheet.scrollLeft=0;
    el('dirty').removeAttribute('data-warned');
    changeMode('select');
    updateDirty();
    refresh();
    queueDraft();
    if (play && !hiddenMotion) start();
  } catch(e) {
    if (resume) start();
    throw e;
  } finally { busy=false; }
}
function select(id,show=false) {
  closeOrganizer();
  if (sel!==id) { commit(); clearKey(); sel=id; }
  if(show && compact()) document.body.classList.add('props');
  inspect();
  for (const t of $all('.track[data-id]')) t.classList.toggle('active',t.dataset.id===sel);
  invalidate();
}
function addLayer(config) {
  if (scene.layers.length>=1024) throw new RangeError(L('Layer limit reached','Все 1024 слоя заняты'));
  const layer=T.layer({...config,id:uid('l')});
  scene.layers.push(layer); sel=layer.id; selectedKey=null;
  sheet.scrollTop=0;
  if (compact()) document.body.classList.add('props');
  return layer;
}
function refresh() {
  interactive=scene.layers.some(usesPointer);
  if (!selected()) sel=last(scene.layers)?.id || '';
  frame=clamp(frame,0,frames()-1);
  topState();
  inspect();
  arrange();
  playButton();
  place();
}
function playButton() {
  const b=el('play'),state=playing?'pause':'play';
  b.innerHTML=icon(state,17,true);
  b.title=label(state);
  b.setAttribute('aria-label',tr(state));
}
function pause() {
  if (playing) {
    playing=false;
    cancelAnimationFrame(tickRequest);
    track?.pause();
    playButton();
    invalidate();
    updateControls();
  }
}
function start() {
  if (playing || document.hidden) return;
  clearKey();
  if (frame>=frames()-1) frame=0;
  playing=true;
  hideGrips();
  stamp=slow=steady=0;
  if(renderRequest){cancelAnimationFrame(renderRequest);renderRequest=0;lastPaint=-1;}
  startSeconds=seconds();
  origin=performance.now();
  playAudio(startSeconds);
  playButton();
  tickRequest=requestAnimationFrame(tick);
}
function jump(target,stop=true,preserveKey=false) {
  if(stop) pause();
  if (!preserveKey)clearKey();
  frame=clamp(Math.round(target),0,frames()-1);
  position(true);
  updateControls();
  invalidate();
}
function tick(now) {
  if (!playing) return;
  let t=track&&!muted ? track.time() : startSeconds+(now-origin)/1000;
  if (gesture?.mode==='take' && t>=gesture.end) {
    endGesture();return;
  }
  if (t>=scene.duration) {
    if (performanceTake) {finishPerformance(false,scene.duration);return;}
    if (!loop) { jump(frames()-1); return; }
    t%=scene.duration;
    origin=now;
    startSeconds=t;
    playAudio(t);
  }
  const f=clamp(Math.floor(t*scene.fps),0,frames()-1);
  if (f!==frame || lastPaint<0) {
    adaptPreview();
    frame=f;
    position();
    draw();
    if (now-lastPanel>65) { updateControls(); lastPanel=now; }
  }
  if(playing) tickRequest=requestAnimationFrame(tick);
}
let lastPanel=-100;
function invalidate() {
  if (renderRequest) return;
  renderRequest=requestAnimationFrame(()=>{renderRequest=0;draw();});
}
function changeMode(mode) {
  tool=mode;
  for (const id of ['select','handles','hand','pen','take']) {
    byAction(id).classList.toggle('on',id===mode);
    byAction(id).setAttribute('aria-pressed',String(id===mode));
  }
  matte.style.cursor=(mode==='pen'||mode==='take')?'crosshair':mode==='hand'?'grab':'default';
  el('hint').hidden=mode!=='pen' && mode!=='take';
  el('hint').textContent=tr(mode==='take'?'takeHint':'pathHint');
  if(mode!=='handles')hideGrips();
  else if(engine)invalidate();
}
// Desktop wrappers resolve a blob only after the native save dialog and
// file write. A cancelled save must leave the edited revision dirty.
const desktopHost=globalThis.__TesseraDesktop===1;
let pendingFile=null;
function downloaded(success){
  if(!pendingFile)return false;
  const {url,complete}=pendingFile;
  pendingFile=null;
  URL.revokeObjectURL(url);
  if(success===true){
    if(complete)complete();
    else status(L('File saved','Файл сохранён'));
  }else{
    const msg=L('File not saved','Файл не сохранён');
    if(montage.open)film.note(msg);else status(msg);
  }
  return true;
}
function download(name,data,type='application/octet-stream',complete=null) {
  if(pendingFile){
    const msg=L('Finish the open save dialog first.','Сначала заверши сохранение файла.');
    if(montage.open)film.note(msg);else status(msg);
    return false;
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));
  a.download=name.replace(/[\x00-\x1f<>:"/\\|?*]/g,'-');
  if(desktopHost)pendingFile={url:a.href,complete};
  document.body.appendChild(a);
  try{
    a.click();
  }catch(err){
    pendingFile=null;
    URL.revokeObjectURL(a.href);
    throw err;
  }finally{a.remove();}
  if(!desktopHost){
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    complete?.();
  }
  return true;
}
// A hotkey does not cause the browser to blur a numeric or text field.
// Commit it using its ordinary change handler before taking a snapshot.
function finishField(node) {
  if(!node?.closest('input,textarea,select,[contenteditable=true]'))return true;
  if(node.type==='number' && !Number.isFinite(node.valueAsNumber)){
    node.setCustomValidity(L('Enter a number first','Сначала введи число'));
    node.reportValidity();
    node.setCustomValidity('');
    return false;
  }
  node.blur();
  return !busy;
}
function save() {
  commit();
  const atRevision=rev;
  const source=scene;
  clearTimeout(saveTimer);
  stash(true);
  download((scene.name||'Untitled')+'.tessera',T.serialize(scene,true),'application/json',()=>{
    if(source!==scene)return;
    knownClean=atRevision;
    updateDirty();
    status(tr('saved'));
  });
}
