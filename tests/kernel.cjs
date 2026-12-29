'use strict';
// This test uses the same WASM and adapter as the editor, without a DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const T = globalThis.Tessera = {
  catalog:require('../catalog.json'),
  binary:fs.readFileSync(process.env.TESSERA_WASM || join(__dirname,'../build/engine.wasm'))
};
const m = new WebAssembly.Module(T.binary);
assert.deepEqual(WebAssembly.Module.imports(m),[]);
require('../studio/scene.js');
require('../studio/motion.js');
const {P} = T;
const scene = T.project({duration:5, cues:[0.5], analyzer:[0.4,0,0.2,0.5],
  layers:[
    {id:'root',x:10,rz:90,enabled:false,size:0},
    {id:'local',parent:'root',y:20,scale:0,enabled:false},
    {id:'swarm',parent:'local',x:15,count:5,layout:'ring',motion:'orbit',links:'rays',
      echoes:3,shutter:1,falloff:0.6,
      bindings:[{source:'low',field:'scale',amount:2},{source:'cue',field:'scale',amount:1}],
      keys:[{field:'size',time:0,value:100,ease:'hold'},{field:'size',time:0.2,value:2}]}
  ]});
assert.deepEqual(T.project(T.serialize(scene)),scene);
assert.deepEqual(T.project(T.serialize(T.project({layers:[]}))).layers,[]);
for (const scene of [{},{layers:[{shape:'invalid'}]},{layers:[{count:0}]},{layers:[{path:[1]}]},
  {layers:[{parent:'oops'}]},{layers:[{id:'a',parent:'b'},{id:'b',parent:'a'}]},
  {layers:[{id:'a'},{id:'a'}]}, {layers:[{keys:[{field:'x',value:NaN,time:0}]}]}]) {
  assert.throws(() => T.project(scene),T.SceneError);
}
const motion = new T.Motion(scene);
assert.ok(Math.abs(motion.at('swarm',0)[P.scale]-1.8)<1e-6);
assert.equal(motion.at('swarm',0.5)[P.scale],2);
assert.equal(motion.at('swarm',0.2-1e-10)[P.size],100);
assert.equal(motion.at('swarm',0.2)[P.size],2);
assert.equal(motion.at('swarm',5),null);
let shot = motion.sample('swarm',0.75);
assert.equal(shot.count,5);
assert.equal(shot.segments,5);
assert.ok(Math.abs(shot.links[0]+10)<1e-4);
assert.ok(Math.abs(shot.links[1]-15)<1e-4);
const reference = shot.instances.slice();
let prev = -1;
assert.deepEqual(motion.each(3, frame => {
  assert.ok(frame.time > prev);
  prev = frame.time;
}),{batches:4,count:20,segments:20});
assert.deepEqual(motion.sample('swarm',0.75).instances,reference);
for (let d=0;d<4;d++) for (let k=0;k<21;k++) {
  const geo=motion.mesh(k,d);
  assert.ok(geo.length>0 && geo.length%24===0 && geo.every(Number.isFinite));
}
const stress = T.project({layers:[{id:'x',count:65536,layout:'grid',links:'grid',radius:500}]});
motion.set(stress);
const peak = motion.e.memory.buffer.byteLength;
for (let i=0;i<6;i++) {
  motion.set(i%2 === 0 ? scene : stress);
  motion.each(0.5,()=>{});
}
shot = motion.sample('x',0);
assert.equal(shot.count,65536);
assert.equal(shot.segments,2*256*255);
assert.equal(motion.e.memory.buffer.byteLength,peak);
assert.ok(shot.instances.every(Number.isFinite));
motion.dispose();
console.log('PASS scene format, signals, keyframes, parenting, random seek, 84 mesh modes and 65,536 copies');
