// Run from the repository root after tools/build.py. --stress also exercises
// the triangle cap and checks that repeat imports reuse the Wasm heap.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const T=globalThis.Tessera={
  catalog:require('../catalog.json'),
  binary:fs.readFileSync(process.env.TESSERA_WASM || join(__dirname,'../build/engine.wasm'))
};
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(T.binary)),[]);
require('../studio/scene.js');
require('../studio/motion.js');
require('../studio/obj.js');
const motion=new T.Motion(T.project({layers:[{id:'sample',shape:'cube',layout:'ring',count:11}]}));
const before=motion.sample('sample',.5).instances.slice();
const obj=text=>T.decodeObj(text,motion);
const source=fs.readFileSync(join(__dirname,'../examples/obj/iris.obj'),'utf8');
const iris=obj(source);
assert.equal(iris.length,98*24);
assert.deepEqual(iris,T.decodeObj(source));
function check(vertices) {
  assert.ok(vertices instanceof Float32Array);
  assert.ok(vertices.length>0 && vertices.length%24===0);
  assert.ok(vertices.every(Number.isFinite));
  for (let i=0;i<vertices.length;i+=8) {
    for(let j=i;j<i+3;j++) assert.ok(Math.abs(vertices[j])<=.500001);
    assert.ok(Math.abs(Math.hypot(vertices[i+3],vertices[i+4],vertices[i+5])-1)<1e-5);
  }
}
check(iris);
const square='v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\n';
const face='f 1 2 3 4\n';
const m=obj(square+face);
check(m);
assert.equal(m.length,48);
assert.deepEqual(obj(square+'f -4 -3 -2 -1'),m);
assert.deepEqual(obj('\uFEFF# ♻\r\n'+square+face),m);
assert.throws(()=>obj('v 0 1 NaN'),e=>e instanceof T.ObjError && e.code===2 && e.line===1);
assert.throws(()=>obj(square+'f 1 2 0'),e=>e.code===3 && e.line===5);
assert.throws(()=>obj(square+'f 1 3 2 4'),e=>e.code===6 && /line 5/.test(e.message));
assert.throws(()=>obj(square+'f '+'1 '.repeat(259)),e=>e.code===5);
assert.throws(()=>obj(null),TypeError);
// Exercise clockwise and counterclockwise concave polygons. Their area is
// independent of which ears are selected. Compare to the shoelace sum.
for (let n=5;n<=256;n+=5) {
  const ring=Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n,r=i%2?.54:1;
    return [r*Math.cos(a),r*Math.sin(a)];
  });
  const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]);
  const size=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
  const points=ring.map(([x,y])=>'v '+x+' '+y+' 0\n').join('');
  const ids=ring.map((_,i)=>i+1);
  const area=ring.reduce((sum,[x,y],i)=>{
    const [u,v]=ring[(i+1)%n];
    return sum+x*v-y*u;
  },0)/(size*size);
  for (const sign of [1,-1]) {
    if (sign<0) ids.reverse();
    const out=obj(points+'f '+ids.join(' '));
    check(out);
    assert.equal(out.length,(n-2)*24);
    let sum=0;
    for(let i=0;i<out.length;i+=24) {
      const twice=(out[i+8]-out[i])*(out[i+17]-out[i+1])-(out[i+16]-out[i])*(out[i+9]-out[i+1]);
      assert.ok(twice*sign>0);
      sum+=twice;
    }
    assert.ok(Math.abs(sum-sign*area)<1e-5);
  }
}
if (process.argv.includes('--stress')) {
  const big=square+'s 1\n'+face.repeat(50000);
  assert.equal(obj(big).length,100000*24);
  const warm=motion.e.memory.buffer.byteLength;
  for (let i=0;i<3;i++) assert.equal(obj(big).length,100000*24);
  assert.equal(motion.e.memory.buffer.byteLength,warm);
  assert.throws(()=>obj(big+face),e=>e.code===7 && e.line===50006);
}
// Growing Wasm memory detaches old views. An import must restore the editor's
// live views on both the success and the error path.
assert.deepEqual(motion.sample('sample',.5).instances,before);
assert.deepEqual(obj(source),iris);
motion.dispose();
console.log('PASS OBJ · Iris, independent indices, malformed input, 102 concave faces and motion arena');
