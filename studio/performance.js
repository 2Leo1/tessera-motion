// A scene-level performance drives every connected layer, including the
// camera and custom shaders. Recorded events stay independent of keyframes.
let performanceTake=null;
function usesPointer(l) {
  const match=s=>s.source==='pointerX'||s.source==='pointerY'||s.source==='press';
  return l.bindings.some(match)||l.mods.some(match)||
    (l.shape==='shader' && /\biMouse\b/.test(l.source||T.glsl[l.shader+'.toy']||''));
}
function pointerChoices(l){
  const out=[];
  if(interactive)out.push(['existing',L('Use connected layers','Связанные слои'),[]]);
  if(l&&l.enabled&&!l.locked&&l.shape!=='shader'&&l.bindings.length<=1021){
    const w=scene.width,h=scene.height;
    const link=(field,source,amount)=>({field,source,amount,rate:1,phase:0});
    const add=(name,label,x,y,z)=>out.push([name,label+' · '+l.name,
      [link(x[0],'pointerX',x[1]),link(y[0],'pointerY',y[1]),link(z[0],'press',z[1])]]);
    const camera=l.shape==='camera';
    add('follow',camera?L('Pan','Панорама'):L('Move + enlarge','Сдвиг и рост'),['x',w*.36],['y',h*.36],camera?['z',-w*.18]:['scale',.32]);
    add('turn',L('Tilt + turn','Наклон и поворот'),['ry',camera?12:65],['rx',camera?-9:-55],['roll',camera?6:20]);
    if(!camera && (l.count>1||l.keys.some(k=>k.field==='count')))
      add('pull',L('Hold to attract','Магнит при нажатии'),['focus_x',w*.5],['focus_y',h*.5],['magnet',1.45]);
  }
  return out;
}
function drawPerformancePath(c,events) {
  const ctx=c.getContext('2d'), w=c.width,h=c.height;
  const x=i=>18+(.5+.5*events[i+1])*(w-36);
  const y=i=>18+(.5+.5*events[i+2])*(h-36);
  const step=Math.max(1,Math.floor(events.length/4/4000))*4;
  ctx.lineWidth=1;ctx.strokeStyle='#34343b';
  ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
  ctx.lineWidth=3.5;ctx.lineJoin='round';ctx.lineCap='round';
  for(let down=0;down<2;down++){
    ctx.strokeStyle=down?'#ffb36b':'#9bbdc5';
    ctx.beginPath();
    for(let i=0;i<events.length-4;i+=step) {
      if((events[i+3]>0)!==!!down)continue;
      const j=Math.min(events.length-4,i+step);
      ctx.moveTo(x(i),y(i));ctx.lineTo(x(j),y(j));
    }
    ctx.stroke();
  }
  for(const i of [0,events.length-4]){
    ctx.beginPath();ctx.arc(x(i),y(i),7,0,Math.PI*2);ctx.fillStyle=i?'#ffb36b':'#fff';ctx.fill();
  }
}
function interactionDialog(){
  if(gesture||busy)return;
  const l=selected(), modes=pointerChoices(l), recorded=!!scene.performance.length;
  const label=L('Control','Управление');
  const help=modes.length ? L('Move on the canvas. Click or touch to trigger a second action. The gesture plays back in your project and exported films.',
    'Веди курсор по холсту. Нажатие или касание запускает второе действие. Жест сохранится в проекте и будет виден в фильме.') :
    L('Add a shape, select an unlocked layer or use a scene with pointer controls.',
    'Добавь фигуру, выбери незаблокированный слой или открой сцену с управлением от курсора.');
  let intro='<p class="muted">'+help+'</p>';
  if(recorded){
    const events=scene.performance;
    const length=events[events.length-4]-events[0];
    let presses=0;
    for(let i=3;i<events.length;i+=4) if(events[i]>0&&(i===3||!events[i-4]))presses++;
    intro+='<div class="gesture-plot"><canvas id="gesture-plot" width="692" height="226" aria-hidden="true"></canvas>'+
      '<span>'+length.toFixed(2)+' '+L('s','с')+' · '+L('Presses','Нажатия')+' '+presses+'</span></div>';
  }
  if(modes.length)intro+=formRow(label,dropdown('id="gesture-target"',modes.map(([id,text],i)=>option(id,text,!i)).join(''),label,'perform'));
  if(modes.length && frame>0&&frame<frames()-1)
    intro+=checkField('gesture-here',L('Start here and keep the opening','Начать отсюда и сохранить начало')+' · '+timeAtFrame(frame));
  if(!modes.length&&!recorded){modal(tr('perform'),intro+'<div class="actions">'+command('close','close',tr('close'))+'</div>');return;}
  const extra=recorded?'<button type="button" class="erase" id="gesture-erase">'+L('Clear','Стереть')+'</button>':'';
  form(tr('perform'),intro,()=>{
    if(!modes.length)return;
    const binding=modes.find(([id])=>id===el('gesture-target').value);
    const begin=el('gesture-here')?.checked?frame:0;
    dismiss(false);
    armPerformance(l,binding[2],begin);return false;
  },{ok:!modes.length?tr('ok'):recorded?L('Re-record','Перезаписать'):L('Set up','К записи'),extras:extra});
  if(recorded){
    drawPerformancePath(el('gesture-plot'),scene.performance);
    el('gesture-erase').onclick=()=>{
      edit(()=>{scene.performance=[];});
      dismiss();
      status(L('Gesture cleared · Undo to restore','Жест стёрт · Можно вернуть через «Отменить»'));
    };
  }
}
function showPerformanceStrip(){
  const running=performanceTake.running;
  el('performance-strip').hidden=false;
  el('performance-hint').textContent=running?L('Recording','Запись'):L('Press on the canvas','Нажми на холст');
  el('performance-stop').textContent=running?L('Stop','Готово'):L('Start','Начать');
  el('performance-stop').title=running?'Space':'Enter';
  el('performance-cancel').title='Esc';
  document.body.classList.toggle('recording',running);
}
function setPerforming(active){
  for(const host of [el('top'),el('tools'),panel,timeline,el('showInspector'),el('status')])host.inert=active;
  document.body.classList.toggle('performing',active);
  if(!active) {
    document.body.classList.remove('recording');
    el('performance-strip').hidden=true;
  }
}
function armPerformance(l,bindings,begin){
  commit();capture();
  performanceTake={running:false,begin,raw:[],pid:null,point:[0,0],down:0};
  try{
    if(bindings.length){
      l.bindings=l.bindings.concat(bindings);
      engine.motion.set(scene);
      expanded.add('bindingTitle');
    }
    document.body.classList.remove('props');
    changeMode('select');
    jump(begin);
    refresh();
    engine.liveInput().pointer(0,0,0);
    setPerforming(true);
    showPerformanceStrip();
    matte.focus({preventScroll:true});
  }catch(error){finishPerformance(true);report(error);}
}
function startPerformance(){
  const g=performanceTake;
  if(!g||g.running)return;
  g.running=true;
  g.raw.push(seconds(),...g.point,g.down);
  showPerformanceStrip();
  start();
}
function performanceClock(){
  const t=track&&!muted?track.time():startSeconds+(performance.now()-origin)/1000;
  return clamp(t,performanceTake.begin/scene.fps,scene.duration);
}
function appendPerformance(g,t,x,y,down,force=false){
  const a=g.raw,k=a.length-4;
  if(k<0)return;
  const prev=a[k],px=a[k+1],py=a[k+2],pressure=a[k+3];
  if(!force&&x===px&&y===py&&down===pressure)return;
  // Preserve stationary holds. Browser event delivery stops on a still hand.
  // Don't convert an entire pause into a long slide towards the next pose.
  if(t>prev+.060&&(x!==px||y!==py)) a.push(t-1/60,px,py,pressure);
  if(t>prev)a.push(t,x,y,down);
  else {a[k+1]=x;a[k+2]=y;a[k+3]=down;}
}
function finishPerformance(cancel=false,stop){
  const g=performanceTake;
  if(!g)return;
  if(g.running&&!cancel)appendPerformance(g,stop??performanceClock(),...g.point,0,true);
  performanceTake=null;
  pause();setPerforming(false);
  if(g.pid!==null&&matte.hasPointerCapture(g.pid))matte.releasePointerCapture(g.pid);
  engine.liveInput(false).pointer(0,0,0);
  const undoTake=()=>{
    const old=batch;batch=null;
    if(old)restore(old).catch(report);
  };
  if(cancel||!g.running||g.raw.length<8){undoTake();return;}
  try{
    let next=T.reducePerformance(engine.motion,g.raw,Math.min(.001,1/Math.max(scene.width,scene.height)));
    if(g.begin&&scene.performance.length){
      const start=g.begin/scene.fps, events=scene.performance;
      const t=Math.max(0,start-.000001);
      let i=0;
      while(i<events.length&&events[i]<t)i+=4;
      const intro=events.slice(0,i);
      if(t>=events[0]){
        engine.motion.input(t);
        const s=engine.motion.signals;
        intro.push(t,s[4],s[5],s[6]);
      }
      next=intro.concat(next);
    }
    if(next.length>4*524288)throw new RangeError(L('Gesture is too long. Record from the beginning.','Жест слишком длинный. Запиши с начала.'));
    scene.performance=next;
    engine.motion.set(scene);
    frame=g.begin;
    commit();refresh();jump(frame);
    status(tr('recorded')+' · '+(g.raw[g.raw.length-4]-g.raw[0]).toFixed(2)+' '+L('s','с'));
    if(!hiddenMotion&&!document.hidden)start();
  } catch(e){undoTake();report(e);}
}
function performanceEvent(e){
  const g=performanceTake;
  if(!g||e.target.closest('#performance-strip'))return;
  e.stopImmediatePropagation();
  if(!e.isPrimary||(g.pid!==null&&e.pointerId!==g.pid))return;
  if(e.type==='pointerdown' && e.button!==0)return;
  if(e.type==='pointercancel'){finishPerformance(true);return;}
  const point=local(e);
  g.point=[clamp(2*point[0]/scene.width,-1,1),clamp(2*point[1]/scene.height,-1,1)];
  if(e.type==='pointerdown'){
    g.pid=e.pointerId;
    try{matte.setPointerCapture(g.pid);}catch{}
  }
  if(e.type==='pointerup')g.pid=null;
  g.down=g.pid===null?0:e.pointerType==='pen'&&e.pressure>0?e.pressure:1;
  engine.pointer(...g.point,g.down);
  if(!g.running) {
    if(g.pid!==null)startPerformance();
    else invalidate();
  }else{
    appendPerformance(g,performanceClock(),...g.point,g.down);
    if(g.raw.length>=(524288-4)*4)finishPerformance();
  }
}
for(const type of ['pointermove','pointerdown','pointerup','pointercancel'])matte.addEventListener(type,performanceEvent,true);
document.addEventListener('keydown',e=>{
  if(!performanceTake)return;
  if(e.key==='Tab')return;
  if((e.key==='Enter'||e.key===' ')&&e.target.closest('#performance-strip button'))return;
  if((e.metaKey||e.ctrlKey)&&!['z','s','o','k'].includes(e.key.toLowerCase()))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.repeat)return;
  if(e.key==='Escape')finishPerformance(true);
  else if(e.code==='Space'||e.key==='Enter')performanceTake.running?finishPerformance():startPerformance();
},true);
el('performance-stop').onclick=()=>performanceTake?.running?finishPerformance():startPerformance();
el('performance-cancel').onclick=()=>finishPerformance(true);
window.addEventListener('blur',()=>{if(performanceTake)finishPerformance(!performanceTake.running);});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&performanceTake)finishPerformance(!performanceTake.running);
});
// The ruler remains a single seek target, regardless of the event count.
function gestureLine(){
  const data=scene.performance, c=el('gestureline');
  c.width=clamp(Math.round(el('ruler').clientWidth),1,8192);
  c.height=scene.analyzer.length?4:11;
  const ctx=c.getContext('2d'), n=data.length;
  const x=i=>data[i]*c.width/scene.duration;
  ctx.fillStyle=scene.analyzer.length?'#ffb36bba':'#ffb36b65';
  let pressed=-1;
  for(let i=0;i<n&&data[i]<scene.duration;i+=4){
    if(pressed<0&&data[i+3])pressed=x(i);
    if(pressed>=0&&!data[i+3]){
      ctx.fillRect(pressed,0,Math.max(1,x(i)-pressed),c.height);
      pressed=-1;
    }
  }
  if(pressed>=0)ctx.fillRect(pressed,0,c.width-pressed,c.height);
  ctx.strokeStyle='#ffb36bc0';ctx.lineWidth=1;
  ctx.beginPath();
  const step=Math.max(1,Math.floor(n/4/c.width/2))*4;
  for(let i=0;i<n;i+=step){ctx.lineTo(x(i),c.height*(.5+.43*data[i+2]));if(data[i]>scene.duration)break;}
  ctx.lineTo(x(n-4),c.height*(.5+.43*data[n-2]));ctx.stroke();
}
