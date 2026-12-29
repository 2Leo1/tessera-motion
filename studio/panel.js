// Parameter ranges shown by the slider cover the useful part of each domain.
// The adjacent input supports the whole range, including negative time rates.
const manualMorph=new Set();
const ranges={x:[-960,960],y:[-540,540],z:[-1200,1200],size:[0,520],scale:[0,3],sx:[.01,5],sy:[.01,5],sz:[.01,5],
  arc_y:[-.6,.6],arc_z:[-.8,.8],radius:[0,960],count:[1,480],turns:[.1,12],speed:[-4,4],amount:[-2,2],spin:[-4,4],twist:[-8,8],
  phase:[0,1],shift:[-3,3],hue:[-180,180],stroke:[0,18],echoes:[0,12],shutter:[0,1.5],skip:[1,48],
  nib:[.001,.25],trace_span:[0,5],trace_length:[.01,3],trace_lift:[-480,480],
  contact_radius:[1,720],focus_x:[-960,960],focus_y:[-540,540],reach:[1,1200],magnet:[-1,1],p1:[0,1],p2:[0,1],p3:[0,1],p4:[0,1]};
for(const k of ['rx','ry','rz','tilt','turn','roll'])ranges[k]=[-180,180];
function group(id,content,all=false) {
  return '<details data-group="'+id+'" '+(expanded.has(id)?'open':'')+'><summary>'+esc(tr(id))+icon('down',15)+'</summary>'+
    '<fieldset '+(!all&&selected()?.locked?'disabled':'')+'>'+content+'</fieldset></details>';
}
function row(name,content,end='',id=name) {
  return '<div class="control" data-row="'+esc(id)+'"><span class="legend">'+esc(tr(name))+'</span><div class="values">'+content+'</div>'+end+'</div>';
}
function option(value,text,active) {
  return '<option value="'+esc(value)+'" '+(active?'selected':'')+'>'+esc(text)+'</option>';
}
function dropdown(data,options,title,glyph='') {
  return '<div class="select">'+(glyph?icon(glyph,14):'')+'<select '+data+' aria-label="'+esc(title)+'">'+options+'</select><i>'+icon('down',13)+'</i></div>';
}
function choices(group,value,array=C[group]) {
  return array.map(v=>option(v,optionLabel(group,v),v===value)).join('');
}
function field(name,title=name,glyph='') {
  const l=selected(),g=C.selectors[name];
  let values=C[g];
  if (name==='shape'){
    const asset=l.asset&&scene.assets.find(a=>a.id===l.asset)?.kind;
    const available={image:asset==='image',mesh:asset==='obj',solid:!!l.contours.length,sketch:!!l.cels.length,camera:false};
    values=values.filter(v=>v===l.shape||!Object.hasOwn(available,v)||available[v]);
  }
  const none=name==='target' && l.morph==='manual' && !l.mix && (l.target===l.layout || !manualMorph.has(l.id)) && !l.keys.some(k=>k.field==='mix');
  const ops=(name==='target'?option('',tr('none'),none):'')+choices(g,none?'':l[name],values);
  return row(title,dropdown('data-pick="'+name+'"',ops,tr(title),glyph),'',name);
}
function rangeFor(k,value) {
  const [,low,high]=C.controls[k];
  let [a,b]=ranges[k] || [low,high];
  if (k==='trace_start')b=scene.duration;
  if(k==='pose')b=Math.max(2,selected()?.cels.length+(selected()?.loop_cels?1:0)||2);
  if (k==='count') b=value>8192?65536:value>2048?16384:value>480?4096:480;
  return [Math.max(low,Math.min(a,value)),Math.min(high,Math.max(b,value))];
}
function keyAt(l,field,f=frame) {
  const idx=indexKeys(l);
  if(!idx.fields.has(field))return;
  if(!playing&&selectedKey&&frameFor(selectedKey.time)===f&&idx.index(selectedKey)>=0)
    return idx.find(field,selectedKey.time,0);
  return idx.find(field,f/scene.fps,.5/scene.fps-1e-10);
}
function currentValue(l,k) {
  const here=keyAt(l,k);
  if(here)return here.value;
  const p=engine.motion.at(l.id,previewTime(),true);
  return p && indexKeys(l).fields.has(k) ? T.adjust(k,+p[P[k]].toFixed(5)) : l[k];
}
function slider(k,caption=tr(k)) {
  const value=selected()[k], [a,b]=rangeFor(k,value),[,low,high,step]=C.controls[k];
  const title=esc(caption);
  return row(caption,'<input class="range" type="range" aria-label="'+title+'" data-field="'+k+'" min="'+a+'" max="'+b+'" step="'+step+'">'+
    '<input class="value" aria-label="'+title+' · '+tr('value')+'" data-field="'+k+'" type="number" step="'+step+'" min="'+low+'" max="'+high+'">',
    '<button type="button" class="knot" data-key="'+k+'">'+icon('diamond',14)+'</button>',k);
}
function sliders(...keys) { return keys.map(k=>slider(k)).join(''); }
function colorRow(name) {
  const color=selected()[name];
  return row(name,'<label class="color" style="--hue:'+color+'"><b></b><span>'+color.toUpperCase()+'</span>'+
    '<input type="color" value="'+color+'" data-color="'+name+'" aria-label="'+esc(tr(name))+'"></label>',
    '<button class="shuffle" data-random="'+name+'" '+attr('pick')+'>'+icon('shuffle',14)+'</button>');
}
function command(key,symbol,caption=tr(key),style='soft') {
  return '<button type="button" class="'+style+'" data-go="'+key+'">'+(symbol?icon(symbol,15):'')+esc(caption)+'</button>';
}
function uidOption(l) {
  const seen=new Set([l.id]), layers=scene.layers;
  let changed=true;
  while (changed) {
    changed=false;
    for (const q of layers) if (!seen.has(q.id) && seen.has(q.parent)) {
      seen.add(q.id); changed=true;
    }
  }
  return layers.filter(q=>!seen.has(q.id)).map(q=>option(q.id,q.name,l.parent===q.id)).join('');
}
function followControls(l) {
  const parent=scene.layers.find(q=>q.id===l.parent);
  return row('parent',dropdown('data-pick="parent"',option('',tr('parentOff'),!l.parent)+uidOption(l),tr('parent')))
    +(parent?row('pin','<input class="value full" type="number" min="1" max="65536" step="1" aria-label="'+tr('pin')+'" data-meta="pin" value="'+(l.pin+1)+'">'):'');
}
function bindingList(l) {
  let s='';
  for (let i=0;i<l.bindings.length;i++) {
    const b=l.bindings[i];
    s+='<button type="button" class="signal" data-binding="'+i+'">'+icon('wave',16)+'<span>'+
      esc(optionLabel('signals',b.source))+' → '+esc(tr(b.field))+'</span><small>'+esc(String(b.amount))+'</small></button>';
  }
  return s+command('bind','plus');
}
function animatedType(l){
  const show=l.lettering!=='none';
  return command('typeIdeas','spark')+field('lettering')+field('text_unit')+
    (show?sliders('typeset','overlap')+(l.lettering!=='typewriter'?slider('lift'):''):'');
}
function typeControls(l) {
  if(l.shape==='letters'){
    const params={extrusion:[.01,2],tracking:[-.06,1],leading:[1,3]};
    return '<textarea maxlength="16384" id="text-entry" aria-label="'+tr('contents')+'" rows="2">'+esc(l.text)+'</textarea>'+
      animatedType(l)+'<p class="muted">Signal Mono · 3D</p>'+
      Object.entries(params).map(([field,[min,max]])=>row(field,'<input type="range" class="range" min="'+min+'" max="'+max+
        '" step=".01" value="'+l[field]+'" data-type-setting="'+field+'" aria-label="'+esc(tr(field))+'">'+
        '<input type="number" class="value" min="'+min+'" max="'+max+'" step=".01" value="'+l[field]+
        '" data-type-setting="'+field+'" aria-label="'+esc(tr(field))+' · '+tr('value')+'">')).join('');
  }
  const fonts=['sans-serif','serif','monospace','system-ui','Georgia','Impact','Arial','Verdana','Trebuchet MS','Courier New'];
  if (!fonts.includes(l.font)) fonts.push(l.font);
  return '<textarea maxlength="16384" id="text-entry" aria-label="'+tr('contents')+'" rows="2">'+esc(l.text)+'</textarea>'+
      row('font',dropdown('data-pick="font"',fonts.map(f=>option(f,f,f===l.font)).join(''),tr('font')))+animatedType(l)+command('stamp','spark');
}
const filterPrograms=new Set(['fluted','plates','etch']);
const shaderTitle=k=>({
  fluted:L('Fluted glass','Рифлёное стекло'),plates:L('Print plates','Цветоделение'),etch:L('Plotter type','Плоттер'),
  silk:L('Silk','Шёлк'),bathysphere:L('Bathysphere','Батисфера'),interference:L('Interference','Интерференция'),
  tectonic:L('Terrain','Рельеф'),riso:L('Two inks','Две краски')
}[k]||optionLabel('',k));
// Optional metadata stays a GLSL comment. Labels are treated as plain text.
function shaderParameters(l){
  const supplied=/^\s*\/\/\s*@knobs\s+([^\r\n]+)/m.exec(l.source)?.[1];
  const labels=l.source ? supplied : ({
    silk:L('Folds|Spacing|Sheen|Thickness','Складки|Интервал|Отблеск|Толщина'),
    interference:L('Separation|Density|Drift|Spark','Разнос|Частота|Дрейф|Блики'),
    bathysphere:L('Lens|Frequency|Glint|Opacity','Линза|Частота|Блики|Плотность'),
    riso:L('Density|Ripples|Slip|Contrast','Частота|Волны|Сдвиг|Контраст'),
    tectonic:L('Terrain|Density|Width|Sway','Рельеф|Частота|Толщина|Размах'),
    fluted:L('Flutes|Bending|Prism|Depth','Грани|Изгиб|Спектр|Глубина'),
    plates:L('Pitch|Offset|Contrast|Paper','Шаг|Сдвиг|Контраст|Бумага'),
    etch:L('Grid|Ink|Color|Shadow','Сетка|Краска|Цвет|Тени')
  })[l.shader];
  const names=labels?.split('|')||[];
  return ['p1','p2','p3','p4'].map((k,i)=>slider(k,names[i]?.trim().slice(0,30)||tr(k))).join('');
}
function shaderControls(l) {
  const names=Object.keys(T.glsl).filter(s=>s.endsWith('.toy')).map(s=>s.slice(0,-4));
  const options=names.map(s=>option(s,shaderTitle(s),!l.source && s===l.shader)).join('');
  const images=scene.assets.filter(a=>a.kind==='image');
  const asset=option('',tr('none'),!l.asset)+images.map(a=>option(a.id,a.name,l.asset===a.id)).join('');
  const inputNames=option('off',tr('none'),!l.backdrop&&!l.asset)+option('below',tr('liveInput'),l.backdrop)+
    images.map(a=>option('asset-'+a.id,a.name,!l.backdrop&&l.asset===a.id)).join('');
  return row('shader',dropdown('data-pick="shader"',options+(l.source?option('custom',L('Custom','Свой'),true):''),tr('shader')))+
    row('Channel 0',dropdown('data-pick="channel"',inputNames,'iChannel0'))+
    (l.backdrop&&images.length?row('Channel 1',dropdown('data-pick="channel1"',asset,'iChannel1')):'')+
    command('texture','image')+command('editShader','shader')+
    (l.source && !shadeStore.has(l.source)?'<p class="notice">'+tr('shaderPermission')+'</p>':'')+shaderParameters(l);
}
function mapControls(l){
  if(!T.canMap(l))return '';
  const images=scene.assets.filter(a=>a.kind==='image');
  const list=option('',tr('none'),!l.decal)+images.map(a=>option(a.id,a.name,l.decal===a.id)).join('');
  return (images.length?row('decal',dropdown('data-pick="decal"',list,tr('decal'))):'')+
    command('decalImage','image')+(l.decal?'<p class="notice">'+
    L('The layer color tints this texture. White preserves the image colors.','Цвет слоя тонирует текстуру. Белый сохраняет её исходные цвета.')+'</p>':'');
}
let lastInspectorId='';
function depthAvailable(l){
  return !l.matte&&!['camera','shader'].includes(l.shape);
}
function sharedControls(l){
  if(!depthAvailable(l))return '';
  const row=engine.motion.byId.get(l.id);
  const siblings=l.shared_depth&&row?.depthGroup?
    scene.layers.filter(q=>engine.motion.byId.get(q.id)?.depthGroup===row.depthGroup).length:0;
  const title=tr('depthHint');
  const current=siblings>1?L('Depth shared by '+siblings+' layers.','Общая глубина у '+siblings+' слоёв.'):
    L('Enable this on adjacent layers to let them pass around each other.',
      'Включи на соседних слоях, чтобы предметы могли проходить друг перед другом.');
  return '<label class="depth-check" title="'+esc(title)+'"><input type="checkbox" data-meta="shared_depth" '+
    (l.shared_depth?'checked':'')+'>'+icon('cube3d',15)+tr('shared_depth')+'</label>'+
    (l.shared_depth?'<p class="muted depth-hint">'+current+'</p>':'');
}
function inspect() {
  const l=selected();
  if (!l) {
    const start=(key,symbol,title,hint)=>'<button type="button" class="soft first-tools" data-go="'+key+'">'+
      icon(symbol,17)+'<span>'+esc(title)+'<small>'+esc(hint)+'</small></span></button>';
    panel.innerHTML='<div class="empty"><div class="row"><h3>'+L('Start with a layer','Начни со слоя')+'</h3>'+
      btn('collapse','close')+'</div>'+
      start('pen','pen',L('Fly a comet','Запустить комету'),L('Draw its flight path on the canvas.','Нарисуй путь на холсте.'))+
      start('newType','text',L('Animate a title','Оживить надпись'),L('Type a few words and pick an entrance.','Введи текст и выбери эффект.'))+
      start('newInk','nib',L('Animate a drawing','Оживить рисунок'),L('Draw two poses and blend them.','Нарисуй две позы и соедини их.'))+
      start('newDrawing','cube3d',L('Draw in 3D','Рисовать в 3D'),L('Turn a stroke into a sculpture.','Преврати линию в объём.'))+
      command('timeBrush','timeBrush',L('Paint a wave','Нарисовать волну'))+
      command('newParticles','spark')+command('new3d','box')+
      command('layer','plus',L('More layers…','Другие слои…'))+'</div>';
    return;
  }
  const pos=lastInspectorId===l.id ? panel.scrollTop : 0;
  lastInspectorId=l.id;
  const header='<div class="title row"><div class="cluster"><span class="icon" style="color:'+l.color+'">'+icon(glyph(l),16)+'</span>'+
    '<button data-go="rename" '+attr('rename')+'><span>'+esc(l.name)+'</span></button></div><div class="cluster">'+
    btn('organize','layers',16)+(l.locked?btn('unlock','lock',14):'')+btn('more','more')+btn('collapse','close')+'</div></div>';
  const type=l.shape==='text'||l.shape==='letters',shader=l.shape==='shader';
  if (type) expanded.add('text');
  if (shader) expanded.add('shader');
  const geometry=field('shape','shape',glyph(l))+slider('size')+slider('count')+colorRow('color');
  const matrix=field('layout','arrange','grid')+slider('radius')+field('target')+
    ((l.morph!=='manual'||l.mix||manualMorph.has(l.id)||l.keys.some(k=>k.field==='mix')) ? field('morph')+
      (l.morph==='manual'?slider('mix'):'')+field('sweep')+sliders('stagger','arc_y','arc_z') : '')+
    (l.layout==='path'||l.target==='path'?command('sculpt','path'):'');
  const moving=field('motion','motionName','wave')+sliders('speed','amount','echoes');
  const fixed=row('screen','<label class="screen-check"><input type="checkbox" data-meta="screen" '+(l.screen?'checked':'')+'>'+
    esc(L('Ignore camera','Без камеры'))+'</label>');
  const common=l.shape==='camera'?[
    group('shot',command('viewPath','camera')+sliders('scale','x','y','z','rx','ry','rz')+followControls(l)+
      '<p class="notice">'+esc(L('The top active camera sets the view. Trim its clip to cut to another camera.','В кадре верхняя активная камера. Укороти её клип для переключения.'))+'</p>'),
    group('motion',field('motion','motionName','wave')+sliders('radius','amount','speed','phase','turns','spin')),
    group('stack',stackList(l)),group('bindingTitle',bindingList(l)),group('timing',timingRows(l)),group('fx',fxControls(),true)
  ]:[
    group('geometry',geometry+(exportableMesh(l)&&!['tube','lathe','solid'].includes(l.shape)?command('exportMesh','download'):'')+sharedControls(l)),
    l.shape==='sketch'?group('inkTitle',command('editInk','nib',tr('editInk')+' · '+l.cels.length)+
      (l.cels.length>1?slider('pose')+(l.loop_cels?'<div id="cel-counter"></div>':''):'')+sliders('nib','pointed','growth')):'',
    ['lathe','tube','solid'].includes(l.shape)?group('drawing3d',command('editDrawing','pen')+
      (l.shape==='tube'?slider('pipe')+(l.profile.length>=9?row('profile_closed','<input type="checkbox" aria-label="'+
        tr('profile_closed')+'" data-meta="profile_closed" '+(l.profile_closed?'checked':'')+'>'):''):'')+
      (l.shape==='solid'?slider('sz',L('Thickness ×','Толщина ×')):sliders('growth','ripple','facets'))+
      field('motion','motionName','wave')+sliders('speed','phase')+command('exportMesh','download')):'',
    l.shape==='image'?group('warpTitle',warpPanel(l)):'', type?group('text',typeControls(l)):'',shader?group('shader',shaderControls(l)):'',
    l.simulation!=='none'?group('physics',labPanel(l)):'',
    l.trace.length?group('timeBrush',tracePanel(l)):'',
    l.contact?group('contactTitle',contactPanel(l)):'',
    l.matte?group('masking',maskPanel(l)):'',
    group('layout',matrix),group('motion',moving+(!l.trace.length&&l.shape!=='shader'?command('paintTime','timeBrush'):'')),
    l.simulation==='none'?group('physics',labPanel(l)):'',group('stack',stackList(l)),
    group('transform',alignmentTools()+sliders('x','y','z','scale','rz','rx','ry','opacity')+followControls(l)+fixed),
    group('colorTitle',colorRow('end_color')+field('palette')+field('material')+mapControls(l)+field('blend')+
      sliders('hue','shift','shine','glow')+command('accent','palette')),
    l.contact?'':group('contactTitle',contactPanel(l)),
    l.matte?'':group('masking',maskPanel(l)),
    group('links',field('links')+sliders('stroke','skip','reveal','bevel')),
    group('advanced',sliders('turns','flatness','depth','scatter','phase','spread','pulse','taper','mix')+
      row('Seed','<input type="number" class="value full" data-meta="seed" min="0" max="4294967295" aria-label="Seed" value="'+l.seed+'">')),
    group('instancePose',sliders('sx','sy','sz','tilt','turn','roll','spin','fan','twist')),
    group('trailTitle',row('loop','<label class="screen-check"><input type="checkbox" data-meta="wrap_trails" '+(l.wrap_trails?'checked':'')+'>'+
      esc(L('Wrap trails','Замкнуть следы'))+'</label>')+sliders('shutter','falloff','magnet','reach','focus_x','focus_y')),
    group('path',command('pen','pen',tr('draw'))+command('sculpt','spark')+
      (l.path.length?row('track','<input type="checkbox" aria-label="'+tr('track')+'" data-meta="track" '+(l.track?'checked':'')+'>')+
        slider('path_t')+command('clearPath','trash',tr('clearPath'), 'soft destructive'):'')+slider('reveal')),
    group('bindingTitle',bindingList(l)),
    group('timing',timingRows(l)),group('fx',fxControls(),true)
  ];
  panel.innerHTML=header+common.join('');
  for (const d of $all('details',panel)) d.ontoggle=()=>{
    if(!d.isConnected)return;
    d.open?expanded.add(d.dataset.group):expanded.delete(d.dataset.group);
    updateControls();
  };
  panel.scrollTop=pos;
  updateControls();
}
function timingRows(l) {
  return ['start','end'].map(k=>row(k==='start'?'in':'out','<input type="number" class="value full" min="0" step="0.001" data-meta="'+k+
    '" aria-label="'+tr(k==='start'?'in':'out')+'" value="'+(l[k]|| (k==='end'?scene.duration:0))+'">')).join('');
}
const fxRange={bloom:[3,.01],fringe:[40,.1],grain:[1,.01],vignette:[2,.01],mirror:[16,1]};
function fxControls() {
  return Object.entries(fxRange).map(([k,[max,step]])=>row(k,
    '<input type="range" class="range" data-fx="'+k+'" min="0" max="'+max+'" step="'+step+'" value="'+scene[k]+'" aria-label="'+tr(k)+'">'+
    '<input type="number" class="value" data-fx="'+k+'" min="0" max="'+max+'" step="'+step+'" value="'+scene[k]+'" aria-label="'+tr(k)+' · '+tr('value')+'">')).join('');
}
function progress(bar,value) {
  const min=+bar.min,max=+bar.max;
  bar.style.setProperty('--progress',clamp(100*(value-min)/(max-min||1),0,100)+'%');
}
function updateControls() {
  const l=selected();
  if (!l) return;
  const v=engine.motion.at(l.id,previewTime(),true);
  for (const row of $all('details[open] [data-row]',panel)) {
    const name=row.dataset.row;
    if (!C.controls[name]) {
      const solid=row.querySelector('input[type=range][data-type-setting]');
      if(solid)progress(solid,l[name]);
      const fx=row.querySelector('input[type=range][data-fx]');
      if(fx)progress(fx,scene[name]);
      continue;
    }
    const bar=row.querySelector('.range'), input=row.querySelector('.value'),knot=row.querySelector('.knot');
    if (!bar || !input || !knot) continue;
    const curve=indexKeys(l).fields.has(name);
    const here=curve?keyAt(l,name):null;
    const active=!!here;
    const value=+(here?here.value:curve&&v?v[P[name]]:l[name]).toFixed(4);
    if (document.activeElement!==bar) {
      // Keep sub-step values visible after precision edits and key interpolation.
      if (value<+bar.min || value>+bar.max) [bar.min,bar.max]=rangeFor(name,value);
      const step=C.controls[name][3],ticks=(value-(+bar.min))/step;
      bar.step=Math.abs(ticks-Math.round(ticks))<1e-6 ? String(step) : 'any';
      bar.value=String(value);
    }
    if(name==='pose'&&l.loop_cels){
      const counter=el('cel-counter');
      const p=Math.max(0,(l.hold_cels?Math.floor(value+.000004):Math.round(value))-1);
      const n=l.cels.length;
      const label=tr('pose')+' '+(p%n+1)+' / '+n+' · '+L('Cycle ','Круг ')+(Math.floor(p/n)+1);
      if(counter&&counter.textContent!==label)counter.textContent=label;
    }
    progress(bar,value);
    if (document.activeElement!==input) input.value=String(value);
    input.classList.toggle('marked',active);
    knot.classList.toggle('linked',curve);
    knot.classList.toggle('live',active);
    const title=tr(active?'delKey':'addKey')+' · '+tr(name);
    knot.title=title;knot.setAttribute('aria-label',title);
    knot.setAttribute('aria-pressed',String(active));
  }
}
function setField(name,number) {
  const l=selected();
  if (!l || l.locked) return false;
  const value=T.adjust(name,number);
  const active=keyAt(l,name);
  const keyed=!!active || l.keys.some(k=>k.field===name);
  if (!keyed && !autoKey) {
    // When contacts are already aligned, preserve them across a density edit.
    const fit=(name==='radius'||name==='count') && ballFit(l);
    l[name]=value;
    if(fit)l.size=labSize(l);
    return false;
  }
  if (!keyed && cursorTime()>l.start) l.keys.push({field:name,time:l.start,value:l[name],ease:'smooth'});
  if (active) active.value=value;
  else l.keys.push({field:name,time:cursorTime(),value,ease:'smooth'});
  return true;
}
function removeKey(l,key) {
  if(!key||!l||l.locked||!l.keys.includes(key))return;
  l.keys=l.keys.filter(k=>k!==key);
  if(!l.keys.some(k=>k.field===key.field))l[key.field]=key.value;
  selectedKey=null;
}
function toggleKey(name) {
  const l=selected();
  if(!l || l.locked) return;
  pause();
  const here=keyAt(l,name);
  edit(()=>{
    if (here) {
      removeKey(l,here);
    } else {
      const k={field:name,time:cursorTime(),value:currentValue(l,name),ease:'smooth'};
      l.keys.push(k);
      selectedKey=k;
    }
    l.keys.sort((a,b)=>a.time-b.time);
  });
}
function applyChoice(k,value) {
  const l=selected();
  if (!l || l.locked) return;
  edit(()=>{
    if(k==='contact')return pickBrush(l,value);
    if(k==='matte')return pickMatte(l,value);
    if (k==='target') {
      if (!value) {
        l.target=l.layout;l.morph='manual';l.mix=0;manualMorph.delete(l.id);
      } else {
        l.target=value;manualMorph.add(l.id);
        if(l.morph==='manual' && !l.mix && !l.keys.some(q=>q.field==='mix')) l.morph='cycle';
      }
      return;
    }
    if (k==='morph'&&value==='manual')manualMorph.add(l.id);
    if(k==='channel'){
      l.backdrop=value==='below';
      if(value!=='below')l.asset=value.slice(6);
      return;
    }
    if(k==='channel1'){l.asset=value;return;}
    if (k==='lettering' && value!=='none') {
      if(!l.keys.some(key=>key.field==='typeset')&&!l.bindings.some(b=>b.field==='typeset')){
        const item=letterPreset(l,value,'in');
        if(item){
          Object.assign(l,item.layer);
          selectedKey=null;
          pause();
          frame=frameFor(item.begin+item.span*.67);
          return;
        }
      }
      if(value==='typewriter' && l.overlap===.56)l.overlap=0;
      else if(value!=='typewriter' && l.lettering==='typewriter' && !l.overlap)l.overlap=.56;
    }
    if (k==='shape') {
      if(value==='shader' && l.shape==='mesh')l.asset='';
      if (value==='shader' && l.shape!=='shader') {l.size=scene.height;l.sx=scene.width/scene.height;l.sy=1;l.count=1;}
      if (C.shapes.indexOf(value)>=8 && C.shapes.indexOf(value)<=17 && l.material==='flat') {
        l.material='satin';
        if (!l.tilt && !l.turn) {l.tilt=-22;l.turn=31;}
      }
      if (value==='tube'||value==='lathe') {
        if(l.material==='flat')l.material='satin';
        if(l.count>12){l.count=1;l.layout='single';}
        expanded.add('drawing3d');
      }
      if (value==='text') {l.sx=1;l.sy=1;l.size=128;}
      if (value==='letters'){
        l.sx=1;l.sy=1;l.size=128;
        if(l.material==='flat')l.material='satin';
        if(l.count>12){l.count=1;l.layout='single';}
      }
    }
    if (k==='shader') {
      if(value==='custom')return;
      l.source='';
      if(filterPrograms.has(value)&&!l.asset){checkSpace(l,true);l.backdrop=true;l.screen=true;}
    }
    if (k==='layout' && value!=='single' && l.count===1 && !l.keys.some(q=>q.field==='count')) {
      l.count=48;l.size=Math.min(32,l.size);
    }
    if(k==='simulation') {
      expanded.add('physics');
      if(value!=='none' && l.count===1 && !l.keys.some(q=>q.field==='count') && !l.bindings.some(q=>q.field==='count')){
        const preset=labPreset(value);
        l.count=preset.count;
        l.radius=preset.radius;
        l.size=Math.min(l.size,preset.size);
        if(preset.links&&l.links==='none'){l.links=preset.links;l.stroke=preset.stroke;}
      }
    }
    if (k==='parent')l.pin=0;
    l[k]=value;
  });
}
panel.addEventListener('focusin',e=>{
  if (e.target.dataset.field && (autoKey||selected()?.keys.some(k=>k.field===e.target.dataset.field))) pause();
});
panel.addEventListener('input',e=>{
  const l=selected(),a=e.target,d=a.dataset;
  if (!l || busy || (l.locked && !d.fx))return;
  if((l.shape==='letters'||(l.shape==='text'&&l.lettering!=='none'))&&(d.typeSetting||a.id==='text-entry')){
    const field=d.typeSetting||'text';
    if(field!=='text'&&!Number.isFinite(a.valueAsNumber))return;
    if(!['text','extrusion','tracking','leading'].includes(field))return;
    capture();
    const before=l[field];
    l[field]=field==='text'?a.value:clamp(a.valueAsNumber,+a.min,+a.max);
    try {engine.assets.prepareType(scene,engine.motion);}
    catch(err){l[field]=before;a.value=String(before);report(err);return;}
    if(field!=='text'){
      for(const b of $all('[data-type-setting="'+field+'"]',panel))if(b!==a)b.value=String(l[field]);
      updateControls();
    }
    invalidate();return;
  }
  if (d.field || d.fx) {
    if (a.value==='' || !Number.isFinite(a.valueAsNumber)) return;
    capture();
    if (d.fx) {
      scene[d.fx]=clamp(a.valueAsNumber,0,+a.max);
      if (d.fx==='mirror') scene[d.fx]=Math.round(scene[d.fx]);
      for (const b of $all('[data-fx="'+d.fx+'"]',panel)) if (b!==a)b.value=String(scene[d.fx]);
    } else {
      if (setField(d.field,a.valueAsNumber)) { if(!engine.motion.patchKeyValue(l))arrange(); }
      else engine.motion.patch(l);
    }
    updateControls();
    invalidate();
  } else if (d.color || a.id==='text-entry') {
    capture();
    if (d.color) {
      l[d.color]=a.value;
      a.parentNode.style.setProperty('--hue',a.value);
      a.parentNode.querySelector('span').textContent=a.value.toUpperCase();
      engine.motion.patch(l);
    } else l.text=a.value;
    invalidate();
  }
});
panel.addEventListener('change',e=>{
  const a=e.target,l=selected(),d=a.dataset;
  if (!l||busy) return;
  if (d.pick) return applyChoice(d.pick,a.value);
  if (d.meta) {
    if (a.type==='number'&&!Number.isFinite(a.valueAsNumber)) { inspect();return; }
    edit(()=>{
      const k=d.meta,v=a.valueAsNumber;
      if(k==='screen')checkSpace(l,a.checked);
      if (k==='shared_depth'||k==='profile_closed'||k==='track'||k==='screen'||k==='wrap_trails'||k==='trace_loop'||k==='contact_depth')l[k]=a.checked;
      if(k==='contact_pin')l.contact_pin=clamp(Math.round(v)-1,0,65535);
      if(k==='matteVisible'){
        const source=scene.layers.find(q=>q.id===l.matte);
        if(source&&!source.locked)source.enabled=a.checked;
      }
      if (k==='lab_auto'){
        if(!a.checked && !l.keys.some(q=>q.field==='lab_time') && !l.bindings.some(q=>q.field==='lab_time')){
          l.lab_time=clamp((previewTime()-l.start)/((l.end||scene.duration)-l.start),0,1);
        }
        l.lab_auto=a.checked;
      }
      if (k==='seed')l.seed=clamp(Math.round(v),0,4294967295);
      if (k==='pin') l.pin=clamp(Math.round(v)-1,0,65535);
      if (k==='start')l.start=clamp(v,0,Math.max(0,Math.min(scene.duration,l.end||scene.duration)-1/scene.fps));
      if (k==='end') l.end=v>=scene.duration?0:Math.max(v,l.start+1/scene.fps);
    });
    return;
  }
  if (d.field) {
    a.value=String(currentValue(l,d.field));
    const r=a.closest('.control').querySelector('.range');
    [r.min,r.max]=rangeFor(d.field,+a.value);
  }
  if (d.fx) a.value=String(scene[d.fx]);
  if (d.typeSetting)a.value=String(l[d.typeSetting]);
  commit();
  if (d.color) arrange();
  updateControls();
});
panel.addEventListener('dblclick',e=>{
  const row=e.target.closest('.control');
  if (!row || !e.target.closest('.legend') || !C.controls[row.dataset.row])return;
  const k=row.dataset.row;
  edit(()=>setField(k,C.controls[k][0]));
});
// Camera recipes produce ordinary, editable keys. Replacing a recipe is one undo.
function cameraMove(key) {
  const l=selected();
  if (!l || l.locked || l.shape!=='camera')return;
  pause();
  const a=l.start,b=l.end||scene.duration;
  const travel=scene.width*.165;
  const shot={
    orbitShot:{ry:[0,360]}, panShot:{x:[-travel,travel],ry:[-10,10]},
    pushShot:{scale:[.85,1.3]},stillShot:{}
  }[key];
  edit(()=>{
    const fields=['x','y','z','rx','ry','rz','scale'];
    l.keys=l.keys.filter(k=>!fields.includes(k.field));
    for (const f of fields) l[f]=C.controls[f][0];
    for (const [field,[start,end]] of Object.entries(shot)) {
      l.keys.push({field,time:a,value:start,ease:key==='orbitShot'?'linear':'sine'},
                  {field,time:b,value:end,ease:'linear'});
    }
    selectedKey=null;frame=frameFor(a);
  });
  if(key!=='stillShot'&&!hiddenMotion)start();
}
