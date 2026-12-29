let viewW=0,viewH=0,warnings='',pendingLost=false,spaceHeld=false;
// Measure presentation cadence, not GL command submission. Keep full-quality
// stills and the exact project clock, even when playback drops frames.
let qualityScale=1, stamp=0, slow=0, steady=0, alternate=0, cpuStage, cpuPreview;
function resetPreview(){
  qualityScale=1;
  alternate=stamp=slow=steady=0;
}
function adaptPreview(){
  if(preview!=='auto')return;
  const now=performance.now(),dt=now-stamp,first=!stamp;
  stamp=now;
  if(first)return;
  // A 24 fps scene on a 60 Hz monitor naturally alternates 33 and 50 ms.
  const budget=Math.max(1000/30,1000/scene.fps);
  if(dt>budget*1.38){
    steady=0;
    if(++slow<2)return;
    slow=0;
    if(!alternate && engine.kind==='webgl2' && dt>Math.max(95,budget*2.35)){
      alternate=compatiblePreview()?1:-1;
      if(alternate===1){qualityScale=.84;return;}
    }
    const next=dt>budget*4?.62:dt>budget*2.35?.74:.84;
    qualityScale=qualityScale>next?next:qualityScale>.74?.74:qualityScale>.62?.62:.54;
  } else {
    slow=0;
    steady=dt<=budget*1.08?steady+dt:0;
    if(steady>=1800&&qualityScale<1){
      qualityScale=qualityScale<.62?.62:qualityScale<.74?.74:qualityScale<.84?.84:1;
      steady=0;
    }
  }
}
function compatiblePreview(){
  return !scene.layers.some(l=>l.enabled && (l.shape==='shader'||l.glow>0));
}
function previewWarning(e){
  const label=e.label?e.label+' · ':'';
  return label+tr('previewLimit');
}
function stageLimit(error){
  const warning=el('preview-limit');
  if(!error&&warning.hidden)return;
  warning.hidden=!error;
  view.style.visibility=error?'hidden':'';
  if(!error)return;
  lastStats=null;
  el('limit-cause').textContent=error.label||error.layer||scene.name;
  el('try-full').hidden=preview==='full';
  el('try-full').textContent=L('Try full quality','Попробовать полное качество');
}
function previewFrame(t){
  const dynamic=preview==='auto'&&playing;
  if(dynamic && alternate===1){
    try{
      if(compatiblePreview()){
        if(!cpuPreview){
          cpuStage=document.createElement('canvas');
          cpuStage.hidden=true;
          cpuStage.setAttribute('aria-hidden','true');
          cpuPreview=new T.Software(cpuStage);
          overlay.before(cpuStage);
        }
        if(cpuStage.width!==canvas.width)cpuStage.width=canvas.width;
        if(cpuStage.height!==canvas.height)cpuStage.height=canvas.height;
        const stats=T.preview(cpuPreview,engine.motion,engine.assets,t,{quality:'auto'});
        if(!stats.warnings.some(w=>w!=='previewReduced')){
          // Transparent pixels must show the checkerboard, not the last GPU frame.
          canvas.hidden=true;
          cpuStage.hidden=false;
          return stats;
        }
      }
    }catch{}
    alternate=-1;
  }
  if(cpuStage){cpuStage.hidden=true;canvas.hidden=false;}
  const quality=preview==='draft'||(dynamic&&qualityScale<.6)?'fast':dynamic&&qualityScale<.76?'draft':'auto';
  const aa=!playing||preview==='full'||(dynamic&&qualityScale>.84&&canvas.width<1350);
  return T.preview(engine.backend,engine.motion,engine.assets,t,{quality,aa,budgetScale:preview==='full'?3:1});
}
function resizeBuffer() {
  const ratio=devicePixelRatio||1;
  const maxLogical=engine.kind==='webgl2'?1920:1080;
  let scale=preview==='full'?1 : preview==='half'?.5 : preview==='draft'?.33
    : Math.min(1, maxLogical/Math.max(scene.width,scene.height),
        Math.max(Math.min(.35,720/Math.max(scene.width,scene.height)),viewW*ratio/scene.width));
  if (preview==='auto'&&playing) scale*=qualityScale;
  const w=Math.max(1,Math.round(scene.width*scale)),h=Math.max(1,Math.round(scene.height*scale));
  engine.resize(w,h);
}
function place() {
  const gap=innerHeight<=500?6:small()?10:24;
  const fit=Math.max(.005,Math.min((matte.clientWidth-2*gap)/scene.width,(matte.clientHeight-2*gap)/scene.height));
  viewW=Math.max(1,Math.round(scene.width*fit*zoom));
  viewH=Math.max(1,Math.round(scene.height*fit*zoom));
  view.style.width=viewW+'px';view.style.height=viewH+'px';
  view.style.transform='translate('+panX+'px,'+panY+'px)';
  view.classList.toggle('alpha',scene.transparent);
  el('zoomRead').textContent=zoom===1?tr('fit'):Math.round(zoom*100)+'%';
  const scale=Math.min(2,devicePixelRatio||1,4096/Math.max(viewW,viewH));
  const ow=Math.max(1,Math.round(viewW*scale)),oh=Math.max(1,Math.round(viewH*scale));
  if(overlay.width!==ow)overlay.width=ow;
  if(overlay.height!==oh)overlay.height=oh;
  resizeBuffer();
  invalidate();
}
function viewZoom(k,clientX,clientY) {
  const rect=matte.getBoundingClientRect();
  const x=(clientX??(rect.left+rect.width/2))-rect.left-rect.width/2;
  const y=(clientY??(rect.top+rect.height/2))-rect.top-rect.height/2;
  const next=clamp(zoom*k,.16,9);
  panX=x-(x-panX)*next/zoom;
  panY=y-(y-panY)*next/zoom;
  zoom=next;
  place();
}
function local(e) {
  const rect=view.getBoundingClientRect();
  return [(e.clientX-rect.left-rect.width/2)*scene.width/rect.width,(e.clientY-rect.top-rect.height/2)*scene.height/rect.height];
}
function drawOverlay() {
  ink.resetTransform();
  ink.clearRect(0,0,overlay.width,overlay.height);
  const sx=overlay.width/scene.width,sy=overlay.height/scene.height;
  ink.setTransform(sx,0,0,sy,overlay.width/2,overlay.height/2);
  const hair=Math.min(scene.width/viewW,scene.height/viewH);
  ink.strokeStyle='#ffb36b';
  if(gesture?.mode==='take') {
    ink.lineJoin='round';ink.lineCap='round';ink.strokeStyle='#ff8288ab';
    ink.lineWidth=1.5*hair;
    ink.beginPath();
    for(const [x,y] of gesture.preview) ink.lineTo(x,y);
    ink.stroke();
  }
  if(gesture?.mode==='pen') {
    ink.lineJoin='round';ink.lineCap='round';
    ink.lineWidth=2*hair;
    ink.beginPath();
    for(const [x,y] of gesture.drawing)ink.lineTo(x,y);
    ink.stroke();
  }
  paintHandles();
  if(gesture?.mode==='drag'&&gesture.moved&&tool!=='handles') {
    ink.lineWidth=hair;ink.setLineDash([5*hair,4*hair]);
    ink.beginPath();ink.moveTo(...gesture.point);ink.lineTo(...gesture.here);ink.stroke();
    ink.setLineDash([]);ink.beginPath();ink.arc(...gesture.here,hair*5,0,Math.PI*2);ink.stroke();
  }
}
function draw() {
  if(!engine || pendingLost) return;
  try {
    resizeBuffer();
    lastStats=previewFrame(previewTime());
    stageLimit(null);
    lastPaint=frame;
    const message=lastStats.warnings.map(tr).join(' · ');
    if(message && message!==warnings)status(message,4500);
    warnings=message;
  } catch(e) {
    if (playing) pause();
    if(performanceTake)finishPerformance(true);
    if(e instanceof T.PreviewLimit)stageLimit(e);
    else if(warnings!==String(e))report(e);
    warnings=String(e);
  }
  drawOverlay();
}
function inputPointer(e,pressed) {
  const [x,y]=local(e);
  engine.pointer(2*x/scene.width,2*y/scene.height,pressed);
  if (!playing && interactive) invalidate();
}
function stageDown(e,g) {
  if(!e.target.closest('#matte')||!el('preview-limit').hidden)return false;
  if(organizer){closeOrganizer();return false;}
  const [x,y]=local(e);
  g.point=g.here=[x,y];
  if(tool==='hand'||e.button===1||spaceHeld) {
    g.mode='pan';g.pan=[panX,panY];matte.style.cursor='grabbing';return true;
  }
  inputPointer(e,true);
  if(tool==='take')return beginTake(e,g);
  if(tool==='pen') {
    pause();
    g.mode='pen';g.drawing=[[x,y]];
    return true;
  }
  if(tool==='handles'&&!e.altKey){
    const grip=e.target.closest('[data-grip]');
    if(grip){
      pause();
      return beginGrip(e,g,grip.dataset.grip,measureSelected());
    }
  }
  if (e.shiftKey && interactive && tool!=='handles') {
    engine.liveInput(true);
    g.override=true;g.mode='perform';
    return true;
  }
  // Opening Properties can move a small canvas between two taps. Let
  // the second tap finish the edit on the title under the original point.
  if(tool==='select'&&titleTap?.reflow&&sel===titleTap.id&&!e.altKey&&
     performance.now()-titleTap.time<470&&Math.hypot(e.clientX-titleTap.x,e.clientY-titleTap.y)<8){
    engine.pointer(0,0,false);enterOnStage(selected());e.preventDefault();return false;
  }
  let picked;
  try {
    picked=T.pick(engine,x,y,previewTime(),{slop:4*scene.width/viewW,skip:e.altKey?[sel]:[],
      budget:new T.PreviewBudget(scene,canvas,'pick',preview==='full'?3:1)});
  } catch(e) {
    engine.pointer(0,0,false);
    report(e instanceof T.PreviewLimit?previewWarning(e):e);return false;
  }
  if (!picked) {
    if(tool==='handles'&&!e.altKey){
      const info=measureSelected();
      if(info){
        const [l,t,r,b]=info.box;
        if(x>=l&&x<=r&&y>=t&&y<=b){pause();return beginGrip(e,g,'move',info);}
      }
    }
    g.mode='perform';return true;
  }
  const was=playing;
  pause();
  select(picked.id);
  revealLayer();
  const l=selected();
  if (l.locked) return false;
  g.mode='drag';g.particle=picked.index;g.held=was;
  g.xyz=authorPosition(l);
  if(tool==='handles')g.box=measureSelected()?.box;
  g.basis=picked.basis||[1,0,0,0,1,0];
  return true;
}
function stageMove(e,g){
  const pt=local(e);
  g.here=pt;
  if(g.mode==='pan'){
    panX=g.pan[0]+e.clientX-g.x;panY=g.pan[1]+e.clientY-g.y;place();return;
  }
  inputPointer(e,true);
  if(g.mode==='take'){moveTake(g,pt);return;}
  if(g.mode==='perform')return;
  if(g.mode==='handle'){moveGrip(e,g,pt);return;}
  if(g.mode==='pen'){
    const [x,y]=last(g.drawing);
    if(Math.hypot(pt[0]-x,pt[1]-y)>scene.width/viewW && g.drawing.length<8192)g.drawing.push(pt);
    drawOverlay();return;
  }
  if(g.mode!=='drag'||!g.moved)return;
  capture();
  let dx=pt[0]-g.point[0],dy=pt[1]-g.point[1];
  const holdX=e.shiftKey&&Math.abs(dx)<Math.abs(dy);
  const holdY=e.shiftKey&&!holdX;
  if(holdX)dx=0;
  if(holdY)dy=0;
  g.snap=null;
  if(g.box){
    if(!e.ctrlKey&&!e.metaKey){
      g.targets??=targetsForDrag();
      g.snap=T.snap(engine.motion,g.box,g.targets,dx,dy,(e.pointerType==='touch'?7:4.5)*scene.width/viewW,
        holdX?2:holdY?1:3);
      dx=g.snap.dx;dy=g.snap.dy;
    }
    g.stat=Math.round(dx)+'  '+Math.round(dy)+' px';
  }
  liveTransform(translateLayer(g.basis,g.xyz,dx,dy));
}
function useDrawing(points) {
  if(points.length<2)return;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const [x,y] of points){x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);}
  const x=(x0+x1)/2,y=(y0+y1)/2, r=Math.max(x1-x0,y1-y0)/2;
  if(r<scene.width*.002)return;
  const input=points.flatMap(([a,b])=>[(a-x)/r,(b-y)/r,0]);
  const path=T.path(engine.motion,input,clamp(points.length*2,192,4096));
  if (!path.length)return;
  const l=selected();
  edit(()=>{
    const connected=l&&(l.contact||scene.layers.some(q=>q.contact===l.id));
    const keepSpace=!connected||l.screen||!engine.motion.cameras.length;
    const z= l && !l.locked && keepSpace && l.layout==='single' && l.shape!=='shader' && l.shape!=='camera' && !l.parent && !l.keys.some(k=>['x','y','radius'].includes(k.field))
      ? l : addLayer({shape:'disc',name:L('Comet','Комета'),size:30,color:'#ffb36b',end_color:'#fff1d2',glow:1,echoes:16,shutter:.62,falloff:.9});
    if(engine.motion.cameras.length)z.screen=true;
    z.x=T.adjust('x',x);
    z.y=T.adjust('y',y);
    z.radius=T.adjust('radius',r);
    z.path=path;
    z.track=true;
    z.keys=z.keys.filter(k=>k.field!=='path_t');
    z.keys.push({field:'path_t',time:z.start,value:0,ease:'sine'},
      {field:'path_t',time:z.end||scene.duration,value:1,ease:'sine'});
    frame=frameFor(z.start);
    expanded.add('path');
  });
  changeMode('select');
  if(!hiddenMotion)start();
}
let titleTap=null;
function enterOnStage(l){
  titleTap=null;
  if(!l||l.locked)return;
  if(l.shape==='sketch')return inkPad(l);
  if(['tube','lathe','solid'].includes(l.shape))return drawVolume(l);
  pause();
  expanded.add('text');
  if(document.body.classList.contains('focus')){
    document.body.classList.remove('focus');
    byAction('focus').classList.remove('on');
  }
  select(l.id,true);
  const input=el('text-entry');
  if(!input)return;
  input.focus({preventScroll:true});input.select();
  const top=panel.getBoundingClientRect().top;
  panel.scrollTop+=input.getBoundingClientRect().top-top-89;
  invalidate();
}
function stageFinish(g) {
  engine.pointer(engine.motion.pointer[0],engine.motion.pointer[1],false);
  if(g.mode==='take'){finishTake(g);return;}
  if(g.mode==='pan')changeMode(tool);
  if(g.mode==='pen'){useDrawing(g.drawing);drawOverlay();}
  if(g.mode==='drag'||g.mode==='handle'){
    commit();
    const l=selected(),t=performance.now(),last=titleTap;
    titleTap=null;
    if(!g.moved&&g.mode==='drag'&&l&&!l.locked&&['text','letters','sketch','tube','lathe','solid'].includes(l.shape)){
      // Pointer capture and prevented mousedown can suppress a browser's
      // dblclick event. Pair taps on the same object, never drags.
      if(last&&l.id===last.id&&t-last.time<470&&Math.hypot(g.x-last.x,g.y-last.y)<8){
        enterOnStage(l);return;
      }
      titleTap={time:t,id:l.id,x:g.x,y:g.y,reflow:compact()&&!document.body.classList.contains('props')};
    }
    if (g.moved) refresh();
    else if (g.mode!=='handle'&&compact())document.body.classList.add('props');
    else if (g.held) start();
  }
  invalidate();
}
function endGesture(cancel=false) {
  if (!gesture)return;
  const g=gesture;
  gesture=null;
  if(g.override)engine.liveInput(false);
  if(cancel) {
    if(g.mode==='order'){reorderEnd(g,true);return;}
    engine.pointer(0,0,false);
    if(g.mode==='take') {pause();document.body.classList.remove('recording');}
    if(batch) {const s=batch;batch=null;restore(s).catch(report);}
    changeMode(tool);invalidate();return;
  }
  if(g.stage) stageFinish(g);else timelineFinish(g);
}
matte.addEventListener('wheel',e=>{
  e.preventDefault();
  if(performanceTake)return;
  viewZoom(Math.exp(clamp(-e.deltaY*.002,-.5,.5)),e.clientX,e.clientY);
},{passive:false});
matte.addEventListener('pointermove',e=>{if(!gesture&&!performanceTake)inputPointer(e,false);});
document.addEventListener('pointerdown',e=>{
  if (montage.open||performanceTake||e.button===2||dialog.open||busy||gesture||e.target.closest('#popover'))return;
  if (!pop.hidden && !e.target.closest('[data-go]'))closePop();
  // Pointer capture suppresses the browser's normal focus transfer. Finish
  // any inspector edit and move shortcuts off the previously focused key.
  if(matte.contains(e.target))matte.focus({preventScroll:true});
  else if(e.target.closest('#grab,.track .name,.lane'))sheet.focus({preventScroll:true});
  const g={pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
  g.stage=stageDown(e,g);
  if(!g.stage&&!timelineDown(e,g))return;
  gesture=g;e.preventDefault();
  const host=g.stage?matte:sheet;
  try { host.setPointerCapture(e.pointerId); } catch {}
});
document.addEventListener('pointermove',e=>{
  const g=gesture;
  if(!g||g.pointer!==e.pointerId)return;
  g.moved ||= Math.hypot(e.clientX-g.x,e.clientY-g.y)>2;
  if (g.stage)stageMove(e,g);else timelineMove(e,g);
});
document.addEventListener('pointerup',e=>{
  if(gesture?.pointer!==e.pointerId)return;
  if(gesture.mode==='take') moveTake(gesture,local(e));
  endGesture();
});
document.addEventListener('pointercancel',e=>{if(gesture?.pointer===e.pointerId)endGesture(true);});
window.addEventListener('blur',()=>{spaceHeld=false;endGesture(true);});
