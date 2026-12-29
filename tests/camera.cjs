'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const T=globalThis.Tessera={catalog:require('../catalog.json'),binary:fs.readFileSync(join(__dirname,'../build/engine.wasm'))};
require('../studio/scene.js');
require('../studio/motion.js');
const {P}=T;
const camera=new T.Motion(T.project({layers:[
  {id:'base',shape:'camera',x:10,scale:2},
  {id:'rig',enabled:false,y:-30,rz:90},
  {id:'cut',shape:'camera',parent:'rig',start:1,end:3,x:0,y:-4},
  {id:'art',x:20,echoes:4,shutter:1,size:3,links:'rays'},
  {id:'hud',x:20,screen:true}
]}));
assert.equal(camera.sample('art',0).instances[3],20);
assert.equal(camera.sample('hud',1).instances[3],20);
const hit=camera.sample('art',1);
assert.ok(Math.abs(hit.instances[3]-30)<1e-4);
assert.ok(Math.abs(hit.instances[7]+16)<1e-4);
assert.equal(camera.sample('art',3).instances[3],20);
assert.equal(camera.sample('cut',1),null);
let echoes=0;
camera.each(1.05,shot=>{
  if(shot.layer.id!=='art')return;
  assert.ok(Math.abs(shot.values[P.x]-30)<1e-4);
  echoes++;
});
assert.equal(echoes,5);
camera.dispose();
const {sin,cos}=Math;
const maxDelta={x:0,y:0,z:0};
for(let i=0;i<200;i++){
  const rig=j=>({rx:sin(i*j+1)*360,ry:cos(i*3*j)*360,rz:sin(i+j*j)*360,x:5*j,y:-20,z:0});
  const m=new T.Motion(T.project({layers:[
    {id:'cam',shape:'camera',scale:1+.8*cos(i),...rig(1)},
    {id:'a',...rig(2)},{id:'b',parent:'a',...rig(3)},
    {id:'c',...rig(4),parent:'b'}
  ]}));
  const pt=()=>{
    const v=m.sample('c',1).instances;
    return [v[3]/(1-v[11]/1536),v[7]/(1-v[11]/1536),v[11]];
  };
  const [x,y,z]=pt();
  const b=m.grabBasis('c',z,1536);
  const c=m.scene.layers.at(-1);
  for(let n=0;n<3;n++) c['xyz'[n]]+=15*b[n]-25*b[n+3];
  m.patch(c);
  const q=pt();
  [x+15,y-25,z].forEach((a,j)=>{
    const err=Math.abs(a-q[j]);
    assert.ok(err<.0002,String(err));
    const key='xyz'[j]; maxDelta[key]=Math.max(err,maxDelta[key]);
  });
  m.dispose();
}
console.log('PASS camera cuts, parent pin, overlays, stable echoes, drag with 200 camera / parent triples',maxDelta);
