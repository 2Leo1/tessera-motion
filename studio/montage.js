// The montage and the ordinary layer editor have independent histories.
// Each clip references a source snapshot. Only an explicit Update film
// transaction replaces a scene shared by several cuts.
const montage=el('montage'),filmDraft='montage.v2';
let film=null,editingSource=null;
function playShowcase(){
  if(editingSource)throw new Error(L('Finish editing your scene first','Заверши правку сцены перед открытием фильма'));
  const sources=SHOWCASE.sources.map(s=>s.project?s:{id:s.id,project:{...exampleAt(s.library),
    ...(s.performance?{performance:s.performance}:{})}});
  openStory({...SHOWCASE,sources});
  if(!hiddenMotion&&montage.open)film.play();
}
async function openDocument(source){
  const doc=typeof source==='string'?JSON.parse(source):source;
  if(doc?.kind==='sequence'){
    await openStory(doc);
    return true;
  }
  if(montage.open)film.hide();
  await replaceScene(doc,{clean:true});return false;
}
function movieIssue(e){
  if(e?.name==='AbortError')return;
  if(dialog.open||!montage.open)return report(e);
  film.note(e instanceof T.PreviewLimit?previewWarning(e):e?.message||String(e),true);
}
function resumeFilm(draft){
  let summary='';
  try {
    const doc=JSON.parse(draft);
    summary=doc.name+' · '+doc.clips.length+' '+L('clips','кл.');
  }catch{summary=L('Local montage','Локальный монтаж');}
  modal(L('Continue editing','Продолжить монтаж'),
    '<p>'+esc(summary)+'</p><div class="dialogActions">'+
    '<button type="button" class="primary" id="film-restore">'+icon('reset')+L('Open draft','Открыть черновик')+'</button>'+
    '<button type="button" class="soft" id="film-fresh">'+icon('plus')+L('Start from the current scene','Начать с текущей сцены')+'</button></div>');
  const proceed=restore=>{
    try{dismiss(false);openStory(restore?draft:null,restore,true);}catch(e){report(e);}
  };
  el('film-restore').onclick=()=>proceed(true);
  el('film-fresh').onclick=()=>proceed(false);
  el('film-restore').focus();
}
function openStory(source=null,recovered=false,fresh=false){
  if(editingSource) {
    if(source)throw new Error(L('Finish editing the scene first','Сначала заверши правку сцены'));
    return finishSource(true);
  }
  if(busy||gesture||performanceTake)return;
  commit();
  if(source){
    const doc=T.sequence(source);
    if(film){
      if(!montage.open)film.show();
      film.replace(doc,recovered);return;
    }
    film=new Reel(doc,recovered);
  }else if(!film){
    const draft=!fresh&&pref(filmDraft);
    if(draft)return resumeFilm(draft);
    const name=scene.name.slice(0,480)+' · '+tr('story');
    film=new Reel(T.cutList([scene],{name}));
    if(track){film.music=new T.Soundtrack(track.buffer);film.muted=muted;film.sound=soundName;}
  }
  if(!montage.open)film.show();
}
async function editSource(){
  if(!film||!montage.open||editingSource||busy)return;
  const clip=film.clip(),original=film.project();
  // Save the layer document as it was, including redo and the local sound.
  editingSource={before:snapshot(),wasDirty:dirty,past:previous,next:future,scope:knownClean,
    zoom,panX,panY,timelineZoom,muted,source:clip.source};
  const frame=film.pos,range=film.range();
  const addr=film.viewer.plan.frame(clamp(frame,range.start,range.end-1));
  const localTime=addr[0]===film.index?addr[2]:addr[5];
  film.hide();
  try{
    await replaceScene(original,{clean:true,remember:false});
    document.body.classList.add('source-editor');
    el('source-actions').hidden=false;
    jump(frameFor(localTime));
    status(L('Editing a source. Update film applies it to all linked clips.',
      'Правишь исходную сцену. «В монтаж» обновит все её копии.'),4400);
  }catch(e){editingSource=null;film.show();throw e;}
}
async function finishSource(keep){
  const row=editingSource;
  if(!row||busy)return;
  commit();pause();
  let next;
  if(keep){
    const raw=T.cuts.draft(film.doc);
    const i=raw.sources.findIndex(s=>s.id===row.source);
    const copy=T.project(scene);
    raw.sources[i]={id:row.source,project:copy};
    // Reject invalid crops. Shrinking a shared scene must not silently
    // change the timing of the rest of the film.
    try{next=T.sequence(raw);}
    catch{throw new Error(L('This scene is shorter than one of its cuts. Extend its duration or trim the cut first.',
      'Сцена стала короче одного из клипов. Увеличь длительность или сначала обрежь клип.'));}
  }
  previous=row.past;future=row.next;
  knownClean=row.scope;
  await restore(row.before);
  zoom=row.zoom;panX=row.panX;panY=row.panY;timelineZoom=row.timelineZoom;muted=row.muted;
  editingSource=null;
  document.body.classList.remove('source-editor');
  el('source-actions').hidden=true;
  refresh();queueDraft();
  film.show();
  if(next)film.install(next,film.index,film.pos);
}
function reelSize(model){
  let bytes=model.analyzer.length*8+model.performance.length*8+model.cues.length*8;
  for(const a of model.assets)bytes+=a.data.length*2;
  for(const l of model.layers)bytes+=1000+8*(l.path.length+l.path2.length)+l.keys.length*88+
    2*(l.source.length+l.text.length)+100*(l.bindings.length+l.mods.length);
  return bytes;
}
class Reel {
  constructor(doc,changed=false){
    this.doc=doc;this.pos=this.index=0;
    this.rev=1;this.sequence=1;this.saved=changed?0:1;
    this.documentID=1;this.draftID=changed?1:0;
    this.past=[];this.next=[];
    this.music=null;this.sound='';this.muted=false;
    this.zoom=1;this.loop=true;
    this.posters=new WeakMap();
    this.epoch=0;
  }
  get dirty(){return this.rev!==this.saved;}
  clip(){return this.doc.clips[this.index];}
  range(){return this.viewer.plan.ranges[this.index];}
  project(){return this.doc.sources[this.range().index].project;}
  state(){return {frame:this.pos,index:this.index,playing:this.playing,dirty:this.dirty,
    frames:this.doc.frames,fps:this.doc.fps,preview:this.viewer.kind};}
  show(){
    pause();closePop();
    document.body.classList.remove('props');
    montage.classList.remove('props');
    montage.innerHTML=montageBody();
    montage.showModal();
    const out=el('film-preview');
    try{
      this.viewer=new T.Movie(out,this.doc,{trusted:shadeStore,preserve:true,software:engine.kind==='software',
        onLost:()=>{this.pause();this.note(L('Restoring graphics…','Возвращаю графику…'));},
        onRestore:()=>this.repaint()});
    }catch(error){montage.close();throw error;}
    this.doc=this.viewer.scene;
    this.strip=new FilmStrip(this);
    this.playing=false;
    this.currentWarning='';
    this.observer=new ResizeObserver(()=>{this.layout();this.strip.resize();});
    this.observer.observe(el('film-stage'));
    this.observer.observe(el('film-scroll'));
    this.refresh();
    if(this.dirty&&this.documentID===this.draftID)this.queue();
    el('film-play').focus({preventScroll:true});
  }
  hide(){
    this.pause();this.epoch++;
    this.observer?.disconnect();
    this.strip?.dispose();
    if(this.viewer){
      const gl=this.viewer.backend.gl;
      this.viewer.dispose();this.viewer=null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
    clearTimeout(this.noteTimer);
    cancelAnimationFrame(this.paint);
    this.paint=0;this.rendering=false;
    montage.close();montage.innerHTML='';
    document.title=scene.name+' · Tessera';
    byAction('story').classList.add('active');
    invalidate();
  }
  layout(){
    const area=el('film-stage'),c=el('film-preview');
    if(!area||!this.viewer||!area.clientWidth)return;
    const {width:w,height:h}=this.doc;
    const fit=Math.max(.001,Math.min((area.clientWidth-24)/w,(area.clientHeight-24)/h));
    c.style.width=Math.max(1,Math.round(w*fit))+'px';c.style.height=Math.max(1,Math.round(h*fit))+'px';
    const limit=this.viewer.kind==='software'?(this.playing?720:1080):(this.playing?1280:1920);
    const scale=Math.min(1,limit/Math.max(w,h),Math.max(.15,fit*(devicePixelRatio||1)));
    this.viewer.resize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
    this.repaint();
  }
  repaint(){
    if(!this.viewer||this.paint)return;
    if(this.rendering){this.queued=true;return;}
    this.paint=requestAnimationFrame(async()=>{
      this.paint=0;
      if(!this.viewer)return;
      this.rendering=true;
      const token=this.epoch,frame=this.pos;
      try{
        const stats=await this.viewer.frame(frame,this.doc.fps,{aa:!this.playing,quality:this.playing?'draft':'auto',preview:true});
        if(token!==this.epoch)return;
        el('film-warning').hidden=true;el('film-preview').style.visibility='';
        this.stats=stats;
        const warn=stats.warnings.map(tr).join(' · ');
        if(warn&&warn!==this.currentWarning)this.note(warn,true);
        this.currentWarning=warn;
        el('film-preview').dataset.frame=String(frame);
        this.strip.savePoster(frame);
      }catch(e){
        if(token===this.epoch&&e.name!=='AbortError'){
          if(this.playing)this.pause();
          this.stats=null;
          el('film-preview').style.visibility='hidden';
          const error=el('film-warning');
          error.textContent=e instanceof T.PreviewLimit?previewWarning(e):e.message;
          error.hidden=false;
        }
      }finally{
        if(token===this.epoch){
          this.rendering=false;
          if(this.queued){this.queued=false;this.repaint();}
        }
      }
    });
  }
  refresh(){
    this.pos=clamp(this.pos,0,this.doc.frames-1);
    this.index=clamp(this.index,0,this.doc.clips.length-1);
    this.top();
    this.layout();
    this.strip.rebuild();
    this.strip.reveal();
    inspectFilm(this);
    this.clock();
  }
  top(){
    el('film-title').textContent=this.doc.name||tr('story');
    el('film-res').textContent=this.doc.width+' × '+this.doc.height+' · '+this.doc.fps+' fps';
    el('film-changed').hidden=!this.dirty;
    el('film-history').disabled=!this.past.length;
    el('film-future').disabled=!this.next.length;
    el('film-loop').classList.toggle('active',this.loop);
    el('film-loop').setAttribute('aria-pressed',String(this.loop));
    el('film-audio').classList.toggle('active',!!this.music&&!this.muted);
    el('film-add').disabled=this.doc.clips.length>=32768;
    document.title=this.doc.name+' · Tessera';
  }
  note(text,error=false){
    const box=el('film-note');
    if(!box)return;
    box.textContent=text;box.hidden=false;
    box.classList.toggle('error',error);
    clearTimeout(this.noteTimer);
    this.noteTimer=setTimeout(()=>{box.hidden=true;},error?5500:3100);
  }
  clock(){
    el('film-clock').textContent=timeAtFrame(this.pos,this.doc.fps);
    el('film-end').textContent=timeAtFrame(this.doc.frames,this.doc.fps);
    const b=el('film-play'),label=this.playing?'pause':'play';
    if(b.dataset.state!==label){
      b.dataset.state=label;b.innerHTML=icon(label,17,true);b.title=tr(label)+' · Space';b.setAttribute('aria-label',tr(label));
    }
    const focus=this.pos<this.range().start||this.pos>=this.range().end?this.at(this.pos):this.index;
    el('film-split').disabled=!T.cuts.canSplit(this.doc,focus,this.pos-this.viewer.plan.ranges[focus].start);
    this.strip?.position();
  }
  pause(select=true){
    cancelAnimationFrame(this.request);
    if(!this.playing)return;
    this.playing=false;
    this.music?.pause();
    if(select&&!this.audition){
      const visible=this.at(this.pos);
      if(visible!==this.index){
        this.index=visible;inspectFilm(this);this.strip.mark();
      }
    }
    this.audition=false;
    this.clock();this.layout();
  }
  play(first=this.pos,last=this.doc.frames,preview=false){
    this.pause(false);
    this.audition=preview;
    const doc=this.doc;
    this.pos=first>=last-1?0:first;
    const anchor=this.pos/doc.fps,then=performance.now();
    const repeat=this.loop&&!preview;
    this.playing=true;
    this.layout();this.clock();
    if(this.music&&!this.muted)
      this.music.play(anchor,{loop:repeat?doc.duration:0,end:last/doc.fps}).catch(e=>{this.muted=true;this.top();movieIssue(e);});
    const step=now=>{
      if(!this.playing)return;
      let t=this.music&&!this.muted?this.music.time():anchor+Math.max(0,now-then)/1000;
      if(repeat)t%=doc.duration;
      const f=Math.floor(t*doc.fps);
      if(f>=last){this.pos=last-1;this.pause();this.seek(last-1);return;}
      if(f!==this.pos){this.pos=f;this.repaint();this.clock();this.strip.reveal();}
      this.request=requestAnimationFrame(step);
    };
    this.request=requestAnimationFrame(step);
  }
  seek(n,select=false){
    this.pause();this.pos=clamp(Math.round(n),0,this.doc.frames-1);
    if(select){
      const i=this.at(this.pos);
      if(i!==this.index)this.select(i,false);
    }
    this.clock();this.repaint();
  }
  at(n){
    const a=this.viewer.plan.frame(n);
    return this.viewer.plan.count===2&&a[7]>=.5?a[3]:a[0];
  }
  select(i,jump=true){
    this.pause(false);this.index=clamp(i,0,this.doc.clips.length-1);
    if(jump)this.pos=this.range().start+this.clip().overlap;
    inspectFilm(this);this.strip.mark();this.clock();this.repaint();
    if(jump)this.strip.reveal();
  }
  snapshot(){return {doc:this.doc,index:this.index,pos:this.pos,rev:this.rev,documentID:this.documentID,saved:this.saved,music:this.music?.buffer,sound:this.sound,muted:this.muted};}
  remember(stack){
    stack.push(this.snapshot());
    if(stack.length>64)stack.shift();
    const seen=new Set();let bytes=0;
    for(let i=stack.length-1;i>=0;i--){
      const {doc,music}=stack[i];
      bytes+=doc.clips.length*280;
      if(music&&!seen.has(music)){seen.add(music);bytes+=music.length*music.numberOfChannels*4;}
      for(const row of doc.sources)if(!seen.has(row.project)){
        seen.add(row.project);bytes+=reelSize(row.project);
      }
      if(bytes>96*1024*1024&&i>0){stack.splice(0,i);break;}
    }
  }
  install(doc,index=this.index,pos=null){
    this.pause(false);
    this.viewer.set(doc);
    this.remember(this.past);
    this.next.length=0;
    this.doc=this.viewer.scene;
    this.index=clamp(index,0,this.doc.clips.length-1);
    const range=this.range();
    this.pos=pos===null?range.start+this.clip().overlap:pos;
    this.rev=++this.sequence;this.queue();this.refresh();
  }
  replace(doc,changed=false){
    if(this.dirty)this.stash();
    this.install(doc,0,0);
    clearTimeout(this.timer);
    this.documentID=this.rev;
    if(changed)this.draftID=this.documentID;
    this.setMusic(null);this.zoom=1;
    if(!changed)this.saved=this.rev;
    this.refresh();
  }
  setMusic(buffer,name='',quiet=false){
    this.music?.dispose();
    this.music=buffer?new T.Soundtrack(buffer):null;
    this.sound=name;this.muted=quiet;
    this.strip?.wave();
  }
  history(redo=false){
    const a=redo?this.next:this.past,b=redo?this.past:this.next;
    if(!a.length)return;
    this.pause();
    const s=last(a);
    this.viewer.set(s.doc);
    this.remember(b);a.pop();
    this.doc=this.viewer.scene;
    if(s.documentID!==this.documentID)this.saved=s.saved;
    this.documentID=s.documentID;
    this.pos=s.pos;this.index=s.index;this.rev=s.rev;
    if(s.music!==this.music?.buffer)this.setMusic(s.music,s.sound,s.muted);
    this.refresh();this.queue(this.documentID===this.draftID);
  }
  stash(){
    clearTimeout(this.timer);
    const json=T.serialize(this.doc);
    if(json.length<=3200000&&pref(filmDraft,json)){this.draftID=this.documentID;return;}
    if(!this.warned){
      this.note(L('Save the montage as a file. There is no room for a local draft.',
        'Сохрани монтаж в файл. Для локального черновика не хватает места.'),true);
      this.warned=true;
    }
  }
  queue(force=false){
    clearTimeout(this.timer);
    if(this.dirty||force)this.timer=setTimeout(()=>this.stash(),850);
  }
  save(){
    const name=(this.doc.name||'Montage')+'.tessera';
    const atRevision=this.rev;
    const source=this.documentID;
    if(this.documentID===this.draftID||!pref(filmDraft))this.stash();
    else clearTimeout(this.timer);
    download(name,T.serialize(this.doc,true),'application/json',()=>{
      if(this.documentID!==source||film!==this)return;
      this.saved=atRevision;
      this.top();this.note(tr('saved'));
    });
  }
}
window.addEventListener('pagehide',()=>{if(film?.dirty)film.stash();});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&montage.open){film.pause();if(film.dirty)film.stash();}
});
