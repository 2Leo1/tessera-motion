let modalCancel=null;
function closePop() {
  pop.hidden=true;
  menuTarget=null;
}
function popup(target,list) {
  if(target===menuTarget && !pop.hidden){closePop();return;}
  closePop();
  menuTarget=target;
  const r=target.getBoundingClientRect();
  pop.innerHTML=list.filter(Boolean).map(it=>{
    if (it==='-') return '<hr>';
    const [id,symbol,text = tr(id),disabled=false] = it;
    return '<button data-go="'+esc(id)+'" '+(disabled?'disabled':'')+'>'+icon(symbol,16)+esc(text)+
      (keys[id]?'<span class="hint">'+keys[id]+'</span>':'')+'</button>';
  }).join('');
  pop.hidden=false;
  pop.style.top=clamp(r.bottom+5,8,Math.max(8,innerHeight-pop.offsetHeight-8))+'px';
  pop.style.left=clamp(r.left,8,Math.max(8,innerWidth-pop.offsetWidth-8))+'px';
  pop.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
function modal(title,content,wide=false,exit=null) {
  closePop();
  if (!dialog.open) { wasPlaying=playing; pause(); }
  else if (dialogExit) dialogExit();
  modalCancel=null;
  dialogExit=exit;
  dialog.className=wide?'wide':'';
  dialog.innerHTML='<div class="row heading"><h2 id="modal-title">'+esc(title)+'</h2>'+btn('close','close')+'</div>'+content;
  dialog.setAttribute('aria-labelledby','modal-title');
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
function dismiss(resume=true) {
  if (!dialog.open) return;
  if (modalCancel) {modalCancel();return;}
  if (dialogExit) dialogExit();
  dialogExit=null;
  dialog.close();
  if (wasPlaying && resume && !playing)start();
  wasPlaying=false;
}
const formRow=(title,body)=>'<label class="formRow"><span>'+esc(title)+'</span>'+body+'</label>';
function numField(name,value,min,max,step='any') {
  return '<input type="number" required id="'+name+'" value="'+value+'" min="'+min+'" max="'+max+'" step="'+step+'">';
}
function stringField(name,value,lim=512) {
  return '<input type="text" required id="'+name+'" maxlength="'+lim+'" value="'+esc(value)+'">';
}
function checkField(id,text,on=false) {
  return '<label class="check"><input type="checkbox" id="'+id+'" '+(on?'checked':'')+'>'+esc(text)+'</label>';
}
function form(title,content,onSubmit,{ok=tr('ok'),extras='',wide=false}={}) {
  modal(title,'<form id="form" class="stack">'+content+'<div class="actions">'+extras+
    '<span class="spacer"></span><button type="button" class="soft" data-go="close">'+tr('cancel')+'</button>'+
    '<button type="submit" class="primary">'+esc(ok)+'</button></div></form>',wide);
  el('form').onsubmit=async e=>{
    e.preventDefault();
    try { if (await onSubmit()!==false) dismiss(); }
    catch(err){report(err);}
  };
}
function projectSettings() {
  const size=scene.width+' × '+scene.height;
  const choices=['1920 × 1080','1080 × 1920','1080 × 1080','1280 × 720','3840 × 2160','2560 × 1440','640 × 360'];
  const s=formRow(tr('canvasSize'),dropdown('id="size-preset"',option('',L('Custom','Вручную'),!choices.includes(size))+
      choices.map(v=>option(v,v,v===size)).join(''),tr('canvasSize')))+
    formRow(tr('width'),numField('w',scene.width,16,8192,1))+
    formRow(tr('height'),numField('h',scene.height,16,8192,1))+
    formRow(tr('duration'),numField('len',scene.duration,.01,3600))+
    formRow(tr('fps'),numField('fps-value',scene.fps,1,240,1))+
    formRow(tr('bpm'),numField('bpm',scene.bpm,0,999))+
    formRow(tr('projection'),dropdown('id="projection"',
      option('perspective',L('Perspective','Перспектива'),scene.projection==='perspective')+
      option('ortho',L('Orthographic','Ортогональная'),scene.projection==='ortho'),tr('projection')))+
    formRow(tr('backdrop'),'<input type="color" id="bg" value="'+scene.background+'">')+
    checkField('alpha',L('Transparent canvas','Прозрачный холст'),scene.transparent)+
    checkField('rescale',L('Fit content when resizing','Масштабировать слои при смене размера'),true)+
    checkField('retime',L('Stretch keys and clips to fit duration','Растянуть ключи и слои на всю длину'),false);
  form(tr('settings'),formRow(tr('title'),stringField('project-title',scene.name))+s,()=>{
    const width=+el('w').value,height=+el('h').value,duration=+el('len').value;
    if(width*height>33554432) throw new Error(L('Use 32 megapixels or fewer','Максимум 32 мегапикселя'));
    // Letterboxed margins are not new content. Fit from the aspect ratio
    // of the original design even after a save, reopen or third resize.
    const changedSize=width!==scene.width||height!==scene.height;
    const fit=el('rescale').checked;
    const aspect=scene.fit_aspect||scene.width/scene.height;
    const ref=(w,h)=>Math.min(w,h*aspect);
    const scale=fit&&changedSize ? ref(width,height)/ref(scene.width,scene.height):1;
    const fit_aspect=!changedSize?scene.fit_aspect:fit&&aspect!==width/height?aspect:0;
    const time=el('retime').checked?duration/scene.duration:1;
    const old=seconds();
    edit(()=>{
      for(const l of scene.layers) {
        const spatial=['x','y','z','size','radius','stroke','reach','contact_radius','trace_lift','focus_x','focus_y'];
        if(scale!==1) {
          for(const k of spatial)l[k]=T.adjust(k,l[k]*scale);
          for(const key of l.keys)if(spatial.includes(key.field))key.value=T.adjust(key.field,key.value*scale);
          for(const b of l.bindings)if(spatial.includes(b.field))b.amount=clamp(b.amount*scale,-1e6,1e6);
        }
        if(time!==1) {
          l.start*=time;
          l.end*=time;
          const timed=['trace_start','trace_span','trace_length'];
          if(l.trace.length)for(const k of timed)l[k]=T.adjust(k,l[k]*time);
          for(const k of l.keys){
            k.time*=time;
            if(timed.includes(k.field))k.value=T.adjust(k.field,k.value*time);
          }
          for(const b of l.bindings)if(timed.includes(b.field))b.amount=clamp(b.amount*time,-1e6,1e6);
        }
      }
      if(time!==1&&scene.performance.length){
        const next=scene.performance.map((v,i)=>i%4?v:v*time);
        for(let i=0;i<next.length;i+=4) if(next[i]>1e9 || (i&&next[i]<=next[i-4]))
          throw new RangeError(L('This gesture cannot be stretched that far','Невозможно растянуть жест на такое время'));
        scene.performance=next;
      }
      Object.assign(scene,{name:el('project-title').value.trim()||'Untitled',width,height,fit_aspect,duration,
        fps:+el('fps-value').value,bpm:+el('bpm').value,background:el('bg').value,
        transparent:el('alpha').checked,projection:el('projection').value});
      frame=frameFor(old*time);
      zoom=1;panX=panY=0;
    });
  });
  el('size-preset').onchange=e=>{
    if(!e.target.value)return;
    const [w,h]=e.target.value.split(' × ');
    el('w').value=w;
    el('h').value=h;
  };
  for (const id of ['w','h']) el(id).oninput=()=>{el('size-preset').value='';};
}
function rename() {
  const l=selected();if(!l||l.locked)return;
  form(tr('rename'),stringField('entry',l.name),()=>edit(()=>{l.name=el('entry').value.trim()||'Layer';}));
  el('entry').select();
}
function goToFrame() {
  form(tr('time'),formRow(tr('frame'),numField('entry',frame,0,frames()-1,1))+
    '<p class="muted" id="jump-read"></p>',()=>{wasPlaying=false;jump(+el('entry').value);});
  const update=()=>{el('jump-read').textContent=timeAtFrame(+el('entry').value);};
  el('entry').oninput=update;update();el('entry').select();
}
function editKey(key) {
  const l=selected();
  if(!l||l.locked)return;
  selectedKey=key;
  const group=l.keys.filter(k=>k.time===key.time);
  let current=group.indexOf(key);
  const drafts=group.map(k=>({...k}));
  function storeKey() {
    const k=drafts[current],v=el('key-number'),t=el('key-time');
    if(!v.reportValidity()||!t.reportValidity())return false;
    k.value=T.adjust(k.field,+v.value);k.time=+t.value;k.ease=el('key-ease').value;
    for(const name of names) {
      const field=el('curve-'+name);
      if(k.ease==='bezier'){
        if(!field.reportValidity())return false;
        k[name]=+field.value;
      } else delete k[name];
    }
    return true;
  }
  function applyKeys(drop=false){
    // Changing the active property saves it into drafts. Removing a sibling
    // must apply those changes in the very same undo transaction.
    if(!drop&&!storeKey())return false;
    const skip=drop?current:-1;
    const target=drop?drafts.findIndex((_,i)=>i!==current):current;
    for(let i=0;i<drafts.length;i++){
      if(i===skip)continue;
      const d=drafts[i];
      if(d.time!==group[i].time && l.keys.some(other=>other!==group[i] && other!==group[skip] &&
          other.field===d.field && Math.abs(other.time-d.time)<1e-8))
        throw new Error(tr(d.field)+' · '+L('There is already a key at that time.','В этой точке уже есть ключ.'));
    }
    edit(()=>{
      for(let i=0;i<drafts.length;i++)if(i!==skip){
        for(const name of names)delete group[i][name];
        Object.assign(group[i],drafts[i]);
      }
      if(drop)removeKey(l,group[current]);
      l.keys.sort((a,b)=>a.time-b.time);
      selectedKey=group[target]||null;
      if(selectedKey)frame=frameFor(selectedKey.time);
    });
    return true;
  }
  form(tr('keyEdit'),
    formRow(tr('field'),dropdown('id="key-prop"',group.map((k,i)=>option(i,tr(k.field),k===key)).join(''),tr('field')))+
    '<canvas id="key-plot" width="640" height="308"></canvas>'+
    '<div class="points" id="curve-handles" hidden>'+['x1','y1','x2','y2'].map((k,i)=>'<label>'+k.toUpperCase()+
      numField('curve-'+k,key[k]??[.25,.1,.25,1][i],i%2?-4:0,i%2?4:1)+'</label>').join('')+'</div>'+
    formRow(tr('keyTime'),numField('key-time',key.time,0,Math.max(scene.duration,key.time)))+
    formRow(tr('keyValue'),numField('key-number',key.value,C.controls[key.field][1],C.controls[key.field][2]))+
    formRow(tr('ease'),dropdown('id="key-ease"',choices('eases',key.ease),tr('ease'))),()=>applyKeys(),{extras:'<button type="button" class="destructive" id="drop-key">'+tr('remove')+'</button>'});
  const names=['x1','y1','x2','y2'];
  let handle=-1;
  let lower=-.25,upper=1.25;
  const coordinates=()=>names.map(name=>+el('curve-'+name).value);
  const xx=x=>24+x*592, yy=y=>20+268*(upper-y)/(upper-lower);
  const plot=()=>{
    const cvs=el('key-plot'),ctx=cvs.getContext('2d'),id=C.eases.indexOf(el('key-ease').value);
    const custom=id===16;
    el('curve-handles').hidden=!custom;
    for(const input of $all('#curve-handles input'))input.disabled=!custom;
    const c=coordinates();
    if(handle<0) {
      lower=custom?Math.min(-.3,c[1]-.1,c[3]-.1):-.22;
      upper=custom?Math.max(1.3,c[1]+.1,c[3]+.1):1.24;
    }
    ctx.clearRect(0,0,cvs.width,cvs.height);
    ctx.strokeStyle='#4a4b53';ctx.lineWidth=1.5;
    ctx.beginPath();
    for(let i=0;i<5;i++){
      ctx.moveTo(xx(i/4),yy(0));ctx.lineTo(xx(i/4),yy(1));
      ctx.moveTo(xx(0),yy(i/4));ctx.lineTo(xx(1),yy(i/4));
    }
    ctx.stroke();
    ctx.strokeStyle='#ffb36b';ctx.lineWidth=4;
    ctx.beginPath();
    for(let i=0;i<=592;i++){
      const y=custom?engine.motion.e.tm_bezier(i/592,...c):engine.motion.e.tm_ease(id,i/592);
      ctx.lineTo(xx(i/592),yy(y));
    }
    ctx.stroke();
    cvs.classList.toggle('draggable',custom);
    if(!custom)return;
    for(let i=0;i<2;i++) {
      const px=xx(c[i*2]),py=yy(c[i*2+1]);
      ctx.beginPath();ctx.moveTo(xx(i),yy(i));ctx.lineTo(px,py);
      ctx.strokeStyle='#a5d9fa';ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle=handle===i?'#ffb36b':'#f8f6ef';ctx.beginPath();
      ctx.arc(px,py,10,0,Math.PI*2);ctx.fill();
    }
  };
  const drag=e=>{
    if(handle<0)return;
    const canvas=el('key-plot'),rect=canvas.getBoundingClientRect();
    const x=(640*(e.clientX-rect.left)/rect.width-24)/592;
    const y=upper-(308*(e.clientY-rect.top)/rect.height-20)*(upper-lower)/268;
    el('curve-x'+(handle+1)).value=clamp(x,0,1).toFixed(3);
    el('curve-y'+(handle+1)).value=clamp(y,-4,4).toFixed(3);
    plot();
  };
  const graph=el('key-plot');
  graph.onpointerdown=e=>{
    if(el('key-ease').value!=='bezier')return;
    const rect=graph.getBoundingClientRect(),c=coordinates();
    const distance=i=>Math.hypot((e.clientX-rect.left)*640/rect.width-xx(c[i*2]),(e.clientY-rect.top)*308/rect.height-yy(c[i*2+1]));
    handle=distance(0)<distance(1)?0:1;
    graph.setPointerCapture(e.pointerId);drag(e);
  };
  graph.onpointermove=drag;
  graph.onpointerup=graph.onpointercancel=()=>{handle=-1;plot();};
  for(const name of names)el('curve-'+name).oninput=plot;
  el('key-prop').onchange=()=>{
    if(!storeKey()) {el('key-prop').value=String(current);return;}
    current=+el('key-prop').value;
    const k=drafts[current],v=el('key-number');
    v.min=C.controls[k.field][1];v.max=C.controls[k.field][2];v.value=k.value;
    el('key-time').value=k.time;
    el('key-ease').value=k.ease;
    names.forEach((name,i)=>{el('curve-'+name).value=k[name]??[.25,.1,.25,1][i];});
    plot();
  };
  el('key-ease').onchange=plot;
  plot();
  el('drop-key').onclick=()=>{
    try{if(applyKeys(true))dismiss();}catch(err){report(err);}
  };
}
function bindSignal(index=-1,field='scale') {
  const l=selected();if(!l||l.locked)return;
  const b=l.bindings[index]||{field,source:'beat',amount:field==='scale'?.25:1,rate:1,phase:0};
  form(tr('bind'),
    formRow(tr('source'),dropdown('id="binding-source"',choices('signals',b.source),tr('source'),'wave'))+
    formRow(tr('field'),dropdown('id="binding-target"',T.numeric.map(k=>option(k,tr(k),b.field===k)).join(''),tr('field')))+
    formRow(tr('gain'),numField('gain',b.amount,-1e6,1e6))+
    formRow(tr('rate'),numField('rate',b.rate,-1e6,1e6))+
    formRow(tr('phase'),numField('phase',b.phase,-1e6,1e6))+
    '<p class="muted" id="s-tip"></p>',()=>{
      const link={field:el('binding-target').value,source:el('binding-source').value,amount:+el('gain').value,
        rate:+el('rate').value,phase:+el('phase').value};
      edit(()=>{ if(index<0)l.bindings.push(link);else l.bindings[index]=link;expanded.add('bindingTitle'); });
    },{extras:index>=0?'<button type="button" class="destructive" id="drop-link">'+tr('remove')+'</button>':''});
  const show=()=>{
    const source=el('binding-source').value, k=el('binding-target').value;
    const periodic=['sine','triangle','saw','square','noise'].includes(source);
    for(const id of ['rate','phase'])el(id).closest('label').hidden=!periodic;
    const manual=['pointerX','pointerY','press'].includes(source);
    const needsFile=['low','mid','high','level'].includes(source)&&!scene.analyzer.length;
    const tip=needsFile?L('Load audio from the waveform button to drive this signal.','Загрузи звук через кнопку с волной, чтобы оживить сигнал.'):
      manual?L('Move over the stage. Shift-drag to perform without moving a layer. HTML preserves live input.',
        'Двигай курсор по холсту. Удерживай Shift, чтобы не двигать слой. HTML сохранит интерактивность.'):
      L('The signal adds to the authored value. Negative amounts reverse the effect.',
        'Сигнал прибавляется к значению. Отрицательная сила меняет направление.');
    el('s-tip').textContent=tip;
    if(index<0)el('gain').value=({x:scene.width*.28,y:scene.height*.28,focus_x:scene.width/2,focus_y:scene.height/2,
      z:300,size:l.size*.6,radius:120,count:100,opacity:-.5,scale:.25,rx:35,ry:45,rz:30,hue:90,speed:1,amount:.5,glow:1,stroke:4})[k]??1;
  };
  el('binding-source').onchange=show;el('binding-target').onchange=show;show();
  if(index>=0)el('drop-link').onclick=()=>{edit(()=>{l.bindings.splice(index,1);});dismiss();};
}
function shaderEditor() {
  const l=selected();
  if(!l || l.locked || l.shape!=='shader')return;
  form(tr('editShader'),'<p class="muted">'+L('Use mainImage. Only run code you trust.','Функция mainImage. Запускай только код, которому доверяешь.')+'</p>'+
    '<textarea id="shader-source" aria-label="GLSL ES 3.00" spellcheck="false" maxlength="262144">'+esc(l.source||T.glsl[l.shader+'.toy']||'')+'</textarea>'+
    '<div class="shader-api">iTime · iProgress · iResolution · iMouse · iFrame · iAudio · iKnobs · iColor · iColor2 · iBeat · iCue · iViewport · iFrameRate · iChannel0 · iChannel1 · iChannelResolution</div>'+
    '<input type="file" id="shader-file" accept=".glsl,.frag,.toy,.txt" hidden>'+
    '<p class="error" id="compiler" role="alert"></p>',()=>{
      const src=el('shader-source').value;
      try {engine.useShader(src);}
      catch(e){el('compiler').textContent=e.message;return false;}
      edit(()=>{l.source=src;});
    },{wide:true,ok:tr('enterShader'),extras:'<button type="button" id="read-shader" class="soft">'+icon('open',16)+'GLSL</button>'});
  el('read-shader').onclick=()=>el('shader-file').click();
  el('shader-file').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    if(f.size>262144){report(new Error('GLSL ≤ 256 KiB'));return;}
    el('shader-source').value=await f.text();
  };
}
