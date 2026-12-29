// An ordered modifier stack belongs to the layer, independent of its layout.
// Settings are in layer-local units. Editing one slider updates one Wasm block.
Object.assign(dictionary,{
  stack:'Motion stack|Эффекты движения',addMod:'Add motion effect|Добавить эффект',
  modKind:'Effect|Эффект',modGain:'Response|Отклик',modCenter:'Local center|Центр',modRadius:'Range|Радиус',
  modUp:'Apply earlier|Выполнять раньше',modDown:'Apply later|Выполнять позже'
});
optionRU.modifiers='Течение|Смерч|Притяжение|Отталкивание|Преследование|Изгиб|Скрутка X|Скрутка Y|Скрутка Z|Зигзаг|Строб|Линза|Гармошка|Сдвиг|Решётка|След|Калейдоскоп|Отслоение';
Object.assign(optionEN,{twistX:'Twist X',twistY:'Twist Y',twistZ:'Twist Z'});
let openedMod=-1,modLayer='';
function modLabel(k) {
  return ({amount:tr('amount'),rate:tr('rate'),turns:tr('turns'),reach:tr('modRadius'),gain:tr('modGain'),z:'Z'})[k]||tr(k);
}
function modSlider(m,k) {
  const [,low,high,step]=C.modifierControls[k];
  const val=m[k];
  const scale=['x','y','z','phase','spread'].includes(k)?2:k==='rate'?4:k==='turns'?10:k==='reach'?3:4;
  const min=Math.min(val,Math.max(low,-scale)),max=Math.max(val,Math.min(high,scale));
  const attr=' value="'+val+'" step="'+step+'" data-mod-field="'+k+'" aria-label="'+esc(modLabel(k))+'"';
  return '<label class="modRow"><span>'+esc(modLabel(k))+'</span><input type="range" min="'+min+'" max="'+max+
    '" style="--progress:'+(val-min)*100/(max-min)+'%"'+attr+'><input type="number" class="value" min="'+low+'" max="'+high+'"'+attr+'></label>';
}
function modButton(k,symbol,title,disabled=false) {
  return '<button class="modAction" type="button" aria-label="'+esc(title)+'" title="'+esc(title)+'" data-mod-action="'+k+'" '+
    (disabled?'disabled':'')+'>'+icon(symbol,14)+'</button>';
}
function stackList(l) {
  if(modLayer!==l.id) {openedMod=-1;modLayer=l.id;}
  let s='';
  l.mods.forEach((m,i)=>{
    const label=optionLabel('modifiers',m.kind);
    const open=openedMod===i;
    s+='<div class="modCard" data-mod="'+i+'"><div class="modTop">'+
      modButton('toggle',m.enabled?'eye':'hidden',m.enabled?tr('hide'):tr('show'))+
      '<button class="modName" type="button" data-mod-action="expand" aria-expanded="'+open+'">'+icon(open?'down':'right',12)+
      '<span>'+esc(label)+'</span></button>'+modButton('up','up',tr('modUp'),!i)+modButton('down','down',tr('modDown'),i===l.mods.length-1)+
      modButton('delete','close',tr('remove'))+'</div>';
    if(open) {
      s+='<div class="modContent">'+dropdown('data-mod-select="kind"',choices('modifiers',m.kind),tr('modKind'),'wave');
      for(const field of ['amount','rate','phase','spread','turns','reach','x','y','z'])s+=modSlider(m,field);
      s+='<label class="modRow"><span>'+tr('source')+'</span>'+
        dropdown('data-mod-select="source"',option('',tr('none'),!m.source)+
          choices('signals',m.source,T.modSources.slice(1)),tr('source'))+'</label>';
      if(m.source)s+=modSlider(m,'gain');
      s+='</div>';
    }
    s+='</div>';
  });
  return s+(l.mods.length<16?command('addMod','plus'):'');
}
function insertModifier(kind='flow') {
  const l=selected();if(!l||l.locked||l.mods.length>=16)return;
  edit(()=>{
    const input={kind,amount:.72};
    if(kind==='attract'||kind==='repel'||kind==='lens') Object.assign(input,{x:.38,y:.1,reach:1.55});
    if(kind==='bend'||kind==='tornado')input.amount=.6;
    if(kind==='strobe')input.amount=.35;
    l.mods.push(T.modifier(input));
    modLayer=l.id;openedMod=l.mods.length-1;
    expanded.add('stack');
  });
  const card=panel.querySelector('[data-mod="'+openedMod+'"]');
  if(card)panel.scrollTop+=card.getBoundingClientRect().top-panel.getBoundingClientRect().top-98;
}
function chooseModifier(target) {
  popup(target,C.modifiers.map(k=>['mod-'+k,'wave',optionLabel('modifiers',k)]));
}
panel.addEventListener('click',event=>{
  const button=event.target.closest('[data-mod-action]');
  const l=selected();if(!button||!l||l.locked)return;
  const i=+button.closest('[data-mod]').dataset.mod,k=button.dataset.modAction;
  if(k==='expand') {openedMod=openedMod===i?-1:i;inspect();return;}
  edit(()=>{
    if(k==='toggle')l.mods[i].enabled=!l.mods[i].enabled;
    if(k==='delete') {l.mods.splice(i,1);openedMod=-1;}
    if(k==='up'||k==='down'){
      const d=i+(k==='down'?1:-1);
      if(d<0||d>=l.mods.length)return;
      [l.mods[d],l.mods[i]]=[l.mods[i],l.mods[d]];
      if(openedMod===i)openedMod=d;else if(openedMod===d)openedMod=i;
    }
  });
});
panel.addEventListener('input',event=>{
  const a=event.target,k=a.dataset.modField,l=selected();
  if(!k || !l || l.locked || busy || !Number.isFinite(a.valueAsNumber))return;
  capture();
  const [,lo,hi]=C.modifierControls[k],m=l.mods[+a.closest('[data-mod]').dataset.mod];
  m[k]=clamp(a.valueAsNumber,lo,hi);
  const fields=a.closest('label').querySelectorAll('input');
  for(const other of fields)if(other!==a)other.value=m[k];
  progress(fields[0],m[k]);
  engine.motion.patchModifiers(l);
  invalidate();
});
panel.addEventListener('change',event=>{
  const a=event.target,k=a.dataset.modSelect,field=a.dataset.modField,l=selected();
  if((!k&&!field)||!l||l.locked||busy)return;
  const m=l.mods[+a.closest('[data-mod]').dataset.mod];
  if(field){a.value=String(m[field]);commit();return;}
  edit(()=>{
    m[k]=a.value;
    if(k==='source' && a.value && m.gain===0)m.gain=1;
  });
});
