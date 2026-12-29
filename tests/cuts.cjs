'use strict';
const assert=require('node:assert/strict');
require(process.env.TESSERA_RUNTIME||'../build/tessera.js');
const T=globalThis.Tessera,C=T.cuts;
let count=0;
for(const fps of [24,30,60,120,240]){
  for(const speed of [[1,1],[1,2],[5,4],[25,24],[0,1]]){
    const scenes=[{fps:30,layers:[],duration:3},{fps:24,layers:[],duration:9},{fps:48,layers:[],duration:3}];
    const raw=T.cutList(scenes,{fps,overlap:Math.floor(fps/4)});
    for(const reverse of [true,false]){
      const original=new T.Schedule(raw),changed=new T.Schedule(raw);
      const full=C.draft(raw);
      const n=fps*4;
      Object.assign(full.clips[1],{frames:n,reverse,phase:13,in_frame:12,num:speed[0],den:speed[1]});
      original.set(full);
      const doc=original.scene,start=original.ranges[1].start;
      assert.ok(C.maxFrames(doc,1)>=n);
      const max=C.draft(doc);max.clips[1].frames=C.maxFrames(max,1);
      if(!speed[0])max.clips[1].frames=3*fps;
      changed.set(max);
      if(speed[0]){
        max.clips[1].frames++;assert.throws(()=>changed.set(max));
      }
      const m=Math.round(n*.6);
      changed.set(C.split(doc,1,m,'split'));
      assert.equal(changed.scene.frames,doc.frames);
      for(let f=0;f<doc.frames;f++){
        const a=original.frame(f),b=changed.frame(f);
        for(const k of [1,2,4,5,6,7])assert.equal(a[k],b[k]);
        count++;
      }
      changed.set(C.trim(doc,1,m,n));
      for(let i=fps;i<n-m-fps/4;i++)assert.equal(original.frame(start+m+i)[2],changed.frame(start+i)[2]);
      changed.set(C.trim(doc,1,0,m));
      for(let i=fps;i<m-fps/4;i++)assert.equal(original.frame(start+i)[2],changed.frame(start+i)[2]);
      for(const to of [0,1,2])changed.set(C.move(doc,1,to));
      for(const to of [0,1,2])changed.set(C.remove(doc,to));
      assert.throws(()=>C.split(doc,1,0,'X'));
      assert.throws(()=>C.split(doc,1,n-1,'X'));
      assert.throws(()=>C.trim(doc,1,0,n+1));
      assert.throws(()=>C.speed(doc,1,1,0));
      for(const rate of [24,60,120,240])changed.set(C.retime(doc,rate));
      for(const rate of [[1,4],[2,1],[3,2],[1,1],[0,1]])changed.set(C.speed(doc,1,...rate));
      assert.equal(doc.clips[1].frames,n);
      assert.equal(doc.clips.length,3);
      original.dispose();changed.dispose();
    }
  }
}
console.log('PASS',count,'unchanged frame addresses after forward/reverse cuts, trims, freeze, retime, speed and reorder');
