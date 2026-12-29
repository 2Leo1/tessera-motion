// The scene clock is absolute. Pixel positions belong only to the current
// view. Keep the scroll range native and materialize just a small window of
// ticks, signals and key buttons, even for an hour at 240 fps.
let timelineZoom=1;
const timeView={width:0,base:0,start:-1,end:-1,top:0,bottom:0,rows:new Map(),doc:null};
const keyIndices=new WeakMap();

// Compile once per editable revision. A Motion.set creates fresh row objects,
// including after a trim, a paste and undo. Do not sort the author's keys.
// Indices in the key editor and the serialized document must stay identical.
function indexKeys(l) {
  const keys=l.keys,n=keys.length,stamp=engine.motion.byId.get(l.id);
  const known=keyIndices.get(l);
  if(known&&known.stamp===stamp&&known.keys===keys&&known.n===n)return known;
  const fields=new Set();
  let ordered=true;
  for(let i=0;i<n;++i){
    const k=keys[i];
    fields.add(k.field);
    if(i&&k.time<keys[i-1].time)ordered=false;
  }
  const order=ordered?null:Array.from({length:n},(_,i)=>i).sort((a,b)=>keys[a].time-keys[b].time);
  const raw=i=>order?order[i]:i;
  const at=i=>keys[raw(i)];
  function lower(t,strict=false){
    let a=0,b=n;
    while(a<b){
      const m=(a+b)>>>1,v=at(m).time;
      if(v<t||(strict&&v===t))a=m+1;else b=m;
    }
    return a;
  }
  function near(t,pad) {
    const i=lower(t);
    return (i<n&&at(i).time-t<pad)||(i>0&&t-at(i-1).time<pad);
  }
  // A property slider used to search the full key list for every field.
  // Cache only the small frame interval being displayed. Duplicate keys
  // preserve the same last-in-document rule as the property editor.
  let frameMap=null,storedTime,storedRadius;
  function find(field,t,radius){
    if(!fields.has(field))return;
    if(!frameMap||storedTime!==t||storedRadius!==radius){
      storedTime=t;storedRadius=radius;frameMap=new Map();
      const a=lower(t-radius),b=lower(t+radius,true);
      for(let i=a;i<b;++i){
        const id=raw(i),key=keys[id];
        if(radius?Math.abs(key.time-t)>=radius:key.time!==t)continue;
        if(!frameMap.has(key.field)||frameMap.get(key.field)<id)frameMap.set(key.field,id);
      }
    }
    return keys[frameMap.get(field)];
  }
  let lastKey=null,slot=-1;
  function index(key){
    if(lastKey!==key){lastKey=key;slot=keys.indexOf(key);}
    return slot;
  }
  const result={keys,n,stamp,fields,at,raw,lower,near,find,index};
  keyIndices.set(l,result);
  return result;
}
function lowerTime(values,t,stride=1,strict=false){
  let a=0,b=values.length/stride;
  while(a<b){
    const m=(a+b)>>>1,v=values[m*stride];
    if(v<t||(strict&&v===t))a=m+1;else b=m;
  }
  return a*stride;
}
function timeRulerStep(width) {
  const pps=width/scene.duration;
  // Prefer round seconds on an overview. In close-up a short tick always
  // lands on a whole frame and labels include the actual frame number.
  if(pps>=90){
    const perFrame=pps/scene.fps;
    const stride=[1,2,3,4,5,6,8,10,12,15,20,24,25,30,40,50,60,80,100,120,150,180,200,240]
      .find(n=>perFrame*n>=76&&scene.fps%n===0)||scene.fps;
    let minor=1;
    if(perFrame<4)minor=[2,3,4,5,6,8,10,12,15,20,24,25,30,40,50,60,80,100,120,150,180,200,240]
      .find(n=>perFrame*n>=5&&stride%n===0)||stride;
    return {step:stride/scene.fps,parts:stride/minor,frames:true};
  }
  const ideal=90/pps;
  const step=[1,2,5,10,15,20,30,60,120,180,300,600,900,1200,1800,3600].find(n=>n>=ideal)||3600;
  if(pps/scene.fps>=4)return {step,parts:step*scene.fps,frames:true};
  return {step,parts:step%3===0?6:5,frames:false};
}
function timelineWidth() {
  const ruler=el('ruler');
  const label=el('tracks').offsetWidth;
  const gap=parseFloat(getComputedStyle(ruler).marginLeft)||0;
  return Math.max(50,sheet.clientWidth-label-gap*2);
}
function maximumZoom(base) {
  // 13,824,000 CSS pixels covers the longest permitted film at 16 px/frame
  // and stays below Gecko's maximum scrollable element width.
  return Math.min(14000000/base,Math.max(32,16*frames()/base));
}
function tickLabel(t,showFrames) {
  if(showFrames)return timeAtFrame(Math.round(t*scene.fps));
  const sec=Math.round(t);
  return sec<60?sec+'s':Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
}
function laneHue(hex){
  const n=parseInt(hex.slice(1),16);
  const c=[n>>16,(n>>8)&255,n&255];
  const brightness=.2126*c[0]+.7152*c[1]+.0722*c[2];
  if(brightness>=128)return hex;
  const gain=(128-brightness)/(255-brightness);
  return '#'+c.map(v=>Math.round(v+(255-v)*gain).toString(16).padStart(2,'0')).join('');
}
function timeWindow(width,base) {
  const x=clamp(sheet.scrollLeft,0,Math.max(0,width-base));
  const tile=Math.max(128,Math.ceil(base/2));
  const left=Math.max(0,Math.floor(x/tile)*tile-tile);
  const right=Math.min(width,left+6*tile);
  return {left,right,lo:left*scene.duration/width,hi:right===width?scene.duration:right*scene.duration/width};
}
function drawRuler(width,range) {
  const {left,right,lo,hi}=range;
  const {step,parts,frames}=timeRulerStep(width);
  const lanes=el('lanes');
  const interval=width*step/scene.duration+'px';
  if(lanes.style.getPropertyValue('--interval')!==interval)lanes.style.setProperty('--interval',interval);
  const unit=step/parts;
  const list=[];
  const maxTick=Math.min(Math.ceil(hi/unit),Math.floor(scene.duration/unit+1e-8));
  for(let i=Math.floor(lo/unit);i<=maxTick;++i){
    const t=i*unit,major=i%parts===0,px=t*width/scene.duration;
    const align=px<32?' class="first-time"':px>width-32?' class="last-time"':'';
    list.push('<span class="'+(major?'second':'')+'" style="left:'+(t*width/scene.duration)+'px">'+
      (major?'<b'+align+'>'+tickLabel(t,frames)+'</b>':'')+'</span>');
  }
  const slice=' style="left:'+left+'px;width:'+(right-left)+'px" aria-hidden="true"';
  if(scene.analyzer.length)list.push('<canvas id="waveform"'+slice+'></canvas>');
  if(scene.performance.length)list.push('<canvas id="gestureline"'+slice+'></canvas>');
  if(scene.cues.length){
    const gap=scene.duration*4/width;
    for(let i=lowerTime(scene.cues,lo);i<scene.cues.length&&scene.cues[i]<=hi;){
      const t=scene.cues[i];
      list.push('<i class="cue" style="--pos:'+(t*width/scene.duration)+'px"></i>');
      i=Math.max(i+1,lowerTime(scene.cues,t+gap));
    }
  }
  el('ruler').innerHTML=list.join('');
  // Use cached label positions to hide only clipped text at viewport edges.
  timeView.labels=$all('#ruler b').map(b=>{
    const x=parseFloat(b.parentNode.style.left),half=3.5*b.textContent.length;
    return {b,from:b.classList.contains('first-time')?x:x-half,to:b.classList.contains('last-time')?x:x+half};
  });
  trimRulerLabels();
  if(scene.performance.length)drawGestureLine(range);
  if(scene.analyzer.length)waveform(range);
}
function trimRulerLabels(){
  if(!timeView.labels)return;
  const left=sheet.scrollLeft-timeView.gap+1,right=sheet.scrollLeft+timeView.base+timeView.gap-1;
  for(const {b,from,to} of timeView.labels){
    const clipped=from<left||to>right;
    if(b.hidden!==clipped)b.hidden=clipped;
  }
}
function waveform({left,right,lo,hi}){
  const c=el('waveform');
  c.width=clamp(right-left,1,8192);
  c.height=28;
  const g=c.getContext('2d');
  g.fillStyle='rgba(134,210,239,.36)';
  const n=(hi-lo)*60/c.width;
  const offset=lo*60;
  for(let i=0;i<c.width;i++){
    let max=0;
    for(let j=Math.floor(offset+i*n);j<Math.ceil(offset+(i+1)*n);j++)max=Math.max(max,scene.analyzer[j*4+3]||0);
    g.fillRect(i,c.height,1,-c.height*max);
  }
}
function drawGestureLine({left,right,lo,hi}){
  const data=scene.performance, c=el('gestureline');
  c.width=clamp(right-left,1,8192);
  c.height=scene.analyzer.length?4:11;
  const ctx=c.getContext('2d'),n=data.length;
  const x=i=>(data[i]-lo)*c.width/(hi-lo);
  const y=i=>c.height*(.5+.43*data[i+2]);
  const start=Math.max(0,lowerTime(data,lo,4)-4),stop=Math.min(n,lowerTime(data,hi,4)+4);
  ctx.fillStyle=scene.analyzer.length?'#ffb36bba':'#ffb36b65';
  let pressed=-1;
  for(let i=start;i<stop;i+=4){
    if(pressed<0&&data[i+3])pressed=Math.max(0,x(i));
    if(pressed>=0&&!data[i+3]){
      ctx.fillRect(pressed,0,Math.max(1,x(i)-pressed),c.height);
      pressed=-1;
    }
  }
  if(pressed>=0&&pressed<c.width)ctx.fillRect(pressed,0,c.width-pressed,c.height);
  ctx.strokeStyle='#ffb36bc0';ctx.lineWidth=1;
  ctx.beginPath();
  const step=Math.max(1,Math.floor((stop-start)/4/c.width/2))*4;
  for(let i=start;i<stop;i+=step)ctx.lineTo(x(i),y(i));
  ctx.lineTo(x(stop-4),y(stop-4));ctx.stroke();
}
function keyMarkup(l,width,{lo,hi}){
  if(!l.keys.length)return '';
  const idx=indexKeys(l);
  const a=idx.lower(lo),b=idx.lower(hi,true);
  const spacing=scene.duration*8/width;
  const active=selectedKey&&sel===l.id?selectedKey:null;
  const list=[];
  for(let i=a;i<b;){
    const first=idx.at(i),min=first.time;
    const edge=(Math.floor(min/spacing)+1)*spacing;
    const end=edge>min?idx.lower(edge):idx.lower(min,true);
    const next=Math.min(b,Math.max(i+1,end));
    const max=idx.at(next-1).time,count=next-i;
    const chosen=active&&active.time>=min&&active.time<=max;
    const k=chosen?idx.index(active):-1;
    const at=k>=0?active.time:min,index=k>=0?k:idx.raw(i);
    const fields=[l.keys[index].field];
    for(let j=i;j<Math.min(next,i+16)&&fields.length<5;j++){
      const field=idx.at(j).field;
      if(!fields.includes(field))fields.push(field);
    }
    const several=max>min;
    const range=several?' data-first="'+min+'" data-last="'+max+'"':'';
    const title=fields.map(tr).join(', ')+' · '+Number(min.toFixed(5))+
      (several?'–'+Number(max.toFixed(5))+'s · '+count+L(' keys · [ ] to step',' ключей · [ ] для перехода'):'s');
    list.push('<button class="key'+(several?' dense':'')+(k>=0?' chosen':'')+'" data-keyindex="'+index+'"'+range+
      ' title="'+esc(title)+'" aria-label="'+esc(title)+'" style="left:'+(at*width/scene.duration)+'px"></button>');
    i=next;
  }
  return list.join('');
}
function timelineLane(l,width,range){
  const start=Math.min(l.start,scene.duration);
  const end=Math.min(l.end||scene.duration,scene.duration);
  const tip=esc(L('Trim · Shift stretches the keyframes','Подрезать · Shift растягивает ключи'));
  let clip='';
  // Limit paint bounds at high magnification. The real handles only exist
  // at authored edges, never at the temporary edges of a virtual window.
  const virtual=width>32768;
  const a=virtual?Math.max(range.lo,start):start,b=virtual?Math.min(range.hi,end):end;
  if(b>a){
    const pad=8*scene.duration/width;
    const inset=(end-start)*width/scene.duration>46&&l.keys.length;
    const keys=inset?indexKeys(l):null;
    const left=keys?.near(start,pad)?' inset-start':'';
    const right=keys?.near(end,pad)?' inset-end':'';
    clip='<div class="clip'+left+right+(a>start?' clipped-left':'')+(b<end?' clipped-right':'')+
      '" style="left:'+(a*width/scene.duration)+'px;width:'+((b-a)*width/scene.duration)+'px">'+
      (a===start?'<span class="trim left" title="'+tip+'" data-trim="start"></span>':'')+
      (b===end?'<span class="trim right" title="'+tip+'" data-trim="end"></span>':'')+'</div>';
  }
  return clip+keyMarkup(l,width,range);
}
function makeTimeRow(row,l,width,range){
  row.innerHTML='<div class="label"><button data-go="visibility" aria-pressed="'+l.enabled+'" '+attr('visibility')+'>'+icon(l.enabled?'eye':'hidden',16)+'</button>'+
    '<i>'+icon(glyph(l),14)+'</i><button class="name" data-go="choose" data-locked="'+l.locked+'" title="'+esc(l.name)+(l.locked?'':' · '+L('Drag to reorder','Перетащи, чтобы изменить порядок'))+'"><span>'+esc(l.name)+'</span></button>'+
    (l.locked?btn('unlock','lock',13):'')+btn('more','more',14)+'</div><div class="lane">'+timelineLane(l,width,range)+'</div>';
}
function paintTimeline(force=false){
  const t=timeView,n=scene.layers.length;
  if(t.doc!==scene||!t.width||!sheet.clientWidth)return;
  const area=timeWindow(t.width,t.base);
  const sideways=force||t.start!==area.left||t.end!==area.right;
  const items=el('bars').children;
  if(items.length!==n&&n)return;
  const h=items[0]?.offsetHeight||35;
  const top=n<=64?0:Math.max(0,Math.floor(sheet.scrollTop/h)-5);
  const bottom=n<=64?n:Math.min(n,Math.ceil((sheet.scrollTop+sheet.clientHeight)/h)+5);
  if(!sideways&&top===t.top&&bottom===t.bottom)return;
  t.top=top;t.bottom=bottom;t.start=area.left;t.end=area.right;t.range=area;
  if(sideways)drawRuler(t.width,area);
  if(!n)return;
  const keep=new Set();
  for(let i=top;i<bottom;i++)keep.add(i);
  const focus=document.activeElement?.closest?.('#bars .track');
  for(const [i,row] of t.rows){
    if(keep.has(i)||row===focus||row===gesture?.row)continue;
    row.replaceChildren();t.rows.delete(i);
  }
  for(const i of keep){
    const l=scene.layers[n-1-i],row=items[i];
    if(!t.rows.has(i)){
      makeTimeRow(row,l,t.width,area);
      t.rows.set(i,row);
    }else if(sideways){
      const lane=row.querySelector('.lane');
      const focusKey=focus===row&&document.activeElement?.dataset.keyindex;
      lane.innerHTML=timelineLane(l,t.width,area);
      if(focusKey){
        const key=lane.querySelector('.key[data-keyindex="'+focusKey+'"]');
        (key||sheet).focus({preventScroll:true});
      }
    }
  }
}
function timeHeader(){
  const large=timelineZoom>1.0001;
  const fit=L('Show the whole timeline','Вся шкала');
  const focus=L('Show individual frames around the playhead','Кадры вокруг указателя');
  const compactHeader=el('tracks').offsetWidth<174;
  const pitch=timelineZoom*timeView.base/(scene.duration*scene.fps);
  const scale=Number(timelineZoom.toFixed(timelineZoom>99?0:1))+'×';
  const unit=compactHeader?' px':L(' px/f',' пкс/к');
  const reading=pitch>=1?Number(pitch.toFixed(1))+unit:scale;
  const count=scene.layers.length;
  const label=large?reading:tr('layers')+(compactHeader&&count>=100?' ':' · ')+count;
  const help=large?fit+' · Shift Z · '+scale:focus+' · Z';
  const action=large?'data-time="toggle" class="magnified" title="'+help+'" aria-label="'+help+'"':'data-go="organize" '+attr('organize');
  el('tracks').innerHTML='<button data-caption="browse" '+action+'>'+
    (large?icon('reset',12):'')+'<span>'+label+'</span></button><div class="cluster">'+
    '<button data-go="linkMode" class="'+(autoKey?'active':'')+'" aria-pressed="'+autoKey+'" '+attr('linkMode')+'>'+icon('diamond',13,autoKey)+'</button>'+
    '<button data-time="detail" title="'+focus+' · Z" aria-label="'+focus+'">'+icon('scan',13)+'</button>'+
    btn('lessTime','minus',12)+btn('moreTime','plus',12)+'</div>';
}
function setTimeScale(base){
  timelineZoom=clamp(timelineZoom,1,maximumZoom(base));
  timeView.base=base;
  const lanes=el('lanes');
  lanes.style.width='calc(100% + '+Math.round((timelineZoom-1)*base)+'px)';
  timeHeader();
  timeView.width=el('ruler').offsetWidth;
  timeView.gap=el('ruler').offsetLeft-el('tracks').offsetWidth;
}
function arrange(){
  const lanes=el('lanes'),list=[];
  for(let i=scene.layers.length-1;i>=0;i--){
    const l=scene.layers[i];
    list.push('<div class="track '+(l.id===sel?'active ':'')+(l.enabled?'':'muted')+'" data-id="'+esc(l.id)+'" style="--hue:'+laneHue(l.color)+'"></div>');
  }
  const pos=sheet.scrollTop,previousBase=timeView.base;
  const center=scene===timeView.doc&&timeView.width?(sheet.scrollLeft+previousBase/2)/timeView.width:null;
  el('bars').innerHTML=list.join('')||'<button class="blankLayer" data-go="layer">'+icon('plus',15)+tr('blank')+'</button>';
  timeView.doc=scene;timeView.rows.clear();
  setTimeScale(timelineWidth());
  sheet.scrollTop=pos;
  if(center!==null&&timelineZoom>1&&timeView.base!==previousBase)
    sheet.scrollLeft=Math.max(0,center*timeView.width-timeView.base*.5);
  el('playhead').style.height=Math.max(lanes.offsetHeight,sheet.clientHeight)+'px';
  position(false,true);
}
function position(reveal=false,force=false){
  // Read geometry before dirtying the clock, labels or playhead.
  const t=cursorTime(),ruler=el('ruler'),left=ruler.offsetLeft;
  const x=left+ruler.offsetWidth*t/scene.duration;
  if((playing||selectedKey||reveal)&&timelineZoom>1){
    const width=sheet.clientWidth,offset=sheet.scrollLeft;
    const padding=Math.min(32,(width-left)/5);
    if(x-offset>=width-4||x-offset<left-1)sheet.scrollLeft=Math.max(0,x-left-padding);
  }
  const clock=el('clock'),duration=document.querySelector('.duration'),end=timeAtFrame(frames());
  clock.textContent=timeAtFrame(Math.round(t*scene.fps));
  clock.title=tr('time')+' · '+Number(t.toFixed(6))+' s';
  if(duration.textContent!==end)duration.textContent=end;
  el('playhead').style.left=x+'px';
  el('playhead').style.visibility='';
  if(force||reveal)paintTimeline(force);
}
function zoomTime(factor,clientX,center=false){
  const ruler=el('ruler'),width=ruler.offsetWidth;
  if(!width||gesture)return;
  const focus=clientX!==undefined?timelineAt(clientX):cursorTime();
  const base=timelineWidth(),rel=focus/scene.duration;
  let anchor=width*rel-sheet.scrollLeft;
  if(center||anchor<0||anchor>base)anchor=base*.5;
  timelineZoom=clamp(timelineZoom*factor,1,maximumZoom(base));
  const active=el('tracks').contains(document.activeElement)?document.activeElement.dataset:null;
  setTimeScale(base);
  sheet.scrollLeft=Math.max(0,timeView.width*rel-anchor);
  const x=ruler.offsetLeft+timeView.width*cursorTime()/scene.duration;
  el('playhead').style.left=x+'px';
  paintTimeline(true);
  moveTimeView();
  if(active){
    const button=$all('button',el('tracks')).find(b=>active.go?b.dataset.go===active.go:b.dataset.time===active.time);
    button?.focus({preventScroll:true});
  }
}
function focusFrames(){
  const ratio=clamp(16*frames()/timelineWidth(),2,maximumZoom(timelineWidth()));
  zoomTime(ratio/timelineZoom,undefined,true);
}
function timelineAt(x) {
  const r=el('ruler').getBoundingClientRect();
  return clamp((x-r.left)/r.width*scene.duration,0,scene.duration);
}
const pressureEvents=new WeakMap();
function gestureEvents(){
  const data=scene.performance;
  if(pressureEvents.has(data))return pressureEvents.get(data);
  const a=[];
  for(let i=0;i<data.length;i+=4){
    if(!!data[i+3]!==!!(i&&data[i-1]))a.push(data[i]);
  }
  pressureEvents.set(data,a);
  return a;
}
function snap(t,allowEnd=true) {
  const pad=Math.min(5*scene.duration/Math.max(20,el('ruler').clientWidth),.09);
  let best=Math.round(t*scene.fps)/scene.fps;
  let gap=Math.min(pad,Math.abs(best-t)+pad*.5);
  function near(v){
    const d=Math.abs(v-t);
    if(d<gap){best=v;gap=d;}
  }
  for(const a of [scene.cues,gestureEvents()]){
    const i=lowerTime(a,t);
    near(a[i-1]);near(a[i]);
  }
  for(const l of scene.layers){
    if(!l.enabled||l.id===sel)continue;
    near(l.start);near(l.end||scene.duration);
  }
  const l=selected();
  if(l&&gesture?.mode==='key'){
    near(l.start);near(l.end||scene.duration);
    const idx=indexKeys(l),i=idx.lower(t);
    for(const j of [i-1,i]){
      if(j>=0&&j<idx.n&&idx.at(j).time!==selectedKey?.time)near(idx.at(j).time);
    }
  }
  return clamp(best,0,allowEnd?scene.duration:(frames()-1)/scene.fps);
}
// Cross an event only once, even when several subframe events round to the
// same output frame. The bracket shortcuts still visit exact selected keys.
function stepEvent(dir){
  const cutoff=(frame+.5*dir)/scene.fps;
  let next=dir>0?frames()-1:0;
  function consider(t){
    if(t===undefined||t>scene.duration)return;
    const candidate=frameFor(t);
    if((candidate-frame)*dir>0&&(next-candidate)*dir>0)next=candidate;
  }
  for(const a of [scene.cues,gestureEvents()]){
    const i=lowerTime(a,cutoff);
    for(let j=i-2;j<=i+1;j++)consider(a[j]);
  }
  const l=selected();
  if(l){
    const idx=indexKeys(l),i=idx.lower(cutoff);
    for(let j=Math.max(i-2,0);j<Math.min(i+2,idx.n);j++)consider(idx.at(j).time);
  }
  for(const row of scene.layers)if(row.enabled){consider(row.start);consider(row.end||scene.duration);}
  jump(next);
}
function nearestKey(l,button,t){
  const original=l.keys[+button.dataset.keyindex];
  if(button.dataset.first===undefined)return original;
  const from=+button.dataset.first,to=+button.dataset.last,idx=indexKeys(l);
  const i=idx.lower(clamp(t,from,to));
  let chosen=original;
  for(const j of [i-1,i]){
    if(j<0||j>=idx.n)continue;
    const key=idx.at(j);
    if(key.time>=from&&key.time<=to&&Math.abs(key.time-t)<Math.abs(chosen.time-t))chosen=key;
  }
  return chosen;
}
function stepKey(dir){
  const l=selected();
  if(!l?.keys.length)return;
  pause();
  const t=cursorTime(),idx=indexKeys(l);
  const i=dir>0?idx.lower(t+1e-10,true):idx.lower(t-1e-10)-1;
  if(i<0||i>=idx.n)return;
  const next=idx.at(i);
  if(next.time>scene.duration)return;
  selectedKey=next;
  jump(frameFor(next.time),true,true);
  revealLayer();
  const lane=el('bars').querySelector('.track.active .lane');
  if(!lane||!timeView.range)return;
  lane.innerHTML=timelineLane(l,timeView.width,timeView.range);
  lane.querySelector('.key.chosen')?.focus({preventScroll:true});
}
function revealLayer(){
  const row=el('bars').querySelector('.track.active');
  if(!row)return;
  const r=row.getBoundingClientRect(),s=sheet.getBoundingClientRect();
  const top=s.top+el('ruler').offsetHeight;
  if(r.top<top)sheet.scrollTop-=top-r.top;
  else if(r.bottom>s.top+sheet.clientHeight)sheet.scrollTop+=r.bottom-(s.top+sheet.clientHeight);
  paintTimeline();
}
function moveTimeView(){
  if(!scene||timeView.doc!==scene)return;
  const head=el('playhead'),label=el('tracks');
  head.style.visibility=head.offsetLeft-sheet.scrollLeft<label.offsetWidth?'hidden':'';
  paintTimeline();
  trimRulerLabels();
}
sheet.addEventListener('scroll',moveTimeView,{passive:true});
new ResizeObserver(()=>{
  if(!scene||timeView.doc!==scene)return;
  if(sheet.clientWidth&&Math.abs(timelineWidth()-timeView.base)>=1)arrange();
  else {
    el('playhead').style.height=Math.max(el('lanes').offsetHeight,sheet.clientHeight)+'px';
    paintTimeline();
  }
}).observe(sheet);
el('tracks').addEventListener('click',e=>{
  const button=e.target.closest('[data-time]');
  if(!button)return;
  if(button.dataset.time==='toggle'&&timelineZoom>1.0001)zoomTime(0);
  else focusFrames();
});
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||!scene||dialog.open||el('montage')?.open||busy||gesture||
     document.body.classList.contains('performing')||e.target.closest('input,textarea,select,[contenteditable=true]'))return;
  const mod=e.ctrlKey||e.metaKey;
  if(!mod&&e.code==='KeyZ'){
    if(e.repeat)return;
    if(e.shiftKey||timelineZoom>1.0001)zoomTime(0);else focusFrames();
  }else if(mod&&!e.shiftKey&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){
    stepEvent(e.key==='ArrowRight'?1:-1);
  }else return;
  e.preventDefault();e.stopImmediatePropagation();
});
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
      const a=bar.classList.contains('clipped-left')?Infinity:Math.abs(e.clientX-box.left);
      const b=bar.classList.contains('clipped-right')?Infinity:Math.abs(e.clientX-box.right);
      if(Math.min(a,b)<=(e.pointerType==='touch'?21:12)){
        edge=a<b?'start':'end';clip=bar;k=null;
      }
    }
  }
  if(row && row.dataset.id!==sel)select(row.dataset.id);
  const l=selected();
  pause();
  g.t=timelineAt(e.clientX);
  g.defer=scene.layers.length>96||scene.layers.some(x=>x.keys.length>8192);
  if (k && l) {
    selectedKey=nearestKey(l,k,g.t);
    const idx=indexKeys(l),end=idx.lower(selectedKey.time,true);
    g.keys=[];
    for(let i=idx.lower(selectedKey.time);i<end;i++)g.keys.push(idx.at(i));
    g.fields=new Set(g.keys.map(k=>k.field));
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
    if(l.trace.length){
      g.trace={};
      for(const field of ['trace_start','trace_span','trace_length']){
        const values=l.keys.filter(k=>k.field===field).map(k=>[k,k.value]);
        const amounts=l.bindings.filter(k=>k.field===field).map(k=>[k,k.amount]);
        g.trace[field]={value:l[field],values,amounts};
      }
    }
    if(!g.defer)g.originalTimes=Float64Array.from(l.keys,k=>k.time);
    g.stretch=e.shiftKey;
  } else {
    clearKey();
    g.mode='scrub';
    jump(frameFor(g.t));
  }
  return true;
}
function proposedTiming(e,g,l,t){
  const dt=t-g.t,step=1/scene.fps;
  const align=v=>e.altKey?v:snap(v);
  if(g.mode==='key'){
    const next=clamp(align(g.time+dt),0,scene.duration);
    const idx=indexKeys(l),gap=step*.5;
    for(let i=idx.lower(next-gap);i<idx.n&&idx.at(i).time<next+gap;i++){
      const other=idx.at(i);
      if(other.time!==g.originalKey.time&&g.fields.has(other.field)&&Math.abs(other.time-next)<gap)return null;
    }
    return {time:next};
  }
  let start=g.start,end=g.end;
  if(g.mode==='start')start=clamp(align(g.start+dt),0,Math.max(0,g.end-step));
  else if(g.mode==='end')end=clamp(align(g.end+dt),g.start+step,scene.duration);
  else {
    const shift=clamp(align(g.start+dt)-g.start,-g.start,Math.max(0,scene.duration-g.end));
    start+=shift;end+=shift;
  }
  return {start,end,time:g.mode==='end'?end:start,stretch:g.stretch||e.shiftKey};
}
function writeTiming(g,l,change){
  capture();
  if(g.mode==='key'){
    for(const key of g.keys)key.time=change.time;
    frame=frameFor(change.time);
    return;
  }
  const {start,end,stretch}=change;
  if(g.mode!=='end')l.start=start;
  if(g.mode!=='start')l.end=end>=scene.duration?0:end;
  if(g.trace){
    const shift=g.mode==='moveClip',ratio=!shift&&stretch&&g.end>g.start?(end-start)/(g.end-g.start):1;
    for(const [field,source] of Object.entries(g.trace)){
      const map=v=>T.adjust(field,field==='trace_start'?
        (shift?v+start-g.start:stretch?start+(v-g.start)*ratio:v):v*ratio);
      l[field]=map(source.value);
      for(const [k,v] of source.values)k.value=map(v);
      for(const [k,v] of source.amounts)k.amount=clamp(v*ratio,-1e6,1e6);
    }
  }
  if(!g.originalTimes&&g.mode!=='moveClip'&&!stretch)return;
  // Out-of-clip keys keep their authored times during trims. For live edits
  // always use the pre-drag values, including when Shift is released.
  for(let i=0;i<l.keys.length;i++){
    const key=l.keys[i],old=g.originalTimes?g.originalTimes[i]:key.time;
    if(g.mode==='moveClip')key.time=Math.max(0,old+(start-g.start));
    else if(old>=g.start&&old<=g.end&&g.end>g.start)
      key.time=stretch?start+(old-g.start)/(g.end-g.start)*(end-start):old;
  }
}
// Repacking 262,144 keys on every input event can freeze the pointer. In a
// large document, drag a guide and compile exactly once on release instead.
function previewTiming(g,change){
  g.pending=change;
  if(!change){g.guide?.remove();return;}
  if(!g.guide?.isConnected){
    const guide=document.createElement('span');
    guide.className='time-guide';
    const lane=el('bars').querySelector('.track.active .lane');
    if(!lane)return;
    const label=document.createElement('b');
    guide.append(label);lane.append(guide);
    g.guide=guide;
    const untilEnd=()=>{
      if(gesture!==g||!guide.isConnected)guide.remove();
      else requestAnimationFrame(untilEnd);
    };
    requestAnimationFrame(untilEnd);
  }
  const x=change.time*timeView.width/scene.duration;
  g.guide.style.left=x+'px';
  const nearEnd=x-sheet.scrollLeft>timeView.base-70;
  g.guide.classList.toggle('at-end',nearEnd);
  g.guide.firstChild.textContent=timeAtFrame(Math.round(change.time*scene.fps));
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
  const change=proposedTiming(e,g,l,t);
  if(g.defer)return previewTiming(g,change);
  if(!change)return;
  writeTiming(g,l,change);
  engine.motion.set(scene);
  arrange();
  updateControls();
  invalidate();
}
function timelineFinish(g){
  if(g.mode==='order')return reorderEnd(g);
  if(g.mode==='key'&&!g.moved&&selectedKey) {
    if(!selected()?.locked)editKey(selectedKey);
    return;
  }
  if(g.mode==='moveClip'&&!g.moved)jump(frameFor(g.t));
  if(['key','start','end','moveClip'].includes(g.mode)&&g.moved) {
    if(g.defer){
      g.guide?.remove();
      if(!g.pending||!selected())return;
      writeTiming(g,selected(),g.pending);
    }
    selected()?.keys.sort((a,b)=>a.time-b.time);
    if(g.defer)engine.motion.set(scene);
    commit();refresh();
  }
}
sheet.addEventListener('wheel',e=>{
  if((e.ctrlKey||e.metaKey)&&e.deltaY){
    e.preventDefault();
    zoomTime(e.deltaY<0?2:.5,e.target.closest('.lane')?e.clientX:undefined);
  }
},{passive:false});
sheet.addEventListener('contextmenu',e=>{
  const k=e.target.closest('.key');
  if(!k)return;
  e.preventDefault();
  select(k.closest('[data-id]').dataset.id);
  if (!selected()?.locked)editKey(nearestKey(selected(),k,timelineAt(e.clientX)));
});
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
