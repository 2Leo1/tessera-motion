// The box, guides and handle positions live outside both render targets.
// Blood owns the projected silhouette, camera inverse and snapping rules.
const handles=el('handles'), outline=handles.querySelector('.footprint');
const grips=$all('[data-grip]',handles), corners=grips.slice(0,4);
const alignKeys=['alignL','alignC','alignR','alignT','alignM','alignB','alignBoth'];
function alignmentTools(){
  if(selected().shape==='shader')return '';
  return '<div class="alignment" role="group" aria-label="'+esc(tr('alignGroup'))+'">'+
    alignKeys.map(k=>btn(k,k,16)).join('')+'</div>';
}
function describeGrips(){
  for(const g of grips){
    const s=g.dataset.grip;
    g.title=tr('grip'+s[0].toUpperCase()+s.slice(1));
    g.setAttribute('aria-label',g.title+' · '+L('Arrow keys','Стрелки'));
  }
}
function hideGrips(){handles.hidden=true;}
function allowTransform(l){
  return l?.enabled&&!l.locked&&l.shape!=='camera'&&l.shape!=='shader';
}
function measureBudget(){
  return new T.PreviewBudget(scene,canvas,'pick',preview==='full'?3:1);
}
function measureSelected(){
  if(!allowTransform(selected())||!el('preview-limit').hidden)return null;
  try{return T.measure(engine,sel,previewTime(),{budget:measureBudget()});}
  catch(e){if(!(e instanceof T.PreviewLimit))throw e;return null;}
}
function screenXY(target,x,y){
  target.style.left=x+'px';target.style.top=y+'px';
}
function paintHandles(){
  if(organizer||tool!=='handles'||playing||performanceTake||pendingLost||document.body.classList.contains('focus'))return hideGrips();
  const measure=measureSelected();
  if(!measure)return hideGrips();
  const [x0,y0,x1,y1]=measure.box;
  const sx=viewW/scene.width,sy=viewH/scene.height;
  const l=viewW*.5+x0*sx,r=viewW*.5+x1*sx,t=viewH*.5+y0*sy,b=viewH*.5+y1*sy;
  const mx=(r+l)/2,my=(b+t)/2;
  const rect=matte.getBoundingClientRect(),display=view.getBoundingClientRect();
  const xMin=rect.left-display.left,xMax=rect.right-display.left;
  const yMin=rect.top-display.top,yMax=rect.bottom-display.top;
  if(r<xMin-30||l>xMax+30||b<yMin-30||t>yMax+30)return hideGrips();
  // Clip pathological projections numerically before CSS ever sees them.
  // Never move a corner onto a clipped edge and imply it is a true handle.
  const lo=Math.max(l,xMin-128),hi=Math.min(r,xMax+128);
  const a=Math.max(t,yMin-128),d=Math.min(b,yMax+128);
  handles.hidden=false;
  outline.classList.toggle('estimate',measure.conservative);
  screenXY(outline,lo,a);
  outline.style.width=Math.max(1,hi-lo)+'px';outline.style.height=Math.max(1,d-a)+'px';
  const w=Math.max(19,(r-l)*.5),h=Math.max(19,(b-t)*.5);
  for(let i=0;i<4;i++){
    const x=mx+(i%2?w:-w),y=my+(i<2?-h:h);
    const c=corners[i];
    c.hidden=x<xMin-4||x>xMax+4||y<yMin-4||y>yMax+4;
    if(!c.hidden)screenXY(c,x,y);
  }
  const center=grips[4];
  center.hidden=!measure.basis||mx<xMin||mx>xMax||my<yMin||my>yMax;
  if(!center.hidden)screenXY(center,mx,my);
  let dy=my-h-25;
  if(dy<yMin+14)dy=my+h+25<=yMax-14?my+h+25:Math.max(t+20,yMin+20);
  const dx=clamp(mx,xMin+34,xMax-34);
  grips[5].hidden=grips[6].hidden=dy>yMax-10||dy<yMin+10;
  if(!grips[5].hidden){
    screenXY(grips[5],dx-15,dy);
    screenXY(grips[6],dx+15,dy);
  }
  const snap=gesture?.snap,vert=el('snap-x'),hor=el('snap-y');
  vert.hidden=!(snap?.mask&1);hor.hidden=!(snap?.mask&2);
  if(!vert.hidden)vert.style.left=(viewW*.5+snap.x*sx)+'px';
  if(!hor.hidden)hor.style.top=(viewH*.5+snap.y*sy)+'px';
  const tip=el('measure-tip');
  tip.hidden=!gesture?.stat;
  if(!tip.hidden){
    tip.textContent=gesture.stat;
    const px=gesture.here[0]*sx+viewW*.5,py=gesture.here[1]*sy+viewH*.5;
    screenXY(tip,clamp(px+16,xMin+6,xMax-tip.offsetWidth-6),clamp(py+14,yMin+5,yMax-30));
  }
}
function targetsForDrag(){
  const w=scene.width*.5,h=scene.height*.5,targets=[-w,-h,w,h];
  const budget=measureBudget(),t=previewTime(),seen=new Set([sel]);
  // Children move with a parent. Do not let them pin their own parent to
  // a position they will leave as soon as the gesture takes effect.
  function follows(id){
    if(seen.has(id))return true;
    const row=engine.motion.byId.get(id);
    if(!row?.parent||!follows(row.parent.layer.id))return false;
    seen.add(id);return true;
  }
  for(const l of [...scene.layers].reverse()){
    if(!l.enabled||l.shape==='camera'||l.shape==='shader'||follows(l.id)||seen.has(l.contact))continue;
    try{
      const data=T.measure(engine,l.id,t,{budget});
      if(!data)continue;
      const [x,y,r,b]=data.box;
      if(r>=-w&&b>=-h&&x<=w&&y<=h)targets.push(x,y,r,b);
    }catch(e){if(e instanceof T.PreviewLimit)break;throw e;}
  }
  return new Float32Array(targets);
}
function authorPosition(l){return ['x','y','z'].map(k=>currentValue(l,k));}
function translateLayer(basis,xyz,dx,dy){
  let keyed=false;
  for(let i=0;i<3;i++){
    if(i===2&&Math.abs(basis[2])+Math.abs(basis[5])<1e-7)continue;
    const delta=dx*basis[i]+dy*basis[i+3];
    if(setField('xyz'[i],xyz[i]+delta))keyed=true;
  }
  return keyed;
}
function alignLayer(key){
  pause();
  const info=measureSelected();
  if(!info?.basis)return status(L('Choose a visible, unlocked object','Выбери видимый слой без блокировки'));
  const [l,t,r,b]=info.box,xyz=authorPosition(selected());
  const centerX=-(r+l)*.5,centerY=-(b+t)*.5;
  const dx=({alignL:-scene.width*.5-l,alignR:scene.width*.5-r,alignC:centerX,alignBoth:centerX})[key]||0;
  const dy=({alignT:-scene.height*.5-t,alignB:scene.height*.5-b,alignM:centerY,alignBoth:centerY})[key]||0;
  if(Math.abs(dx)+Math.abs(dy)<.00001)return;
  edit(()=>translateLayer(info.basis,xyz,dx,dy));
}
function beginGrip(e,g,kind,info){
  if(!info||!allowTransform(selected()))return false;
  const l=selected(),[a,b,c,d]=info.box;
  if(kind==='move'){
    if(!info.basis)return false;
    g.mode='drag';g.xyz=authorPosition(l);g.basis=info.basis;
    g.box=info.box;
    return true;
  }
  const fallback=[(a+c)/2,(b+d)/2];
  const pivot=info.pivot||fallback;
  const initial=p=>Math.hypot(g.point[0]-p[0],g.point[1]-p[1]);
  // If a corner coincides with the anchor, use the visual center instead.
  g.origin=initial(pivot)<scene.width/viewW*6?fallback:pivot;
  g.distance=Math.max(initial(g.origin),.01);
  g.angle=Math.atan2(g.point[1]-g.origin[1],g.point[0]-g.origin[0]);
  g.degrees=0;
  g.mode='handle';g.kind=kind;
  g.base=Object.fromEntries(['scale','rz','rx','ry'].map(k=>[k,currentValue(l,k)]));
  return true;
}
function liveTransform(keyed){
  if(keyed){if(!engine.motion.patchKeyValue(selected()))arrange();}
  else engine.motion.patch(selected());
  updateControls();invalidate();
}
function moveGrip(e,g,pt){
  if(!g.moved)return;
  capture();
  const {kind,base,origin}=g;
  const dx=pt[0]-origin[0],dy=pt[1]-origin[1];
  const angle=value=>e.shiftKey?Math.round(value/15)*15:value;
  let changed=false;
  if(kind==='scale'){
    let scale=base.scale*Math.hypot(dx,dy)/g.distance;
    if(e.shiftKey)scale=Math.round(scale*10)/10;
    scale=T.adjust('scale',Math.max(.001,scale));
    changed=setField('scale',scale);
    g.stat=+(scale*100).toFixed(1)+'%';
  }else if(kind==='rotate'){
    const a=Math.atan2(dy,dx);
    const da=a-g.angle;
    g.degrees+=Math.atan2(Math.sin(da),Math.cos(da))*180/Math.PI;
    g.angle=a;
    const z=T.adjust('rz',angle(base.rz+g.degrees));
    changed=setField('rz',z);
    g.stat=+z.toFixed(1)+'°';
  }else{
    const x=T.adjust('rx',angle(base.rx-(e.clientY-g.y)*.65));
    const y=T.adjust('ry',angle(base.ry+(e.clientX-g.x)*.65));
    changed=setField('rx',x);
    if(setField('ry',y))changed=true;
    g.stat='X '+Math.round(x)+'°  Y '+Math.round(y)+'°';
  }
  liveTransform(changed);
}
function nudgeGrip(e,key){
  const directions={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]};
  if(!directions[key]||!allowTransform(selected()))return false;
  pause();
  const info=measureSelected();
  if(!info)return false;
  const k=e.target.dataset.grip,[x,y]=directions[key],d=e.shiftKey?10:1,l=selected();
  if(k==='scale'||k==='rotate'||k==='tumble'){
    const f=k==='scale'?'scale':k==='rotate'?'rz':x?'ry':'rx';
    const delta=(x-y)*(k==='scale'?d*.01:e.shiftKey?15:1);
    edit(()=>setField(f,f==='scale'?Math.max(.001,currentValue(l,f)+delta):currentValue(l,f)+delta));
  }else if(info.basis){
    const xyz=authorPosition(l);
    edit(()=>translateLayer(info.basis,xyz,x*d,y*d));
  }
  return true;
}
