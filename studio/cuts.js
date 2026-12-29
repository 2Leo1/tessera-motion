// Non-destructive operations on an edit. Source projects are immutable and
// shared. The returned list is ready for Schedule.set, which validates the
// complete edit transaction before changing any active playback addresses.
(function(T){
  'use strict';
  function draft(doc){
    return {...doc,sources:doc.sources.slice(),clips:doc.clips.map(c=>({...c}))};
  }
  function source(doc,i){
    return doc.sources.find(s=>s.id===doc.clips[i].source).project;
  }
  function maxJoin(clips,i){
    if(i<=0||i>=clips.length)return 0;
    const c=clips[i],prev=clips[i-1];
    const max=Math.min(c.frames-1,prev.frames-1,c.frames-(clips[i+1]?.overlap||0),prev.frames-prev.overlap);
    return max<2?0:max;
  }
  function repair(clips){
    // For a reorder preserve the earlier join if there is only room for one.
    for(let i=0;i<clips.length;++i){
      const c=clips[i],prev=clips[i-1];
      const length=prev?Math.min(c.overlap,prev.frames-prev.overlap,c.frames-1,prev.frames-1):0;
      c.overlap=length<2?0:length;
    }
  }
  function maxFrames(doc,i){
    const c=doc.clips[i],p=source(doc,i),remaining=3600*doc.fps;
    if(!c.num)return remaining;
    const end=(p.duration-c.in_frame/p.fps)*doc.fps*c.den/c.num;
    let frames=Math.min(remaining,Math.ceil(end)-c.phase);
    const ok=m=>(c.in_frame*doc.fps*c.den+(m+c.phase)*c.num*p.fps)/(p.fps*doc.fps*c.den)<p.duration;
    // Resolve endpoints by the same rational expression as the clock.
    if(frames>0&&!ok(frames-1))frames--;
    if(frames<remaining&&ok(frames))frames++;
    return Math.max(0,frames);
  }
  function checkIndex(doc,i){
    if(!Number.isInteger(i)||i<0||i>=doc.clips.length)throw new RangeError('Clip index');
  }
  function cutRange(doc,i,start,end){
    checkIndex(doc,i);
    const next=draft(doc),c=next.clips[i];
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>c.frames||start>=end)
      throw new RangeError('Trim range');
    c.phase+=c.reverse?c.frames-end:start;
    c.frames=end-start;
    repair(next.clips);
    return next;
  }
  function canSplit(doc,i,offset){
    const c=doc.clips[i];
    return !!c&&Number.isInteger(offset)&&offset>c.overlap&&offset<c.frames-(doc.clips[i+1]?.overlap||0);
  }
  function split(doc,i,offset,id){
    checkIndex(doc,i);
    if(!canSplit(doc,i,offset))throw new RangeError('Split outside the transition');
    const next=draft(doc),a=next.clips[i],b={...a,id,overlap:0,frames:a.frames-offset};
    if(a.reverse)a.phase+=b.frames;
    else b.phase+=offset;
    a.frames=offset;
    next.clips.splice(i+1,0,b);
    return next;
  }
  function speed(doc,i,num,den=1){
    checkIndex(doc,i);
    if(!Number.isInteger(num)||num<0||num>1000||!Number.isInteger(den)||den<1||den>1000)
      throw new RangeError('Clip rate');
    const next=draft(doc),c=next.clips[i],p=source(next,i);
    if(num&&c.num){
      const factor=c.num*den/(c.den*num);
      c.frames=Math.max(1,Math.ceil((c.phase+c.frames)*factor)-Math.round(c.phase*factor));
      c.phase=Math.round(c.phase*factor);
    }else if(!num&&c.num){
      const offset=c.reverse?c.phase+c.frames-1:c.phase;
      c.in_frame=Math.floor(c.in_frame+offset*p.fps*c.num/(doc.fps*c.den));
      c.phase=0;
    }
    c.num=num;c.den=den;
    c.frames=Math.min(c.frames,maxFrames(next,i));
    repair(next.clips);
    return next;
  }
  function move(doc,from,to){
    checkIndex(doc,from);checkIndex(doc,to);
    const next=draft(doc),[row]=next.clips.splice(from,1);
    next.clips.splice(to,0,row);repair(next.clips);return next;
  }
  function remove(doc,i){
    checkIndex(doc,i);
    if(doc.clips.length===1)throw new RangeError('Keep one clip');
    const next=draft(doc),[old]=next.clips.splice(i,1);
    if(!next.clips.some(c=>c.source===old.source))next.sources=next.sources.filter(s=>s.id!==old.source);
    repair(next.clips);return next;
  }
  function retime(doc,fps){
    const next=draft(doc),ratio=fps/doc.fps;
    if(!Number.isInteger(fps)||fps<1||fps>240)throw new RangeError('Frame rate');
    next.fps=fps;
    // Round absolute boundaries so a long line of off-grid edits does not
    // accumulate the same fractional error once per cut.
    let end=0;
    for(let i=0;i<next.clips.length;i++){
      const c=next.clips[i];
      const start=end-c.overlap;
      end=start+c.frames;
      c.overlap=Math.round((start+c.overlap)*ratio)-Math.round(start*ratio);
      c.frames=Math.max(1,Math.round(end*ratio)-Math.round(start*ratio));
      c.phase=Math.round(c.phase*ratio);
      c.frames=Math.min(c.frames,maxFrames(next,i));
      if(!c.frames)throw new RangeError('Clip too short for this frame rate');
    }
    repair(next.clips);
    return next;
  }
  T.cuts=Object.freeze({draft,source,canSplit,split,trim:cutRange,speed,maxFrames,maxJoin,repair,move,remove,retime});
})(globalThis.Tessera);
