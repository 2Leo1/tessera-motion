// A drawing is an array of independent strokes. Immutable lists keep undo
// lightweight even when several poses share most of their marks.
function inkStudy(kind) {
  const tau=Math.PI*2;
  const {sin,cos,pow}=Math;
  const round=x=>Math.round(x*1e5)/1e5;
  function pose(f){
    const strokes=[];
    function curve(n,at,pressure=1){
      const line=[];
      for(let j=0;j<=n;j++){
        const t=n?j/n:0,[x,y]=at(t);
        const p=typeof pressure==='function'?pressure(t):pressure;
        line.push(round(x),round(y),round(p));
      }
      strokes.push(line);
    }
    function cubic(n,transform,p,a,b,c,weight){
      curve(n,t=>{
        const u=1-t;
        const v=k=>p[k]*u*u*u+3*a[k]*t*u*u+3*b[k]*t*t*u+c[k]*t*t*t;
        return transform(v(0),v(1));
      },weight);
    }
    if(kind==='wings'){
      // Fold the wing from its root, following the same veins in each pose.
      for(const sign of [-1,1]){
        const side=(x,y)=>[sign*x*(1-.65*f),y-.27*x*f+.052*f];
        const stroke=(p,a,b,c,pressure=.65)=>cubic(24,side,p,a,b,c,pressure);
        const tip=t=>.28+.7*pow(sin(Math.PI*t),.8);
        stroke([.012,-.09],[.29,-.55],[.75,-.78],[.91,-.64],tip);
        stroke([.91,-.64],[.9,-.08],[.57,.14],[.04,.04],t=>.94-.59*t);
        stroke([.58,.005],[.86,.46],[.45,.52],[.53,.81],tip);
        stroke([.53,.81],[.36,.51],[.08,.67],[.025,.07],.88);
        stroke([.015,-.06],[.35,-.4],[.65,-.57],[.901,-.64],.4);
        stroke([.03,-.01],[.28,-.35],[.53,-.38],[.81,-.43],tip);
        stroke([.06,0],[.35,-.18],[.47,-.05],[.79,-.205],.44);
        stroke([.05,.05],[.22,.13],[.315,.42],[.53,.81],.43);
        stroke([.05,.05],[.3,.28],[.48,.2],[.6,.38],.55);
        stroke([.12,.15],[.29,.43],[.37,.37],[.365,.564],.46);
        stroke([.02,-.17],[.12,-.36],[.17,-.41],[.19,-.4],.5);
        curve(28,t=>side(.523+.123*cos(tau*t),-.239+.081*sin(tau*t)-.04*cos(tau*t)),t=>.38+.53*(.5+.5*sin(tau*t)));
        curve(24,t=>side(.468+.073*cos(tau*t),.149+.054*sin(tau*t)),.43);
        for(let i=0;i<5;i++)curve(0,()=>side(.25+i*.098,-.017-.005*i-.005*i*i),.43+.09*i);
        for(let i=0;i<4;i++)curve(0,()=>side(.248+i*.07,.404+.031*sin(i*1.1)),.6);
      }
      curve(27,t=>[0,-.224+.65*t+.04*f],t=>.56+.42*sin(t*Math.PI));
      curve(0,()=>[0,-.208+.04*f]);
    }else if(kind==='tide'){
      for(let i=0;i<11;i++){
        curve(96,t=>{
          const x=2*t-1;
          const crest=.18*sin(tau*(1.12*t-f+.013*i));
          const curl=.22*sin(tau*(.67*t+f+.035*i));
          return [.9*x+(curl*.3)*sin(Math.PI*t),.078*(i-5)+(crest+curl)*sin(Math.PI*t)];
        },t=>.18+.8*pow(sin(Math.PI*t),.75)*(.74+.26*cos(tau*(t+.13*i+f))));
      }
    }else{
      // One long continuous stroke. Reveal length is measured on the path,
      // not on the number of pen packets.
      curve(720,t=>{
        const phi=tau*t;
        const r=.61+.2*cos(phi*7)+.073*sin(phi*14);
        return [r*cos(3*phi),r*sin(3*phi)];
      },t=>.25+.7*(.5+.5*cos(tau*7*t)));
      for(let i=0;i<14;i++){
        const a=tau*i/14;
        curve(0,()=>[.255*cos(a),.255*sin(a)],.53);
      }
      curve(96,t=>[.185*cos(tau*t),.185*sin(tau*t)],.42);
    }
    return {strokes};
  }
  return (kind==='wings'?[0,.56,1]:kind==='tide'?[0,.25,.5,.75]:[0]).map(pose);
}

// Each motion shortcut writes ordinary pose/growth keys. Opening existing
// drawings preserves authored key times unless another timing is selected.
function inkTiming(mode,layer,sceneDuration,n,loops,index) {
  if(mode==='keep')return {};
  const start=layer?.start||0,end=layer?.end||sceneDuration;
  const base=(layer?.keys||[]).filter(k=>k.field!=='pose'&&k.field!=='growth');
  const closed=mode==='cycle'||mode==='hold';
  const timing={keys:base,loop_cels:closed,hold_cels:mode==='hold',growth:1,pose:index+1};
  if(layer?.motion==='drawOn')timing.motion='still';
  function key(field,u,value,ease='smooth'){
    base.push({field,time:start+u*(end-start),value,ease});
  }
  if(mode==='write'){
    key('growth',0,0,'sine');key('growth',.81,1);
  }else if(mode==='swing'&&n>1){
    timing.pose=1;
    for(let i=0;i<=loops*2;i++)key('pose',i/(2*loops),i%2?n:1,'sine');
  }else if(closed&&n>1){
    timing.pose=1;
    const steps=Math.min(loops,Math.floor(32/n))*n;
    for(let i=0;i<=steps;i++)key('pose',i/steps,i+1,mode==='hold'?'hold':'linear');
  }
  return timing;
}
// Recognize only exact shortcut tracks, including their times. If the artist
// moved even one key the track is theirs. Offer to fit its values while
// preserving key times and curves instead of quietly replacing their work.
function inkPattern(layer,duration){
  const n=layer.cels.length;
  const keys=layer.keys.filter(k=>k.field==='pose').sort((a,b)=>a.time-b.time);
  if(layer.bindings.some(b=>b.field==='pose'))return null;
  if(!keys.length)return {mode:'swing'};
  if(keys.length<3||layer.motion==='drawOn'||layer.keys.some(k=>k.field==='growth'))return null;
  const closed=layer.loop_cels;
  const mode=closed?(layer.hold_cels?'hold':'cycle'):'swing';
  if(!closed&&layer.hold_cels)return null;
  const loops=(keys.length-1)/(closed?n:2);
  if(!Number.isInteger(loops)||loops<1||loops>16)return null;
  const expected=inkTiming(mode,null,(layer.end||duration)-layer.start,n,loops,0).keys;
  if(keys.length!==expected.length)return null;
  return keys.every((k,i)=>Math.abs(k.time-expected[i].time-layer.start)<1e-7&&
    k.value===expected[i].value&&k.ease===expected[i].ease)?{mode,loops}:null;
}
function fitInkKeys(layer,n){
  const count=layer.cels.length;
  const scale=layer.loop_cels?n/count:(n-1)/Math.max(1,count-1);
  const fit=v=>1+(v-1)*scale;
  return {pose:fit(layer.pose),keys:layer.keys.map(k=>k.field==='pose'?{...k,value:fit(k.value)}:k)};
}
// One closed drawing per open document. Compilation and local edits keep
// the same scene object, while opening another project creates a fresh one.
// In particular matching names and layer IDs do not authorize a restore.
const inkDrafts=new WeakMap();
const inkRestoreLabel=()=>L('Restore drawing','Вернуть рисунок');
function inkOrigin(l){
  if(!l)return '';
  const timing=k=>k.field==='growth'||k.field==='pose';
  return JSON.stringify([l.start,l.end,l.color,l.nib,l.pointed,l.match_strokes,l.pose,l.growth,
    l.hold_cels,l.loop_cels,l.motion,l.keys.filter(timing),l.bindings.filter(timing)]);
}
function inkCompatible(l,cels,origin){
  return !l||(!l.locked&&l.shape==='sketch'&&scene.layers.includes(l)&&
    l.cels===cels&&inkOrigin(l)===origin);
}
function inkDraft(){
  const d=inkDrafts.get(scene);
  return d&&inkCompatible(d.target,d.source,d.origin)?d:null;
}
function resumeInk(){
  if(busy||performanceTake||montage.open)return;
  const d=inkDraft();
  if(!d){
    status(L('The original drawing is no longer available.','Исходный рисунок сейчас недоступен.'));
    return;
  }
  closeOrganizer();
  inkPad(d.target,d);
}
function inkPad(target=null,resume=null){
  if(target&&(target.locked||target.shape!=='sketch'))return;
  const owner=scene,origin=inkOrigin(target);
  let applied=false;
  const old=target?.cels;
  const hasBackdrop=scene.layers.some(l=>l!==target&&l.enabled&&l.shape!=='camera');
  let reference=false;
  const original=target&&inkPattern(target,scene.duration);
  let cels=old?old.slice():[{strokes:[]}];
  const initial=target?Math.max(1,currentValue(target,'pose')):1;
  const begin=target?.hold_cels?Math.floor(initial-1+.000004):Math.round(initial-1);
  let index=target?.loop_cels?begin%cels.length:Math.min(cels.length-1,begin);
  let action='pen',gesture=null,toolRadius=.46;
  let raf=0,stopped=false,preview=null,view=null,dirty=true;
  const past=[],future=[];
  const maxLoops=n=>Math.max(1,Math.min(16,Math.floor(32/n)));
  const modes={
    keep:L('Keep timeline','Как на шкале'),fit:L('Keep key times','Оставить время'),write:L('Draw on','Прорисовать'),
    swing:L('Back and forth','Туда и обратно'),cycle:L('Smooth loop','Плавно по кругу'),
    hold:L('Frame by frame','Покадрово'),fixed:L('Still','Без движения')
  };
  const button=(id,label,symbol='',style='',compact=false)=>'<button type="button" class="'+style+
    '" id="ipad-'+id+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+(symbol?icon(symbol,16):'')+
    (compact?'':'<span>'+esc(label)+'</span>')+'</button>';
  const bit=(id,key,symbol)=>button(id,tr(key),symbol,'',true);
  function range(id,title,min,max,step,v){
    return '<label class="ipad-prop" id="ipad-row-'+id+'"><span>'+esc(title)+'</span><output id="ipad-val-'+id+
      '"></output><input type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'" id="ipad-'+id+
      '" aria-label="'+esc(title)+'"></label>';
  }
  const starter=(which,title)=>'<button type="button" data-study="'+which+'"><canvas width="96" height="96"></canvas>'+
    '<span>'+esc(title)+'</span></button>';
  const check=(id,title,val)=>checkField('ipad-'+id,title,val);
  const title=resume&&target?L('Drawing','Рисунок')+' · '+(target.name||optionLabel('shapes','sketch')):L('Animate a drawing','Оживить рисунок');
  modal(title,'<div class="ipad-tools">'+
    button('pen',L('Brush','Кисть'),'nib')+button('pull',L('Pull','Потянуть'),'pull')+
    button('erase',L('Eraser','Ластик'),'erase')+'<span class="divider"></span>'+
    button('ghost',L('Onion skin','Калька'),'layers')+
    (hasBackdrop?button('reference',L('Underlay','Подложка'),'image'):'')+'<span class="spacer"></span>'+
    bit('undo','undo','undo')+bit('redo','redo','redo')+button('clear',L('Clear drawing','Очистить рисунок'),'trash','',true)+'</div>'+
    '<div class="ipad-work"><div class="ipad-left">'+
      '<div class="ipad-bed"><canvas id="ipad-plate" width="800" height="800" aria-hidden="true" hidden></canvas>'+
        '<canvas width="960" height="960" id="ipad-draw" aria-label="'+L('Drawing paper','Лист для рисования')+'"></canvas>'+
        '<div id="ipad-touch"></div><div id="ipad-prompt"></div>'+button('return',L('Back to drawing','К рисунку'),'nib')+
      '</div>'+
      '<div class="ipad-transport">'+bit('play','play','play')+
        '<input type="range" min="0" max="1" step=".001" value="0" id="ipad-seek" aria-label="'+tr('timing')+'">'+
        '<output id="ipad-time" class="num">0.00</output></div>'+
      '<div class="ipad-list"><div id="ipad-strip" role="group" aria-label="'+tr('inkTitle')+'"></div>'+
        button('add',L('New drawing','Новый рисунок'),'plus','soft',true)+'</div>'+
      '<div class="ipad-actions">'+button('copy',L('Duplicate','Дубль'),'duplicate')+
        button('mid',L('Insert in-between','Вставить фазу'),'inbetween')+'<span class="spacer"></span>'+
        button('delete',L('Delete drawing','Удалить рисунок'),'trash','',true)+'</div>'+
    '</div><div class="ipad-options">'+
      '<div class="ipad-block ipad-brush"><div class="ipad-colours"><input type="color" aria-label="'+tr('color')+'" '+
        'value="'+(target?.color||'#ffc477')+'" id="ipad-color">'+
        ['#fff8e9','#ffb764','#ff6454','#71e6cb','#6a99ff','#181623'].map(c=>
          '<button type="button" aria-label="'+c+'" style="--colour:'+c+'" data-ipad-colour="'+c+'"></button>').join('')+
      '</div>'+
      range('nib',tr('nib'),.001,Math.max(.18,target?.nib||0),.001,target?.nib??.036)+
      range('pointed',tr('pointed'),0,1,.01,target?.pointed??.65)+
      range('smooth',L('Stabilizer','Сглаживание'),0,1,.01,.68)+
      range('radius',L('Pull radius','Радиус движения'),.06,2,.005,toolRadius)+
      '</div><div class="ipad-block ipad-anim">'+
      '<label class="ipad-select">'+tr('motionName')+'<select id="ipad-mode">'+Object.keys(modes)
        .filter(k=>target||!['keep','fit'].includes(k)).map(k=>option(k,modes[k],k===(target?'keep':'write'))).join('')+'</select></label>'+
      range('loops',L('Cycles','Повторы'),1,16,1,clamp(Math.round(scene.duration/2.5),1,16))+
      check('match',L('Match by shape','Подбирать по форме'),target?.match_strokes??true)+
      (!target&&(hasBackdrop||resume?.full)?check('full',L('Fit entire stage','Весь кадр'),false):'')+
      '<p id="ipad-hint"></p></div>'+
      '<div class="ipad-block ipad-studies"><span>'+L('Try a study','Попробовать этюд')+'</span><div>'+
        starter('wings',L('Wings','Крылья'))+starter('tide',L('Tide','Прилив'))+starter('lace',L('Lace','Кружево'))+
      '</div></div></div></div>'+
    '<div class="ipad-footer"><span id="ipad-info" aria-live="polite"></span><span class="spacer"></span>'+
      '<button data-go="close" type="button" class="soft">'+tr('cancel')+'</button>'+
      button('apply',target?tr('ok'):L('Add layer','Добавить слой'),'','primary')+'</div>',true,()=>{
      if(!applied&&scene===owner)rememberPad();
      stopped=true;stripFit.disconnect();cancelAnimationFrame(raf);document.removeEventListener('keydown',shortcuts,true);
      if(view){
        const gl=view.backend.gl;
        view.dispose();gl?.getExtension('WEBGL_lose_context')?.loseContext();
      }
    });
  dialog.classList.add('ipad-dialog');
  const get=id=>el('ipad-'+id),value=id=>+get(id).value;
  if(el('ink-reopen')){
    el('ink-reopen').remove();
    el('status').classList.remove('visible');
  }
  const pending=!resume&&inkDraft();
  if(pending&&(!target||target===pending.target)){
    dialog.querySelector('.heading button').insertAdjacentHTML('beforebegin',button('restore',inkRestoreLabel(),'reset'));
    const b=get('restore');
    b.title+=' · '+(pending.target?.name||L('New layer','Новый слой'));
    b.onclick=()=>{if(!gesture&&!past.length&&!future.length)resumeInk();};
  }
  const draw=get('draw'),strip=get('strip'),mode=get('mode');
  const stripFit=new ResizeObserver(()=>{if(!stopped)reveal(shown());});
  stripFit.observe(strip);
  const papers=()=>cels[index].strokes;
  const weight=c=>c.strokes.reduce((n,a)=>n+a.length/3,0);
  const total=()=>cels.reduce((n,c)=>n+weight(c),0);
  const complete=()=>cels.every(c=>c.strokes.length);
  const colours=$all('[data-ipad-colour]',dialog);
  const initialPose=L('Draw a line or pick a study','Нарисуй линию или выбери этюд');
  const offset=target?.start||0;
  const seconds=Math.max(1e-8,(target?.end||scene.duration)-offset);
  // Local time is retained when travelling from preview to the drawing table.
  let position=clamp((previewTime()-offset)/seconds,0,1);
  const beforePad=snapshotPad();
  const sceneTime=u=>offset+Math.min(seconds-1e-9,seconds*u);
  const info=(text,error=false)=>{
    get('info').textContent=text;
    get('info').classList.toggle('bad',error);
  };
  let ghost=true;
  function settings(){
    const timing=mode.value==='fit'?fitInkKeys(target,cels.length):
      inkTiming(mode.value,target,scene.duration,cels.length,value('loops'),index);
    return {shape:'sketch',cels,color:get('color').value,match_strokes:get('match').checked,
      nib:value('nib'),pointed:value('pointed'),...timing};
  }
  function swatch(){
    const color=get('color').value;
    const c=parseInt(color.slice(1),16);
    const dark=(.2126*(c>>16)+.7152*((c>>8)&255)+.0722*(c&255))<93;
    return dark?'#f1ede5':'#101218';
  }
  function summary(){
    const n=papers().length;
    info(L('Drawing ','Рисунок ')+(index+1)+' / '+cels.length+' · '+L('Strokes ','Штрихов ')+n);
  }
  function miniature(canvas,cel,colour){
    const c=canvas.getContext('2d'),side=canvas.width;
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,side,side);
    c.setTransform(side*.43,0,0,side*.43,side*.5,side*.5);
    c.lineCap=c.lineJoin='round';
    c.lineWidth=colour?Math.max(.026,Math.min(.2,value('nib'))):.044;
    c.strokeStyle=c.fillStyle=colour||'#dbd6d1';
    for(const a of cel.strokes){
      c.beginPath();
      if(a.length===3){
        c.arc(a[0],a[1],c.lineWidth/2,0,Math.PI*2);c.fill();
      }else{
        c.moveTo(a[0],a[1]);for(let i=3;i<a.length;i+=3)c.lineTo(a[i],a[i+1]);
        c.stroke();
      }
    }
  }
  function thumbs(){
    const scroll=strip.scrollLeft;
    strip.innerHTML=cels.map((_,i)=>'<button type="button" class="ipad-cel" data-cel="'+i+'" aria-pressed="'+(i===index)+
      '" aria-label="'+esc(tr('pose'))+' '+(i+1)+'"><canvas width="112" height="112"></canvas><span>'+(i+1)+'</span></button>').join('');
    for(const b of strip.children)miniature(b.firstElementChild,cels[+b.dataset.cel],get('color').value);
    strip.scrollLeft=scroll;
    reveal(shown());
  }
  function reveal(i){
    const button=strip.children[i];
    if(!button||strip.scrollWidth<=strip.clientWidth)return;
    const q=button.getBoundingClientRect(),r=strip.getBoundingClientRect();
    if(q.right>r.right)strip.scrollLeft+=q.right-r.right;
    if(q.left<r.left)strip.scrollLeft-=r.left-q.left;
  }
  function labels(){
    const single=cels.length===1;
    const many=['swing','cycle','hold'].includes(mode.value);
    const dark=swatch()==='#101218';
    get('row-radius').hidden=action!=='pull';
    get('row-smooth').hidden=action!=='pen';
    get('loops').max=mode.value==='swing'?16:maxLoops(cels.length);
    get('row-loops').hidden=!many||+get('loops').max===1;
    for(const name of ['nib','pointed','radius','smooth','loops']){
      progress(get(name),value(name));
      get('val-'+name).textContent=name==='loops'?value(name):
        name==='nib'||name==='radius'?String(value(name)).replace('.',lang==='ru'?',':'.'):Math.round(100*value(name))+'%';
    }
    get('match').closest('label').hidden=single;
    strip.style.setProperty('--ip-paper',swatch());
    get('prompt').classList.toggle('light-paper',!dark);
    const canMid=!single&&complete();
    get('add').disabled=!complete()||cels.length>=32||total()>=32768;
    get('copy').disabled=get('add').disabled||total()+weight(cels[index])>32768;
    get('mid').disabled=!canMid||get('add').disabled;
    get('delete').disabled=single;
    get('clear').disabled=!papers().length;
    get('apply').disabled=get('play').disabled=get('seek').disabled=!complete();
    for(const k of ['swing','cycle','hold'])mode.querySelector('[value="'+k+'"]').disabled=single;
    for(const k of ['fixed','write'])mode.querySelector('[value="'+k+'"]').disabled=!single;
    if(target)mode.querySelector('[value="fit"]').disabled=!canFit();
    get('undo').disabled=!past.length;
    get('redo').disabled=!future.length;
    for(const name of ['pen','pull','erase','ghost']){
      const on=name==='ghost'?ghost:name===action;
      get(name).classList.toggle('on',on);get(name).setAttribute('aria-pressed',String(on));
    }
    get('hint').textContent=mode.value==='keep'&&cels.length!==old?.length?
      L('Original keys may skip new drawings. Pick a motion to include all poses.','Старые ключи могут пропустить новые рисунки. Выбери стиль, чтобы включить все позы.'):
      mode.value==='fit'?L('Retimes drawing numbers, leaving the timing and easing of your keys intact.',
        'Новые номера рисунков подстроятся под время и плавность твоих ключей.'):
      action==='pull'?
      L('Drag near a line. Shift moves the whole drawing.','Тяни рядом с линией. С Shift движется весь рисунок.'):
      action==='erase'?L('Touch a line to remove that stroke.','Коснись линии, чтобы стереть штрих.'):
      single?L('Duplicate the drawing, then pull a line to make another pose.','Сделай дубль и потяни за линию, чтобы задать вторую позу.'):
      mode.value==='keep'?L('Keeps your animation keys. Other modes replace drawing and growth keys.','Твои ключи сохранятся. Другой режим заменит ключи рисунка и роста.'):
      L('Blue shows the previous pose, red the next. Turn off Onion skin to hide both.','Голубым показан предыдущий рисунок, красным следующий. Скрой их кнопкой «Калька».');
    get('return').hidden=!preview;
    if(hasBackdrop){
      get('reference').classList.toggle('on',reference);
      get('reference').setAttribute('aria-pressed',String(reference));
      get('plate').hidden=!reference;
      get('full')?.closest('label').toggleAttribute('hidden',!reference&&!get('full').checked);
    }
    draw.parentNode.style.background=swatch();
    strip.classList.toggle('playing',!!preview);
    if(!preview)for(const b of strip.children)b.classList.remove('here');
    get('prompt').textContent=cels.length>1?L('Draw the next pose','Нарисуй следующую позу'):initialPose;
    get('prompt').hidden=!!papers().length||!!preview;
    get('play').innerHTML=icon(preview?.run?'pause':'play',16,true);
    const playTitle=tr(preview?.run?'pause':'play');
    get('play').title=playTitle;
    get('play').setAttribute('aria-label',playTitle);
  }
  const span=.94;
  const paperSize=()=>get('full')?.checked?Math.max(scene.width,scene.height):.82*Math.min(scene.width,scene.height);
  let nextCapture=0,plateTime=-1;
  const snap=document.createElement('canvas');
  function capturePaper(t){
    // Freeze a clean stage, excluding the current drawing. The original
    // renderer and visibility are restored before the event returns.
    const plate=get('plate'),side=plate.width;
    const m=engine.motion,only=m.only;
    const size=paperSize();
    const matrix=target?m.sample(target.id,t,false)?.instances.slice(0,12):
      [size,0,0,0, 0,size,0,0, 0,0,size,0];
    const missing=L('Choose a frame where the drawing is visible.','Выбери кадр, где виден рисунок.');
    if(matrix?.length!==12)throw new Error(missing);
    const scale=Math.min(1,1920/Math.max(canvas.width,canvas.height));
    const w=Math.max(1,Math.round(canvas.width*scale)),h=Math.max(1,Math.round(canvas.height*scale));
    if(snap.width!==w)snap.width=w;
    if(snap.height!==h)snap.height=h;
    const ctx=snap.getContext('2d',{willReadFrequently:true});
    try{
      m.only=new Set(scene.layers.filter(l=>l!==target&&(!only||only.has(l.id))).map(l=>l.id));
      previewFrame(t);
      ctx.drawImage(canvas,0,0,w,h);
    }finally{
      m.only=only;
      previewFrame(previewTime());
    }
    const source=ctx.getImageData(0,0,w,h).data;
    const vm=view.motion,before=source.length,after=side*side*4;
    T.work(vm,48+before+after,(ptr,buf)=>{
      const pixel=ptr+48;
      new Float32Array(buf,ptr,12).set(matrix);
      new Uint8Array(buf,pixel,before).set(source);
      const n=vm.e.tm_pen_reference(pixel,before,w,h,scene.width,scene.height,
        +(scene.projection==='ortho'),ptr,12,side,span,pixel+before,after);
      if(!n)throw new Error(missing);
      const bytes=new Uint8ClampedArray(vm.e.memory.buffer,pixel+before,after);
      plate.getContext('2d').putImageData(new ImageData(bytes,side,side),0,0);
    });
    plateTime=t;
  }
  function followPaper(t){
    if(!reference||plateTime===t||gesture)return;
    const now=performance.now();
    // Bound the cost of a readback while playing. Always use the exact
    // scene time on pause, on a seek or when going back to the brush.
    if(preview?.run&&now<nextCapture)return;
    try{
      capturePaper(t);
      nextCapture=now+Math.max(1000/18,4*(performance.now()-now));
    }catch(err){
      const plate=get('plate');
      plate.getContext('2d').clearRect(0,0,plate.width,plate.height);
      plateTime=t;
      nextCapture=now+100;
      if(!preview?.run)info(err.message,true);
    }
  }
  function togglePaper(on){
    if(gesture)return;
    try{
      if(on)capturePaper(sceneTime(preview?.u??position));
      reference=on;
      labels();summary();dirty=true;request();
    }catch(err){
      reference=false;
      labels();info(err.message,true);dirty=true;request();
    }
  }
  if(hasBackdrop)get('reference').onclick=()=>togglePaper(!reference);
  if(get('full'))get('full').onchange=()=>togglePaper(true);
  function compile(){
    const layers=[];
    const setup=settings(),colour=setup.color;
    const base={shape:'sketch',size:960*span,nib:setup.nib,pointed:setup.pointed};
    if(preview){
      const live=mode.value==='keep'||mode.value==='fit'?{
        pose:target.pose,hold_cels:target.hold_cels,loop_cels:target.loop_cels,
        phase:target.phase,amount:target.amount,speed:target.speed,
        motion:target.motion==='drawOn'?'drawOn':'still',growth:target.growth,
        keys:target.keys.filter(k=>['pose','growth','nib','pointed','speed','amount','phase'].includes(k.field))
      }:{};
      const layer={...base,...live,...setup,id:'ink',start:target?.start||0,end:target?.end||0};
      if(layer.keys)layer.keys=layer.keys.filter(k=>['pose','growth','nib','pointed','speed','amount','phase'].includes(k.field));
      layers.push(layer);
    }else{
      const paper=(i,color,opacity)=>{
        if(cels[i]?.strokes.length)layers.push({...base,id:'pose'+i,cels:[cels[i]],color,opacity});
      };
      if(ghost){
        paper(index-1,'#55bcff',.46);paper(index+1,'#ff6168',.42);
      }
      paper(index,colour,1);
    }
    const sceneForPaper=T.project({width:960,height:960,duration:scene.duration,projection:'ortho',transparent:reference,background:swatch(),layers});
    view.motion.set(sceneForPaper);
    dirty=false;
  }
  function request(){
    if(!raf&&!stopped)raf=requestAnimationFrame(paint);
  }
  function paint(now){
    raf=0;
    if(stopped||!view)return;
    try{
      if(dirty)compile();
      if(preview?.run){
        preview.u=((now-preview.origin)*.001/seconds+preview.start)%1;
        if(preview.u<0)preview.u=0;
      }
      const u=preview?.u??position;
      get('seek').value=u;progress(get('seek'),u);
      get('time').textContent=(seconds*u).toFixed(2)+(lang==='ru'?' с':' s');
      const t=preview?sceneTime(u):0;
      view.render(Math.max(0,t),{aa:true});
      if(preview){
        const l=view.scene.layers[0],p=view.motion.at('ink',t,true)?.[P.pose]??l.pose;
        const i=Math.max(0,(l.hold_cels?Math.floor(p+.000004):Math.round(p))-1);
        const here=l.loop_cels?i%cels.length:Math.min(cels.length-1,i);
        preview.here=here;preview.position=p;preview.loop=l.loop_cels;preview.held=l.hold_cels;
        if(preview.marked!==here||!strip.children[here]?.classList.contains('here')){
          preview.marked=here;
          reveal(here);
          for(let j=0;j<strip.children.length;j++){
            strip.children[j].classList.toggle('here',j===here);
            strip.children[j].setAttribute('aria-pressed',String(j===here));
          }
          get('info').textContent=L('Preview','Просмотр')+' · '+tr('pose')+' '+(here+1)+' / '+cels.length;
        }
      }
      followPaper(sceneTime(u));
      if(preview?.run)request();
    }catch(err){
      info(err.message,true);preview=null;
      get('apply').disabled=true;
    }
  }
  function refreshBook(){
    dirty=true;preview=null;
    labels();thumbs();summary();request();
  }
  function play(run,u=preview?.u??position){
    if(gesture||!complete())return;
    if(!preview)dirty=true;
    preview={...preview,run,start:u,u,origin:performance.now()};
    labels();request();
    get('touch').hidden=true;
  }
  function snapshotPad(){
    return {cels:cels.slice(),index,position:preview?.u??position,mode:mode.value,action,colour:get('color').value,match:get('match').checked,
      nib:value('nib'),pointed:value('pointed'),loops:value('loops')};
  }
  function rememberPad(){
    // Keep unsaved poses, including a blank sheet after a finished one,
    // and both undo stacks. The stroke arrays are immutable snapshots.
    const pad=snapshotPad();
    pad.index=shown();
    if(!resume&&!past.length&&!future.length&&
       ['mode','nib','pointed','colour','match'].every(k=>pad[k]===beforePad[k]))return;
    const mark=pad.cels[pad.index].strokes.length?pad.cels[pad.index]:
      pad.cels.find(c=>c.strokes.length)||[...past,...future].reverse().map(s=>s.cels[s.index]).find(c=>c.strokes.length);
    if(!mark&&!target)return;
    inkDrafts.set(owner,{target,source:old,origin,pad,past,future,ghost,reference,
      full:get('full')?.checked,smooth:value('smooth'),radius:value('radius')});
    status('',6500);
    const box=el('status');
    box.innerHTML='<button type="button" id="ink-reopen"><canvas aria-hidden="true" width="72" height="72"></canvas>'+
      icon('reset',16)+esc(inkRestoreLabel())+'</button>';
    const thumb=box.querySelector('canvas');
    thumb.style.background=swatch();
    if(mark)miniature(thumb,mark,pad.colour);
    el('ink-reopen').onclick=resumeInk;
  }
  function recoverPad(d){
    past.push(...d.past);future.push(...d.future);
    ghost=d.ghost;
    get('smooth').value=d.smooth;
    get('radius').value=toolRadius=d.radius;
    if(get('full'))get('full').checked=d.full;
    applySnapshot(d.pad);
    if(d.reference&&hasBackdrop)togglePaper(true);
    get(action).focus({preventScroll:true});
  }
  function applySnapshot(s){
    cels=s.cels.slice();index=s.index;position=s.position;mode.value=s.mode;action=s.action;
    get('color').value=s.colour;get('match').checked=s.match;
    get('nib').value=s.nib;get('pointed').value=s.pointed;
    get('loops').max=16;get('loops').value=s.loops;
    refreshBook();
  }
  function save(before=snapshotPad()){
    get('restore')?.remove();
    past.push(before);
    if(past.length>64)past.shift();
    future.length=0;
  }
  function back(undo=true){
    if(gesture)return;
    const source=undo?past:future;
    if(!source.length)return;
    (undo?future:past).push(snapshotPad());
    applySnapshot(source.pop());
  }
  // Prefer the closest visit when a drawing repeats. A hand-timed track
  // with no exact key for this pose keeps the last explicit scrub point.
  function visit(i){
    const u=preview?.u??position;
    const n=cels.length;
    if(n===1)return u;
    const a=mode.value==='keep'?original:{mode:mode.value,loops:value('loops')};
    let best=u,d=Infinity;
    const consider=t=>{
      if(t>=0&&t<1&&Math.abs(t-u)<d){best=t;d=Math.abs(t-u);}
    };
    if(a?.mode==='swing'&&a.loops){
      const f=Math.acos(1-2*i/(n-1))/(2*Math.PI);
      for(let j=0;j<a.loops;j++){
        consider((j+f)/a.loops);consider((j+1-f)/a.loops);
      }
    }else if(a?.mode==='cycle'||a?.mode==='hold'){
      for(let j=0;j<a.loops;j++)consider((j+i/n)/a.loops);
    }else if(mode.value==='keep'||mode.value==='fit'){
      const src=mode.value==='keep'?target:fitInkKeys(target,n);
      for(const k of src.keys){
        if(k.field==='pose'&&(target.loop_cels?(k.value-1)%n:k.value-1)===i)consider((k.time-offset)/seconds);
      }
    }
    return best;
  }
  function pickPose(i){
    if(gesture||!cels[i])return;
    if(preview||index!==i){
      position=preview&&shown()===i?preview.u:visit(i);
      index=i;refreshBook();
    }
  }
  function canFit(){
    if(!target||target.hold_cels||target.cels.length<2||target.bindings.some(b=>b.field==='pose'))return false;
    const adjusted=fitInkKeys(target,cels.length);
    return adjusted.pose<=33&&adjusted.keys.some(k=>k.field==='pose')&&
      adjusted.keys.every(k=>k.field!=='pose'||k.value<=33);
  }
  function countChanged(){
    const n=cels.length;
    if(n===1){
      if(mode.value!=='keep')mode.value='fixed';
      return;
    }
    if(['fixed','write'].includes(mode.value))mode.value='swing';
    if(mode.value==='keep'&&original){
      mode.value=original.mode;
      if(original.loops)get('loops').value=original.loops;
    }else if(mode.value==='keep'&&canFit())mode.value='fit';
    else if(mode.value==='fit'&&!canFit())mode.value='keep';
  }
  const shown=()=>preview?.here??index;
  function insert(cel,pull=false,after=shown()){
    if(gesture||cels.length>=32||!complete())return;
    if(total()+weight(cel)>32768){
      info(L('Too many points. Use a second layer.','Слишком много точек. Добавь второй слой.'),true);return;
    }
    save();
    index=after+1;
    cels.splice(index,0,cel);
    action=pull?'pull':'pen';
    countChanged();
    position=visit(index);
    refreshBook();
  }
  function middle(){
    if(get('mid').disabled||gesture)return;
    try{
      // A new pose is selected after drawing. At the end of an open strip
      // insert before it, so the first pair can be blended immediately.
      const close=['cycle','hold'].includes(mode.value)||['keep','fit'].includes(mode.value)&&target?.loop_cels;
      const p=preview?.position??1;
      const f=p-Math.floor(p);
      const near=shown();
      const exact=preview&&!preview.held&&f>.00001&&f<.99999&&(close||p<cels.length);
      const left=exact?(Math.floor(p)-1)%cels.length:near===cels.length-1&&!close?near-1:near;
      const cel=T.tween(view.motion,cels[left],cels[(left+1)%cels.length],exact?f:.5,{match:get('match').checked});
      insert({strokes:cel.strokes.map(a=>a.map(x=>+x.toFixed(6)))},true,left);
    }catch(err){info(err.message,true);}
  }
  function strokeInfo(){
    const n=papers().length;
    if(n>=128)return L('128 strokes. Add another drawing.','Уже 128 штрихов. Добавь рисунок.');
    return L('Drawing is full. Add another drawing or layer.','Лист заполнен. Добавь рисунок или слой.');
  }
  function coordinate(e,r){
    return [clamp(((e.clientX-r.left)/r.width*2-1)/span,-1,1),
            clamp(((e.clientY-r.top)/r.height*2-1)/span,-1,1)];
  }
  function touch(e){
    const brush=get('touch');
    const r=draw.getBoundingClientRect();
    const [x,y]=coordinate(e,r);
    const scale=r.width*span*.5;
    brush.hidden=!!preview||e.pointerType==='touch'||action==='pen';
    if(brush.hidden)return;
    const d=(action==='pull'?toolRadius:Math.max(.05,value('nib')*.55))*scale*2;
    brush.style.cssText='width:'+d+'px;height:'+d+'px;left:'+(50+x*span*50)+'%;top:'+(50+y*span*50)+'%';
  }
  function modify(e){
    const g=gesture;
    if(!g||e.pointerId!==g.id)return;
    const [x,y]=coordinate(e,g.bounds);
    const dx=x-g.x,dy=y-g.y;
    if(g.kind==='pen'){
      const seq=e.getCoalescedEvents?.()||[];
      for(const q of seq.length?seq:[e]){
        const a=g.raw,i=a.length;
        const [u,v]=coordinate(q,g.bounds);
        const pressure=q.pointerType==='pen'?clamp(q.pressure||a[i-1]||.6,.02,1):1;
        if(i>0&&Math.hypot(u-a[i-3],v-a[i-2])<.0026){
          a[i-1]=Math.max(pressure,a[i-1]);continue;
        }
        if(i>=g.limit*3){
          a[i-3]=u;a[i-2]=v;a[i-1]=pressure;g.full=true;
        }else a.push(u,v,pressure);
      }
      const a=T.fitStroke(view.motion,g.raw,{limit:g.limit,smooth:value('smooth'),step:.029,
        snap:clamp(12/g.bounds.width,.008,.047)});
      cels[index]={strokes:g.lines.concat([a])};
    }else if(g.kind==='erase'){
      const j=T.nearestStroke(view.motion,papers(),x,y,Math.max(.05,value('nib')*.55));
      if(j<0)return;
      cels[index]={strokes:papers().filter((_,i)=>i!==j)};
    }else if(g.kind==='pull'){
      if(!dx&&!dy){cels[index]=g.before.cels[index];}
      else{
        const strokes=e.shiftKey?g.lines.map(a=>a.map((v,i)=>i%3===2?v:+clamp(v+(i%3?dy:dx),-1,1).toFixed(6))):
          T.pullStrokes(view.motion,g.lines,g.x,g.y,dx,dy,toolRadius);
        cels[index]={strokes};
      }
    }
    get('prompt').hidden=true;
    dirty=true;request();
  }
  function release(e,cancel=false){
    const g=gesture;
    if(!g||e&&e.pointerId!==g.id)return;
    if(!cancel&&e?.type==='pointerup'&&g.kind!=='erase')modify(e);
    gesture=null;
    if(draw.hasPointerCapture(g.id))draw.releasePointerCapture(g.id);
    if(cancel){applySnapshot(g.before);return;}
    if(JSON.stringify(g.lines)!==JSON.stringify(papers()))save(g.before);
    refreshBook();
    if(g.full)info(strokeInfo(),true);
  }
  draw.onpointerdown=e=>{
    if(gesture||!e.isPrimary||(e.button!==0&&e.button!==5))return;
    e.preventDefault();
    if(preview)pickPose(shown());
    const kind=e.button===5?'erase':action;
    const limit=Math.min(4096-weight(cels[index]),32768-total());
    if(kind==='pen'&&(papers().length>=128||!limit)){info(strokeInfo(),true);return;}
    if(kind!=='pen'&&!papers().length)return;
    draw.setPointerCapture(e.pointerId);
    const bounds=draw.getBoundingClientRect();
    const [x,y]=coordinate(e,bounds);
    gesture={kind,x,y,id:e.pointerId,lines:papers(),bounds,before:snapshotPad(),raw:[],limit};
    modify(e);
  };
  draw.onpointermove=e=>{touch(e);modify(e);};
  draw.onpointerup=e=>release(e);
  draw.onlostpointercapture=draw.onpointercancel=e=>release(e,true);
  draw.onpointerleave=()=>{get('touch').hidden=true;};
  for(const name of ['pen','pull','erase','ghost'])get(name).onclick=()=>{
    if(gesture)return;
    position=preview?.u??position;
    index=shown();
    if(name==='ghost')ghost=!ghost;
    else action=name;
    get('touch').hidden=true;
    refreshBook();
  };
  get('add').onclick=()=>insert({strokes:[]});
  get('copy').onclick=()=>insert(cels[shown()],true);
  get('mid').onclick=middle;
  get('delete').onclick=()=>{
    if(gesture||cels.length<=1)return;
    save();index=shown();cels.splice(index,1);
    index=Math.min(index,cels.length-1);
    countChanged();position=visit(index);
    refreshBook();
  };
  get('clear').onclick=()=>{
    if(gesture||!papers().length)return;
    save();position=preview?.u??position;index=shown();cels[index]={strokes:[]};action='pen';refreshBook();
  };
  get('undo').onclick=()=>back();get('redo').onclick=()=>back(false);
  strip.onclick=e=>{
    const b=e.target.closest('button');
    if(b)pickPose(+b.dataset.cel);
  };
  get('return').onclick=()=>pickPose(shown());
  get('play').onclick=()=>play(!preview?.run);
  get('seek').oninput=()=>play(false,value('seek'));
  for(const name of ['smooth','radius','nib','pointed','color','match','loops','mode']){
    const a=get(name);
    let from=null;
    a.onfocus=a.onpointerdown=()=>{from=snapshotPad();};
    a.oninput=()=>{
      if(name==='radius')toolRadius=value('radius');
      dirty=true;
      labels();request();
      if(name==='color'||name==='nib')thumbs();
    };
    a.onchange=()=>{
      if(name!=='smooth'&&name!=='radius'&&from)save(from);
      from=snapshotPad();
      if(!preview&&!hiddenMotion&&complete()&&['mode','loops','match'].includes(name))play(true,0);
      labels();
    };
  }
  for(const button of colours)button.onclick=()=>{
    if(gesture)return;
    const c=button.dataset.ipadColour;
    if(get('color').value!==c)save();
    get('color').value=c;get('color').oninput();
  };
  for(const button of $all('[data-study]',dialog)){
    const kind=button.dataset.study;
    const poses=inkStudy(kind);
    miniature(button.firstElementChild,poses[0]);
    button.onclick=()=>{
      if(gesture)return;
      save();cels=poses.slice();index=0;action='pen';get('match').checked=false;
      get('nib').value=kind==='wings'?.036:kind==='lace'?.042:.032;
      get('pointed').value=kind==='wings'?.4:.85;
      mode.value=kind==='wings'?'swing':kind==='tide'?'cycle':'write';
      refreshBook();
      if(!hiddenMotion)play(true,0);
    };
  }
  function shortcuts(e){
    if(e.isComposing||e.altKey||!dialog.open)return;
    const mod=e.ctrlKey||e.metaKey,k=e.code;
    if(k==='Escape'&&(gesture||preview)){
      e.preventDefault();e.stopPropagation();
      if(gesture)release(null,true);
      else refreshBook();
      return;
    }
    if(mod&&(k==='KeyZ'||k==='KeyY')){
      e.preventDefault();back(k==='KeyZ'&&!e.shiftKey);return;
    }
    if(mod)return;
    const field=e.target.matches('input,select,textarea');
    if(k==='Space'&&(!field||e.target.matches('input[type=range]'))){
      e.preventDefault();
      if(!e.repeat)play(!preview?.run);
      return;
    }
    if(field)return;
    if(k==='ArrowLeft'||k==='ArrowRight'){
      e.preventDefault();pickPose(shown()+(k==='ArrowLeft'?-1:1));
    }
  }
  get('apply').onclick=()=>{
    if(busy||gesture||!complete())return;
    try{
      if(owner!==scene||!inkCompatible(target,old,origin)){
        throw new Error(L('The original scene has changed.','Исходная сцена изменилась.'));
      }
      const data=settings();
      const config=target?T.layer({...target,...data}):T.layer({...data,
        name:L('Ink drawing','Рисунок от руки'),size:paperSize(),
        screen:!!engine.motion.cameras.length});
      if(!target&&scene.layers.length>=1024)throw new Error(L('Layer limit reached','Все 1024 слоя заняты'));
      const run=preview?.run??(target?wasPlaying:mode.value!=='fixed');
      applied=true;
      if(inkDrafts.get(scene)?.target===target)inkDrafts.delete(scene);
      dismiss(false);
      edit(()=>{
        if(target){
          Object.assign(target,config);
          if(sel!==target.id){sel=target.id;clearKey();}
        }else addLayer(config);
        if(mode.value!=='keep'){
          clearKey();frame=frameFor(config.start);
        }
        expanded.add('inkTitle');
      });
      changeMode('select');
      if(!hiddenMotion&&run)start();
    }catch(err){info(err.message,true);}
  };
  document.addEventListener('keydown',shortcuts,true);
  try{
    view=new T.Engine(draw,{layers:[]},{software:engine.kind==='software',preserve:true});
    if(view.kind==='software')view.resize(620,620);
    get('touch').hidden=true;
    if(resume)recoverPad(resume);else refreshBook();
  }catch(err){info(err.message,true);}
}
