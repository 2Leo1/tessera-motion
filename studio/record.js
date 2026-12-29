// One performance is a single undo step. While the pointer is down we only
// patch the base pose. On release Blood removes redundant samples in time.
const takeFields=['x','y','z'];
function beginTake(e,g) {
  pause();
  if(frame>=frames()-1)jump(0);
  const old=selected();
  const fresh=e.shiftKey||!old||old.locked||old.shape==='camera';
  if(fresh && scene.layers.length>=1024) {
    status(L('Layer limit reached','Все 1024 слоя заняты'));
    return false;
  }
  capture();
  const l=fresh?addLayer({name:L('Live stroke','Живой след'),shape:'disc',x:T.adjust('x',g.point[0]),y:T.adjust('y',g.point[1]),
    color:'#ffc266',size:scene.height*.025,start:seconds(),screen:true,echoes:16,shutter:.45,falloff:.9}):old;
  if(fresh) {document.body.classList.remove('props');engine.motion.set(scene);}
  const end=Math.min(l.end||scene.duration,scene.duration);
  if(seconds()<l.start || seconds()+1/scene.fps>=end)jump(Math.ceil(l.start*scene.fps-1e-8));
  if(seconds()<l.start-1e-6 || seconds()+1/scene.fps>=end){
    batch=null;
    status(L('Move the layer into the clip range first','Сначала перенеси слой в границы проекта'));return false;
  }
  const motion=engine.motion, sample=motion.sample(l.id,seconds(),false);
  if(!sample) {
    batch=null;
    status(L('The parent layer is outside its time range','Родительский слой находится за пределами клипа'));return false;
  }
  const lens=scene.projection==='ortho'?0:1.6*Math.max(scene.width,scene.height);
  const basis=motion.grabBasis(l.id,sample.values[P.z],lens)||[1,0,0,0,1,0];
  const fields=(Math.abs(basis[2])+Math.abs(basis[5])<1e-7)?takeFields.slice(0,2):takeFields;
  const anchor=fields.map(k=>currentValue(l,k));
  Object.assign(g,{mode:'take',basis,fields,anchor,layer:l,begin:seconds(),end,source:l.keys,
    raw:[seconds(),0,0],preview:[],startFrame:frame,base:fields.map(k=>l[k])});
  l.keys=l.keys.filter(k=>!fields.includes(k.field));
  fields.forEach((f,i)=>{l[f]=anchor[i];});
  motion.set(scene);
  refresh();
  document.body.classList.add('recording');
  el('hint').textContent=tr('recording')+' · '+l.name;
  g.clock=performance.now();
  start();
  return true;
}
function takeValue(g,i,dx,dy) {
  return T.adjust(g.fields[i],g.anchor[i]+dx*g.basis[i]+dy*g.basis[i+3]);
}
function takeTime(g) {
  const t=track&&!muted?track.time():g.begin+(performance.now()-g.clock)/1000;
  return clamp(t,g.raw[g.raw.length-3],g.end);
}
function moveTake(g,pt) {
  const t=takeTime(g);
  const dx=pt[0]-g.point[0],dy=pt[1]-g.point[1];
  const k=g.raw.length-3;
  if(g.raw.length<65534*3 && t>g.raw[k]+.060 && (dx!==g.raw[k+1]||dy!==g.raw[k+2]))
    g.raw.push(t-1/60,g.raw[k+1],g.raw[k+2]);
  if(g.raw.length<65535*3)g.raw.push(t,dx,dy);
  g.fields.forEach((field,i)=>{g.layer[field]=takeValue(g,i,dx,dy);});
  engine.motion.patch(g.layer);
  // A small rolling preview never re-traverses an entire performance.
  g.preview.push(pt);
  if (g.preview.length>90)g.preview.shift();
  if (g.raw.length>=65535*3 || t>=g.end) endGesture();
}
function finishTake(g) {
  const stop=Math.min(g.end,Math.max(g.begin+1/scene.fps,takeTime(g)));
  document.body.classList.remove('recording');
  pause();
  changeMode('select');
  const rollback=message=>{
    const old=batch;batch=null;
    if(old)restore(old).catch(report);
    if(message)status(message);
  };
  if(!g.moved || g.raw.length<6) {
    rollback(L('Hold and drag to record a movement','Веди мышью с зажатой кнопкой для записи'));return;
  }
  const {layer:l,raw,fields,source}=g;
  try {
    // A flick can finish within one video frame. Keep the start and end
    // poses even on clocks rounded to milliseconds by the browser.
    if(raw[raw.length-3]-g.begin<1/scene.fps)
      for(let j=3;j<raw.length;j+=3)raw[j]=g.begin+(stop-g.begin)*j/(raw.length-3);
    raw.push(stop,raw[raw.length-2],raw[raw.length-1]);
    const reduced=T.take(engine.motion,raw,Math.max(.125,scene.width/1280));
    l.keys=source.filter(k=>!fields.includes(k.field)||k.time<g.begin||k.time>stop);
    for(let i=0;i<fields.length;i++){
      const field=fields[i];
      l[field]=g.base[i];
      if(g.begin>l.start && !source.some(k=>k.field===field && k.time<g.begin))
        l.keys.push({field,time:l.start,value:g.anchor[i],ease:'hold'});
      for(let j=0;j<reduced.length;j+=3) {
        const value=takeValue(g,i,reduced[j+1],reduced[j+2]);
        l.keys.push({field,time:reduced[j],value:+value.toFixed(5),ease:'linear'});
      }
    }
    if(l.keys.length>262144) throw new RangeError(L('Too many keys','Слишком много ключей'));
    frame=g.startFrame;
    selectedKey=null;
    engine.motion.set(scene);
    commit();refresh();
    const length=(stop-g.begin).toFixed(2);
    status(tr('recorded')+' · '+length+' s · '+reduced.length/3+' '+L('points','точек'));
    if(!hiddenMotion)start();
  } catch(e) { rollback(e.message); }
}
