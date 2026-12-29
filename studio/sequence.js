// A cut list refers to self-contained projects. Its own clock is measured
// in whole edit frames. Blood owns scheduling, local time and interpolation.
(function(T){
  'use strict';
  const {check,number,word,list,record,pick,put,compact}=T.rules;
  const transitions=Object.freeze(['dissolve','iris','curtain','push','prism','lattice']);
  const defaults={version:2,kind:'sequence',width:1920,height:1080,fps:60,name:'Untitled'};
  const clipDefaults={in_frame:0,phase:0,num:1,den:1,reverse:false,overlap:0,transition:'dissolve',ease:'smooth'};
  const step=14;
  function identity(s,path,used){
    word(s,path);check(s.length,path,'empty id');check(!used.has(s),path,'duplicate '+s);
    used.add(s);return s;
  }
  // Internal editing can share source snapshots already owned by this
  // document. External input is always validated in full, even unused sources.
  function normalize(source,known){
    const src=record(typeof source==='string'?JSON.parse(source):source,'sequence');
    check(src.version===2&&src.kind==='sequence','sequence','version 2 required');
    const doc=put(src,defaults,'');
    number(doc.width,'width',16,8192,true);number(doc.height,'height',16,8192,true);
    check(doc.width*doc.height<=33554432,'resolution','up to 32 megapixels');
    number(doc.fps,'fps',1,240,true);word(doc.name,'name');
    const sourceIds=new Set(),clipIds=new Set();
    doc.sources=list(src.sources,'sources',512).map((s,i)=>{
      const p='sources['+i+'].';
      record(s,p);
      const id=identity(s.id,p+'id',sourceIds);
      try {
        return {id,project:known?.has(s.project)?s.project:T.project(s.project)};
      }catch(e){if(e instanceof T.SceneError)throw new T.SceneError(p+'project.'+e.path,e.reason);throw e;}
    });
    check(doc.sources.length,'sources','at least one scene');
    doc.clips=list(src.clips,'clips',32768).map((s,i)=>{
      const p='clips['+i+'].';
      const c=put(record(s,p),clipDefaults,p);
      c.id=identity(s.id,p+'id',clipIds);
      c.source=word(s.source,p+'source');
      check(sourceIds.has(c.source),p+'source','unknown scene');
      c.frames=number(s.frames,p+'frames',1,doc.fps*3600,true);
      number(c.in_frame,p+'in_frame',0,864000,true);
      number(c.phase,p+'phase',0,864000,true);
      number(c.num,p+'num',0,1000,true);
      number(c.den,p+'den',1,1000,true);
      number(c.overlap,p+'overlap',0,864000,true);
      pick(c.transition,p+'transition',transitions);
      pick(c.ease,p+'ease',T.catalog.eases);
      return c;
    });
    check(doc.clips.length,'clips','at least one clip');
    return doc;
  }
  function sequenceData(doc){
    const {name,width,height,fps}=doc;
    return {version:2,kind:'sequence',name,width,height,fps,
      sources:doc.sources.map(s=>({id:s.id,project:T.projectData(s.project)})),
      clips:doc.clips.map(c=>compact(c,clipDefaults))};
  }
  const clipsToFrames=(p,fps)=>Math.max(1,Math.ceil(p.duration*fps-1e-8));
  // Explain a rejected edit without running a second sampler in this host.
  function locate(doc,indices){
    const bad=(i,why)=>{throw new T.SceneError('clips['+i+']',why);};
    let total=0;
    for(let i=0;i<doc.clips.length;i++){
      const c=doc.clips[i],prev=doc.clips[i-1];
      if(c.overlap===1 || (c.overlap>0&&(!prev||c.overlap>=prev.frames||c.overlap>=c.frames)))
        bad(i,'transition must fit both clips');
      if(prev&&prev.overlap+c.overlap>prev.frames)bad(i,'three overlapping clips');
      const p=doc.sources[indices.get(c.source)].project;
      const last=(c.in_frame*doc.fps*c.den+(c.phase+c.frames-1)*p.fps*c.num)/(doc.fps*p.fps*c.den);
      if(last>=p.duration)bad(i,'clip exceeds source duration');
      total+=c.frames-c.overlap;
      if(total>3600*doc.fps)bad(i,'sequence exceeds one hour');
    }
    throw new T.SceneError('sequence','invalid edit');
  }
  class Schedule {
    constructor(source){
      this.e=T.kernel();this.ptr=this.bytes=0;
      this.set(source);
    }
    set(source){
      const known=this.scene?new WeakSet(this.scene.sources.map(x=>x.project)):null;
      const doc=normalize(source,known);
      const n=doc.clips.length;
      const indices=new Map(doc.sources.map((s,i)=>[s.id,i]));
      const bytes=(step*n+8)*8;
      const e=this.e;
      const ptr=e.blood_alloc(bytes,16)>>>0;
      if(!ptr)throw new RangeError('Cannot allocate edit schedule');
      const tmp=e.blood_alloc(n*12*8,16)>>>0;
      if(!tmp){e.blood_free(ptr,bytes);throw new RangeError('Cannot allocate clip list');}
      try {
        const rows=new Float64Array(e.memory.buffer,tmp,12*n);
        for(let i=0;i<n;++i){
          const c=doc.clips[i],index=indices.get(c.source),p=doc.sources[index].project;
          rows.set([index,p.fps,p.duration,c.frames,c.in_frame,c.num,c.den,+c.reverse,c.phase,c.overlap,
            transitions.indexOf(c.transition),T.catalog.eases.indexOf(c.ease)],12*i);
        }
        const total=e.tm_edit_compile(doc.fps,tmp,rows.length,ptr,step*n);
        if(!total)locate(doc,indices);
        doc.duration=total/doc.fps;doc.frames=total;
      }catch(err){
        e.blood_free(ptr,bytes);throw err;
      }finally{e.blood_free(tmp,12*n*8);}
      if(this.ptr)e.blood_free(this.ptr,this.bytes);
      this.ptr=ptr;this.bytes=bytes;
      this.scene=doc;this.length=step*n;
      this.pos=ptr+8*this.length;
      this.indices=indices;
      // Timeline UI may inspect these values without holding a view into
      // growable memory. They are never used as inputs to the sampler.
      const table=new Float64Array(e.memory.buffer,ptr,this.length);
      this.ranges=doc.clips.map((c,i)=>({start:table[i*step],end:table[i*step+1],index:table[i*step+2]}));
      this.out=null;
      return this;
    }
    read(count){
      if(!count)throw new RangeError('Time outside the edit');
      if(this.out?.buffer!==this.e.memory.buffer)this.out=new Float64Array(this.e.memory.buffer,this.pos,8);
      this.count=count;
      return this.out;
    }
    frame(index,rate=this.scene.fps){
      if(!Number.isInteger(index)||index<0||index>=864000||!Number.isInteger(rate)||rate<1||rate>240)
        throw new RangeError('Frame or frame rate outside the edit');
      return this.read(this.e.tm_edit_frame(this.scene.fps,this.ptr,this.length,index,rate,this.pos,8));
    }
    at(time){
      if(!Number.isFinite(time))throw new TypeError('Expected seconds');
      return this.read(this.e.tm_edit_at(this.scene.fps,this.ptr,this.length,time,this.pos,8));
    }
    dispose(){
      if(this.ptr)this.e.blood_free(this.ptr,this.bytes);
      this.ptr=this.bytes=0;this.out=this.scene=this.e=null;
    }
  }
  function sequence(raw){
    const plan=new Schedule(raw),doc=plan.scene;
    plan.dispose();return doc;
  }
  function cutList(scenes,{name='Montage',fps,width,height,overlap=0,transition='dissolve'}={}){
    const projects=scenes.map(T.project);
    if(!projects.length)throw new T.SceneError('sources','at least one scene');
    fps??=projects[0].fps;width??=projects[0].width;height??=projects[0].height;
    const sources=projects.map((project,i)=>({id:'s'+(i+1),project}));
    const clips=sources.map(({id,project},i)=>({id:'c'+(i+1),source:id,frames:clipsToFrames(project,fps),
      overlap:i?overlap:0,transition}));
    return sequence({version:2,kind:'sequence',name,width,height,fps,sources,clips});
  }
  Object.assign(T,{Schedule,sequenceData,sequence,cutList,clipsToFrames,transitions});
})(globalThis.Tessera);
