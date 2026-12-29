let timelineZoom=1;
function rulerStep(width) {
  const ideal=scene.duration/Math.max(1,width/90);
  const factor=10**Math.floor(Math.log10(ideal));
  return ([1,2,5,10].find(d=>d*factor>=ideal)||10)*factor;
}
function timelineWidth() {
  const label=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--track-label'));
  return Math.max(50,sheet.clientWidth-label-36);
}
function tickLabel(t) {
  return t<60?Number(t.toFixed(3))+'s':Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
}
function laneHue(hex){
  const n=parseInt(hex.slice(1),16);
  const c=[n>>16,(n>>8)&255,n&255];
  const brightness=.2126*c[0]+.7152*c[1]+.0722*c[2];
  if(brightness>=128)return hex;
  const gain=(128-brightness)/(255-brightness);
  return '#'+c.map(v=>Math.round(v+(255-v)*gain).toString(16).padStart(2,'0')).join('');
}
function arrange() {
  const lanes=el('lanes');
  const width=timelineWidth()*timelineZoom;
  lanes.style.width='calc(100% + '+Math.round((timelineZoom-1)*timelineWidth())+'px)';
  const step=rulerStep(width);
  const parts=step/5;
  lanes.style.setProperty('--interval',100*step/scene.duration+'%');
  let ruler='';
  for (let i=0;i*parts<=scene.duration+1e-8 && i<3000;i++) {
    const t=i*parts,major=i%5===0;
    ruler+='<span class="'+(major?'second':'')+'" style="left:'+percent(t)+'">'+
      (major?'<b>'+tickLabel(t)+'</b>':'')+'</span>';
  }
  if(scene.analyzer.length)ruler+='<canvas id="waveform" aria-hidden="true"></canvas>';
  if(scene.cues.length>0){
    let previous=-Infinity;
    for(const cue of scene.cues){
      if(cue>scene.duration || (cue-previous)*width/scene.duration<3) continue;
      ruler+='<i class="cue" style="--pos:'+percent(cue)+'"></i>';
      previous=cue;
    }
  }
  if(scene.performance.length)ruler+='<canvas id="gestureline" aria-hidden="true"></canvas>';
  el('ruler').innerHTML=ruler;
  if(scene.performance.length)gestureLine();
  if(scene.analyzer.length) waveform();
  el('tracks').innerHTML='<span>'+tr('layers')+' · '+scene.layers.length+'</span><div class="cluster">'+
    '<button data-go="linkMode" class="'+(autoKey?'active':'')+'" aria-pressed="'+autoKey+'" '+attr('linkMode')+'>'+icon('diamond',13,autoKey)+'</button>'+
    btn('lessTime','minus',12)+btn('moreTime','plus',12)+'</div>';
  const list=[];
  for(let i=scene.layers.length-1;i>=0;i--){
    const l=scene.layers[i],id=esc(l.id);
    const start=Math.min(l.start,scene.duration);
    const end=Math.min(l.end||scene.duration,scene.duration);
    const tip=esc(L('Trim · Shift stretches the keyframes','Подрезать · Shift растягивает ключи'));
    const inset=(end-start)*width/scene.duration>46;
    const left=inset&&l.keys.some(k=>Math.abs(k.time-start)*width/scene.duration<8)?' inset-start':'';
    const right=inset&&l.keys.some(k=>Math.abs(k.time-end)*width/scene.duration<8)?' inset-end':'';
    const clip=end>start ? '<div class="clip'+left+right+'" style="left:'+percent(start)+';width:'+percent(end-start)+'">'+
      '<span class="trim left" title="'+tip+'" data-trim="start"></span><span class="trim right" title="'+tip+'" data-trim="end"></span></div>':'';
    const diamonds=keyMarkup(l,width);
    list.push('<div class="track '+(l.id===sel?'active ':'')+(l.enabled?'':'muted')+'" data-id="'+id+'" style="--hue:'+laneHue(l.color)+'">'+
      '<div class="label"><button data-go="visibility" aria-pressed="'+l.enabled+'" '+attr('visibility')+'>'+icon(l.enabled?'eye':'hidden',16)+'</button>'+
      '<i>'+icon(glyph(l),14)+'</i><button class="name" data-go="choose" data-locked="'+l.locked+'" title="'+esc(l.name)+(l.locked?'':' · '+L('Drag to reorder','Перетащи, чтобы изменить порядок'))+'"><span>'+esc(l.name)+'</span></button>'+
      (l.locked?btn('unlock','lock',13):'')+btn('more','more',14)+'</div><div class="lane">'+clip+diamonds+'</div></div>');
  }
  const pos=sheet.scrollTop;
  el('bars').innerHTML=list.join('')||'<button class="blankLayer" data-go="layer">'+icon('plus',15)+tr('blank')+'</button>';
  sheet.scrollTop=pos;
  el('playhead').style.height=Math.max(lanes.offsetHeight,sheet.clientHeight)+'px';
  position();
}
function waveform(){
  const c=el('waveform');
  if(!c) return;
  c.width=clamp(Math.round(el('ruler').clientWidth),1,8192);
  c.height=28;
  const g=c.getContext('2d');
  g.fillStyle='rgba(134,210,239,.36)';
  const n=scene.duration*60/c.width;
  for(let i=0;i<c.width;i++){
    let max=0;
    for(let j=Math.floor(i*n);j<Math.ceil((i+1)*n);j++)max=Math.max(max,scene.analyzer[j*4+3]||0);
    g.fillRect(i,c.height,1,-c.height*max);
  }
}
function position(reveal=false){
  const t=cursorTime();
  el('clock').textContent=timeAtFrame(Math.round(t*scene.fps));
  el('clock').title=tr('time')+' · '+Number(t.toFixed(6))+' s';
  document.querySelector('.duration').textContent=timeAtFrame(frames());
  const ruler=el('ruler');
  const x=ruler.offsetLeft + ruler.offsetWidth*t/scene.duration;
  el('playhead').style.left=x+'px';
  if((playing || selectedKey || reveal) && timelineZoom>1) {
    const padding=Math.min(32,(sheet.clientWidth-ruler.offsetLeft)/5);
    if (x-sheet.scrollLeft>=sheet.clientWidth-4 || x-sheet.scrollLeft<ruler.offsetLeft-1)
      sheet.scrollLeft=Math.max(0,x-ruler.offsetLeft-padding);
  }
}
function zoomTime(factor){
  const before=el('ruler').clientWidth;
  timelineZoom=clamp(timelineZoom*factor,1,32);
  arrange();
  sheet.scrollLeft+=(el('ruler').clientWidth-before)*cursorTime()/scene.duration;
  position(true);
}
function timelineAt(x) {
  const r=el('ruler').getBoundingClientRect();
  return clamp((x-r.left)/r.width*scene.duration,0,scene.duration);
}
function snap(t,allowEnd=true) {
  const v=Math.round(t*scene.fps)/scene.fps;
  let best=v;
  // Snap to a marker when close enough to make it an intentional edit.
  const pad=Math.min(5*scene.duration/Math.max(20,el('ruler').clientWidth),.09);
  if (scene.cues.length) {
    let a=0,b=scene.cues.length;
    while(a<b) {
      const m=(a+b)>>1;
      if(scene.cues[m]<t)a=m+1;else b=m;
    }
    for (const i of [a-1,a]) if(Math.abs(scene.cues[i]-t)<pad && Math.abs(scene.cues[i]-t)<Math.abs(best-t)+pad*.5) best=scene.cues[i];
  }
  return clamp(best,0,allowEnd?scene.duration:(frames()-1)/scene.fps);
}
function changeCue() {
  edit(()=>{
    const at=scene.cues.findIndex(t=>frameFor(t)===frame && t<scene.duration);
    if(at>=0) {
      scene.cues.splice(at,1);
      status(tr('removeCue'));
    } else {
      scene.cues.push(seconds());scene.cues.sort((a,b)=>a-b);
      status(tr('added'));
    }
  });
}
function timelineDown(e,g) {
  if(e.target.closest('#grab')) {
    g.mode='height';
    g.size=timeline.offsetHeight;
    return true;
  }
  const name=e.target.closest('.track .name');
  if(name)return reorderBegin(e,g,name);
  const lane=e.target.closest('.lane');
  if(!lane) return false;
  const row=lane.closest('[data-id]');
  let k=e.target.closest('.key'),clip=e.target.closest('.clip'),edge=e.target.dataset.trim;
  // A key on an in/out point must not eat the Shift+drag gesture.
  if(row && e.shiftKey){
    const bar=lane.querySelector('.clip'),box=bar?.getBoundingClientRect();
    if(box){
      const a=Math.abs(e.clientX-box.left),b=Math.abs(e.clientX-box.right);
      if(Math.min(a,b)<=(e.pointerType==='touch'?21:12)){
        edge=a<b?'start':'end';clip=bar;k=null;
      }
    }
  }
  if(row && row.dataset.id!==sel)select(row.dataset.id);
  const l=selected();
  pause();
  g.t=timelineAt(e.clientX);
  if (k && l) {
    selectedKey=nearestKey(l,k,g.t);
    g.keys=l.keys.filter(key=>key.time===selectedKey.time);
    g.mode=l.locked?'scrub':'key';
    g.time=selectedKey.time;
    g.originalKey=selectedKey;
    jump(frameFor(g.time),true,true);
    for (const handle of $all('.key.chosen'))handle.classList.remove('chosen');
    k.classList.add('chosen');
  } else if (clip && l && !l.locked) {
    clearKey();
    g.mode=edge || 'moveClip';
    g.start=l.start;
    g.end=l.end||scene.duration;
    g.keys=l.keys.map(k=>[k,k.time]);
    g.stretch=e.shiftKey;
  } else {
    clearKey();
    g.mode='scrub';
    jump(frameFor(g.t));
  }
  return true;
}
function timelineMove(e,g){
  if(g.mode==='order'){
    g.mouseY=e.clientY;
    if(g.raf)cancelAnimationFrame(g.raf);
    return reorderTick(g);
  }
  const l=selected(),t=timelineAt(e.clientX);
  if(g.mode==='height') {
    document.documentElement.style.setProperty('--timeline',clamp(g.size+g.y-e.clientY,112,innerHeight*.45)+'px');
    return;
  }
  if(g.mode==='scrub') { jump(frameFor(t));return; }
  if(!g.moved||!l)return;
  capture();
  const dt=t-g.t,step=1/scene.fps;
  if (g.mode==='key') {
    const next=e.altKey?clamp(g.time+dt,0,scene.duration):snap(g.time+dt);
    if(l.keys.some(k=>!g.keys.includes(k) && g.keys.some(p=>p.field===k.field) && Math.abs(k.time-next)<.5/scene.fps))return;
    for(const key of g.keys)key.time=next;
    frame=frameFor(next);
  } else if (g.mode==='start')l.start=clamp(snap(g.start+dt),0,Math.max(0,g.end-step));
  else if (g.mode==='end') {
    const end=clamp(snap(g.end+dt),g.start+step,scene.duration);
    l.end=end>=scene.duration?0:end;
  } else if (g.mode==='moveClip') {
    const shift=clamp((e.altKey?dt:snap(g.start+dt)-g.start),-g.start,Math.max(0,scene.duration-g.end));
    l.start=g.start+shift;
    l.end=g.end+shift>=scene.duration?0:g.end+shift;
    for(const [key,old] of g.keys)key.time=Math.max(0,old+shift);
  }
  if((g.mode==='start'||g.mode==='end') && g.end>g.start){
    const from=l.start,to=l.end||scene.duration;
    const stretch=g.stretch||e.shiftKey;
    // Keep out-of-clip keys intact. Every move uses the unrounded original time.
    for(const [key,old] of g.keys){
      if(old<g.start || old>g.end)continue;
      key.time=stretch?from+(old-g.start)/(g.end-g.start)*(to-from):old;
    }
  }
  engine.motion.set(scene);
  arrange();
  updateControls();
  invalidate();
}
function timelineFinish(g){
  if(g.mode==='order')return reorderEnd(g);
  if(g.mode==='key'&&!g.moved && selectedKey) {
    if(!selected()?.locked) editKey(selectedKey);
    return;
  }
  if(g.mode==='moveClip'&&!g.moved)jump(frameFor(g.t));
  if(['key','start','end','moveClip'].includes(g.mode)&&g.moved) {
    selected()?.keys.sort((a,b)=>a.time-b.time);
    commit();refresh();
  }
}
sheet.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey) {e.preventDefault();zoomTime(e.deltaY<0?2:.5);}
},{passive:false});
sheet.addEventListener('contextmenu',e=>{
  const k=e.target.closest('.key');
  if(!k)return;
  e.preventDefault();
  select(k.closest('[data-id]').dataset.id);
  if (!selected()?.locked)editKey(nearestKey(selected(),k,timelineAt(e.clientX)));
});
// Keep densely recorded motion editable without attaching a DOM node to
// every sample. Exact timestamps stay in the model. Zoom to resolve neighbors,
// click the nearest timestamp, or step through them with the bracket keys.
function keyMarkup(l,width){
  if(!l.keys.length)return '';
  const limit=clamp(Math.round(width/8),24,Math.max(80,Math.floor(24000/scene.layers.length)));
  const dense=l.keys.length>Math.max(96,limit*1.5);
  const buckets=new Map();
  for(let k=0;k<l.keys.length;k++){
    const key=l.keys[k],t=key.time;
    if(t>scene.duration)continue;
    const bin=dense?Math.floor(t*limit/scene.duration):t;
    let group=buckets.get(bin);
    if(!group){
      group={at:t,min:t,max:t,index:k,count:0,fields:[],chosen:false};
      buckets.set(bin,group);
    }
    group.count++;
    group.min=Math.min(group.min,t);
    group.max=Math.max(group.max,t);
    if(group.fields.length<5 && !group.fields.includes(key.field))group.fields.push(key.field);
    if(key===selectedKey){
      group.at=t;group.index=k;group.chosen=true;
    }
  }
  let out='';
  for(const entry of buckets.values()){
    const {at,min,max,index,chosen,count,fields}=entry;
    const several=max>min;
    const range=several?' data-first="'+min+'" data-last="'+max+'"':'';
    const title=fields.map(tr).join(', ')+' · '+Number(min.toFixed(5))+
      (several?'–'+Number(max.toFixed(5))+'s · '+count+L(' keys · [ ] to step',' ключей · [ ] для перехода'):'s');
    out+='<button class="key'+(several?' dense':'')+(chosen?' chosen':'')+'" data-keyindex="'+index+'"'+range+
      ' title="'+esc(title)+'" aria-label="'+esc(title)+'" style="left:'+percent(at)+'"></button>';
  }
  return out;
}
function nearestKey(l,button,t){
  let k=l.keys[+button.dataset.keyindex];
  if(button.dataset.first!==undefined){
    const from=+button.dataset.first,to=+button.dataset.last;
    let best=Math.abs(k.time-t);
    for(const key of l.keys)if(key.time>=from&&key.time<=to&&Math.abs(key.time-t)<best){
      best=Math.abs(key.time-t);k=key;
    }
  }
  return k;
}
function stepKey(dir){
  const l=selected();
  if(!l?.keys.length)return;
  pause();
  const t=cursorTime();
  let next,dist=Infinity;
  for(const k of l.keys){
    const d=(k.time-t)*dir;
    if(k.time<=scene.duration&&d>1e-10&&d<dist){dist=d;next=k;}
  }
  if(!next)return;
  selectedKey=next;
  jump(frameFor(next.time),true,true);
  arrange();
  revealLayer();
  el('bars').querySelector('.track.active .key.chosen')?.focus({preventScroll:true});
}
function revealLayer(){
  const row=el('bars').querySelector('.track.active');
  if(!row)return;
  const r=row.getBoundingClientRect(),s=sheet.getBoundingClientRect();
  const top=s.top+el('ruler').offsetHeight;
  if(r.top<top)sheet.scrollTop-=top-r.top;
  else if(r.bottom>s.top+sheet.clientHeight)sheet.scrollTop+=r.bottom-(s.top+sheet.clientHeight);
}
function reorderBegin(e,g,node){
  const row=node.closest('.track[data-id]'),id=row.dataset.id;
  const l=scene.layers.find(x=>x.id===id);
  if(!l||l.locked||e.button!==0)return false;
  select(id);clearKey();
  g.mode='order';g.layer=l;g.row=row;
  g.from=scene.layers.length-1-scene.layers.indexOf(l);
  g.into=g.from;g.mouseY=e.clientY;
  return true;
}
function reorderTick(g){
  if(gesture!==g || !g.moved)return;
  const r=sheet.getBoundingClientRect(),top=r.top+el('ruler').offsetHeight;
  const bottom=r.top+sheet.clientHeight;
  const pad=Math.min(26,(bottom-top)*.22),y=g.mouseY;
  const dy=y<top+pad ? -Math.ceil((top+pad-y)*.48) : y>bottom-pad?Math.ceil((y-bottom+pad)*.48):0;
  if(dy)sheet.scrollTop+=clamp(dy,-24,24);
  g.row.classList.add('lifting');
  const box=el('bars').getBoundingClientRect();
  const n=scene.layers.length;
  const before=clamp(Math.round((y-box.top)*n/Math.max(1,box.height)),0,n);
  g.into=before-(before>g.from?1:0);
  g.hover?.classList.remove('insertAbove','insertBelow');
  if(g.into!==g.from){
    g.hover=el('bars').children[g.into];
    g.hover?.classList.add(g.into<g.from?'insertAbove':'insertBelow');
  }
  if(dy)g.raf=requestAnimationFrame(()=>reorderTick(g));else g.raf=0;
}
function reorderEnd(g,cancel=false){
  if(g.raf)cancelAnimationFrame(g.raf);
  g.row?.classList.remove('lifting');
  g.hover?.classList.remove('insertAbove','insertBelow');
  if(cancel)return;
  if(!g.moved){select(g.layer.id,true);return;}
  if(g.into===g.from||g.layer.locked||!scene.layers.includes(g.layer))return;
  edit(()=>{
    const list=scene.layers,from=list.indexOf(g.layer),to=list.length-1-g.into;
    list.splice(from,1);list.splice(to,0,g.layer);
  });
  revealLayer();
}
