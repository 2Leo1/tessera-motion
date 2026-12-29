async function action(key,target) {
  const menuClick=target?.closest('#popover');
  if (menuClick) closePop();
  if (key==='close')return dismiss();
  if (busy || performanceTake) return;
  if(organizer&& !['play','loop','previous','next','start','organize','close'].includes(key))closeOrganizer();
  const l=selected();
  switch(key) {
    case 'menu': return popup(target,[
      ['find','search'],['ideas','spark'],['story','film'],!editingSource&&['filmDemo','play'],!editingSource&&pref(filmDraft)&&['restoreFilm','reset'],'-',['fresh','plus'],['open','open'],['save','save'],pref(storageKey)&&['restore','reset'],'-',
      ['settings','frame'],['perf','scan'],['audio','music'],['perform','perform'],['export','export'],'-',['language','globe'],['help','help']
    ]);
    case 'story':return openStory();
    case 'filmDemo':return playShowcase();
    case 'applySource':return finishSource(true);
    case 'cancelSource':return finishSource(false);
    case 'restoreFilm':return openStory(pref(filmDraft),true);
    case 'perform':return interactionDialog();
    case 'timeBrush':case 'paintTime':return paintTime();
    case 'eraseTime':if(l&&!l.locked&&l.trace.length)edit(()=>{l.trace=[];});return;
    case 'organize':return organizer?closeOrganizer(true):browseLayers();
    case 'find':return commandSearch();
    case 'ideas':return ideas();
    case 'newContact':return contactIdeas();
    case 'contactIdeas':return contactIdeas(true);
    case 'editBrush':if(l?.contact){select(l.contact,true);revealLayer();}return;
    case 'mattes':return maskIdeas();
    case 'editMatte':if(l?.matte){select(l.matte,true);revealLayer();}return;
    case 'newLab':return newLab();
    case 'labLoop':case 'labReverse':case 'labSeed':case 'labFit':return changeLab(key);
    case 'typeIdeas':return typeIdeas();
    case 'language':
      lang=lang==='en'?'ru':'en';pref('language',lang);translate();refresh();return;
    case 'help':return quickGuide();
    case 'begin':case 'fresh':return replaceScene({name:L('Untitled','Без названия'),layers:[]});
    case 'open':return chooseFile('open');
    case 'restore':return replaceScene(pref(storageKey));
    case 'save':return save();
    case 'export':return exportDialog();
    case 'undo':return undo(false);
    case 'redo':return undo(true);
    case 'name':case 'size':case 'settings':return projectSettings();
    case 'scenes':return gallery();
    case 'handles':
      pause();changeMode(key);document.body.classList.remove('props');
      if(selected()?.shape!=='camera')status(L('Drag corners to scale · Shift locks an axis · Arrows nudge','Углы меняют размер · Shift вдоль оси · Стрелки сдвигают'),3200);
      return;
    case 'take':pause();changeMode(key);document.body.classList.remove('props');return;
    case 'select':case 'hand':case 'pen':
      changeMode(key);document.body.classList.remove('props');return;
    case 'text':return newItem('newType');
    case 'perf': {
      const row=['auto','full','half','draft'].map(v=>['preview-'+v,v===preview?'check':'frame',tr(v)]);
      const stat=lastStats?lastStats.count.toLocaleString(lang)+' · '+canvas.width+' × '+canvas.height:'';
      popup(menuTarget||byAction('size'),[...row,'-',['engine','scan',cpuStage&&!cpuStage.hidden?'Blood CPU · Auto':engine.kind==='webgl2'?'WebGL 2':'Blood CPU',true],['stats','layers',stat,true]]);
      return;
    }
    case 'focus':
      document.body.classList.remove('props');
      target?.classList.toggle('on',document.body.classList.toggle('focus'));place();return;
    case 'inspector':document.body.classList.add('props');return;
    case 'collapse':document.body.classList.remove('props');return;
    case 'zoomIn':return viewZoom(1.25);
    case 'zoomOut':return viewZoom(.8);
    case 'zoomReset':zoom=1;panX=panY=0;place();return;
    case 'start':return jump(0);
    case 'previous':return jump(frame-1);
    case 'next':return jump(frame+1);
    case 'time':return goToFrame();
    case 'play':return playing?pause():start();
    case 'loop':loop=!loop;topState();if(playing&&track&&!muted)playAudio(seconds());return;
    case 'linkMode':autoKey=!autoKey;arrange();return;
    case 'moreTime':return zoomTime(2);
    case 'lessTime':return zoomTime(.5);
    case 'audio':return soundDialog();
    case 'importAudio':return chooseFile('audio');
    case 'captions':return chooseFile('captions');
    case 'mute':muted=!muted;soundDialog();return;
    case 'forget':edit(()=>{scene.analyzer=[];setAudio(null);});dismiss();return;
    case 'clearMarks':edit(()=>{scene.cues=[];});dismiss();return;
    case 'cue':return changeCue();
    case 'layer':return layerMenu(target);
    case 'more':return layerOptions(target);
    case 'choose':return select(target.closest('[data-id]').dataset.id,true);
    case 'texture':return chooseFile('texture');
    case 'decalImage':return chooseFile('decal');
    case 'newInk':return inkPad();
    case 'editInk':return inkPad(selected());
    case 'newDrawing':return drawVolume();
    case 'editDrawing':return drawVolume(selected());
    case 'exportMesh':return saveMesh(selected());
    case 'newSvg':return chooseFile('svg');
    case 'newMesh':return chooseFile('mesh');
    case 'warpEditor':return pinEditor();
    case 'newPins':return chooseFile('pins');
    case 'newImage':return chooseFile('image');
    case 'viewPath':return popup(target,[['orbitShot','orbit'],['pushShot','zoom'],['panShot','line'],'-',['stillShot','reset']]);
    case 'orbitShot':case 'panShot':case 'pushShot':case 'stillShot':return cameraMove(key);
    case 'newCamera':case 'newLetters':case 'newType':case 'newShader':case 'newFilter':case 'new3d':case 'newParticles':case 'newShape':case 'newLines':return newItem(key);
    case 'stamp':case 'sculpt':return sculpt();
    case 'stampImage':return chooseFile('stamp');
    case 'editShader':return shaderEditor();
    case 'bind':return bindSignal();
    case 'addMod':return chooseModifier(target);
    case 'clearPath':
      if(l&&!l.locked)edit(()=>{l.path=[];l.track=false;});
      return;
    case 'accent':
      if(l&&!l.locked)edit(()=>remix(l));
      return;
    case 'rename':return rename();
    case 'visibility':if(l)edit(()=>{l.enabled=!l.enabled;});return;
    case 'lock':case 'unlock':if(l)edit(()=>{l.locked=key==='lock';});return;
    case 'copy':if(l)edit(()=>addLayer({...l,locked:false,name:l.name.slice(0,506)+' 2'}));return;
    case 'remove':return removeLayer(l);
    case 'back':case 'forward':
      if(l&&!l.locked)edit(()=>{
        const arr=scene.layers,i=arr.indexOf(l),j=clamp(i+(key==='back'?-1:1),0,arr.length-1);
        [arr[i],arr[j]]=[arr[j],arr[i]];
      });
      revealLayer();
      return;
    default:
      if(alignKeys.includes(key))return alignLayer(key);
      if(key.startsWith('mod-'))return insertModifier(key.slice(4));
      if(key.startsWith('preview-')) {
        preview=key.slice(8);pref('preview',preview);resetPreview();
        topState();place();
      }
  }
}
function go(k,target=byAction(k)) {
  return action(k,target).catch(report);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if (!b || b.disabled)return;
  const d=b.dataset;
  if (d.go) {
    const row=b.closest('.track[data-id]');
    if(row&&row.dataset.id!==sel)select(row.dataset.id);
    if(!b.closest('#popover')&&b!==menuTarget)closePop();
    go(d.go,b);
  } else if (d.key)toggleKey(d.key);
  else if(d.random){
    const l=selected();
    if(l&&!l.locked)edit(()=>{l[d.random]=nextColor(l[d.random]);});
  } else if(d.binding!==undefined)bindSignal(+d.binding);
});
panel.addEventListener('contextmenu',e=>{
  const row=e.target.closest('[data-row]'),l=selected();
  if(!row||!l||l.locked||!row.querySelector('[data-field]'))return;
  e.preventDefault();bindSignal(-1,row.dataset.row);
});
dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const b=dialog.getBoundingClientRect();
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss();
});
// Some hosts filter out a decimal comma even when the editor uses Russian.
// Insert a dot before their number editor drops it. Keeping the native input
// preserves keyboard stepping, caret position and the browser's undo stack.
function decimalEdit(event,text){
  if(!event.cancelable||!event.target.matches?.('input[type=number]')||!text?.includes(','))return;
  event.preventDefault();
  if(!/^[+-]?\d*,\d*(?:[eE][+-]?\d+)?$/.test(text))return;
  // setRangeText is unavailable on number fields.
  if(!document.execCommand?.('insertText',false,text.replace(',','.')))
    status(L('Use a decimal point in this browser.','В этом браузере используй десятичную точку.'));
}
document.addEventListener('paste',e=>decimalEdit(e,e.clipboardData?.getData('text/plain').trim()),true);
document.addEventListener('beforeinput',e=>{
  if(!e.isComposing)decimalEdit(e,e.data);
},true);
document.addEventListener('keydown',e=>{
  if(e.key===','&&!e.isComposing&&!e.metaKey&&!e.ctrlKey&&!e.altKey)decimalEdit(e,',');
},true);
document.addEventListener('keydown',e=>{
  if(e.isComposing || dialog.open || montage.open || busy || performanceTake)return;
  let key=e.key.toLowerCase();
  const mod=e.ctrlKey||e.metaKey;
  if(!/^[a-z]$/.test(key) && /^Key[A-Z]$/.test(e.code))key=e.code.slice(-1).toLowerCase();
  if(organizer&&key==='escape'){e.preventDefault();closeOrganizer(true);return;}
  if(organizer&&['backspace','delete'].includes(key)&&!e.target.matches('input,textarea')){e.preventDefault();return;}
  if((key==='enter'||key===' ') && e.target.matches('button.key')) {
    e.preventDefault();
    select(e.target.closest('[data-id]').dataset.id);
    const l=selected();
    if(l&&!l.locked) {
      selectedKey=l.keys[+e.target.dataset.keyindex];
      jump(frameFor(selectedKey.time),true,true);
      editKey(selectedKey);
    }
    return;
  }
  if(gesture?.mode==='take'){
    e.preventDefault();
    if(key==='escape')endGesture(true);
    else if(key===' ')endGesture();
    return;
  }
  if(!pop.hidden) {
    const buttons=$all('button:not(:disabled)',pop);
    if(key==='escape') {menuTarget?.focus();closePop();e.preventDefault();return;}
    if(key==='arrowup'||key==='arrowdown') {
      const n=buttons.indexOf(document.activeElement);
      buttons[(n+buttons.length+(key==='arrowdown'?1:-1))%buttons.length]?.focus();
      e.preventDefault();return;
    }
    if(key==='enter'||key===' ')return;
    closePop();
  }
  if((mod&&['k','s','o','e'].includes(key))||(key==='/'&&!e.target.closest('input,textarea,select'))){
    e.preventDefault();
    if(e.repeat || gesture || !finishField(e.target))return;
    commit();go(({s:'save',o:'open',e:'export'})[key]||'find');return;
  }
  if(e.target.closest('input,textarea,select,[contenteditable=true]')){
    if(key==='escape'||(key==='enter'&&e.target.tagName==='INPUT'))e.target.blur();
    return;
  }
  if(gesture && key!=='escape')return;
  if(tool==='handles'&&!mod&&!e.altKey&&key.startsWith('arrow')&&nudgeGrip(e,key)){
    e.preventDefault();return;
  }
  if(e.altKey && (key==='arrowup'||key==='arrowdown')){
    e.preventDefault();go(key==='arrowup'?'forward':'back');return;
  }
  if(key==='arrowup'||key==='arrowdown'){
    e.preventDefault();
    const l=selected();
    if(l){
      const i=clamp(scene.layers.indexOf(l)+(key==='arrowup'?1:-1),0,scene.layers.length-1);
      select(scene.layers[i].id);revealLayer();
      el('bars').querySelector('.track.active .name')?.focus({preventScroll:true});
    }
    return;
  }
  if(e.code==='BracketLeft'||e.code==='BracketRight'){
    e.preventDefault();stepKey(e.code==='BracketLeft'?-1:1);return;
  }
  if(key==='enter' && selectedKey && selected()?.keys.includes(selectedKey) && !selected().locked && !e.target.closest('button')){
    e.preventDefault();editKey(selectedKey);return;
  }
  if (mod) {
    const k=({z:e.shiftKey?'redo':'undo',y:'redo',d:'copy',e:'export'})[key];
    if(k){e.preventDefault();go(k);}return;
  }
  if (key==='escape') {
    if (gesture)endGesture(true);
    else if(document.body.classList.contains('focus'))go('focus');
    else { changeMode('select');document.body.classList.remove('props'); }
    return;
  }
  if(key===' ') {
    if(e.target.closest('summary'))return;
    e.preventDefault();
    if(!e.repeat){spaceHeld=true;go('play');}
    return;
  }
  if(key==='delete'||key==='backspace'){
    e.preventDefault();
    const focus=e.target.closest('button.key');
    if(focus){
      if(e.repeat)return;
      select(focus.closest('[data-id]').dataset.id);
      selectedKey=selected()?.keys[+focus.dataset.keyindex];
      if(!selectedKey || selected().locked)return;
    }
    const l=selected();
    if (l&&selectedKey&&l.keys.includes(selectedKey)&&!l.locked) {
      edit(()=>removeKey(l,selectedKey));
    }else if(!e.repeat)removeLayer(l);
    return;
  }
  if(key==='arrowright'||key==='arrowleft'){
    e.preventDefault();
    jump(frame+(key==='arrowright'?1:-1)*(e.shiftKey?10:1));return;
  }
  if(key==='end'){jump(frames()-1);e.preventDefault();return;}
  const k=({home:'start',g:'scenes',v:'select',l:'organize',w:'timeBrush',k:'newInk',d:'newDrawing',e:'handles',h:'hand',r:'take',i:'perform',b:'story',p:'pen',t:'text',f:'focus',m:'cue',
    '?':'help',a:'linkMode','=':'zoomIn','+':'zoomIn','-':'zoomOut','0':'zoomReset'})[key];
  if(k&&!e.repeat){e.preventDefault();go(k);}
});
document.addEventListener('keyup',e=>{if(e.code==='Space')spaceHeld=false;});
// This listener runs after the property and modifier input handlers.
panel.addEventListener('input',pendingInput);
let returnFromHidden=false;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){returnFromHidden=playing;pause();stash();}
  else if(returnFromHidden&&!dialog.open) {returnFromHidden=false;start();}
});
window.addEventListener('pagehide',()=>stash());
window.addEventListener('beforeunload',event=>{
  if(film?.dirty)film.stash();
  if(!dirty&&!film?.dirty&&!editingSource?.wasDirty)return;
  stash();
  if(location.hash.includes('test'))return;
  event.preventDefault();event.returnValue='';
});
function observe() {
  let prev=0;
  new ResizeObserver(()=>{
    place();
    if(sheet.clientWidth!==prev) {prev=sheet.clientWidth;arrange();}
  }).observe(matte);
}
async function boot() {
  const soft=location.hash.includes('software');
  engine=new T.Engine(canvas,LIBRARY[0],{software:soft,trusted:shadeStore,preserve:true,
    onLost(){pendingLost=true;pause();status(L('Restoring graphics…','Возвращаю графику…'),7000);},
    onRestore(){pendingLost=false;invalidate();}
  });
  await engine.ready;
  scene=engine.scene;
  sel=last(scene.layers)?.id||'';
  translate();refresh();observe();
  changeMode('select');
  draw();
  const prior=pref(storageKey);
  if(prior) {
    el('status').innerHTML=esc(tr('recoverHint'))+' '+command('restore','reset',tr('recover'));
    el('status').classList.add('visible');
    el('status')._t=setTimeout(()=>el('status').classList.remove('visible'),6500);
  }
  if(!hiddenMotion&&!location.hash.includes('still'))start();
  // A small console API supports scripts and lets integration tests inspect
  // user-visible editor state without reaching into event handler closures.
  T.studio=Object.freeze({
    get unsaved(){
      return !!(dirty||film?.dirty||editingSource?.wasDirty||pendingFile||performanceTake||
        (dialog.open&&(dialog.classList.contains('ipad-dialog')||dialog.classList.contains('loft-dialog'))));
    },
    downloaded,
    get time(){return montage.open?film.pos/film.doc.fps:seconds();},
    get exactTime(){return montage.open?film.pos/film.doc.fps:cursorTime();},
    get frame(){return montage.open?film.pos:frame;},get playing(){return montage.open?film.playing:playing;},
    get current(){return montage.open?film.clip().id:sel;},get stats(){return montage.open?film.stats:lastStats;},
    get renderer(){return montage.open?film.viewer.kind:engine.kind;},
    save:()=>montage.open?T.serialize(film.doc,true):T.serialize(scene,true),open:source=>openDocument(source),
    get film(){return montage.open?film?.state():null;},
    play:()=>montage.open?film.play():start(),pause:()=>montage.open?film.pause():pause(),
    seek:t=>{if(montage.open){film.seek(t*film.doc.fps,true);film.strip.reveal();}else jump(frameFor(t));},
    undo:()=>montage.open?film.history():undo(false),redo:()=>montage.open?film.history(true):undo(true),
    render:()=>{if(montage.open)return film.viewer.frame(film.pos,film.doc.fps,{aa:true,preview:true});
      draw();return lastStats;},
    get canvas(){return montage.open?el('film-preview'):cpuStage&&!cpuStage.hidden?cpuStage:canvas;},
    get previewRenderer(){return montage.open?film.viewer.kind:cpuStage&&!cpuStage.hidden?'software':engine.kind;}
  });
  document.documentElement.dataset.ready='true';
}
boot().catch(err=>{
  el('bootError').hidden=false;
  el('bootError').textContent='Tessera · '+err.message;
  console.error(err);
});
