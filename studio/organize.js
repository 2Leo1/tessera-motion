// A non-modal view of the existing paint stack. Selecting a folder changes
// neither z order nor transforms. Auditions never enter project snapshots.
let organizer=null;
function layerKeywords(l){
  const ru=field=>optionRU[C.selectors[field]]?.split('|')[C[C.selectors[field]].indexOf(l[field])]||'';
  return [l.folder,l.shape,l.motion,l.layout,l.material,ru('shape'),ru('motion'),ru('layout'),
    l.shape==='text'||l.shape==='letters'?l.text:'',
    l.contact?'contact brush wake water вода след кисть волна':'',
    l.shared_depth?'3d depth shared общая глубина':'',
    l.matte?'mask matte маска':'',l.parent?'parent связь родитель':'',
    l.trace.length?'time brush trace кисть времени ритм':'',
    l.warp.length?'pins warp деформация булавки':'',
    ...l.mods.map(m=>m.kind),...l.bindings.map(s=>s.source)].join(' ');
}
function closeOrganizer(reFocus=false){
  if(!organizer)return;
  organizer.dispose();
  organizer=null;
  engine.motion.only=null;
  panel.inert=false;
  invalidate();
  if(reFocus){
    const focusTarget=el('tracks').querySelector('[data-go="organize"]');
    (focusTarget||matte).focus({preventScroll:true});
  }
}
function browseLayers(){
  if(organizer||busy)return;
  commit();closePop();
  if(document.body.classList.contains('focus')){
    document.body.classList.remove('focus');
    byAction('focus').classList.remove('on');place();
  }
  const root=el('organizer'),step=50;
  panel.inert=true;
  const label=L('Name, type, #number…','Имя, тип, #номер…');
  const hint=L('Check layers for group edits','Отметь слои для общей правки');
  const bulkLabel=L('Select all matches','Отметить все найденные');
  const linked=L('Select connected layers','Выбрать связанные слои');
  const soloHint=L('Preview only checked layers until you close this panel','Показывать отмеченные до закрытия панели');
  const button=(key,symbol,title,caption='')=>'<button data-org="'+key+'" title="'+esc(title)+'" aria-label="'+esc(title)+'">'+
    (symbol?icon(symbol,16):'')+esc(caption)+'</button>';
  root.innerHTML='<header class="row"><strong id="organize-title">'+esc(tr('layers'))+
    '</strong><span id="org-count" aria-live="polite"></span><span class="spacer"></span>'+button('done','close',tr('close'))+
    '</header><div class="org-fields"><div class="org-input">'+icon('search',15)+
    '<input id="org-query" type="search" autocomplete="off" placeholder="'+esc(label)+'" aria-label="'+esc(label)+
    '" role="combobox" aria-controls="org-list" aria-expanded="true" aria-haspopup="grid"></div>'+
    '<div class="org-filters"><label title="'+esc(bulkLabel)+'"><input type="checkbox" id="org-all" aria-label="'+esc(bulkLabel)+'"></label>'+
    dropdown('id="org-filter"','',L('Layer filter','Фильтр слоёв'))+
    button('depth','cube3d',tr('depthHint'))+button('paint','timeBrush',tr('timeBrush'))+button('linked','branches',linked)+'</div></div>'+
    '<div id="org-scroll"><div id="org-list" role="grid" aria-label="'+esc(tr('layers'))+'" aria-multiselectable="true"></div>'+
    '<p class="org-no muted" hidden></p></div>'+
    '<footer><div class="row"><small id="org-selection" aria-live="polite"></small>'+
    button('none','close',L('Clear selection','Снять выделение'))+'</div>'+
    '<div class="org-actions">'+button('solo','only',soloHint,tr('solo'))+
    button('folder','folder',tr('folder'),tr('folder'))+button('visibility','eye',tr('visibility'))+
    button('lock','lock',tr('lock'))+button('copy','duplicate',tr('copy'))+button('remove','trash',tr('remove'))+'</div></footer>';
  root.hidden=false;
  const field=el('org-query'),filter=el('org-filter'),all=el('org-all');
  const list=el('org-list'),scroll=el('org-scroll'),empty=root.querySelector('.org-no');
  const btn=k=>root.querySelector('[data-org="'+k+'"]');
  const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[_·|]/g,' ').trim();
  let marked=new Set(),rows=[],records=[],active=0,anchor='',solo=false,folders=[];
  let windowStart=-1,windowEnd=-1;
  const selectedRows=()=>scene.layers.filter(l=>marked.has(l.id));
  const sources=l=>[l.parent,l.matte,l.contact].filter(Boolean);
  function rebuild(){
    const lookup=new Map(scene.layers.map(l=>[l.id,l]));
    const targets=new Set(scene.layers.flatMap(sources));
    records=scene.layers.map((l,i)=>{
      const names=sources(l).map(k=>lookup.get(k)?.name||k).join(' · ');
      return {l,index:i+1,names,linked:targets.has(l.id)||!!sources(l).length,
        text:normalize([l.name,names,layerKeywords(l)].join(' '))};
    }).reverse();
    const prev=filter.value;
    const items=[['',L('All layers','Все слои')],['keyed',L('Keyframes','С ключами')],['depth',tr('shared_depth')],
      ['linked',L('Connected','Связанные')],['hidden',L('Hidden','Скрытые')],
      ['locked',L('Locked','Закреплённые')],['free',L('No folder','Без папки')]];
    folders=[...new Set(scene.layers.map(l=>l.folder).filter(Boolean))].sort((a,b)=>a.localeCompare(b,lang));
    filter.innerHTML=items.map(([v,name])=>option(v,name,v===prev)).join('')+
      (folders.length?'<optgroup label="'+tr('folder')+'">'+folders.map(name=>option('f:'+name,name,'f:'+name===prev)).join('')+'</optgroup>':'');
  }
  function show(reset=true){
    const q=normalize(field.value).split(/\s+/),f=filter.value;
    rows=records.filter(({l,index,linked,text})=>{
      if(f==='depth'?!l.shared_depth:f==='hidden'?l.enabled:f==='locked'?!l.locked:f==='linked'?!linked:f==='keyed'?!l.keys.length:
        f==='free'?!!l.folder:f.startsWith('f:')?l.folder!==f.slice(2):false)return false;
      return q.every(w=>/^#\d+$/.test(w)?index===+w.slice(1):text.includes(w)||((q.length===1||!/^[0-9]+$/.test(w))&&l.id.toLowerCase().includes(w)));
    });
    el('org-count').textContent=rows.length===records.length?String(rows.length):rows.length+' / '+records.length;
    empty.hidden=!!rows.length;
    empty.textContent=records.length?L('No matches','Совпадений нет'):L('No layers yet','Слоёв пока нет');
    list.setAttribute('aria-rowcount',rows.length);
    list.style.height=(rows.length*step)+'px';
    if(reset){active=0;anchor='';scroll.scrollTop=0;}
    active=clamp(active,0,Math.max(0,rows.length-1));
    sync();
  }
  function sync(){
    const group=selectedRows(),n=group.length,writable=group.some(l=>!l.locked);
    const inView=rows.filter(({l})=>marked.has(l.id)).length;
    const showAll=group.some(l=>!l.enabled),unlock=n&&group.every(l=>l.locked);
    all.checked=!!rows.length&&inView===rows.length;
    all.indeterminate=inView>0&&!all.checked;all.disabled=!rows.length;
    if(!group.some(l=>l.enabled&&l.shape!=='camera'))solo=false;
    const prev=engine.motion.only;
    engine.motion.only=solo?new Set(marked):null;
    if(prev||solo)invalidate();
    el('org-selection').textContent=n?L(n+' selected','Выбрано '+n)+(n>inView?L(' · '+(n-inView)+' outside filter',' · вне фильтра '+(n-inView)):''):hint;
    btn('none').hidden=!n;
    btn('solo').classList.toggle('on',solo);
    btn('solo').setAttribute('aria-pressed',String(solo));
    btn('solo').disabled=!group.some(l=>l.enabled&&l.shape!=='camera')&&!solo;
    btn('paint').disabled=!group.some(l=>!l.locked&&l.enabled&&!['camera','shader'].includes(l.shape));
    const depth=group.filter(l=>!l.locked&&depthAvailable(l));
    const on=depth.length>0&&depth.every(l=>l.shared_depth);
    btn('depth').disabled=!depth.length;btn('depth').classList.toggle('on',on);
    btn('depth').setAttribute('aria-pressed',String(on));
    btn('depth').title=(on?L('Separate','Разделить'):L('Join','Объединить'))+' · '+tr('depthHint');
    btn('linked').disabled=!n&&!rows.length;
    btn('visibility').disabled=btn('lock').disabled=!n;
    btn('folder').disabled=btn('remove').disabled=!writable;
    btn('copy').disabled=!n||records.length+n>1024;
    for(const [key,glyph,title] of [
      ['visibility',showAll?'eye':'hidden',showAll?L('Show','Показать'):L('Hide','Скрыть')],
      ['lock',unlock?'unlock':'lock',tr(unlock?'unlock':'lock')]]){
      const b=btn(key);
      b.innerHTML=icon(glyph,16);b.title=title;b.setAttribute('aria-label',title);
    }
    render(true);
  }
  // The number of DOM nodes depends on viewport height, not scene size.
  function render(force=false){
    const a=Math.max(0,Math.floor(scroll.scrollTop/step)-4);
    const b=Math.min(rows.length,Math.ceil((scroll.scrollTop+scroll.clientHeight)/step)+4);
    if(!force&&a===windowStart&&b===windowEnd)return;
    const focus=document.activeElement,focused=list.contains(focus)?focus.closest('[data-idx]')?.dataset.idx:null;
    windowStart=a;windowEnd=b;
    const html=[];
    for(let i=a;i<b;i++){
      const {l,index,names}=rows[i],on=marked.has(l.id);
      const name=l.name||optionLabel('shapes',l.shape);
      const meta=[l.folder,names||optionLabel('shapes',l.shape)].filter(Boolean).join(' · ');
      const title=esc('#'+index+' · '+name+' · '+meta);
      html.push('<div id="org-item-'+i+'" role="row" data-idx="'+i+'" style="top:'+(step*i)+'px" aria-rowindex="'+(i+1)+
        '" aria-selected="'+on+'" class="org-item'+(active===i?' current':'')+(l.id===sel?' editing':'')+(!l.enabled?' invisible':'')+'">'+
        '<label role="gridcell"><input type="checkbox" '+(on?'checked':'')+' aria-label="'+esc(name)+'"></label>'+
        '<div role="gridcell" class="org-label"><button data-open="'+i+'" title="'+title+'"><i style="color:'+l.color+'">'+icon(glyph(l),16)+'</i>'+
        '<span><b dir="auto">'+esc(name)+'</b><small>'+(l.folder?icon('folder',11):names?icon('branches',11):'')+
        '<bdi>'+esc(meta)+'</bdi></small></span></button></div>'+
        '<div role="gridcell" class="org-number">'+(l.locked?icon('lock',12):'')+(!l.enabled?icon('hidden',13):'')+'<span>'+index+'</span></div></div>');
    }
    list.innerHTML=html.join('');
    if(focused!=null){
      const item=el('org-item-'+focused);
      (item?.querySelector(focus.matches('input')?'input':'button')||field).focus({preventScroll:true});
    }
    if(el('org-item-'+active))field.setAttribute('aria-activedescendant','org-item-'+active);
    else field.removeAttribute('aria-activedescendant');
  }
  function reveal(i){
    active=clamp(i,0,Math.max(0,rows.length-1));
    if(active*step<scroll.scrollTop)scroll.scrollTop=active*step;
    else if((active+1)*step>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=(active+1)*step-scroll.clientHeight;
    render(true);
  }
  function open(i){
    const l=rows[i]?.l;
    if(!l)return;
    select(l.id,true);revealLayer();
    if(seconds()<l.start||seconds()>=(l.end||scene.duration))jump(frameFor(l.start));
    if(!compact())matte.focus({preventScroll:true});
  }
  function check(i,range){
    if(!rows[i])return;
    const id=rows[i].l.id,add=!marked.has(id);
    const a=range?rows.findIndex(({l})=>l.id===anchor):-1;
    if(a<0)anchor=id;
    for(let j=Math.min(i,a<0?i:a);j<=Math.max(i,a);j++){
      const key=rows[j].l.id;
      if(add)marked.add(key);else marked.delete(key);
    }
    active=i;sync();
  }
  function perform(fn){
    edit(fn);
    if(!organizer)return;
    rebuild();show(false);
  }
  function run(key){
    const group=selectedRows();
    switch(key){
      case 'done':closeOrganizer(true);break;
      case 'none':marked.clear();anchor='';sync();break;
      case 'paint':closeOrganizer();paintTime(group);break;
      case 'depth':{
        const chosen=group.filter(l=>!l.locked&&depthAvailable(l));
        const active=chosen.some(l=>!l.shared_depth);
        perform(()=>{for(const l of chosen)l.shared_depth=active;});
        status(active?tr('depthHint'):L('Separate depth per layer','У каждого слоя своя глубина'));
        break;
      }
      case 'linked':{
        const id=rows[active]?.l.id;
        marked=T.related(scene,marked.size?marked:id?[id]:[]);
        sync();break;
      }
      case 'solo':solo=!solo;sync();break;
      case 'folder':{
        const first=group[0]?.folder||'',value=group.every(l=>l.folder===first)?first:'';
        form(tr('folder'),formRow(L('Folder name','Имя папки'),'<input type="text" id="org-folder" list="org-folders" maxlength="120" value="'+esc(value)+'">'+
          '<datalist id="org-folders">'+folders.map(f=>option(f,f,false)).join('')+'</datalist>')+
          '<p class="muted">'+L('Clear to ungroup. Paint order stays the same. Locked layers stay in place.',
            'Пустое имя уберёт из папки. Порядок отрисовки и закреплённые слои сохранятся.')+'</p>',()=>{
            const name=el('org-folder').value.trim();
            perform(()=>{for(const l of group)if(!l.locked)l.folder=name;});
          });
        el('org-folder').focus();el('org-folder').select();break;
      }
      case 'visibility':{
        const enabled=group.some(l=>!l.enabled);
        if(!enabled)solo=false;
        perform(()=>{for(const l of group)l.enabled=enabled;});break;
      }
      case 'lock':{
        const locked=group.some(l=>!l.locked);
        perform(()=>{for(const l of group)l.locked=locked;});break;
      }
      case 'copy':{
        const copies=T.cloneLayers(scene,marked);
        field.value=filter.value='';anchor='';
        perform(()=>{
          scene.layers.push(...copies);
          marked=new Set(copies.map(l=>l.id));
          sel=last(copies).id;selectedKey=null;
        });
        reveal(0);revealLayer();break;
      }
      case 'remove':{
        const count=group.filter(l=>!l.locked).length;
        form(tr('remove'),'<p>'+L('Remove '+count+' unlocked layer(s)? Links to them will be cleared.',
          'Удалить незакреплённые слои ('+count+')? Связи с ними будут сняты.')+'</p>',()=>{
            perform(()=>{
              T.dropLayers(scene,marked);
              marked.clear();selectedKey=null;anchor='';
            });
          },{ok:tr('remove')});break;
      }
    }
  }
  root.onclick=e=>{
    const action=e.target.closest('button[data-org]');
    if(action&&!action.disabled){try{run(action.dataset.org);}catch(err){report(err);}return;}
    const r=e.target.closest('[data-idx]');
    if(!r)return;
    const i=+r.dataset.idx;
    if(e.target.matches('input'))check(i,e.shiftKey);
    else if(e.target.closest('[data-open]')){
      if(e.shiftKey||e.ctrlKey||e.metaKey)check(i,e.shiftKey);
      else open(i);
    }
  };
  root.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'||e.ctrlKey||e.metaKey)return;
    if(e.target===field){
      if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(e.shiftKey)check(active,false);else open(active);return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();e.stopPropagation();reveal(active+(e.key==='ArrowDown'?1:-1));return;
      }
    }
    if(e.target.matches('button,input,select')&&[' ','Enter','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))e.stopPropagation();
  };
  all.onchange=()=>{
    for(const {l} of rows)if(all.checked)marked.add(l.id);else marked.delete(l.id);
    anchor='';sync();
  };
  field.oninput=filter.onchange=()=>show(true);
  scroll.onscroll=()=>render();
  const observer=new ResizeObserver(()=>render());
  observer.observe(scroll);
  organizer={dispose(){
    observer.disconnect();root.onclick=root.onkeydown=null;
    root.hidden=true;root.replaceChildren();
  }};
  rebuild();show();
  const index=rows.findIndex(({l})=>l.id===sel);
  scroll.scrollTop=Math.max(0,step*(index+.5)-scroll.clientHeight*.5);
  reveal(index);
  hideGrips();field.focus({preventScroll:true});
}
