// Edit in image coordinates, with a second view of the actual Blood sheet.
// The draft belongs to this modal. Only Apply touches the project or timeline.
function warpPanel(layer){
  return command('warpEditor','pins')+(layer.warp.length?field('warp_mode')+
    sliders('warp_mix')+(layer.warp_mode==='manual'?'':sliders('warp_rate','warp_phase')):'');
}
function pinEditor(picture=null){
  const target=picture?.target||selected();
  if(!target||target.locked||target.shape!=='image')return;
  const source=picture?.source||engine.assets.sprite(target);
  if(!source)return;
  const ratio=source.width/source.height;
  const values=Object.fromEntries(['warp_mix','warp_rate','warp_phase'].map(k=>[k,target[k]]));
  const channels=items=>items.filter(k=>Object.hasOwn(values,k.field));
  const txt=(a,b)=>esc(L(a,b));
  const tag=(id,sym,title,kind='')=>'<button type="button" class="'+kind+'" id="pins-'+id+'" title="'+title+'" aria-label="'+title+'">'+
    (sym?icon(sym,16):'')+(kind==='square'?'':'<span>'+title+'</span>')+'</button>';
  const bar=(id,name,a,b,step)=>'<label class="pin-slider"><span>'+name+'</span><output id="pins-'+id+'-number"></output>'+
    '<input id="pins-'+id+'" type="range" min="'+a+'" max="'+b+'" step="'+step+'"></label>';
  const controls=tag('arrow','right',txt('Move','Движение'))+tag('hold','pins',txt('Hold','Якорь'))+
    '<span class="spacer"></span>'+tag('undo','undo',tr('undo'),'square')+tag('redo','redo',tr('redo'),'square')+
    tag('drop','trash',tr('remove'),'square')+tag('clear','reset',txt('Clear','Сбросить'));
  const presets=option('',txt('Presets…','Приёмы…'),true)+
    option('breathe',txt('Inhale','Вдох'))+option('wind',txt('Crosswind','Боковой ветер'))+
    option('wave',txt('Water rings','Круги на воде'))+option('banner',txt('Fabric','Ткань'));
  const pinControls='<div class="pin-tools">'+controls+'</div>'+
    '<div class="pin-stage"><div id="pins-fit"><canvas id="pins-paper" tabindex="0" role="application"></canvas></div></div>'+
    '<div class="pin-transport">'+tag('watch','play',tr('play'))+
      '<input type="range" min="0" max="1000" step="1" value="0" id="pins-time" aria-label="'+txt('Preview position','Позиция просмотра')+'">'+
      '<span id="pins-percent" class="num">0%</span></div>'+
    '<div class="pin-info" id="pins-info" role="status"></div>';
  const props='<button id="pins-mini" aria-label="'+txt('Play large preview','Смотреть крупно')+'"></button>'+
    '<div class="pin-fields">'+
    '<label>'+tr('warp_mode')+'<select id="pins-mode">'+choices('warps',target.warp_mode,C.warps)+'</select></label>'+
    checkField('pins-free',tr('warp_free'),target.warp_free)+
    '<div class="pin-field-title"><select id="pins-index" aria-label="'+txt('Choose point','Выбрать точку')+'"></select>'+
       tag('add','plus',txt('Add at center','Добавить в центр'),'square')+'</div>'+
    bar('radius',txt('Radius','Радиус'),1,200,1)+bar('phase',txt('Phase','Фаза'),-360,360,1)+
    bar('depth',txt('Depth','Глубина'),-100,100,1)+'</div>';
  let renderer=null,raf=0,stopped=false,pulse=0;
  let live=!hiddenMotion,now=0,lastDraw=-Infinity,playingLarge=false,large=false;
  let tool='arrow',drag=null,radius=.25,mode=target.warp_mode,free=target.warp_free;
  let pins=target.warp.slice(),index=pins.length?0:-1,slide=null;
  const history=[],redo=[];
  const id=k=>el('pins-'+k);
  function cleanup(){
    stopped=true;cancelAnimationFrame(raf);observer?.disconnect();
    dialog.removeEventListener('keydown',hotkey);
    if(renderer){
      const gl=renderer.backend.gl;
      renderer.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
  let observer=null;
  modal(tr('warpTitle'),
    '<div class="pin-grid"><div class="pin-editor">'+pinControls+'</div><div class="pin-side">'+props+'</div></div>'+
    '<div class="actions pin-actions"><select id="pins-preset" aria-label="'+txt('Movement preset','Готовое движение')+'">'+presets+'</select>'+
    '<span class="spacer"></span>'+tag('cancel','',tr('cancel'),'soft')+tag('apply','',txt('Apply','Применить'),'primary')+'</div>',true,cleanup);
  dialog.classList.add('pin-dialog');
  const fit=id('fit'),paper=id('paper'),ctx=paper.getContext('2d'),mini=id('mini');
  const previewCanvas=document.createElement('canvas'),stage=fit.parentNode;
  previewCanvas.id='pins-film';
  mini.append(previewCanvas);
  const begin=target.start<scene.duration?target.start:0;
  const duration=(target.end||scene.duration)-begin;
  const help=txt('Drag to draw an arrow. Click to pin. Shift-drag from a point to aim it.',
    'Протяни стрелку. Щелчок ставит якорь. Shift и движение из точки меняют направление.');
  const holdHelp=txt('Click an arrow to freeze it. Drag a point to move its anchor.',
    'Нажми на стрелку, чтобы закрепить её. Потяни за точку, чтобы передвинуть якорь.');
  paper.setAttribute('aria-label',help+' '+txt('Use arrows to move, Shift to point, Enter to add.','Стрелки для сдвига, Shift для направления, Enter для добавления.'));
  // Reuse the decoded image. The editor never sends an upload or duplicates a data URL.
  const sceneWidth=Math.max(16,Math.round(2048*Math.min(1,ratio)));
  const sceneHeight=Math.max(16,Math.round(2048*Math.min(1,1/ratio)));
  const model=T.project({name:'Pins',width:sceneWidth,height:sceneHeight,projection:scene.projection,
    duration:Math.max(scene.duration,begin+duration),transparent:true,bpm:scene.bpm,fps:scene.fps,
    cues:scene.cues,performance:scene.performance,analyzer:scene.analyzer,
    assets:[picture?.asset||scene.assets.find(a=>a.id===target.asset)],
    layers:[{id:'p',shape:'image',asset:target.asset,color:'#ffffff',size:sceneHeight,start:begin,end:target.end,
      keys:channels(target.keys),bindings:channels(target.bindings),...values}]});
  renderer=new T.Engine(previewCanvas,{layers:[]},{software:engine.kind==='software'});
  renderer.assets.files.set(target.asset,picture?{...picture.asset,image:source}:engine.assets.files.get(target.asset));
  renderer.motion.set(model);
  const layer=model.layers[0];
  const px=(i)=>[pins[i]*paper.clientWidth,pins[i+1]*paper.clientHeight];
  const fixed=i=>!pins[i+2]&&!pins[i+3]&&!pins[i+6];
  const round=x=>Math.round(x*1e6)/1e6;
  function fitPaper(){
    const width=Math.max(1,Math.min(stage.clientWidth,stage.clientHeight*ratio));
    fit.style.width=width+'px';fit.style.height=width/ratio+'px';
    const scale=Math.min(2,window.devicePixelRatio||1,2400/Math.max(width,width/ratio));
    paper.width=Math.max(1,Math.round(width*scale));
    paper.height=Math.max(1,Math.round(width/ratio*scale));
    drawPins();request(true);
  }
  function drawPins(){
    if(large||!paper.clientWidth||!paper.clientHeight)return;
    const w=paper.clientWidth,h=paper.clientHeight;
    ctx.setTransform(paper.width/w,0,0,paper.height/h,0,0);
    ctx.clearRect(0,0,w,h);ctx.drawImage(source,0,0,w,h);
    const dot=(x,y,r,c)=>{
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=c;
      ctx.fill();ctx.strokeStyle='#10131d';ctx.lineWidth=1.5;ctx.stroke();
    };
    function arrow(i){
      const [x,y]=px(i),dx=pins[i+2]*w,dy=pins[i+3]*h;
      const len=Math.hypot(dx,dy),active=i===index,hold=fixed(i);
      const color=active?'#ffb25d':hold?'#9cfbe3':'#ffffff';
      if(active){
        ctx.beginPath();ctx.arc(x,y,pins[i+4]*h,0,Math.PI*2);
        ctx.strokeStyle='#0a0c1977';ctx.lineWidth=2.5;ctx.stroke();
        ctx.strokeStyle=color;ctx.setLineDash([4,5]);ctx.lineWidth=1.3;ctx.stroke();ctx.setLineDash([]);
      }
      if(len>0){
        if(active&&len<24){
          const q=24/len;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dx*q,y+dy*q);
          ctx.lineWidth=2;ctx.strokeStyle='#10131de6';ctx.stroke();
          ctx.setLineDash([2,2]);ctx.lineWidth=1.5;ctx.strokeStyle=color;ctx.stroke();ctx.setLineDash([]);
          dot(x+dx*q,y+dy*q,4,color);
        }
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx));
        ctx.lineJoin='round';ctx.lineCap='round';
        const head=Math.min(len*.48,8);
        ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(len,0);
        ctx.moveTo(len-head,head*.72);ctx.lineTo(len,0);ctx.lineTo(len-head,-head*.72);
        ctx.lineWidth=5;ctx.strokeStyle='#121521';ctx.stroke();
        ctx.lineWidth=2.5;ctx.strokeStyle=color;ctx.stroke();
        ctx.restore();
      }
      dot(x,y,active?6:5,color);
      if(hold)dot(x,y,2,'#192128');
    }
    for(let i=0;i<pins.length;i+=7)if(i!==index)arrow(i);
    if(index>=0)arrow(index);
  }
function request(force=false){
    if(stopped)return;
    if(force)lastDraw=-Infinity;
    if(!raf)raf=requestAnimationFrame(paint);
  }
  function paint(stamp){
    raf=0;if(stopped)return;
    const run=large?playingLarge:(live&&pins.length&&mode!=='manual');
    if(run&&pulse)now=(now+Math.max(0,stamp-pulse)/(duration*1000))%1;
    pulse=run?stamp:0;
    const interval=large?(renderer.kind==='software'?42:15):50;
    if(stamp-lastDraw>=interval){
      lastDraw=stamp;
      const limit=large?(renderer.kind==='software'?640:1280):320;
      const width=Math.max(1,Math.round(limit*Math.min(1,ratio)));
      const height=Math.max(1,Math.round(limit*Math.min(1,1/ratio)));
      try{
        renderer.resize(width,height).render(begin+Math.min(duration*(1-1e-8),now*duration),{aa:large});
      }catch(e){live=false;playingLarge=false;report(e);return;}
      id('time').value=now*1000;
      id('time').style.setProperty('--progress',now*100+'%');
      id('percent').textContent=Math.round(now*100)+'%';
    }
    if(run)request();
  }
  function display(watch,running=false){
    large=watch;playingLarge=running;pulse=0;
    const title=running?tr('pause'):tr('play'),b=id('watch');
    b.innerHTML=icon(running?'pause':'play',16)+'<span>'+title+'</span>';
    b.title=title;b.setAttribute('aria-label',title);
    dialog.classList.toggle('pin-watching',large);
    if(large){
      fit.append(previewCanvas);
      mini.innerHTML=icon('pen',18)+txt('Back to pins','Вернуться к точкам');
      mini.setAttribute('aria-label',mini.textContent);
    }else{
      mini.replaceChildren(previewCanvas);
      mini.setAttribute('aria-label',L('Play large preview','Смотреть крупно'));
    }
    id('info').textContent=large?L('Click the preview or press Esc to edit points.',
      'Нажми на просмотр или Esc, чтобы вернуться к точкам.'):tool==='hold'?holdHelp:help;
    drawPins();request(true);
  }
  function options(){
    const a=[];
    for(let i=0;i<pins.length;i+=7)
      a.push(option(i,(fixed(i)?L('Anchor','Якорь'):L('Arrow','Стрелка'))+' '+(1+i/7),i===index));
    id('index').innerHTML=a.join('')||option('',L('No points yet','Нет точек'),true);
  }
  function sync(){
    if(index>=pins.length)index=pins.length-7;
    index=pins.length?Math.max(0,index):-1;
    if(index>=0)radius=pins[index+4];
    layer.warp=pins;layer.warp_mode=mode;layer.warp_free=free;
    renderer.motion.patch(layer);
    id('mode').value=mode;id('free').checked=free;
    options();id('index').disabled=id('drop').disabled=id('clear').disabled=index<0;
    id('add').disabled=pins.length>=448;
    id('undo').disabled=!history.length;id('redo').disabled=!redo.length;
    id('arrow').setAttribute('aria-pressed',String(tool==='arrow'));
    id('hold').setAttribute('aria-pressed',String(tool==='hold'));
    for(const [k,v,unit] of [['radius',radius*100,'%'],['phase',index>=0?pins[index+5]*360:0,'°'],
         ['depth',index>=0?pins[index+6]*100:0,'%']]){
      const input=id(k);
      input.disabled=index<0&&k!=='radius'||k==='phase'&&(mode==='manual'||index>=0&&fixed(index));
      if(k==='phase'){input.min=Math.min(-360,Math.round(v));input.max=Math.max(360,Math.round(v));}
      input.value=Math.round(v);
      input.style.setProperty('--progress',clamp(100*(v-input.min)/(input.max-input.min),0,100)+'%');
      id(k+'-number').textContent=Math.round(v)+unit;
    }
    drawPins();request(true);
  }
  function snapshot(){return {pins:pins.slice(),index,mode,free};}
  function restore(s){
    pins=s.pins;index=s.index;mode=s.mode;free=s.free;
    if(large)display(false);
    sync();
  }
  function remember(s){
    if(!s||s.mode===mode&&s.free===free&&s.pins.length===pins.length&&s.pins.every((n,i)=>n===pins[i]))return;
    history.push(s);if(history.length>80)history.shift();redo.length=0;
  }
  function commitDraft(fn){
    const was=snapshot();
    fn();remember(was);sync();
  }
  function step(back){
    const stack=back?history:redo;
    if(!stack.length||drag)return;
    (back?redo:history).push(snapshot());restore(stack.pop());
  }
  function add(x,y,arrow=false){
    if(pins.length>=448){
      id('info').textContent=L('Up to 64 points. Delete a point to add one.','Максимум 64 точки. Удали одну, чтобы добавить новую.');
      return false;
    }
    index=pins.length;
    pins.push(round(x),round(y),arrow?.06:0,0,radius,0,0);
    return true;
  }
  function preset(name){
    if(!name)return;
    display(false);
    commitDraft(()=>{
      pins=[];index=0;free=false;mode='sine';
      const place=(x,y,dx,dy,r,p=0,z=0)=>pins.push(x,y,round(dx),round(dy),r,p,z);
      if(name==='breathe'){
        place(.5,.32,0,-.026,.49);
        place(.36,.48,-.012,0,.4);
        place(.64,.48,.012,0,.4);
        place(.5,.72,0,0,.45);
      }else if(name==='wind'){
        place(.25,.37,.025,-.018,.46,.25);
        place(.51,.28,.036,-.018,.47,.12);
        place(.73,.38,.042,.015,.44);
        place(.54,.77,0,0,.42);
      }else if(name==='wave'){
        mode='ripple';place(.56,.68,.01,-.014,.66);
        place(.23,.76,.012,-.01,.44,.27);
        place(.58,.41,0,0,.3);
      }else{
        mode='sine';free=true;
        for(let i=0;i<4;i++){
          const x=[0,.35,.68,1][i],s=i/3;
          for(const y of [.12,.87])place(x,y,.022*s,.056*s,.76,-x,.055*s);
        }
      }
    });
    id('preset').value='';
  }
  function remove(){
    if(index<0)return;
    display(false);commitDraft(()=>pins.splice(index,7));
  }
  function insert(){
    display(false);
    let x=.5,y=.5;
    for(let n=0;n<64;n++){
      if(!pins.some((v,i)=>i%7===0&&Math.hypot(v-x,pins[i+1]-y)<.05))break;
      x=.12+(n%8)*.1;y=.12+Math.floor(n/8)*.1;
    }
    commitDraft(()=>add(x,y,tool==='arrow'));
    paper.focus({preventScroll:true});
  }
  function hotkey(e){
    if(e.isComposing)return;
    const k=e.key;
    if(k==='Escape'&&(drag||large)){
      e.preventDefault();
      if(drag)abort();else display(false);
      return;
    }
    if((e.metaKey||e.ctrlKey)&&/^(KeyZ|KeyY)$/.test(e.code)){
      e.preventDefault();step(e.code==='KeyZ'&&!e.shiftKey);return;
    }
    if(e.target.matches('input,select'))return;
    if(k===' '&&!e.target.closest('button')){
      e.preventDefault();if(!e.repeat)display(true,!playingLarge);return;
    }
    if(k==='Delete'||k==='Backspace'){e.preventDefault();remove();return;}
    if(e.target!==paper||large||drag)return;
    if(k==='Enter'){e.preventDefault();insert();return;}
    if(index<0)return;
    const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(!directions[k])return;
    e.preventDefault();
    const [x,y]=directions[k],f=e.shiftKey?2:0,min=f?-1:0,s=e.altKey?.02:.005;
    commitDraft(()=>{
      pins[index+f]=round(clamp(pins[index+f]+x*s,min,1));
      pins[index+1+f]=round(clamp(pins[index+1+f]+y*s,min,1));
    });
  }
function where(e){
    const r=paper.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];
  }
  function hit(x,y,tolerance){
    const w=paper.clientWidth,h=paper.clientHeight;
    let d=tolerance,result=null;
    for(let i=0;i<pins.length;i+=7){
      const u=pins[i],v=pins[i+1];
      const check=(a,b,end)=>{
        const distance=Math.hypot((x-a)*w,(y-b)*h);
        if(distance<d){d=distance;result={i,end};}
      };
      check(u,v,false);
      if(!fixed(i)){
        check(u+pins[i+2],v+pins[i+3],true);
        const len=Math.hypot(pins[i+2]*w,pins[i+3]*h);
        if(i===index&&len>0&&len<24)check(u+pins[i+2]*24/len,v+pins[i+3]*24/len,true);
      }
    }
    return result;
  }
  paper.onpointerdown=e=>{
    if(drag||large||e.button>0)return;
    const [x,y]=where(e),was=snapshot(),h=hit(x,y,e.pointerType==='touch'?18:10);
    if(h)index=h.i;
    else if(!add(clamp(x,0,1),clamp(y,0,1)))return;
    drag={id:e.pointerId,x,y,was,origin:pins.slice(index,index+7),
      end:h?h.end||e.shiftKey:tool==='arrow',fresh:!h,moved:false};
    if(h&&e.shiftKey&&!h.end){drag.origin[2]=0;drag.origin[3]=0;}
    paper.setPointerCapture(e.pointerId);
    paper.focus({preventScroll:true});e.preventDefault();
    sync();
  };
  function dragPin(e){
    const [x,y]=where(e);
    if(!drag){paper.style.cursor=hit(x,y,10)?'grab':'crosshair';return;}
    if(e.pointerId!==drag.id)return;
    const dx=x-drag.x,dy=y-drag.y;
    if(!drag.moved&&Math.hypot(dx*paper.clientWidth,dy*paper.clientHeight)<2.5)return;
    drag.moved=true;
    const j=index+(drag.end?2:0),lo=drag.end?-1:0;
    pins[j]=round(clamp(drag.origin[drag.end?2:0]+dx,lo,1));
    pins[j+1]=round(clamp(drag.origin[drag.end?3:1]+dy,lo,1));
    drawPins();request(true);
  }
  paper.onpointermove=dragPin;
  paper.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    dragPin(e);
    if(!drag.moved&&!drag.fresh&&tool==='hold')pins[index+2]=pins[index+3]=pins[index+6]=0;
    remember(drag.was);drag=null;
    sync();
  };
  function abort(){
    if(!drag)return;
    const s=drag.was;
    drag=null;restore(s);
  }
  paper.onpointercancel=abort;
  paper.onlostpointercapture=abort;
  id('arrow').onclick=()=>{tool='arrow';display(false);sync();};
  id('hold').onclick=()=>{tool='hold';display(false);sync();};
  id('add').onclick=insert;
  id('drop').onclick=remove;
  id('undo').onclick=()=>step(true);
  id('redo').onclick=()=>step(false);
  id('clear').onclick=()=>{display(false);commitDraft(()=>{pins=[];index=-1;});};
  id('index').onchange=e=>{index=+e.target.value;display(false);sync();};
  id('mode').onchange=e=>commitDraft(()=>{mode=e.target.value;});
  id('free').onchange=e=>commitDraft(()=>{free=e.target.checked;});
  id('preset').onchange=e=>preset(e.target.value);
  for(const [k,n,div] of [['radius',4,100],['phase',5,360],['depth',6,100]]){
    const input=id(k);
    input.oninput=()=>{
      if(drag)return;
      if(!slide)slide=snapshot();
      const v=round(+input.value/div);
      if(k==='radius')radius=v;
      if(index>=0)pins[index+n]=v;
      sync();
    };
    input.onchange=input.onblur=()=>{if(slide){remember(slide);slide=null;sync();}};
  }
  id('time').oninput=e=>{now=+e.target.value/1000;display(true,false);};
  id('watch').onclick=()=>display(true,!playingLarge);
  mini.onclick=()=>display(!large,!large);
  previewCanvas.onclick=e=>{if(large){e.stopPropagation();display(false);}};
  modalCancel=()=>{
    if(drag)return abort();
    modalCancel=null;dismiss();
  };
  id('cancel').onclick=()=>{modalCancel=null;dismiss();};
  id('apply').onclick=()=>{
    if(drag)return;
    modalCancel=null;
    const resume=wasPlaying;
    dismiss(false);
    edit(()=>{
      if(picture){
        const {id}=picture.asset;
        engine.assets.files.set(id,{...picture.asset,image:source});
        scene.assets=[...scene.assets,picture.asset];
        addLayer({...target,warp:pins.slice(),warp_mode:mode,warp_free:free});
      }else{
        target.warp=pins.slice();target.warp_mode=mode;target.warp_free=free;
      }
      expanded.add('warpTitle');
    });
    if(resume)start();
  };
  dialog.addEventListener('keydown',hotkey);
  observer=new ResizeObserver(fitPaper);observer.observe(stage);
  sync();fitPaper();display(false);
}
