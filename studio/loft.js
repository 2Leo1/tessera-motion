// An isolated drawing table. Only Apply mutates the scene. The right view
// uses the real renderer and Blood geometry, including the software path.
function exportableMesh(layer) {
  const shape=C.shapes.indexOf(layer.shape);
  return shape>=8&&shape<=17||[21,23,24,25].includes(shape);
}
function saveMesh(l) {
  if(!l||!exportableMesh(l))return;
  const shot=engine.motion.sample(l.id,previewTime());
  const local=shot&&T.geometry(engine.motion,engine.assets,shot,'auto');
  if(!local?.length)throw new Error(L('Move the playhead to a frame with geometry.','Поставь курсор на кадр, где видна модель.'));
  download(l.name+'.obj',T.toOBJ(local),'text/plain');
}
function loftPreset(kind,index) {
  const paths=[];
  function curve(n,xyz,closed=false){
    const points=[];
    for(let i=0;i<n;i++){
      const u=i/(closed?n:n-1);
      const [x,y,z=0]=xyz(Math.PI*2*u,u);
      points.push(x,y,z);
    }
    paths.push({points:points.map(x=>+x.toFixed(6)),closed});
  }
  const {sin,cos}=Math;
  if(kind==='tube'){
    if(index===0)curve(208,t=>[(sin(t)+2*sin(t*2))*.29,(cos(t)-2*cos(2*t))*.29,-.61*sin(t*3)],true);
    if(index===1)curve(150,(t,u)=>[.69*cos(3*t),1.85*(u-.5),.69*sin(t*3)]);
    if(index===2)curve(258,t=>[.83*sin(3*t),.81*cos(2*t),.43*sin(5*t+.41)],true);
  }else if(kind==='lathe'){
    if(index===0)curve(91,(t,u)=>[.30+.54*Math.exp(-32*(u-.66)**2)+.18*Math.exp(-290*u*u)+.1*Math.exp(-230*(u-.993)**2),2*u-1]);
    if(index===1)curve(124,(t,u)=>[.14+.68*(.5+.5*cos(t))**1.15+.04*cos(9*t),2*u-1]);
    if(index===2)curve(105,(t,u)=>[.55+.27*sin(t)*sin(t)+.09*cos(10*t),2*u-1]);
  }else{
    if(index===0){
      curve(144,t=>{const r=.79+.145*cos(6*t);return [r*cos(t),r*sin(t)];},true);
      curve(56,t=>[.38*cos(t),.38*sin(t)],true);
    }
    if(index===1){
      curve(108,t=>[.91*cos(t),.91*sin(t)],true);
      for(let j=0;j<3;j++){
        const a=Math.PI*(j*2/3-.5);
        curve(40,t=>[.48*cos(a)+.31*cos(t),.48*sin(a)+.31*sin(t)],true);
      }
    }
    if(index===2){
      curve(10,(t,u)=>{const r=Math.round(u*10)%2?.43:.95;return [r*sin(t),-r*cos(t)];},true);
    }
  }
  return paths;
}
function drawVolume(target=null,imported=null,fileName='') {
  if(target&&(target.locked||!['tube','lathe'].includes(target.shape)))return;
  const tabNames={tube:L('Tube','Трубка'),lathe:L('Lathe','Вращение'),solid:L('Solid','Объём')};
  const stamps={
    tube:[L('Knot','Узел'),L('Coil','Пружина'),L('Wave','Волна')],
    lathe:[L('Vase','Ваза'),L('Spool','Шпуля'),L('Ribs','Рёбра')],
    solid:[L('Bloom','Цветок'),L('Reel','Бобина'),L('Star','Звезда')]
  };
  const msg={
    tube:L('Draw a line. Close its ends to make a loop.','Проведи линию. Соедини концы, чтобы сделать петлю.'),
    lathe:L('Draw one side of your object from top to bottom.','Нарисуй одну сторону предмета сверху вниз.'),
    solid:L('Draw a shape. Use “Add contour” to cut holes or add islands.','Нарисуй силуэт. Кнопка «Ещё контур» позволяет вырезать отверстия и добавить детали.')
  };
  const modes=Object.keys(tabNames).filter(key=>!target||key!=='solid');
  let kind=target?.shape||(imported?'solid':'tube');
  let rx=kind==='lathe'?-14:-17,ry=kind==='solid'?-27:-21;
  let paths=[],title='',past=[],future=[],shelf={},pointer=null,add=false;
  let renderer=null,raf=0,stopped=false,pulse=0,pending=false,dirty=false,good=false;
  let obj=null,drag=null,spin=false,live=null;
  const tabs=modes.map(key=>'<button type="button" data-volume="'+key+'">'+
    icon(({tube:'wave',lathe:'torus',solid:'cube3d'})[key],16)+tabNames[key]+'</button>').join('');
  const button=(id,label,sym,klass='soft')=>'<button type="button" id="loft-'+id+'" class="'+klass+'" title="'+esc(label)+'" aria-label="'+
    esc(label)+'">'+(sym?icon(sym,15):'')+(klass==='loft-icon'?'':esc(label))+'</button>';
  const prop=(id,label,value,min,max,step)=>'<label class="loft-prop" id="loft-'+id+'-row"><span>'+label+'</span>'+
    '<output for="loft-'+id+'"></output><input type="range" class="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'" id="loft-'+id+'"></label>';
  const choice=(id,label,options)=>'<label class="loft-pick" id="loft-'+id+'-row"><span>'+esc(label)+'</span>'+dropdown('id="loft-'+id+'"',options,label)+'</label>';
  const colour=target?.color||'#ef9860';
  const an=option('turn',L('Turntable','Оборот'),true)+option('grow',L('Draw on','Прорисовка'))+
    option('breathe',L('Breathe','Дыхание'))+option('still',L('Still','Без движения'));
  function historyKey(e){
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.isComposing)return;
    const k=e.code==='KeyZ'?'z':e.code==='KeyY'?'y':e.key.toLowerCase();
    if(k==='z'||k==='y'){e.preventDefault();back(k==='z'&&!e.shiftKey);}
  }
  modal(tr(target?'editDrawing':'newDrawing').replace('…',''),'<div class="loft-tabs">'+tabs+'<span class="spacer"></span>'+
    button('import',L('Open SVG','Открыть SVG'),'path')+'<input hidden type="file" id="loft-file" accept=".svg,image/svg+xml"></div>'+
    '<div class="loft-work">'+
      '<div class="loft-half"><div class="loft-label">'+icon('pen',14)+L('Draw here','Рисуй здесь')+'<span class="spacer"></span>'+
      button('undo',tr('undo'),'undo','loft-icon')+button('redo',tr('redo'),'redo','loft-icon')+
      button('clear',L('Clear','Очистить'),'trash','loft-icon')+'</div>'+
      '<canvas aria-label="'+L('Draw a profile','Нарисуй контур')+'" width="800" height="800" id="loft-draw"></canvas>'+
      '<div id="loft-stamps"></div></div>'+
      '<div class="loft-half"><div class="loft-label">'+icon('cube3d',15)+L('Drag to rotate','Вращай мышью')+'<span class="spacer"></span>'+
      button('spin',L('Auto rotate','Автовращение'),'play','loft-icon')+button('reset',tr('reset'),'reset','loft-icon')+'</div>'+
      '<canvas aria-label="'+L('3D preview','Просмотр в 3D')+'" id="loft-view" width="720" height="720"></canvas>'+
      '<div class="loft-colour"><input id="loft-color" type="color" value="'+colour+'" aria-label="'+tr('color')+'">'+
      ['#f4af62','#f86343','#66dfc4','#518bff','#cd84f2','#fff4d8'].map(c=>
        '<button type="button" style="--swatch:'+c+'" aria-label="'+c+'" data-loft-color="'+c+'"></button>').join('')+
      '</div></div>'+
      '<div class="loft-options">'+choice('material',tr('material'),choices('materials',target?.material||'satin'))+
      prop('pipe',tr('pipe'),target?.pipe??.21,.001,1,.001)+prop('depth',L('Thickness','Толщина'),.33,.01,2,.01)+
      prop('facets',tr('facets'),target?.facets??22,3,32,1)+prop('ripple',tr('ripple'),target?.ripple??0,-1,1,.01)+
      '<div id="loft-close-row">'+checkField('loft-closed',L('Close path','Замкнуть линию'))+'</div>'+
      button('add',L('Add contour','Ещё контур'),'plus')+(target?'':choice('anim',L('Motion','Движение'),an))+
      '<p class="muted" id="loft-hint"></p></div></div>'+
    '<div class="loft-footer">'+button('obj','OBJ','download')+'<span aria-live="polite" id="loft-info"></span><span class="spacer"></span>'+
    '<button data-go="close" type="button" class="soft">'+tr('cancel')+'</button>'+
    button('apply',target?tr('ok'):L('Add layer','Добавить слой'),'','primary')+'</div>',true,()=>{
      stopped=true;cancelAnimationFrame(raf);document.removeEventListener('keydown',historyKey,true);
      if(renderer){
        const gl=renderer.backend.gl;
        renderer.dispose();gl?.getExtension('WEBGL_lose_context')?.loseContext();
      }
    });
  dialog.classList.add('loft-dialog');
  const get=id=>el('loft-'+id),draw=get('draw'),ctx=draw.getContext('2d'),view=get('view');
  const getVal=id=>+get(id).value;
  const flat=path=>Array.from(path.points||path,n=>clamp(n,-1,1));
  const longest=list=>list.reduce((a,b)=>(a.length||a.points.length)>(b.length||b.points.length)?a:b);
  function representative(list) {
    const p=longest(list);
    let points=flat(p);
    if(points.length>960)points=T.path(renderer.motion,points,320);
    return [{points,closed:kind==='tube'&&p.closed}];
  }
  const settings=()=>({shape:kind,material:get('material').value,color:get('color').value,pipe:getVal('pipe'),
    facets:getVal('facets'),ripple:getVal('ripple'),profile:paths[0]?.points||[],
    profile_closed:kind==='tube'&&get('closed').checked});
  const snapshot=()=>({paths,title,closed:get('closed').checked});
  function remember(){
    past.push(snapshot());if(past.length>28)past.shift();future=[];
  }
  function change(s){
    paths=s.paths;title=s.title;get('closed').checked=!!s.closed;add=false;
  }
  function use(next,name,record=true) {
    if(record)remember();
    change({paths:next,title:name,closed:kind==='tube'&&next[0]?.closed});
    update();
  }
  function back(undo=true){
    if(pointer)return;
    const from=undo?past:future,to=undo?future:past;
    if(!from.length)return;
    to.push(snapshot());change(from.pop());update();
  }
  function material(){
    return {color:get('color').value,material:get('material').value};
  }
  function mark(text,error=false){
    get('info').textContent=text;
    get('info').classList.toggle('warn',error);
    good=!error;
    get('apply').disabled=get('obj').disabled=error;
  }
  function drawPaper(){
    ctx.fillStyle='#11151c';ctx.fillRect(0,0,800,800);
    ctx.save();ctx.translate(400,400);ctx.scale(372,372);
    ctx.strokeStyle='#273039';ctx.lineWidth=.003;
    ctx.beginPath();
    for(let i=-5;i<=5;i++){
      const u=i/5;ctx.moveTo(u,-1);ctx.lineTo(u,1);ctx.moveTo(-1,u);ctx.lineTo(1,u);
    }
    ctx.stroke();
    ctx.strokeStyle=kind==='lathe'?'#ffab69':'#46515b';ctx.lineWidth=.004;ctx.setLineDash([.02,.024]);
    ctx.beginPath();ctx.moveTo(0,-1.05);ctx.lineTo(0,1.05);ctx.stroke();ctx.setLineDash([]);
    ctx.strokeStyle='#a1eadb';ctx.fillStyle='#85dfcc2a';ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=.011;
    const list=pointer?pointer.base.concat({points:pointer.data}):paths;
    function trace(sign){
      ctx.beginPath();
      for(const path of list) {
        const a=path.points;
        if(!a.length)continue;
        const x=i=>kind==='lathe'?Math.abs(a[i])*sign:a[i];
        ctx.moveTo(x(0),a[1]);
        for(let i=3;i<a.length;i+=3)ctx.lineTo(x(i),a[i+1]);
        if(kind==='solid'||kind==='tube'&&get('closed').checked&&!pointer)ctx.closePath();
      }
    }
    trace(1);if(kind==='solid')ctx.fill('evenodd');ctx.stroke();
    if(kind==='lathe'){ctx.globalAlpha=.38;trace(-1);ctx.stroke();ctx.globalAlpha=1;}
    if(kind!=='solid'&&list[0]?.points?.length){
      const a=list[0].points;
      ctx.fillStyle='#ffae71';ctx.beginPath();
      ctx.arc(kind==='lathe'?Math.abs(a[0]):a[0],a[1],.022,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
// Cache the baked OBJ across colour and rotation changes. Decode through
  // the normal asset pipeline so framing matches the eventual saved project.
  function solid(){
    const depth=getVal('depth');
    if(obj?.paths===paths&&obj.depth===depth)return obj;
    const mesh=T.extrude(renderer.motion,paths,depth);
    const data=T.toOBJ(mesh);
    obj={paths,depth,data,mesh:T.decodeObj(data,renderer.motion)};
    return obj;
  }
  function prepared(){
    if(!paths.length)throw new Error(L('Draw a line or pick a preset.','Нарисуй линию или выбери образец.'));
    if(kind==='solid'){
      const model=solid();
      renderer.assets.files.set('pressed',{kind:'obj',data:model.data,mesh:model.mesh});
      return {shape:'mesh',asset:'pressed',...material()};
    }
    const config=settings();
    if(config.profile_closed&&config.profile.length<9)
      throw new Error(L('A loop needs at least three points.','Для петли нужно хотя бы три точки.'));
    return config;
  }
  function compile(){
    const layer=prepared(),mesh=kind==='solid',bake=mesh?obj:null;
    const draft=T.project({width:720,height:720,duration:6,background:'#10141b',vignette:.14,
      assets:mesh?[{id:'pressed',kind:'obj',name:'shape.obj',data:bake.data}]:[],
      layers:[{...layer,id:'sketch',name:title,size:mesh?451:486,rx,ry}]});
    renderer.motion.set(draft);live=draft.layers[0];
    const shot=renderer.motion.sample(live.id,0);
    const tris=T.geometry(renderer.motion,renderer.assets,shot,'auto').length/24;
    if(!tris)throw new Error(L('Draw a longer line.','Проведи линию подлиннее.'));
    mark(tris.toLocaleString(lang)+' '+L('triangles','треуг.'));
  }
  function request(){
    if(!raf&&!stopped)raf=requestAnimationFrame(paint);
  }
  function paint(time){
    raf=0;if(stopped)return;
    const delta=Math.min(80,Math.max(0,time-pulse));
    if(!pending&&!dirty&&spin&&delta<31){request();return;}
    if(pending||dirty||spin){
      try{
        if(dirty)compile();
        if(good&&live){
          if(spin&&pulse&&!drag)ry=(ry+delta*.033)%360;
          live.rx=rx;live.ry=ry;
          renderer.motion.patch(live);
          renderer.render(0);
        }
      }catch(err){
        live=null;
        mark(err.message,true);
      }
      pending=dirty=false;
      pulse=time;
    }
    view.classList.toggle('empty',!good);
    if(spin&&good&&!drag)request();
  }
  function enableSpin(on){
    spin=on;pulse=0;
    get('spin').innerHTML=icon(on?'pause':'play',15);
    get('spin').setAttribute('aria-pressed',String(on));
    if(on)request();
  }
  function update(){
    drawPaper();
    get('undo').disabled=!past.length;
    get('redo').disabled=!future.length;
    get('clear').disabled=get('add').disabled=!paths.length;
    get('add').classList.toggle('on',add);
    get('add').setAttribute('aria-pressed',String(add));
    get('hint').textContent=add?L('Draw the next contour now.','Нарисуй следующий контур.'):msg[kind];
    for(const id of ['pipe','depth','facets','ripple']){
      const input=get(id);
      get(id+'-row').querySelector('output').value=getVal(id).toLocaleString(lang);
      input.style.setProperty('--progress',100*(getVal(id)-input.min)/(input.max-input.min)+'%');
    }
    for(const b of $all('[data-loft-color]',dialog))b.classList.toggle('chosen',b.dataset.loftColor===get('color').value);
    get('apply').disabled=get('obj').disabled=true;
    dirty=true;request();
  }
  function tab(next,restore=true){
    if(pointer)return;
    if(restore)shelf[kind]={...snapshot(),past,future};
    kind=next;
    const solid=kind==='solid',tube=kind==='tube';
    for(const b of $all('[data-volume]',dialog)){
      const on=b.dataset.volume===kind;
      b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
    }
    get('pipe-row').hidden=get('close-row').hidden=!tube;
    get('facets-row').hidden=get('ripple-row').hidden=solid;
    get('depth-row').hidden=get('add').hidden=!solid;
    if(!target){
      get('anim').querySelector('[value="grow"]').disabled=solid;
      if(solid&&get('anim').value==='grow')get('anim').value='turn';
    }
    get('stamps').innerHTML=stamps[kind].map((s,i)=>'<button type="button" class="soft" data-loft-stamp="'+i+'">'+s+'</button>').join('');
    for(const b of $all('[data-loft-stamp]',dialog))b.onclick=()=>{
      const i=+b.dataset.loftStamp;
      use(loftPreset(kind,i),stamps[kind][i]);
    };
    const previous=shelf[kind];
    past=previous?.past||[];future=previous?.future||[];
    if(previous){change(previous);update();}
    else if(!restore&&target){
      const shape=target.profile.length?[{points:target.profile,closed:target.profile_closed}]:loftBuiltin(target);
      use(shape,target.name,false);
    }else if(imported){
      const list=solid?imported.map(p=>({points:flat(p),closed:true})):representative(imported);
      use(list,fileName||'SVG',false);
    }else use(loftPreset(kind,0),stamps[kind][0],false);
  }
  function loftBuiltin(layer){
    const points=[];
    for(let i=0;i<121;i++){
      const t=2*Math.PI*i/120;
      if(layer.shape==='lathe'){
        const v=.5-.5*Math.cos(t-.95);
        points.push(.27+.47*v*v+.085*Math.cos(3*t),i/60-1,0);
      }else if(layer.profile_closed)points.push(.88*Math.cos(t),.88*Math.sin(t),.28*Math.sin(3*t));
      else points.push(.68*Math.cos(t*3),i/60-1,.68*Math.sin(t*3));
    }
    return [{points,closed:layer.profile_closed,builtin:true}];
  }
  function record(e){
    const rect=draw.getBoundingClientRect();
    const x=clamp(((e.clientX-rect.left)/rect.width-.5)/.465,-1,1);
    const y=clamp(((e.clientY-rect.top)/rect.height-.5)/.465,-1,1);
    const out=pointer.data;
    const distance=out.length?Math.hypot(out.at(-3)-x,out.at(-2)-y):1;
    if(distance>.006&&out.length<3*4096)out.push(x,y,0);
  }
  // Arc-length regularization avoids blobs from slow strokes. The
  // three-tap filter preserves both ends, including the lathe's poles.
  function smooth(data){
    let distance=0;
    for(let i=3;i<data.length;i+=3)distance+=Math.hypot(data[i]-data[i-3],data[i+1]-data[i-2]);
    if(distance<.025)return [];
    const count=clamp(1+Math.ceil(distance*23),4,kind==='solid'?180:320);
    let p=T.path(renderer.motion,data,count);
    for(let k=0;k<2;k++){
      const q=p.slice();
      for(let i=3;i<p.length-3;i++)q[i]=.25*(p[i-3]+2*p[i]+p[i+3]);
      p=q;
    }
    return p.map((x,i)=>+clamp(kind==='lathe'&&i%3===0?Math.abs(x):x,-1,1).toFixed(6));
  }
  draw.onpointerdown=e=>{
    if(e.button||pointer)return;
    e.preventDefault();draw.setPointerCapture(e.pointerId);
    pointer={id:e.pointerId,data:[],base:add?paths:[],old:snapshot()};
    record(e);drawPaper();
  };
  draw.onpointermove=e=>{
    if(pointer?.id!==e.pointerId)return;
    const trail=e.getCoalescedEvents?.();
    for(const q of trail?.length?trail:[e])record(q);
    if(kind!=='solid'&&pointer.data.length>=6){
      const p=smooth(pointer.data);
      if(p.length){
        paths=[{points:p}];get('closed').checked=false;
        dirty=true;request();
      }
    }
    drawPaper();
  };
  function finishStroke(e,accept){
    if(pointer?.id!==e.pointerId)return;
    if(accept)record(e);
    const stroke=pointer;pointer=null;
    change(stroke.old);
    if(!accept){update();return;}
    const points=smooth(stroke.data);
    if(!points.length){update();return;}
    const near=Math.hypot(points[0]-points.at(-3),points[1]-points.at(-2))<.09;
    const closed=kind==='solid'||kind==='tube'&&near&&points.length>=30;
    use([...stroke.base,{points,closed}],tabNames[kind]);
  }
  draw.onpointerup=e=>finishStroke(e,true);
  draw.onpointercancel=draw.onlostpointercapture=e=>finishStroke(e,false);
  view.onpointerdown=e=>{
    if(e.button||drag)return;
    e.preventDefault();view.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,rx,ry};
    enableSpin(false);
  };
  view.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    rx=(drag.rx+(e.clientY-drag.y)*.65)%360;
    ry=(drag.ry+(e.clientX-drag.x)*.65)%360;
    pending=true;request();
  };
  view.onlostpointercapture=view.onpointercancel=view.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null;};
function applyDrawing(){
    if(!good||pointer||dirty)return;
    const mode=get('anim')?.value;
    const config=prepared(),mesh=kind==='solid',dt=scene.duration;
    const name=title||tabNames[kind];
    const keys=[];
    if(!target){
      if(scene.layers.length>=1024)throw new Error(L('Layer limit reached','Все 1024 слоя заняты'));
      if(mesh&&scene.assets.length>=256)throw new Error(L('Asset limit is 256','Лимит в 256 ресурсов'));
      const key=(field,time,value,ease='sine')=>keys.push({field,time:time*dt,value,ease});
      if(mode==='turn'){key('ry',0,ry,'linear');key('ry',1,ry+360,'linear');}
      if(mode==='grow'){key('growth',0,0);key('growth',.57,1);key('growth',.8,1);key('growth',1,0);}
      if(mode==='breathe'){key('sy',0,1);key('sy',.45,1.14);key('sy',1,1);
        key('sx',0,1);key('sx',.45,.89);key('sx',1,1);}
    }
    if(paths[0]?.builtin)config.profile=[];
    dismiss(false);
    edit(()=>{
      if(target){
        // Keep links, bindings, keys and the user's transform intact.
        Object.assign(target,config);
      }else{
        if(mesh){
          const id=uid('asset');
          config.asset=id;
          const asset={id,kind:'obj',name:name+'.obj',data:obj.data};
          scene.assets=[...scene.assets,asset];
          engine.assets.files.set(id,{...asset,mesh:obj.mesh});
        }
        addLayer({name,rx,ry,keys,...config,size:.64*Math.min(scene.width,scene.height),
          screen:!!engine.motion.cameras.length});
        if(mode==='grow')frame=frameFor(.37*dt);
      }
      if(!mesh)expanded.add('drawing3d');
    });
    if(!target&&mode!=='still'&&!hiddenMotion)start();
  }
  get('apply').onclick=()=>{try{applyDrawing();}catch(err){report(err);}};
  get('obj').onclick=()=>{
    try{
      const data=kind==='solid'?solid().data:T.toOBJ(T.profileMesh(renderer.motion,settings()));
      download((title||tabNames[kind])+'.obj',data,'text/plain');
    }catch(err){report(err);}
  };
  get('import').onclick=()=>get('file').click();
  get('file').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      if(f.size>4194304)throw new Error(L('Use an SVG under 4 MiB','Выбери SVG меньше 4 МиБ'));
      const text=await f.text();
      if(stopped)return;
      const next=T.svgDrawing(renderer.motion,text).paths;
      const name=f.name.replace(/\.svg$/i,'').slice(0,128);
      const list=kind==='solid'?next.map(p=>({points:flat(p),closed:true})):representative(next);
      use(list,name);
      get('hint').textContent=kind!=='solid'&&next.length>1?
        L('Using the longest path. Solid uses every contour.','Взят самый длинный путь. В режиме «Объём» видны все контуры.'):msg[kind];
      imported=next;fileName=name;
    }catch(err){if(!stopped)report(err);}
  };
  for(const b of $all('[data-volume]',dialog))b.onclick=()=>{if(kind!==b.dataset.volume)tab(b.dataset.volume);};
  for(const b of $all('[data-loft-color]',dialog))b.onclick=()=>{get('color').value=b.dataset.loftColor;update();};
  for(const id of ['pipe','depth','facets','ripple','color','material','closed'])get(id).oninput=update;
  get('add').onclick=()=>{add=!add;update();};
  get('clear').onclick=()=>use([],tabNames[kind]);
  get('undo').onclick=()=>back();get('redo').onclick=()=>back(false);
  get('spin').onclick=()=>enableSpin(!spin);
  get('reset').onclick=()=>{rx=kind==='lathe'?-14:-17;ry=kind==='solid'?-27:-21;enableSpin(false);pending=true;request();};
  document.addEventListener('keydown',historyKey,true);
  try{
    renderer=new T.Engine(view,{layers:[]},{software:engine.kind==='software',preserve:true});
    if(renderer.kind==='software')renderer.resize(480,480);
    tab(kind,false);
    enableSpin(false);
  }catch(err){mark(err.message,true);}
}
