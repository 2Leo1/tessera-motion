// A shareable scene is one offline file. Serialize data as text and keep
// the runtime separate. Raw project text must never close a script tag.
function playerDocument(scene) {
  const serialized=T.serialize(scene).replace(/</g,'\\u003c');
  const runtime=el('runtime').textContent;
  const css='*{box-sizing:border-box}body{display:grid;place-items:center;margin:0;height:100dvh;background:#090a0d;color:white}canvas{max-width:100%;max-height:100vh;object-fit:contain;touch-action:none}button{position:fixed;left:50%;bottom:max(28px,6dvh);transform:translateX(-50%);border:none;cursor:pointer;background:#ffb36b;color:#160f09;border-radius:99px;font:600 16px system-ui;padding:13px 22px;box-shadow:0 6px 21px #0005}button:hover{background:#ffca91}button:focus-visible{outline:3px solid white;outline-offset:4px}';
  function player(){
    const scene=JSON.parse(document.getElementById('payload').textContent);
    const c=document.querySelector('canvas'),button=document.querySelector('button');
    let at=0,live=!matchMedia('(prefers-reduced-motion: reduce)').matches,then=0,last=-1,dirty=true;
    let scheduled=false,ready=false;
    let drawing=false;
    const e=Tessera.viewer(c,scene,{onRestore(){dirty=true;request();}});
    function request() {
      if(ready&&!scheduled&&!drawing&&!document.hidden) {
        scheduled=true;
        requestAnimationFrame(frame);
      }
    }
    async function frame(ms) {
      scheduled=false;
      if(document.hidden)return;
      if(live && then)at=(at+(ms-then)/1000)%e.scene.duration;
      then=ms;
      const n=Math.floor(at*e.scene.fps);
      if(dirty||last!==n) {
        drawing=true;dirty=false;
        try{
          if(e.scene.kind==='sequence')await e.frame(Math.min(e.scene.frames-1,n));
          else e.render(n/e.scene.fps);
        }catch(err){document.body.textContent=err.message;return;}
        drawing=false;
        last=n;
      }
      if(live||dirty)request();
    }
    function toggle(){
      live=!live;
      button.hidden=live;
      then=0;
      request();
    }
    button.onclick=toggle;
    document.addEventListener('visibilitychange',()=>{then=0;request();});
    function pointer(ev,pressed) {
      const r=c.getBoundingClientRect();
      e.liveInput().pointer(2*(ev.clientX-r.left)/r.width-1,2*(ev.clientY-r.top)/r.height-1,pressed);
      dirty=true;
      request();
    }
    c.onpointermove=ev=>pointer(ev,!!ev.buttons);
    c.onpointerdown=ev=>{pointer(ev,true);c.setPointerCapture(ev.pointerId);};
    c.onpointerup=ev=>pointer(ev,false);
    c.onpointercancel=ev=>pointer(ev,false);
    c.onpointerleave=ev=>{if(!ev.buttons){e.liveInput(false);dirty=true;request();}};
    c.ondblclick=toggle;
    document.addEventListener('keydown',ev=>{
      if(ev.code==='Space'){if(!ev.repeat)toggle();ev.preventDefault();}
      if(ev.code==='Home'){at=0;then=0;dirty=true;request();}
    });
    e.ready.then(()=>{
      e.resize();
      for(const p of Tessera.outputProjects(e.scene))
        for(const l of Tessera.visibleLayers(p))if(l.source&&l.shape==='shader')e.useShader(l.source);
      button.hidden=live;
      ready=true;
      request();
    }).catch(err=>{document.body.textContent=err.message;});
  }
  return '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(scene.name)+'</title><style>'+css+'</style><canvas title="'+esc(L('Space to pause','Пробел — пауза'))+'"></canvas>'+
    '<button hidden type="button">▶&nbsp; '+esc(tr('play'))+'</button>'+
    '<script type="application/json" id="payload">'+serialized+'<\/script><script>'+runtime+'<\/script><script>('+player.toString()+')();<\/script>';
}
const formats=['mp4','webm','gif','png','zip','html'];
function exportDialog(context={}) {
  if(context.document)return exportForm(context.document,context.track,context.muted,context);
  return exportForm(scene,track,muted,context);
}
function exportForm(scene,track,muted,context) {
  const projects=T.outputProjects(scene),visible=projects.flatMap(T.visibleLayers);
  const names={mp4:'MP4 · H.264',webm:'WebM',gif:'GIF',png:tr('png'),zip:tr('zip'),html:tr('html')};
  const lastType=formats.includes(pref('format'))?pref('format'):'mp4';
  const preset=[...new Set([scene.fps,24,25,30,50,60])].sort((a,b)=>a-b);
  const sizes=[1,.75,.5,.25].filter(k=>scene.width*k>=2 && scene.height*k>=2);
  form(tr('export'),
    formRow(tr('format'),dropdown('id="format"',formats.map(id=>option(id,names[id],id===lastType)).join(''),tr('format')))+
    formRow(tr('canvasSize'),dropdown('id="out-scale"',sizes.map(k=>option(k,Math.round(scene.width*k)+' × '+Math.round(scene.height*k),k===1)).join(''),tr('canvasSize')))+
    formRow(tr('fps'),dropdown('id="out-fps"',preset.map(n=>option(n,n+' fps',n===scene.fps)).join(''),tr('fps')))+
    formRow(tr('quality'),dropdown('id="out-quality"',
      option('auto',L('Studio','Студия'),true)+option('print',L('Fine','Высокое'))+option('draft',L('Draft','Черновик')),tr('quality')))+
    formRow(tr('in'),numField('out-start',0,0,scene.duration))+
    formRow(tr('out'),numField('out-end',scene.duration,0,scene.duration))+
    (track?checkField('out-audio',tr('sound'),!muted):'')+
    '<div class="summary" id="out-summary"></div>'+
    '<p class="error" id="out-message" role="alert"></p>',async()=>{
      await startExport(options(),scene,context);
      return false;
    },{ok:tr('render')});
  const audio=el('out-audio'),formEl=el('form'),submit=formEl.querySelector('button[type=submit]');
  let tag=0;
  function options(){
    const format=el('format').value;
    const k=+el('out-scale').value;
    const width=Math.round(scene.width*k),height=Math.round(scene.height*k);
    const png=format==='png';
    const start=png?(context.time??seconds()):+el('out-start').value;
    const duration=png?1/scene.fps:+el('out-end').value-start;
    const fps=+el('out-fps').value;
    const sound=audio?.checked&&['mp4','webm'].includes(format)?track.buffer:null;
    return {format,width,height,fps,start,duration,audio:sound,quality:el('out-quality').value};
  }
  async function update() {
    const n=++tag, f=el('format').value;
    if(f==='gif' && +el('out-fps').value>50) el('out-fps').value='30';
    const o=options();
    const still=f==='png',html=f==='html';
    const video=f==='mp4'||f==='webm';
    if(audio)audio.parentNode.hidden=!video;
    for(const id of ['out-fps','out-start','out-end','out-scale','out-quality']) {
      const disabled=html || (still&&!['out-scale','out-quality'].includes(id));
      el(id).closest('label').hidden=el(id).disabled=disabled;
    }
    const summary=el('out-summary'),message=el('out-message');
    submit.disabled=true;
    const notes=[];
    let problem='';
    if (visible.some(l=>l.shape==='shader' && l.source && !shadeStore.has(l.source))) {
      problem=tr('shaderPermission');
    } else if (engine.kind!=='webgl2' && (projects.some(p=>p.transparent)||visible.some(l=>l.shape==='shader'))) {
      problem=L('Open on a WebGL 2 device for this scene.','Для этой сцены нужен WebGL 2.');
    }
    if (!html && !problem) {
      if (o.duration<=0)problem=L('End must be after start.','Конец должен быть позже начала.');
      else {
        try {
          const support=await T.formats({...o,quality:undefined});
          if(n!==tag||!formEl.isConnected)return;
          if (!support[f].ok) {
            problem=support[f].reason;
            if (video && support.webm.ok && f!=='webm')problem+=' '+L('Try WebM.','Попробуй WebM.');
          }
        } catch(e) {problem=e.message;}
      }
    }
    if(n!==tag || !formEl.isConnected)return;
    if(html)notes.push(L('Offline, silent and interactive. Space pauses playback.','Автономная интерактивная сцена без звука. Пробел ставит на паузу.'));
    else if(still)notes.push(tr('frame')+' '+frame+' · '+timeAtFrame(frame));
    else {
      const total=Math.ceil(o.duration*o.fps-1e-9);
      notes.push(Math.max(0,total)+' '+L('frames','кадр.')+' · '+Math.max(o.duration,0).toFixed(2)+'s');
      if(f==='zip'&&o.width*o.height*total>950000000)notes.push(L('Large sequence. For long clips use the command line exporter.','Большая серия. Длинные сцены удобнее экспортировать из командной строки.'));
    }
    if(projects.some(p=>p.transparent) && video)notes.push(L('The video background will be opaque.','Фон видео будет непрозрачным.'));
    if(projects.some(p=>p.performance.length))notes.push(html?
      L('Move the pointer to override the recording.','Движение курсора заменяет запись до выхода с холста.'):
      L('Includes recorded interaction.','Включена запись жеста.'));
    else if(visible.some(usesPointer)&&!html)
      notes.push(L('Pointer is centered. Press I to record a gesture.','Курсор в центре. Нажми I, чтобы записать жест.'));
    summary.textContent=notes.join(' ');
    message.textContent=problem;
    submit.disabled=!!problem;
  }
  formEl.oninput=update;
  update();
}
async function startExport(o,scene,context) {
  const stem=scene.name||'Untitled';
  pref('format',o.format);
  if(o.format==='html') {
    const player=new Blob([playerDocument(scene)],{type:'text/html;charset=utf-8'});
    download(stem+'.html',player);
    dismiss();status(tr('down')+' · '+(player.size/1048576).toFixed(2)+' MB');
    return;
  }
  const abort=new AbortController();
  modal(tr('export'),'<p>'+esc(stem)+' · '+o.format.toUpperCase()+' · '+o.width+' × '+o.height+'</p>'+
    '<progress id="out-progress" max="1" value="0"></progress><div class="row"><span id="percent" class="num">0%</span>'+
    command('close','close',tr('stop'))+'</div>');
  modalCancel=()=>abort.abort();
  let out;
  try {
    const c=document.createElement('canvas');
    const spec=scene.kind==='sequence'?scene:{...scene,fps:o.fps};
    out=T.viewer(c,spec,{trusted:shadeStore,preserve:true,software:engine.kind==='software'});
    await out.ready;
    out.resize(o.width,o.height);
    const blob=await T.exportMovie({...o,quality:o.quality==='print'?.98:o.quality==='draft'?.58:.85,
      canvas:c,signal:abort.signal,maxBytes:(small()?384:1024)*1024*1024,
      render(t) {
        const cfg={quality:o.quality,aa:o.quality!=='draft'};
        if(scene.kind==='sequence'){
          const rate=o.format==='png'?scene.fps:o.fps;
          const exact=t*rate,index=Math.round(exact);
          if(Math.abs(exact-index)<=4*Number.EPSILON*Math.max(1,exact))return out.frame(index,rate,cfg);
        }
        return out.render(t,cfg);
      },
      progress(k){el('out-progress').value=k;el('percent').textContent=Math.round(100*k)+'%';}});
    if(abort.signal.aborted)throw new DOMException('Aborted','AbortError');
    const name=stem+(o.format==='png'?'-'+String(context.frame??frame).padStart(6,'0'):'')+'.'+o.format;
    download(name,blob);
    modalCancel=null;
    dismiss();status(tr('down')+' · '+(blob.size/1048576).toFixed(2)+' MB');
  } catch(e) {
    modalCancel=null;
    if(e.name==='AbortError'){dismiss();return;}
    modal(tr('export'),'<p class="error">'+esc(e.message)+'</p><div class="actions"><button id="export-again" class="soft">'+esc(tr('retry'))+'</button></div>');
    el('export-again').onclick=()=>exportDialog(context);
  } finally {
    const gl=out?.backend.gl;
    out?.dispose();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
