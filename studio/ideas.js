// The starter and incompressible scenes stay raw. Poster labels can use
// metadata without decoding or normalising the other examples.
function exampleCount(row){
  return row.layerCount??row.layers.length;
}
function exampleAt(index){
  const row=LIBRARY[index];
  if(Array.isArray(row.layers))return row;
  const text=new TextDecoder('utf-8',{fatal:true}).decode(T.unpack(row));
  const scene=JSON.parse(text);
  if(scene?.name!==row.name||!Array.isArray(scene.layers)||scene.layers.length!==row.layerCount)
    throw new Error(L('Damaged gallery example','Повреждён пример в галерее'));
  LIBRARY[index]=scene;
  return scene;
}

// Static examples ship as tiny renders from the same projects. Decode these
// without asking for a second GPU context. One live canvas moves with focus.
function cardsDialog(title,items,{info='',tag='example',tabs='',activate,caption=null}={}){
  let frameId=0,timer=0,stopped=false,preparing=false,renderer=null,active=-1,current=-1,hoveredAt=0,lastPaint=0;
  const cards=items.map((item,i)=>'<button data-'+tag+'="'+i+'"><canvas class="still" width="416" height="234"></canvas><span>'+
    esc(item.name)+(item.note?'<small>'+esc(item.note)+'<i> · '+esc(item.detail)+'</i></small>':'')+'</span></button>').join('');
  modal(title,tabs+(info?'<p class="card-info">'+esc(info)+'</p>':'')+'<div class="cards">'+cards+'</div>',true,()=>{
    stopped=true;
    dialog.removeEventListener('keydown',navigate);
    clearTimeout(timer);
    cancelAnimationFrame(frameId);
    if(renderer) {
      renderer.assets.revision++;
      const gl=renderer.backend.gl;
      renderer.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  });
  dialog.classList.add('collection');
  if(tag==='example'){
    const sub=document.createElement('small');
    sub.textContent=caption||L('An example replaces the current scene. Undo brings it back.',
      'Пример заменит текущую сцену. Вернуть её можно через «Отменить».');
    dialog.classList.add('samples');
    if(items.length>9)dialog.classList.add('many');
    dialog.querySelector('.heading button').before(sub);
    if(!caption&&!editingSource){
      const demo=document.createElement('button');
      demo.id='gallery-film';demo.type='button';demo.className='soft';
      demo.innerHTML=icon('play',15,true)+'<span>'+tr('filmDemo')+'</span>';
      demo.title=tr('filmDemo')+' · Signal garden';
      demo.setAttribute('aria-label',demo.title);
      demo.onclick=()=>{dismiss(false);go('filmDemo');};
      const blank=document.createElement('button');
      blank.id='gallery-new';blank.type='button';blank.className='soft';
      blank.innerHTML=icon('plus',15)+'<span>'+esc(L('Blank scene','Пустая сцена'))+'</span>';
      blank.title=tr('fresh');blank.setAttribute('aria-label',tr('fresh'));
      blank.onclick=()=>{dismiss(false);go('fresh');};
      const open=document.createElement('button');
      open.id='gallery-open';open.type='button';open.className='soft';
      open.innerHTML=icon('open',15)+'<span>'+esc(L('Open','Открыть'))+'</span>';
      open.title=tr('open');open.setAttribute('aria-label',tr('open'));
      open.onclick=()=>{dismiss();go('open');};
      dialog.querySelector('.heading button').before(blank,open,demo);
    }
  }
  const buttons=$all('.cards button',dialog),queue=[];
  function navigate(e){
    if(e.altKey||e.ctrlKey||e.metaKey||!buttons.length||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    if(e.target.closest('.idea-tabs'))return;
    const i=buttons.indexOf(document.activeElement);
    const cols=buttons.filter(b=>b.offsetTop===buttons[0].offsetTop).length||1;
    const delta={ArrowDown:cols,ArrowUp:-cols,ArrowLeft:-1,ArrowRight:1};
    const j=e.key==='Home'?0:e.key==='End'?buttons.length-1:
      i<0?(delta[e.key]<0?buttons.length-1:0):clamp(i+delta[e.key],0,buttons.length-1);
    e.preventDefault();
    buttons[j].focus({preventScroll:true});
    buttons[j].scrollIntoView({block:'nearest'});
  }
  dialog.addEventListener('keydown',navigate);
  const canvas=document.createElement('canvas');
  canvas.className='live';
  canvas.setAttribute('aria-hidden','true');
  function wake(){
    if(!stopped&&!preparing&&!frameId)frameId=requestAnimationFrame(paint);
  }
  function mark(i){
    if(hiddenMotion || stopped)return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(stopped)return;
      active=i;
      hoveredAt=performance.now();lastPaint=0;
      wake();
    },175);
  }
  function leave(){
    clearTimeout(timer);
    active=-1;
    canvas.remove();
  }
  async function paint(now){
    frameId=0;
    if(stopped)return;
    const live=!queue.length;
    const i=live?active:queue.shift();
    if(i>=0 && (!live || !lastPaint || now-lastPaint>41 || current!==i)) {
      const item=items[i];
      const out=buttons[i].querySelector('.still');
      try{
        if(!renderer){
          renderer=new T.Engine(canvas,{layers:[]},{software:engine.kind==='software',trusted:shadeStore});
          if(tag!=='example'){
            renderer.assets.files=engine.assets.files;
            renderer.assets.titles=engine.assets.titles;
            renderer.assets.solids=engine.assets.solids;
            renderer.assets.atlases=engine.assets.atlases;
          }
        }
        if(current!==i){
          const model=item.model;
          renderer.motion.set(model);
          if(tag==='example'&&model.assets.length){
            preparing=true;
            try{await renderer.assets.load(model,renderer.motion);}
            finally{preparing=false;}
            if(stopped)return;
            if(live&&i!==active){current=-1;wake();return;}
          }else renderer.assets.prepareType(model,renderer.motion);
          const f=Math.min(out.width/model.width,out.height/model.height);
          renderer.resize(Math.max(1,Math.round(model.width*f)),Math.max(1,Math.round(model.height*f)));
          current=i;
        }
        const dt=live?Math.max(0,now-hoveredAt)/1000:0;
        const span=item.span||renderer.scene.duration;
        const offset=live && tag==='typecard'?0:item.offset??.18;
        if(live && canvas.parentNode!==buttons[i])buttons[i].appendChild(canvas);
        T.preview(renderer.backend,renderer.motion,renderer.assets,(item.begin||0)+(dt+span*offset)%span,{quality:'draft'});
        if(!live){
          const ctx=out.getContext('2d');
          ctx.fillStyle='#111216';ctx.fillRect(0,0,out.width,out.height);
          ctx.drawImage(canvas,(out.width-canvas.width)/2,(out.height-canvas.height)/2);
        }
      }catch(e){
        current=-1;
        buttons[i].title=e.message;
        const ctx=out.getContext('2d');
        ctx.fillStyle='#ffb36b';ctx.font='20px system-ui';ctx.fillText('⚠ '+tr('perf'),15,120);
        leave();
      }
      lastPaint=now;
    }
    if(queue.length||active>=0)wake();
  }
  buttons.forEach((b,i)=>{
    const poster=POSTERS[tag]?.[i];
    if(poster){
      const image=new Image();
      image.onload=()=>{
        if(stopped)return;
        b.querySelector('.still').getContext('2d').drawImage(image,0,0);
      };
      image.onerror=()=>{queue.push(i);wake();};
      image.src=poster;
    }else queue.push(i);
    b.onpointerenter=b.onfocus=()=>mark(i);
    b.onpointerleave=b.onblur=leave;
    b.onclick=async()=>{
      dismiss(false);
      try {await activate(items[i],i);}catch(e){report(e);}
    };
  });
  if(queue.length)wake();
}
function variations(l) {
  const effects=[],start=l.start,span=(l.end||scene.duration)-start;
  const unit=Math.min(scene.width,scene.height);
  const wave=(field,amount,rate=1,phase=0)=>({field,source:'sine',amount,rate,phase});
  const mod=(kind,amount,extras={})=>T.modifier({kind,amount,...extras});
  // New channel samples replace just the channels named by a recipe. The
  // drawing, parent, unrelated events and signal bindings remain intact.
  function add(name,props={},paths={},signals=[],mods=[]){
    const channels=Object.keys(paths);
    const keys=l.keys.filter(k=>!channels.includes(k.field));
    for (const [field,path] of Object.entries(paths)){
      for(const [t,value,ease='sine'] of path){
        keys.push({field,time:start+span*t,value:T.adjust(field,value),ease});
      }
    }
    if(keys.length>262144||l.bindings.length+signals.length>1024)return;
    const changes={...props,keys,bindings:[...l.bindings,...signals],mods:[...l.mods,...mods].slice(-16)};
    if(l.mods.length+mods.length>16)return;
    const layer={...l,...changes,enabled:true};
    const model={...scene,layers:scene.layers.map(a=>a===l?layer:a)};
    effects.push({name,model,layer,begin:start,span,offset:.29});
  }
  const trip=(a,b)=>[[0,a],[.5,b],[1,a]];
  const round=(a,b)=>[[0,a,'linear'],[1,b]];
  if(l.shape==='camera'){
    add(L('Dolly','Наезд'),{},{scale:trip(l.scale,l.scale*1.35)});
    add(L('Orbit','Облёт'),{},{ry:round(l.ry,l.ry+360)});
    add(L('Overhead','Сверху'),{},{rx:trip(l.rx,l.rx-68),rz:trip(l.rz,l.rz+45)});
    add(L('Tracking','Проезд'),{},{x:trip(l.x,l.x+unit*.29),ry:trip(l.ry,l.ry-15)});
    add(L('Corkscrew','Спираль'),{},{rz:round(l.rz,l.rz+360),scale:trip(l.scale,l.scale*.62)});
    add(L('Parallax','Параллакс'),{},{},[wave('x',unit*.24),wave('y',unit*.09,2),wave('ry',-13)]);
  } else if(l.shape==='shader'){
    const shaders=Object.keys(T.glsl).filter(s=>s.endsWith('.toy')).map(s=>s.slice(0,-4))
      .filter(s=>filterPrograms.has(s)===l.backdrop);
    for(const shader of shaders)add(shaderTitle(shader),{shader,source:''},{p1:trip(.18,.92),p3:trip(.36,.68)});
    add(L('Slow burn','Перелив'),{}, {p1:trip(.3,1),p2:trip(.85,.2),hue:round(l.hue,l.hue+360)});
  } else if(l.count>1){
    const halo={shift:1,palette:'pulse'};
    add(L('Wind tunnel','Аэротруба'),halo,{},[],[mod('flow',.72,{turns:2.5}),mod('twistY',.4)]);
    add(L('Iris','Диафрагма'),{fan:1,pulse:.31,spread:2}, {ry:trip(l.ry,l.ry-32)},[],[mod('lens',1,{reach:1.55,x:.3})]);
    add(L('Inside out','Наизнанку'),{target:l.layout==='sphere'?'trefoil':'sphere',morph:'cycle',speed:1,spin:1},
      {ry:round(l.ry,l.ry+360)});
    add(L('Vortex','Водоворот'),{...halo,motion:'vortex',amount:.58,speed:1,roll:30},{},[],[mod('tornado',.62,{turns:1})]);
    add(L('Flying pages','Перелистывание'),{...halo,motion:'flutter',amount:.82,spread:2},{rx:trip(l.rx,l.rx+44)},[],[mod('peel',.75,{spread:2})]);
    add(L('Echo chamber','Эхо'),{motion:'tide',amount:.8,echoes:l.count>2400?1:4,shutter:.26,wrap_trails:true,falloff:.5},
      {rz:trip(l.rz,l.rz-34)},[],[mod('accordion',.7,{turns:4})]);
  } else {
    const s=l.scale,t=l.ry,r=l.rz;
    const short={echoes:5,falloff:.58,shutter:Math.min(.22,span*.06),wrap_trails:true};
    add(L('Landing','Приземление'),{},
      {scale:[[0,s*.14,'spring'],[.32,s],[.8,s,'in'],[1,s*.14]],y:[[0,l.y-unit*.25,'bounce'],[.53,l.y],[.8,l.y],[1,l.y-unit*.25]]});
    add(L('Slingshot','Рогатка'),short,{rz:trip(r-10,r+18)},[wave('x',unit*.255),wave('y',unit*.124,2)]);
    add(L('Turntable','Витрина'),{}, {ry:round(t,t+360),rx:trip(l.rx-15,l.rx+15)});
    add(L('Heartbeat','Сердцебиение'),{motion:'heartbeats',amount:.54,speed:Math.max(1,Math.round(span*.72))},
      {rz:trip(r-4,r+4)});
    add(L('Focus pull','Вылет'),short,{z:[[0,l.z-unit*.45,'quint'],[.48,l.z+unit*.33,'quint'],[1,l.z-unit*.45]],
      rx:trip(l.rx+35,l.rx-24),ry:trip(t-30,t+30)});
    add(L('Fold away','Складка'),{},{sx:[[0,l.sx,'expo'],[.32,l.sx*.02,'inOut'],[.68,l.sx,'expo'],[1,l.sx]],
      rz:[[0,r,'sine'],[.3,r+85,'hold'],[.33,r-85],[.7,r],[1,r]]});
  }
  return effects;
}
function colorIdeas() {
  const looks=[
    [L('Marine','Прилив'),'#080e23','#35d9db','#ff9264','#e4fbff'],
    [L('Graphite','Графит'),'#e5e3d9','#192027','#494d54','#e63519'],
    [L('Poppy','Мак'),'#390e14','#fd302e','#fcb163','#fff5dc'],
    [L('Cobalt','Кобальт'),'#120a9d','#effcff','#9cbfff','#ecff55'],
    [L('Pollen','Пыльца'),'#e7ff31','#151618','#3f3740','#ed391f'],
    [L('Plum','Слива'),'#1a102b','#a480ff','#ff6390','#ffe2d2']
  ];
  return looks.map(([name,background,a,b,c])=>{
    const layers=scene.layers.map((l,i)=>l.locked||l.shape==='camera'||l.shape==='image'?l:
      {...l,color:['text','letters'].includes(l.shape)?c:i%3===0?a:i%3===1?b:c,end_color:i%3===0?b:i%3===1?c:a,
        blend:background==='#e5e3d9'||background==='#e7ff31'?'normal':l.blend});
    return {name,model:{...scene,background,layers}};
  });
}
function ideas(colors=false) {
  const l=selected();
  if(!l)return gallery();
  const valid=!l.locked && l.start<Math.min(l.end||scene.duration,scene.duration);
  const presets=valid?variations(l):[];
  if(!presets.length)colors=true;
  const items=colors?colorIdeas():presets;
  const tabs='<div class="idea-tabs"><button id="ideas-move" class="'+(colors?'':'on')+'" '+(!presets.length?'disabled':'')+'>'+
    tr('motion')+'</button><button id="ideas-looks" class="'+(colors?'on':'')+'">'+tr('color')+'</button></div>';
  const hint=colors?L('Recolor the composition. Locked layers keep their colors.','Изменится цвет сцены и всех незакреплённых слоёв.'):
    l.name+' · '+L('Preview an idea, then select to apply. Undo in one step.','Выбери вариант для слоя. Одна отмена вернёт оригинал.');
  cardsDialog(tr('ideas'),items,{tag:'idea',info:hint,tabs,activate:async item=>{
    edit(()=>{
      if(colors){
        scene.background=item.model.background;
        scene.layers=item.model.layers;
      }else{
        Object.assign(l,item.layer);
        frame=frameFor(l.start);
        if(l.mods.length)expanded.add('stack');
      }
      selectedKey=null;
    });
    if(!hiddenMotion)start();
  }});
  el('ideas-move').onclick=()=>ideas(false);
  el('ideas-looks').onclick=()=>ideas(true);
}
function letterPreset(l,style,direction){
  const start=l.start,end=Math.min(scene.duration,l.end||scene.duration);
  const duration=end-start;
  if(duration<=0)return null;
  const keys=l.keys.filter(k=>k.field!=='typeset');
  const enter=direction!=='out',exit=direction!=='in';
  const span=Math.min(duration*(enter&&exit?.41:.75),Math.max(.66,Math.min(2,l.text.length*.046+.7)));
  const add=(time,value)=>keys.push({field:'typeset',time,value,ease:'linear'});
  if(enter){add(start,0);add(start+span,1);}
  if(exit){add(end-span,1);add(end,0);}
  if(keys.length>262144)throw new Error(L('Too many keys','Слишком много ключей'));
  keys.sort((a,b)=>a.time-b.time);
  const overlap=style==='typewriter'?0:l.lettering==='typewriter'?.56:l.overlap;
  const layer={...l,keys,lettering:style,overlap};
  const model={...scene,layers:scene.layers.map(a=>a===l?{...layer,enabled:true}:a)};
  return {name:optionLabel('entrances',style),model,layer,begin:enter?start:end-span,span,offset:enter?.46:.54};
}
function typeIdeas(direction='in'){
  const l=selected();
  if(!l || l.locked || !['letters','text'].includes(l.shape))return;
  const items=C.entrances.slice(1).map(style=>letterPreset(l,style,direction)).filter(Boolean);
  if(!items.length){status(L('Move the clip inside the project first','Сначала перемести клип в пределы сцены'));return;}
  const choices=[['in',L('Entrance','Появление')],['both',L('In and out','Вход и выход')],['out',L('Exit','Уход')]];
  const tabs='<div class="idea-tabs">'+choices.map(([key,title])=>'<button data-variant="'+key+
    '" class="'+(direction===key?'on':'')+'">'+title+'</button>').join('')+'</div>';
  cardsDialog(L('Animate text','Оживить текст'),items,{
    tag:'typecard',tabs,
    info:L('Editable text. Only Progress keys are replaced.','Текст можно менять. Заменятся только ключи «Готовность».'),
    activate:item=>{
      edit(()=>{
        Object.assign(l,item.layer);l.enabled=true;
        selectedKey=null;
        frame=frameFor(item.begin+item.span*(hiddenMotion?.59:0));
        expanded.add('text');
      });
      if(!hiddenMotion)start();
    }
  });
  for(const btn of $all('[data-variant]',dialog))btn.onclick=()=>typeIdeas(btn.dataset.variant);
}
