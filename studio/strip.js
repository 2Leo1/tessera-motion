// The long rail is virtual. Only the visible range (+ a small margin)
// needs nodes. An edit with thousands of cuts still owns two small canvases.
class FilmStrip {
  constructor(owner){
    this.r=owner;this.host=el('film-scroll');this.rail=el('film-rail');
    this.cards=el('film-cards');this.needle=el('film-needle');
    this.host.addEventListener('scroll',()=>this.window());
    this.host.addEventListener('wheel',e=>{
      if(!e.ctrlKey&&!e.metaKey)return;
      e.preventDefault();
      this.scale(owner.zoom*Math.exp(clamp(-e.deltaY*.003,-.6,.6)),e.clientX);
    },{passive:false});
    this.host.addEventListener('pointerdown',e=>this.down(e));
    this.host.addEventListener('pointermove',e=>this.move(e));
    this.host.addEventListener('pointerup',e=>this.up(e));
    this.host.addEventListener('pointercancel',e=>this.up(e,true));
    this.host.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&this.drag){e.preventDefault();this.up(null,true);}
    });
    this.host.addEventListener('click',e=>{
      const b=e.target.closest('[data-clip]');
      if(b&&e.detail===0)owner.select(+b.dataset.clip);
    });
    this.wave();
  }
  dispose(){
    cancelAnimationFrame(this.auto);
    this.drag=null;
  }
  resize(){
    if(!this.r.viewer||!this.host.clientWidth)return;
    const r=this.r,fit=Math.max(1,this.host.clientWidth-36)/r.doc.frames;
    this.base=fit;
    r.zoom=clamp(r.zoom,1,Math.max(1,Math.min(24/fit,14000000/(r.doc.frames*fit))));
    this.unit=fit*r.zoom;
    this.rail.style.width=Math.ceil(this.unit*r.doc.frames+36)+'px';
    this.window(true);
  }
  scale(zoom,client){
    const target=client!==undefined?client-this.host.getBoundingClientRect().left:null;
    const t=target===null?this.r.pos:(target+this.host.scrollLeft-18)/this.unit;
    const x=target??clamp(18+t*this.unit-this.host.scrollLeft,0,this.host.clientWidth);
    this.r.zoom=zoom;this.resize();
    this.host.scrollLeft=18+t*this.unit-x;this.window(true);
  }
  rebuild(){
    this.ranges=this.r.viewer.plan.ranges;
    this.resize();
  }
  position(){
    this.needle.style.transform='translateX('+(18+this.r.pos*this.unit)+'px)';
  }
  reveal(){
    const x=18+this.r.pos*this.unit;
    if(x>this.host.scrollLeft+this.host.clientWidth-6||x<this.host.scrollLeft+6){
      this.host.scrollLeft=x-this.host.clientWidth*.3;
      this.window();
    }
  }
  wave(){
    const audio=this.r.music?.buffer;
    this.peaks=null;
    if(audio){
      const samples=audio.getChannelData(0),n=Math.min(samples.length,32768),step=samples.length/n;
      const peaks=new Float32Array(n);
      for(let i=0;i<n;++i){
        const end=Math.floor(step*(i+1));let peak=0;
        for(let j=Math.floor(step*i);j<end;j+=Math.max(1,Math.floor(step/256)))peak=Math.max(peak,Math.abs(samples[j]));
        peaks[i]=peak;
      }
      this.peaks=peaks;
    }
    el('film-wave').hidden=!audio;
    if(this.ranges)this.window(true);
  }
  plot(id,width,height,start){
    const c=el(id),scale=Math.min(2,window.devicePixelRatio||1);
    c.width=Math.ceil(width*scale);c.height=Math.ceil(height*scale);
    c.style.width=width+'px';c.style.height=height+'px';c.style.left=start+'px';
    const ctx=c.getContext('2d');ctx.scale(scale,scale);return ctx;
  }
  ticks(){
    const start=this.host.scrollLeft,width=this.host.clientWidth;
    const {fps,frames}=this.r.doc,unit=this.unit;
    const ctx=this.plot('film-scale',width,29,start),ideal=84/unit;
    const nice=n=>{const exp=10**Math.floor(Math.log10(n));return exp*([1,2,5,10].find(d=>d*exp>=n)||10);};
    const step=Math.max(1,Math.round(ideal>fps?fps*nice(ideal/fps):nice(ideal)));
    ctx.fillStyle='#aaabb5';ctx.font='10px ui-monospace, Menlo, monospace';
    for(let i=Math.max(0,Math.floor((start-72)/unit/step)*step);i<=frames;i+=step){
      const x=Math.round(18+i*unit-start);
      if(x>width)break;
      ctx.fillStyle='#aaaeb7';
      const text=step<fps?timeAtFrame(i,fps):Math.floor(i/fps/60)+':'+String(Math.floor(i/fps)%60).padStart(2,'0');
      ctx.fillText(text,x+2,13);
      ctx.fillStyle='#5e6069';ctx.fillRect(x,21,1,8);
      for(let q=1;q<=4;q++)ctx.fillRect(x+Math.round(q*step*unit/5),25,1,4);
    }
    if(!this.peaks)return;
    const wave=this.plot('film-wave',width,19,start),n=this.peaks.length;
    const k=n/(this.r.music.duration*unit*fps);
    wave.fillStyle=this.r.muted?'#545a63':'#87c6c1';
    for(let x=Math.max(0,18-start);x<width&&x<18-start+frames*unit;++x){
      const j=(x+start-18)*k;
      if(j>=n)break;
      let y=0;
      for(let a=Math.floor(j);a<Math.min(n,j+k);a++)y=Math.max(y,this.peaks[a]);
      y=Math.max(.5,Math.min(9,9*y));wave.fillRect(x,9.5-y,1,2*y);
    }
  }
  indexAt(t){
    const list=this.ranges;
    let lo=0,hi=list.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(this.midpoint(mid)<=t)lo=mid+1;else hi=mid;
    }
    return Math.max(0,lo-1);
  }
  midpoint(i){
    const a=this.ranges;
    if(i===a.length)return this.r.doc.frames;
    return i?(a[i].start+a[i-1].end)/2:0;
  }
  window(force=false){
    if(!this.r.viewer||!this.ranges?.length||!(this.unit>0))return;
    this.position();this.ticks();
    const r=this.r,d=r.doc,host=this.host,unit=this.unit;
    const a=this.indexAt(Math.max(0,host.scrollLeft-120)/unit);
    const b=this.indexAt((host.scrollLeft+host.clientWidth+120)/unit);
    if(!force&&this.first===a&&this.last===b)return;
    this.first=a;this.last=b;
    const labels=joinNames(),buttons=[];
    // When multiple edits fall in one pixel, show the top visible card
    // and the selected one. Zoom and keyboard navigation reach every cut.
    let right=-10;
    for(let i=a;i<=b;i++){
      const c=d.clips[i],item=this.ranges[i],project=d.sources[item.index].project;
      const x=18+this.midpoint(i)*unit,w=(this.midpoint(i+1)-this.midpoint(i))*unit;
      if(i!==r.index&&x+w-right<2)continue;
      right=x+w;
      const join=c.overlap?labels[T.transitions.indexOf(c.transition)]:'';
      const title=(i+1)+' · '+project.name;
      const meta=(c.reverse?'← ':'')+(c.num!==c.den?+(c.num/c.den).toFixed(2)+'× · ':'')+(c.frames/d.fps).toFixed(2)+'s';
      buttons.push('<button data-clip="'+i+'" title="'+esc(title+' · '+meta)+'" aria-label="'+esc(title)+'" aria-pressed="'+(i===r.index)+
        '" class="film-clip'+(i===r.index?' active':'')+'" style="left:'+x+'px;width:'+Math.max(2,w-2)+'px;--paper:'+project.background+'">'+
        (w>28?'<div class="film-thumb"></div>':'')+(w>52?'<span>'+esc(project.name)+'</span>':'')+
        (w>86?'<small>'+esc(meta)+'</small>':'')+'</button>');
      if(join){
        const size=Math.max(5,Math.min(40,c.overlap*unit));
        buttons.push('<i class="film-overlap" title="'+esc(join)+'" style="left:'+x+'px;width:'+size+'px">'+(size>=16?icon('undoCut',13):'')+'</i>');
      }
    }
    this.cards.innerHTML=buttons.join('');
    for(const node of $all('[data-clip]',this.cards)){
      const p=d.sources[this.ranges[+node.dataset.clip].index].project;
      const thumb=node.querySelector('.film-thumb');
      if(!thumb)continue;
      const preview=r.posters.get(p);
      if(preview)thumb.style.backgroundImage='url("'+preview+'")';
      else{
        const match=LIBRARY.findIndex(s=>s.name===p.name&&s.layers.length===p.layers.length);
        const pic=POSTERS.example?.[match];
        if(pic)thumb.style.backgroundImage='url("'+pic+'")';
        else thumb.innerHTML=icon('film',20);
      }
    }
  }
  savePoster(frame){
    const r=this.r,addr=r.viewer.plan.frame(frame);
    if(r.viewer.plan.count===2)return;
    const p=r.doc.sources[addr[1]].project;
    if(r.posters.has(p))return;
    const c=document.createElement('canvas');
    c.width=196;c.height=110;
    const scale=Math.min(c.width/r.doc.width,c.height/r.doc.height),w=scale*r.doc.width,h=scale*r.doc.height;
    c.getContext('2d').drawImage(el('film-preview'),(c.width-w)/2,(c.height-h)/2,w,h);
    const url=c.toDataURL('image/webp',.81);r.posters.set(p,url);
    for(const node of $all('[data-clip]',this.cards)){
      const thumb=node.querySelector('.film-thumb');
      if(thumb&&this.ranges[+node.dataset.clip].index===addr[1]){
        thumb.replaceChildren();thumb.style.backgroundImage='url("'+url+'")';
      }
    }
  }
  mark(){
    for(const node of $all('[data-clip]',this.cards)){
      const selected=+node.dataset.clip===this.r.index;
      node.classList.toggle('active',selected);node.setAttribute('aria-pressed',String(selected));
    }
  }
  cursor(clientX){return clamp((clientX-this.rail.getBoundingClientRect().left-18)/this.unit,0,this.r.doc.frames-1);}
  down(e){
    if(this.drag||e.button!==0||!e.isPrimary)return;
    this.host.focus({preventScroll:true});this.r.pause();
    const card=e.target.closest('[data-clip]');
    this.drag={id:e.pointerId,x:e.clientX,here:e.clientX,index:card?+card.dataset.clip:-1};
    try{this.host.setPointerCapture(e.pointerId);}catch{}
    if(!card)this.r.seek(this.cursor(e.clientX),true);
  }
  move(e){
    const drag=this.drag;
    if(!drag||e.pointerId!==drag.id)return;
    drag.here=e.clientX;
    if(!drag.moved&&Math.abs(drag.here-drag.x)<4)return;
    drag.moved=true;
    const pos=this.cursor(drag.here);
    if(drag.index<0)this.r.seek(pos,true);
    else{
      drag.to=this.indexAt(pos);
      const mark=el('film-drop');
      mark.hidden=drag.to===drag.index;
      mark.style.left=(18+this.midpoint(drag.to+(drag.to>drag.index?1:0))*this.unit)+'px';
    }
    const box=this.host.getBoundingClientRect();
    const dx=Math.min(32,Math.max(0,drag.here-box.right+20))-Math.min(32,Math.max(0,box.left+20-drag.here));
    cancelAnimationFrame(this.auto);
    if(dx&&this.host.scrollWidth>this.host.clientWidth)this.auto=requestAnimationFrame(()=>{
      const old=this.host.scrollLeft;
      this.host.scrollLeft+=dx;
      if(this.host.scrollLeft!==old)this.move(e);
    });
  }
  up(e,cancel=false){
    const drag=this.drag;
    if(!drag||e&&e.pointerId!==drag.id)return;
    this.drag=null;cancelAnimationFrame(this.auto);el('film-drop').hidden=true;
    if(this.host.hasPointerCapture(drag.id))this.host.releasePointerCapture(drag.id);
    if(cancel||drag.index<0)return;
    try{
      if(drag.moved&&drag.to!==drag.index){
        const next=T.cuts.move(this.r.doc,drag.index,drag.to);
        this.r.install(next,drag.to);
      }else if(!drag.moved){
        this.r.select(drag.index,false);
        this.r.seek(this.cursor(e.clientX));
      }
    }catch(error){movieIssue(error);}
  }
}
