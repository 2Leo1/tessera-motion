// Any visible or hidden layer can be a brush. Store only its id, so
// animating the brush later automatically changes the reaction.
function contactPanel(l){
  const list=scene.layers.filter(q=>q!==l && q.shape!=='camera' && q.screen===l.screen);
  const brush=list.find(q=>q.id===l.contact);
  const items=option('',tr('none'),!brush)+list.map(q=>option(q.id,q.name,q===brush)).join('');
  let ui=row('contact',dropdown('data-pick="contact"',items,tr('contact')));
  if(brush){
    const multi=brush.count>1||brush.keys.some(k=>k.field==='count')||brush.bindings.some(b=>b.field==='count');
    if(multi)ui+=row('contact_pin','<input class="value full" type="number" min="1" max="65536" step="1" aria-label="'+
      esc(tr('contact_pin'))+'" data-meta="contact_pin" value="'+(l.contact_pin+1)+'">');
    ui+=field('contact_mode')+sliders('contact_radius','contact_time','contact_delay','contact_mix')+
      row('contact_depth','<label class="screen-check"><input type="checkbox" data-meta="contact_depth" '+
        (l.contact_depth?'checked':'')+'>'+esc(L('Include Z','Учитывать Z'))+'</label>')+
      command('editBrush','edit');
    if(l.contact_mode==='drag'&&l.contact_time===0)
      ui+='<p class="notice">'+L('Raise Trail above zero to follow the brush.','Увеличь длину следа, чтобы увлечь частицы за кистью.')+'</p>';
  }else{
    ui+='<p class="notice">'+esc(L('Move a brush through this layer. Each copy reacts as the brush passes.',
      'Проведи объектом через этот слой. Каждая копия отреагирует на движение кисти.'))+'</p>';
  }
  return ui+command('contactIdeas','spark');
}
function pickBrush(l,id){
  l.contact=id;l.contact_pin=0;
  expanded.add('contactTitle');
}
function checkSpace(l,screen){
  if(l.screen===screen)return;
  if(l.contact||scene.layers.some(q=>q.contact===l.id)){
    throw new Error(L('Disconnect the brush in Contact trail before changing camera space.',
      'Сначала отключи кисть в разделе «След влияния», затем измени режим камеры.'));
  }
}
function contactCard(mode,i,target,sourceId){
  const w=scene.width,h=scene.height,u=Math.min(w,h);
  const start=target?.start||0,end=target?.end||scene.duration,d=Math.min(scene.duration,end)-start;
  const r=d>0?Math.max(.01,d):scene.duration,screen=target?.screen??!!engine.motion.cameras.length;
  const cx=target?.x||0,cy=target?.y||0,z=target?.z||0;
  const dx=Math.min(.35*w,.66*u),dy=Math.min(.27*h,.38*u);
  const cycles=Math.max(1,Math.min(96,Math.round(r/5)));
  const wave=(field,amount,rate,phase=0)=>({field,source:'sine',amount,rate:cycles*rate,phase});
  // The number of oscillations is integral. Matching endpoints allow an
  // optional cyclic trail even when the source has keys on several axes.
  const paths=[
    [wave('x',dx,1),wave('y',dy,2)],
    [wave('x',dx,1,.25),wave('y',dy,1)],
    [wave('x',dx*.84,1),wave('y',dy*.9,3,.25)],
    [wave('x',dx,2),wave('y',dy,1,.25)],
    [wave('x',dx*.93,1,-.16),wave('y',dy*.77,2)],
    [wave('x',dx,1),wave('y',dy,2,.19)]
  ];
  const color=['#ffaf62','#f7eed2','#fd684f','#ffb674','#ff795f','#f6df89'][i];
  const brush=T.layer({id:sourceId,name:L('Brush','Кисть')+' · '+optionLabel('contacts',mode),
    shape:'disc',color,end_color:color,size:u*.028,x:cx,y:cy,z,start,end:target?.end||0,
    echoes:13,shutter:Math.min(.22,r*.04),falloff:.85,wrap_trails:true,screen,bindings:paths[i]});
  const styles=[
    {shape:'disc',layout:'phyllotaxis',color:'#36c1c6',end_color:'#5647ff',size:.009,spin:1,shift:1,pulse:.22,spread:3},
    {shape:'disc',color:'#ef9970',end_color:'#dc486c',size:.004,links:'grid',stroke:u*.0014},
    {shape:'cube',layout:'phyllotaxis',color:'#b7eddf',end_color:'#4573a9',size:.022,material:'satin',tilt:27,turn:33,roll:28},
    {shape:'diamond',layout:'spiral',turns:22,color:'#6030ce',end_color:'#0c6684',size:.015,sy:1.3,fan:1},
    {shape:'disc',layout:'hilbert',color:'#69d8c6',end_color:'#fbe79d',size:.005,links:'chain',stroke:u*.004},
    {shape:'rect',layout:'spiral',turns:21,color:'#ef9586',end_color:'#8742a7',size:.016,sy:1.56,bevel:.1,fan:1,roll:35}
  ];
  const style=styles[i];
  const cols=[78,46,23,36,64,43][i];
  const field=T.layer({id:uid('react'),name:optionLabel('contacts',mode),layout:'grid',screen,
    radius:.43*w,flatness:T.adjust('flatness',.94*h/w),count:cols*cols,wrap_trails:true,
    ...style,size:T.adjust('size',Math.max(1,style.size*u)),stroke:T.adjust('stroke',style.stroke??2),
    sx:T.adjust('sx',Math.max(.3,Math.min(3,w/h))*.66)});
  const radius=u*[.233,.25,.22,.28,.39,.28][i];
  const props={enabled:true,contact:sourceId,contact_mode:mode,contact_pin:0,contact_depth:false,
    contact_mix:1,contact_radius:T.adjust('contact_radius',radius),
    contact_time:Math.min(4,[.18,.18,.12,.19,.39,.27][i]*r/cycles),contact_delay:0};
  // Keep existing spatial animation. A recipient can be re-painted by
  // selecting a different source without touching any of its keys.
  const recipient={...(target||field),...props};
  const layers=target?scene.layers.map(l=>l===target?recipient:l):[...scene.layers,recipient];
  const model={...scene,layers:[...layers,brush]};
  return {name:optionLabel('contacts',mode),model,brush,recipient,begin:start,span:r,offset:[.14,.17,.22,.33,.31,.16][i]};
}
function contactIdeas(onto=false){
  const l=selected(),canUse=l&&!l.locked&&l.shape!=='camera'&&l.start<scene.duration;
  const target=canUse&&onto?l:null;
  if(scene.layers.length+(target?1:2)>1024)throw new RangeError(L('Layer limit reached','Все 1024 слоя заняты'));
  const sourceId=uid('brush');
  const items=C.contacts.map((key,i)=>contactCard(key,i,target,sourceId));
  const tabs='<div class="idea-tabs"><button id="trail-pair" class="'+(target?'':'on')+'">'+
    L('Brush and field','Кисть и поле')+'</button><button id="trail-existing" class="'+(target?'on':'')+'" '+
    (canUse?'':'disabled')+'>'+L('On selection','На выбранный слой')+'</button></div>';
  const hint=target?target.name+' · '+L('Add a moving brush. Each copy reacts at its own center.',
    'Добавится подвижная кисть. Реакция зависит от центра каждой копии.'):
    L('Add two linked layers. Change the brush to redraw the trail.',
      'Появятся два связанных слоя. Измени движение кисти, и след перестроится.');
  cardsDialog(tr('contactTitle'),items,{tag:'trailcard',info:hint,tabs,activate:item=>{
    edit(()=>{
      const receiver=target||addLayer({...item.recipient,contact:''});
      const source=addLayer(item.brush);
      if(target)Object.assign(receiver,item.recipient);
      receiver.contact=source.id;
      expanded.add('contactTitle');sel=receiver.id;selectedKey=null;
      frame=frameFor(item.begin+item.span*item.offset);
    });
    revealLayer();
    panel.querySelector('[data-group="contactTitle"]')?.scrollIntoView({block:'nearest'});
    if(!hiddenMotion)start();
  }});
  el('trail-pair').onclick=()=>contactIdeas(false);
  el('trail-existing').onclick=()=>contactIdeas(true);
}
