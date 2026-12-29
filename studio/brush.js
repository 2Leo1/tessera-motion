// Author an entire cascade in one gesture. No editable document changes
// until Apply. Previews reuse decoded assets and the same Blood sampler.
function tracePanel(l){
  const n=l.trace.reduce((a,x,i)=>a+(i%3===0&&x>=0?1:0),0);
  return field('trace_mode')+sliders('trace_start','trace_span','trace_length','trace_lift','trace_mix')+
    (['arrive','leave'].includes(l.trace_mode)?'':row('trace_loop','<label class="screen-check"><input type="checkbox" data-meta="trace_loop" '+
    (l.trace_loop?'checked':'')+'>'+esc(L('Loop across ends','Через стык'))+'</label>'))+
    command('paintTime','timeBrush',tr('paintTime')+' · '+n.toLocaleString(lang))+
    command('eraseTime','trash',tr('eraseTime'),'soft destructive');
}
function brushField(){
  const short=Math.min(scene.width,scene.height);
  const reduce=scene.width<scene.height;
  return T.layer({id:uid('brush'),name:L('Porcelain scales','Фарфоровые чешуйки'),screen:true,
    shape:'hexagon',color:'#91f9df',end_color:'#5472db',layout:'grid',count:900,
    radius:Math.min(4096,scene.width*.399),flatness:clamp(scene.height/scene.width,.125,8),
    size:short*.023,sy:reduce?1.12:.9,sx:reduce?.9:1.12,roll:30,bevel:.22,
    palette:'gradient',material:'satin',opacity:.98,glow:.15});
}
function paintTime(selection=null){
  const l=selected(),t=previewTime(),W=scene.width,H=scene.height,D=scene.duration,short=Math.min(W,H);
  const eligible=q=>q&&q.enabled&&!q.locked&&q.shape!=='camera'&&q.shape!=='shader'&&q.start<D;
  const visible=q=>eligible(q)&&t>=q.start&&t<(q.end||D);
  const marked=selection?.filter(eligible)||[],single=eligible(l)?l:null;
  const active=scene.layers.filter(visible);
  const items=[];
  if(marked.length)items.push(['marked',L('Checked layers','Отмеченные')+' · '+marked.length]);
  if(single)items.push(['current',single.name||tr('layer')]);
  if(active.length>1||(!single&&active.length))items.push(['all',L('All editable layers','Все доступные')+' · '+active.length]);
  if(scene.layers.length<1024)items.push(['field',L('New field of shapes','Новое поле фигур')]);
  if(!items.length){status(L('Select a visible, unlocked layer','Выбери видимый незакреплённый слой'));return;}
  const which=items[0][0],medium=Math.max(.01,Math.min(D,2.4));
  const tag=(id,sym,text,style='soft')=>'<button type="button" class="'+style+'" id="brush-'+id+'" title="'+esc(text)+'" aria-label="'+esc(text)+'">'+
    (sym?icon(sym,15):'')+(style==='icon-only'?'':esc(text))+'</button>';
  const id=k=>el('brush-'+k);
  const knob=(name,caption,value,min,max,step=.01)=>'<label class="brush-slider"><span>'+esc(caption)+'</span>'+
    '<output for="brush-'+name+'"></output><input id="brush-'+name+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"></label>';
  const options=items.map(([v,name])=>option(v,name,v===which)).join('');
  const hint=L('Draw across the picture. Each center reacts as your stroke passes it.',
    'Проведи по картинке. Объекты откликаются в порядке, в котором кисть проходит их центры.');
  const choose=L('Affect','Применить к');
  const mode=s=>optionLabel('traces',s);
  const modes=C.traces.map((s,i)=>'<button data-brush-effect="'+s+'" aria-pressed="false">'+
    icon(['wave','download','export','cube3d','spark','only'][i],14)+esc(mode(s))+'</button>').join('');
  const useExisting=single?.trace.length&&which==='current';
  let effect=useExisting?single.trace_mode:'spring';
  const baseStart=useExisting?single.trace_start:t;
  const inputStep=D<.4?.001:.01;
  let renderer,observer,timer=0,stopped=false,pending=0,playingNow=false,drag=null,strokes=[],lastPreset='arc',field;
  let reference=0,now=0,origin=0,begin=0,end=D,picks=[],updated=[],draft,targets=[],running=false;
  const stop=()=>{
    if(!playingNow)return;
    cancelAnimationFrame(timer);playingNow=false;playLabel();
  };
  function cleanup(){
    stopped=true;stop();observer?.disconnect();cancelAnimationFrame(pending);
    dialog.removeEventListener('keydown',shortcuts);
    if(renderer){
      const gl=renderer.backend.gl;
      renderer.dispose();gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
  modal(tr('timeBrush'),'<div class="brush-editor"><div class="brush-work"><div id="brush-surface"><div id="brush-fit">'+
    '<canvas id="brush-frame"></canvas><canvas id="brush-guide" aria-label="'+esc(hint)+'"></canvas></div></div>'+
    '<div class="brush-transport">'+tag('play','play',tr('play'),'icon-only')+
    '<input type="range" id="brush-scrub" min="0" max="'+D+'" step="any" value="'+t+'" aria-label="'+esc(tr('time'))+'">'+
    '<output id="brush-time" class="num"></output></div>'+
    '<div class="brush-patterns">'+tag('line','line',L('Line','Линия'))+tag('arc','wave',L('Wave','Волна'))+
    tag('coil','orbit',L('Spiral','Спираль'))+'<span class="spacer"></span>'+tag('undo','undo',L('Undo stroke','Отменить штрих'),'icon-only')+
    tag('back','back',L('Reverse','Обратить'),'icon-only')+'</div><p class="muted" id="brush-hint">'+esc(hint)+'</p></div>'+
    '<div class="brush-side"><label class="brush-target"><span>'+esc(choose)+'</span>'+dropdown('id="brush-target"',options,choose)+'</label>'+
    '<div role="group" aria-label="'+esc(tr('trace_mode'))+'" class="brush-modes">'+modes+'</div>'+
    knob('start',L('Start, s','Начало, с'),baseStart,0,D,inputStep)+
    knob('span',tr('trace_span'),useExisting?single.trace_span:.66*medium,0,D,inputStep)+
    knob('length',tr('trace_length'),useExisting?single.trace_length:.33*medium,.01,Math.max(.01,Math.min(D,60)),inputStep)+
    knob('lift',tr('trace_lift'),useExisting?single.trace_lift:Math.round(.1*short),-short*.55,short*.55,1)+
    knob('radius',L('Brush radius','Радиус кисти'),0,0,Math.ceil(short*.66),1)+
    checkField('brush-paced',L('Follow my hand speed','Повторить мой темп'),true)+
    checkField('brush-wrap',L('Loop across ends','Замкнуть через стык'),!!(useExisting&&single.trace_loop))+
    checkField('brush-keep',L('Keep earlier strokes','Сохранить старые штрихи'),true)+'</div></div>'+
    '<div class="brush-actions"><span role="status" id="brush-details"></span><span class="spacer"></span>'+
    tag('cancel','',tr('cancel'))+tag('apply','',L('Apply','Применить'),'primary')+'</div>',true,cleanup);
  dialog.classList.add('brush-dialog');
  const fit=id('fit'),frameCanvas=id('frame'),paper=id('guide'),ctx=paper.getContext('2d');
  const target=id('target'),details=id('details'),scrub=id('scrub'),play=id('play');
  const stage=id('surface'),knobs=['start','span','length','lift','radius'],speed=id('paced');
  const buttons=$all('[data-brush-effect]',dialog);
  const original=scene;
  const sendError=e=>{
    stop();running=false;updated=[];id('apply').disabled=true;
    details.textContent=e instanceof T.PreviewLimit?previewWarning(e):e.message||String(e);
    details.classList.add('warn');
  };
  function values(){
    return {trace_mode:effect,trace_mix:1,trace_start:+id('start').value,trace_span:+id('span').value,
      trace_length:+id('length').value,trace_lift:+id('lift').value,
      trace_loop:id('wrap').checked&&!['arrive','leave'].includes(effect)};
  }
  function labels(){
    const settings=values(),all=L('All','Все');
    for(const k of knobs){
      const input=id(k),out=input.previousElementSibling,v=+input.value;
      const prec=['lift','radius'].includes(k)?0:inputStep===.01?2:3;
      out.textContent=k==='radius'&&!v?all:v.toFixed(prec);
      input.style.setProperty('--progress',100*(v-Number(input.min))/(Number(input.max)-Number(input.min)||1)+'%');
    }
    id('wrap').disabled=effect==='arrive'||effect==='leave';
    id('wrap').closest('label').hidden=id('wrap').disabled;
    for(const b of buttons){
      const on=b.dataset.brushEffect===effect;
      b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
    }
    id('undo').disabled=strokes.length<=1;
    id('back').disabled=!strokes.length;
    id('radius').disabled=!strokes.length;
    speed.disabled=!strokes.length||!!lastPreset;
    for(const k of ['line','arc','coil'])id(k).classList.toggle('active',lastPreset===k);
    const time=settings.trace_start;
    begin=Math.max(0,time-.19);
    end=Math.min(D,time+settings.trace_span+settings.trace_length+.24);
    if(settings.trace_loop&&time+settings.trace_span+settings.trace_length>D){begin=0;end=D;}
    if(end-begin<.04){begin=0;end=D;}
  }
  function shape(){
    const ratio=W/H,bw=Math.max(1,Math.min(stage.clientWidth,stage.clientHeight*ratio));
    fit.style.width=bw+'px';fit.style.height=bw/ratio+'px';
    const scale=Math.min(2,devicePixelRatio||1,2400/Math.max(bw,bw/ratio));
    paper.width=Math.max(1,Math.round(bw*scale));paper.height=Math.max(1,Math.round(bw*scale/ratio));
    const max=renderer.kind==='software'?430:1120;
    const density=Math.min(max/Math.max(W,H),Math.max(bw*scale/W,.04));
    renderer.resize(Math.max(1,Math.round(W*density)),Math.max(1,Math.round(H*density)));
    if(draft)draw();
  }
  function preset(k){
    lastPreset=k;
    const sample=[];
    for(let i=0;i<=72;i++){
      const u=i/72,wave=Math.sin((u-.5)*Math.PI*2)*.252,u2=.02+u*.415;
      if(k==='coil')sample.push([Math.cos(u*11)*u2*W,Math.sin(u*11)*u2*H,u]);
      else sample.push([(u-.5)*W*.94,k==='arc'?H*wave:0,u]);
    }
    strokes=[sample];
    if(k!=='line')id('radius').value='0';
    schedule(true);
  }
  // Normalize captured time or arc length, including a stationary tap.
  function points(stroke){
    const timed=speed.checked&&!lastPreset;
    const path=[],a=stroke[0];
    let length=0,previous=a;
    for(const item of stroke){
      length+=Math.hypot(previous[0]-item[0],previous[1]-item[1]);
      path.push(item[0],item[1],timed?Math.max(0,item[2]-a[2]):length);
      previous=item;
    }
    const last=path[path.length-1]||1;
    for(let i=2;i<path.length;i+=3)path[i]=Math.min(1,path[i]/last);
    return path;
  }
  function playLabel(){
    const k=playingNow?'pause':'play';
    play.innerHTML=icon(k,16,true);play.title=tr(k);
    play.setAttribute('aria-label',play.title);
  }
  function lines(){
    const ratio=paper.width/W;
    ctx.setTransform(ratio,0,0,paper.height/H,paper.width*.5,paper.height*.5);
    ctx.clearRect(-W*.5,-H*.5,W,H);
    const path=drag?.path||last(strokes);
    if(!path?.length||(!drag&&playingNow))return;
    const unit=W/Math.max(1,paper.clientWidth);
    const width=+id('radius').value;
    ctx.beginPath();ctx.moveTo(path[0][0],path[0][1]);
    for(const a of path)ctx.lineTo(a[0],a[1]);
    ctx.lineJoin='round';ctx.lineCap='round';
    if(width>0){ctx.strokeStyle='#ffbb7d20';ctx.lineWidth=width*2;ctx.stroke();}
    ctx.lineWidth=unit*4;ctx.strokeStyle='#080a1099';ctx.stroke();
    ctx.lineWidth=unit*1.6;ctx.strokeStyle='#ffb36b';ctx.stroke();
    const rev=id('back').getAttribute('aria-pressed')==='true';
    for(const [a,solid] of [[path[0],!rev],[last(path),rev]]){
      ctx.beginPath();ctx.arc(a[0],a[1],unit*(solid?4:6),0,Math.PI*2);
      ctx.fillStyle=solid?'#ffb36b':'#141415';ctx.fill();ctx.stroke();
    }
  }
function draw(){
    if(stopped||!renderer||!draft)return;
    try{
      T.preview(renderer.backend,renderer.motion,renderer.assets,Math.min(now,D-1e-8),{aa:!playingNow&&renderer.kind==='webgl2',quality:'auto'});
      scrub.value=String(now);scrub.style.setProperty('--progress',100*now/D+'%');
      id('time').textContent=timeAtFrame(frameFor(now));
      lines();
    }catch(error){sendError(error);}
  }
  function tick(stamp){
    if(stopped||!playingNow)return;
    now=begin+Math.max(0,(stamp-origin)/1000)%(end-begin);
    draw();
    if(playingNow)timer=requestAnimationFrame(tick);
  }
  function playNow(fromStart=false){
    if(stopped||!running)return;
    stop();
    if(fromStart||now<begin||now>=end)now=begin;
    origin=performance.now()-(now-begin)*1000;
    playingNow=true;playLabel();timer=requestAnimationFrame(tick);
  }
  function selectLayers(){
    const key=target.value;
    if(key==='field'&&!field)field=brushField();
    targets=key==='field'?[field]:key==='current'?[single]:key==='marked'?marked:active;
    reference=t;
    if(key==='current'&&!visible(single))reference=single.start;
    else if(key==='marked'&&!targets.some(visible))reference=targets[0].start;
    const set=new Set(targets);
    draft={...scene,layers:scene.layers.map(q=>set.has(q)?{...q}:q)};
    if(key==='field')draft.layers.push({...field});
    picks=targets.map(q=>[q,draft.layers.find(x=>x.id===q.id)]);
    const old=key==='current'&&single.trace.length;
    const start=old?Math.min(D,single.trace_start):reference;
    const finish=key==='current'?Math.min(D,single.end||D):D;
    const initial=!old&&finish-start<Math.min(.5,D*.35)?Math.max(0,targets[0].start):start;
    id('start').value=String(initial);
    const span=Math.min(medium,Math.max(0,finish-initial));
    id('span').value=String(old?single.trace_span:.66*span);
    id('length').value=String(old?single.trace_length:.33*span);
    if(old){
      effect=single.trace_mode;
      id('lift').value=String(single.trace_lift);
      id('wrap').checked=single.trace_loop;
    }
    updated=[];
    renderer.motion.set(draft);
    renderer.assets.prepareType(draft,renderer.motion);
  }
  function paint(){
    const opts=values();
    let hits=0,total=0,keyed=false;
    const reverse=id('back').getAttribute('aria-pressed')==='true';
    const radius=+id('radius').value;
    // At most eight strokes. Only the newest match per object is applied.
    // Rebuild from immutable originals so sliders cannot leave ghost hits.
    for(const [src,dest] of picks)Object.assign(dest,src);
    const all=strokes.map(points);
    updated=[];
    for(const [src,dest] of picks){
      const combined=!strokes.length||id('keep').checked?src.trace.slice():[];
      let count=0,touched=0;
      for(const path of all){
        const result=T.tracePath(renderer.motion,src.id,reference,path,{radius,reverse});
        if(!result)break;
        count=result.count;
        for(let i=0;i<result.trace.length;i+=3){
          if(result.trace[i]>=0){
            combined[i]=result.trace[i];combined[i+1]=result.trace[i+1];combined[i+2]=result.trace[i+2];
          }else if(i>=combined.length)combined.push(-1,0,0);
        }
        touched+=result.touched;
      }
      total+=count;
      if(!touched&&(all.length||!combined.length))continue;
      if(total>524288)throw new RangeError(L('Select fewer than 524,288 copies','Выдели не больше 524 288 копий'));
      const n=combined.reduce((s,v,i)=>s+Number(i%3===0&&v>=0),0);
      hits+=n;
      keyed ||= src.keys.some(k=>k.field.startsWith('trace_'))||src.bindings.some(k=>k.field.startsWith('trace_'));
      Object.assign(dest,opts,{trace:combined,trace_mix:all.length?1:src.trace_mix});
      updated.push([src,dest]);
    }
    renderer.motion.set(draft);
    const count=hits.toLocaleString(lang);
    const summary=L(count+(hits===1?' copy':' copies')+' · '+updated.length+(updated.length===1?' layer':' layers'),
      'Копий '+count+' · слоёв '+updated.length);
    details.textContent=!hits?L('No centers reached. Widen your brush or choose All.',
      'Кисть не задела центры. Увеличь радиус или выбери «Все».'):
      summary+(keyed?L(' · Keys and links override sliders',' · У ключей и связей приоритет'):'');
    details.classList.toggle('warn',!hits);
    id('apply').disabled=!hits;
    running=true;
  }
  function applyKnobs(){
    const opts=values();
    for(const [src,dest] of updated){
      Object.assign(dest,opts,{trace_mix:strokes.length?1:src.trace_mix});
      renderer.motion.patch(dest);
    }
  }
  let repaint=false,restart=false;
  function schedule(full=false,reset=true){
    if(stopped)return;
    labels();
    repaint||=full;restart||=reset;
    if(pending)return;
    pending=requestAnimationFrame(()=>{
      if(stopped)return;
      pending=0;
      try{
        const run=restart,load=repaint;
        restart=repaint=false;
        if(load)paint();else applyKnobs();
        if(run){
          now=clamp(+id('start').value+Number(id('span').value)*.4+Number(id('length').value)*.22,0,D);
          if(!hiddenMotion&&running&&updated.length)playNow(true);
          else{stop();draw();}
        }else draw();
      }catch(e){sendError(e);}
    });
  }
  function commitBrush(){
    if(!updated.length||!running||original!==scene||stopped)return;
    stop();
    if(pending){
      cancelAnimationFrame(pending);pending=0;
      try{if(repaint)paint();else applyKnobs();}catch(e){sendError(e);return;}
      if(!updated.length)return;
    }
    const add=target.value==='field';
    const items=updated.map(([src,dest])=>[src,{...values(),trace_mix:dest.trace_mix,trace:dest.trace}]);
    const goTo=frameFor(now);
    dismiss(false);
    edit(()=>{
      for(const [src,options] of items){
        if(add)addLayer({...src,...options});
        else Object.assign(src,options);
      }
      if(!add&&!items.some(([q])=>q.id===sel))sel=items[0][0].id;
      frame=goTo;selectedKey=null;expanded.add('timeBrush');
    });
    revealLayer();
    const group=panel.querySelector('[data-group="timeBrush"]');
    group?.scrollIntoView({block:'nearest'});
  }
  function shortcuts(e){
    if(e.isComposing)return;
    if(e.key===' '&&!e.target.matches('button,select,input[type="checkbox"]')){
      e.preventDefault();play.click();
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
      e.preventDefault();id('undo').click();
    }
  }
  function point(e){
    const r=paper.getBoundingClientRect();
    return [(clamp((e.clientX-r.left)/r.width,0,1)-.5)*W,(clamp((e.clientY-r.top)/r.height,0,1)-.5)*H,e.timeStamp*.001];
  }
  paper.onpointerdown=e=>{
    if(e.button!==0||drag||!running)return;
    e.preventDefault();stop();
    drag={id:e.pointerId,path:[point(e)],shift:e.shiftKey};
    paper.setPointerCapture(e.pointerId);
    // Always trace against the unpainted pose, even on a previously
    // animated layer with an invisible entrance or a large displacement.
    for(const [,q] of picks){q.trace=[];}
    try{renderer.motion.set(draft);now=reference;draw();}
    catch(error){sendError(error);}
  };
  paper.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const next=point(e),prev=last(drag.path);
    if(Math.hypot(next[0]-prev[0],next[1]-prev[1])<W/paper.clientWidth)return;
    if(drag.path.length>=512)drag.path=drag.path.filter((_,i)=>!(i%2));
    drag.path.push(next);lines();
  };
  paper.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const item=drag;
    paper.onpointermove(e);
    drag=null;
    const keep=(item.shift||id('keep').checked)&&!lastPreset&&+id('radius').value>0;
    if(!keep)strokes=[];
    strokes.push(item.path);
    if(strokes.length>8)strokes.shift();
    lastPreset='';
    schedule(true);
  };
  paper.onpointercancel=paper.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId){drag=null;schedule(true);}
  };
  for(const k of ['line','arc','coil'])id(k).onclick=()=>preset(k);
  for(const b of buttons)b.onclick=()=>{effect=b.dataset.brushEffect;schedule();};
  for(const k of knobs){
    id(k).oninput=()=>schedule(k==='radius');
  }
  for(const k of ['paced','wrap','keep'])id(k).onchange=()=>schedule(k!=='wrap');
  id('undo').onclick=()=>{if(strokes.length>1){strokes.pop();schedule(true);}};
  id('back').setAttribute('aria-pressed','false');
  id('back').onclick=()=>{
    const b=id('back');
    b.setAttribute('aria-pressed',String(b.classList.toggle('active')));
    schedule(true);
  };
  target.onchange=()=>{
    try{
      stop();selectLayers();
      if(!strokes.length&&!picks.some(([src])=>src.trace.length))preset('arc');
      else schedule(true);
    }
    catch(e){sendError(e);}
  };
  play.onclick=()=>{if(playingNow){stop();draw();}else playNow();};
  scrub.oninput=()=>{stop();now=+scrub.value;draw();};
  id('apply').disabled=true;
  id('cancel').onclick=()=>dismiss();
  id('apply').onclick=commitBrush;
  dialog.addEventListener('keydown',shortcuts);
  try{
    renderer=new T.Engine(frameCanvas,{layers:[]},{software:engine.kind==='software',trusted:shadeStore,preserve:true});
    const assets=renderer.assets,base=engine.assets;
    assets.solids=new Map(base.solids);
    assets.files=new Map(base.files);assets.titles=new Map(base.titles);assets.atlases=new Map(base.atlases);
    selectLayers();
    observer=new ResizeObserver(()=>{if(!stopped)shape();});
    observer.observe(stage);shape();
    if(useExisting){lastPreset='';schedule(true);}
    else preset('arc');
    target.focus({preventScroll:true});
  }catch(e){sendError(e);}
}
