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
  el('ruler').innerHTML=ruler;
  if(scene.analyzer.length) waveform();
  el('tracks').innerHTML='<span>'+tr('layers')+' · '+scene.layers.length+'</span><div class="cluster">'+
    '<button data-go="linkMode" class="'+(autoKey?'active':'')+'" aria-pressed="'+autoKey+'" '+attr('linkMode')+'>'+icon('diamond',13,autoKey)+'</button>'+
    btn('lessTime','minus',12)+btn('moreTime','plus',12)+'</div>';
  const list=[];
  for(let i=scene.layers.length-1;i>=0;i--){
    const l=scene.layers[i],id=esc(l.id);
    const start=Math.min(l.start,scene.duration);
    const end=Math.min(l.end||scene.duration,scene.duration);
    const clip=end>start ? '<div class="clip" style="left:'+percent(start)+';width:'+percent(end-start)+'">'+
      '<span class="trim left" data-trim="start"></span><span class="trim right" data-trim="end"></span></div>':'';
    // Multiple parameters can share a timestamp. One handle moves all of them.
    const times=new Map();
    for(let k=0;k<l.keys.length;k++) {
      const key=l.keys[k];
      if(key.time>scene.duration) continue;
      if(!times.has(key.time))times.set(key.time,[]);
      times.get(key.time).push(k);
    }
    let diamonds='';
    for(const [t,indices] of times) {
      const k=indices[0];
      const title=indices.map(index=>tr(l.keys[index].field)).join(', ')+' · '+Number(t.toFixed(5))+'s';
      diamonds+='<button class="key '+(indices.some(index=>l.keys[index]===selectedKey)?'chosen':'')+'" data-keyindex="'+k+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" style="left:'+percent(t)+'"></button>';
    }
    list.push('<div class="track '+(l.id===sel?'active ':'')+(l.enabled?'':'muted')+'" data-id="'+id+'" style="--hue:'+laneHue(l.color)+'">'+
      '<div class="label"><button data-go="visibility" aria-pressed="'+l.enabled+'" '+attr('visibility')+'>'+icon(l.enabled?'eye':'hidden',16)+'</button>'+
      '<i>'+icon(glyph(l),14)+'</i><button class="name" data-go="choose" title="'+esc(l.name)+'"><span>'+esc(l.name)+'</span></button>'+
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
  const lane=e.target.closest('.lane');
  if(!lane) return false;
  const row=lane.closest('[data-id]'),k=e.target.closest('.key'),clip=e.target.closest('.clip');
  if(row && row.dataset.id!==sel)select(row.dataset.id);
  const l=selected();
  pause();
  g.t=timelineAt(e.clientX);
  if (k && l) {
    selectedKey=l.keys[+k.dataset.keyindex];
    g.keys=l.keys.filter(key=>key.time===selectedKey.time);
    g.mode=l.locked?'scrub':'key';
    g.time=selectedKey.time;
    g.originalKey=selectedKey;
    jump(frameFor(g.time),true,true);
    for (const handle of $all('.key.chosen'))handle.classList.remove('chosen');
    k.classList.add('chosen');
  } else if (clip && l && !l.locked) {
    selectedKey=null;
    g.mode=e.target.dataset.trim || 'moveClip';
    g.start=l.start;
    g.end=l.end||scene.duration;
    g.keys=l.keys.map(k=>[k,k.time]);
  } else {
    selectedKey=null;
    g.mode='scrub';
    jump(frameFor(g.t));
  }
  return true;
}
function timelineMove(e,g){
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
    const next=snap(g.time+dt);
    if(l.keys.some(k=>!g.keys.includes(k) && g.keys.some(p=>p.field===k.field) && Math.abs(k.time-next)<.5/scene.fps))return;
    for(const key of g.keys)key.time=next;
    frame=frameFor(next);
  } else if (g.mode==='start')l.start=clamp(snap(g.start+dt),0,Math.max(0,g.end-step));
  else if (g.mode==='end') {
    const end=clamp(snap(g.end+dt),g.start+step,scene.duration);
    l.end=end>=scene.duration?0:end;
  } else if (g.mode==='moveClip') {
    const shift=clamp(snap(g.start+dt)-g.start,-g.start,Math.max(0,scene.duration-g.end));
    l.start=g.start+shift;
    l.end=g.end+shift>=scene.duration?0:g.end+shift;
    for(const [key,old] of g.keys)key.time=Math.max(0,old+shift);
  }
  engine.motion.set(scene);
  arrange();
  updateControls();
  invalidate();
}
function timelineFinish(g){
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
  if (!selected()?.locked)editKey(selected().keys[+k.dataset.keyindex]);
});
