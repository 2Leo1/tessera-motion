// A mask is a reference to an ordinary layer. Its geometry, keys and
// visibility are independent of any layers that use it for clipping.
function maskPanel(l){
  const options=scene.layers.filter(q=>q!==l && q.shape!=='camera');
  const source=options.find(q=>q.id===l.matte);
  const items=option('',tr('none'),!source)+options.map(q=>option(q.id,q.name,q===source)).join('');
  let ui=row('matte',dropdown('data-pick="matte"',items,tr('matte')));
  if(source){
    ui+=field('mask_mode')+slider('mask_mix')+
      row('maskVisible','<label class="screen-check"><input type="checkbox" data-meta="matteVisible" '+
        (source.enabled?'checked ':'')+(source.locked?'disabled ':'')+'>'+esc(L('Show layer','Показать слой'))+'</label>')+
      command('editMatte','edit',L('Edit mask layer','Изменить слой маски'));
  }else if(options.length){
    ui+='<p class="notice">'+esc(L('An unlocked source becomes a mask. Turn on Show layer to draw it too.',
      'Незакреплённый источник станет маской. Включи «Показать слой», чтобы видеть и его.'))+'</p>';
  }
  return ui+command('mattes','layers');
}
function pickMatte(l,id){
  l.matte=id;
  const source=scene.layers.find(q=>q.id===id);
  if(source&&!source.locked)source.enabled=false;
  expanded.add('masking');
}
function maskIdeas(){
  const target=selected();
  if(!target||target.locked||target.shape==='camera')return;
  const a=target.start,b=Math.min(scene.duration,target.end||scene.duration);
  if(b<=a){status(L('Move the clip inside the project first','Сначала перемести клип в пределы сцены'));return;}
  const d=b-a,w=scene.width,h=scene.height,r=Math.min(w,h),dia=Math.hypot(w,h),items=[];
  const id=uid('mask'),title=L('Mask','Маска');
  const modelFor=source=>{
    const visible={...target,enabled:true,matte:id,mask_mode:'alpha',mask_mix:1};
    return {...scene,layers:[...scene.layers.map(q=>q===target?visible:q),source]};
  };
  function add(name,props,channels,offset=.26){
    const keys=[];
    for(const [field,values] of Object.entries(channels)){
      for(const [p,v,ease='sine'] of values)keys.push({field,time:a+d*p,value:T.adjust(field,v),ease});
    }
    const source=T.layer({id,name:title+' · '+name,enabled:false,color:'#ffffff',end_color:'#ffffff',
      start:a,end:target.end,screen:true,...props,keys:keys.sort((l,r)=>l.time-r.time)});
    items.push({name,source,model:modelFor(source),begin:a,span:d,offset});
  }
  const trip=(initial,mid)=>[[0,initial],[.38,mid],[.68,mid],[1,initial]];
  const strip=1/12;
  add(L('Iris','Диафрагма'),{shape:'disc',size:r},{scale:trip(0,dia/r*1.03)},.17);
  add(L('Shutters','Жалюзи'),{shape:'rect',layout:'line',count:13,radius:w*.5,size:h,sy:1.04},
    {sx:trip(.001,strip*w/h*1.04)},.21);
  add(L('Type cutout','Трафарет'),{shape:'letters',size:Math.min(w*.246,h*.52),text:'OPEN',
    lettering:'hinge',extrusion:.06,overlap:.54},{typeset:trip(0,1)},.49);
  const n=14,step=w/n;
  add(L('Halftone','Растр'),{shape:'disc',count:n*n,layout:'grid',radius:(w-step)*.5,flatness:T.adjust('flatness',h/w),
    size:T.adjust('size',dia/n*1.05)},{size:trip(0,dia/n*1.05)},.17);
  add(L('Diagonal wipe','По диагонали'),{shape:'rect',size:Math.max(w,h),sx:1.8,sy:1.8,rz:-16},
    {x:trip(-Math.max(w,h)*1.95,0)},.23);
  add(L('Window','Окно'),{shape:'rect',size:r,bevel:.23,sy:.67},
    {sx:trip(.001,1.36),rz:[[0,90],[.52,-12],[1,90]],scale:trip(.2,1)},.53);
  cardsDialog(tr('mattes').replace(/…$/,''),items,{
    tag:'mattecard',info:target.name+' · '+L('Add a new animated mask. Edit its keys on a separate track.',
      'Появится новая маска с ключами на отдельной дорожке.'),
    activate:item=>{
      edit(()=>{
        const source=addLayer(item.source);
        sel=target.id;
        target.matte=source.id;target.mask_mode='alpha';target.mask_mix=1;
        target.enabled=true;
        expanded.add('masking');
        frame=frameFor(a+(hiddenMotion?item.offset*d:0));
      });
      if(!hiddenMotion)start();
    }
  });
}
