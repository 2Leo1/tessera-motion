// Run node tests/profiles.cjs after building engine.wasm. --stress also
// writes and reads back the largest partially grown tube, entirely in memory.
'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const root=join(__dirname,'..');
const T=globalThis.Tessera={
  catalog:require(join(root,'catalog.json')),
  binary:fs.readFileSync(process.env.TESSERA_WASM||join(root,'build/engine.wasm'))
};
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(T.binary)),[]);
for(const unit of ['scene','motion','drawing','assets','obj','profile','budget'])
  require(join(root,'studio',unit+'.js'));
const motion=new T.Motion(T.project({layers:[]}));
const generate=options=>T.profileMesh(motion,options);
const near=(x,y,tol=2e-6)=>assert.ok(Math.abs(x-y)<tol,'expected '+x+' ≈ '+y);
function bounds(mesh) {
  const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let i=0;i<mesh.length;i+=8)for(let k=0;k<3;k++){
    box[k]=Math.min(box[k],mesh[i+k]);
    box[k+3]=Math.max(box[k+3],mesh[i+k]);
  }
  return box;
}

// Weld exact positions across UV and cap seams. Each directed edge must
// have one opposite edge. Sphere-like solids have Euler number 2, loops 0.
function shell(mesh,euler=2) {
  assert.ok(mesh instanceof Float32Array&&mesh.length>0&&mesh.length%24===0);
  assert.ok(mesh.every(Number.isFinite));
  const points=new Map(),edges=new Set();
  for(let i=0;i<mesh.length;i+=24) {
    const ax=mesh[i+8]-mesh[i],ay=mesh[i+9]-mesh[i+1],az=mesh[i+10]-mesh[i+2];
    const bx=mesh[i+16]-mesh[i],by=mesh[i+17]-mesh[i+1],bz=mesh[i+18]-mesh[i+2];
    const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx;
    const ids=[];
    for(let o=i;o<i+24;o+=8){
      const key=[mesh[o],mesh[o+1],mesh[o+2]].join(',');
      if(!points.has(key)) points.set(key,points.size);
      ids.push(points.get(key));
      const nx=mesh[o+3],ny=mesh[o+4],nz=mesh[o+5];
      near(Math.hypot(nx,ny,nz),1,1e-5);
      assert.ok(nx*x+ny*y+nz*z>0,'winding or collapsed face at '+i/24);
      assert.ok(mesh[o+6]>=0&&mesh[o+6]<=1&&mesh[o+7]>=0&&mesh[o+7]<=1);
    }
    for(let j=0;j<3;j++){
      const edge=ids[j]*65536+ids[(j+1)%3];
      assert.ok(!edges.has(edge),'duplicate directed edge');
      edges.add(edge);
    }
  }
  for(const edge of edges)assert.ok(edges.has((edge%65536)*65536+Math.floor(edge/65536)),'open seam');
  assert.equal(points.size-edges.size/2+mesh.length/24,euler);
}

// The OBJ reader centers and uniformly fits the positions. Texture
// coordinates, normals and the orientation of each face should survive.
function roundTrip(mesh) {
  const text=T.toOBJ(mesh);
  assert.equal(text,T.toOBJ(mesh));
  const copy=T.decodeObj(text,motion),box=bounds(mesh);
  assert.equal(copy.length,mesh.length);
  const span=Math.max(...box.slice(3).map((v,i)=>v-box[i]));
  for(let i=0;i<mesh.length;i+=8){
    for(let k=0;k<3;k++)near(copy[i+k],(mesh[i+k]-(box[k+3]+box[k])/2)/span);
    for(let k=3;k<8;k++)near(copy[i+k],mesh[i+k]);
  }
}
function ring(count) {
  return Array.from({length:count},(_,i)=>{
    const a=2*Math.PI*i/count;
    return [.66*Math.cos(a),.66*Math.sin(a),.22*Math.sin(3*a)+.11*Math.cos(2*a)];
  }).flat();
}
const line=[-1,0,0,1,0,0];
const cylinder=[.5,-1,0,.5,1,0];
const loop={profile:ring(47),profile_closed:true,ripple:.08,phase:.125};

// The first temporary mesh can grow Wasm memory, detaching source views
// borrowed from the same Motion. Preserve their contents before allocation.
function borrowed() {
  motion.set(T.project({layers:[{id:'p',shape:'tube',profile:line}]}));
  const row=motion.byId.get('p');
  const view=motion.f32.subarray(row.profile/4,row.profile/4+row.profileLen);
  const a=generate({profile:view});
  assert.deepEqual(a,generate({profile:line}));
  assert.strictEqual(motion.f32.buffer,motion.e.memory.buffer);
}

function surfaces() {
  for(const shape of ['tube','lathe']){
    const opts={shape,ripple:.25,phase:.125};
    const a=generate(opts);
    shell(a);
    assert.deepEqual(a,generate({...opts,phase:-.875}));
    assert.notDeepEqual(a,generate({...opts,phase:.375}));
    assert.equal(generate({shape,growth:0}).length,0);
    shell(generate({shape,facets:3,ripple:-1}));
    roundTrip(a);
  }
  shell(generate({profile_closed:true,ripple:1}),0);
  shell(generate({shape:'lathe',growth:1e-8}));
  shell(generate({profile:new Float32Array(line),growth:1e-8}));
  const part=generate({profile:[-1,0,0,-.8,0,0,-.8,0,0,1,0,0],pipe:.4,growth:.375});
  shell(part);
  bounds(part).forEach((v,k)=>near(v,[-.5,-.1,-.1,-.125,.1,.1][k]));
  assert.equal(part.length,18*16*8);
  const vase=generate({shape:'lathe',profile:cylinder});
  shell(vase);
  assert.deepEqual(vase,generate({shape:'lathe',profile:[-.5,1,1,-.5,-1,-1]}));
  const poles=generate({shape:'lathe',profile:[0,-1,0,.8,-.25,0,.6,.75,0,0,1,0],facets:32});
  shell(poles);
  roundTrip(poles);
  const closed=generate(loop);
  shell(closed,0);
  assert.deepEqual(closed,generate({...loop,profile:[...loop.profile,...loop.profile.slice(0,3)]}));
  shell(generate({...loop,growth:.8}));
  roundTrip(closed);
}

// An open cut in a non-planar loop must follow the same corrected
// orientation as the full tube. Compare the U=0 edge as growth crosses
// each station. Dropping the distributed twist causes a visible jump.
function orientation() {
  const options={facets:8,pipe:.3,profile_closed:true,
    profile:[.8,0,0,.2,.9,1,-.8,0,0,0,-.3,1,.6,-.6,.6]};
  const whole=generate(options);
  const stations=[...new Set(whole.filter((v,i)=>i%8===7))].sort((a,b)=>a-b);
  function seam(mesh,v) {
    for(let i=0;i<mesh.length;i+=8)
      if(mesh[i+6]===0&&mesh[i+7]===v)return mesh.slice(i,i+3);
    assert.fail('missing seam at '+v);
  }
  assert.equal(stations.length,6);
  for(const v of stations.slice(1)){
    const expected=seam(whole,v);
    for(const growth of [v,Math.fround(v-1e-6)]){
      const actual=seam(generate({...options,growth}),growth);
      for(let k=0;k<3;k++)near(actual[k],expected[k],2e-5);
    }
  }
}

function obj() {
  const mesh=Float32Array.of(
    0,-.25,0, 0,0,1, 0,0, .5,-.25,0, 0,0,1, 1,0, 0,.25,0, 0,0,1, 0,1);
  // Inspect the file independently of the reader. Both Y and V flip
  // and triangle order reverses in right-handed OBJ coordinates.
  const text=T.toOBJ(mesh),lines=text.split('\n');
  const data=tag=>lines.filter(s=>s.startsWith(tag+' ')).map(s=>s.split(' ').slice(1).map(Number));
  const pos=data('v'),uv=data('vt'),norm=data('vn');
  assert.equal(pos.length,3);assert.equal(uv.length,3);assert.equal(norm.length,1);
  const corners=lines.find(s=>s.startsWith('f ')).split(' ').slice(1);
  const values=corners.map(s=>{
    const [v,t,n]=s.split('/').map(Number);
    return [...pos[v-1],...norm[n-1],...uv[t-1]];
  });
  assert.deepEqual(values,[[0,.25,0,0,0,1,0,1],[0,-.25,0,0,0,1,0,0],[.5,.25,0,0,0,1,1,1]]);
  roundTrip(mesh);
  for(const size of [0,8,24,2400024])assert.throws(()=>T.toOBJ(new Float32Array(size)),RangeError);
  mesh[3]=NaN;
  assert.throws(()=>T.toOBJ(mesh),RangeError);
}
function reject() {
  const invalid=[
    {shape:'mesh'},{facets:2},{facets:3.5},{facets:33},{phase:Infinity},
    {pipe:0},{pipe:1.1},{growth:-1},{growth:1.1},{ripple:-1.1},{ripple:NaN},
    {profile:[0,1]},{profile:[0,0,0]},{profile:ring(321)},{profile:[0,0,0,0,0,0]},
    {profile_closed:'false'},{profile:null},{profile:['0',0,0,1,0,0]},
    {profile:[null,0,0,1,0,0]},{profile:[1+1e-10,0,0,1,0,0]},{profile:[2,0,0,1,0,0],growth:0},
    {profile:line,profile_closed:true},{shape:'lathe',profile:[0,-1,0,0,1,0]},
    {profile:[0,0,NaN,1,0,0]},{profile:[0,0,0,-1.1,0,0]}
  ];
  for(const options of invalid)assert.throws(()=>generate(options),RangeError);
  for(const profile of [[0,0,0],ring(321),[0,0,0,1,0,Infinity],[0,0,0,1,0,1.1]])
    assert.throws(()=>T.layer({shape:'tube',profile}),T.SceneError);
}
function runtime() {
  const scene=T.project({projection:'ortho',duration:4,layers:[
    {id:'a',shape:'tube',profile:line,size:240,pipe:.4,keys:[
      {field:'growth',time:0,value:0,ease:'linear'},
      {field:'growth',time:2,value:1}]},
    {id:'b',shape:'lathe',profile:cylinder,size:240,x:240},
    {id:'wave',shape:'tube',...loop,speed:1.5,enabled:false}
  ]});
  motion.set(scene);
  const engine={motion,scene};
  const measure=(id,t)=>T.measure(engine,id,t);
  const pick=(x,y,t)=>T.pick(engine,x,y,t,{slop:0})?.id;
  assert.equal(measure('a',0),null);
  assert.equal(pick(-50,0,0),undefined);
  assert.deepEqual(Array.from(measure('a',1).box),[-120,-24,0,24]);
  assert.deepEqual(Array.from(measure('b',1).box),[180,-120,300,120]);
  assert.equal(pick(-50,0,1),'a');
  assert.equal(pick(50,0,1),undefined);
  assert.equal(pick(50,0,2),'a');
  assert.equal(pick(200,20,2),'b');
  assert.equal(pick(200,121,2),undefined);
  for(const id of ['a','b','wave']){
    const sample=motion.sample(id,1);
    const v=sample.values;
    const mesh=T.geometry(motion,null,sample,'auto');
    assert.strictEqual(mesh.buffer,motion.e.memory.buffer);
    const actual=mesh.slice();
    const expected=generate({...sample.layer,growth:v[T.P.growth],phase:v[T.P.phase]+v[T.P.progress]*v[T.P.speed]});
    assert.deepEqual(actual,expected);
  }
  const layer=scene.layers[0];
  layer.profile=[-.5,0,0,1,0,0];
  motion.patch(layer);
  near(measure('a',2).box[0],-60);
  layer.profile[0]=0;
  motion.patch(layer);
  near(measure('a',2).box[0],0);
}

function projection() {
  const scene=T.project({width:640,height:360,projection:'perspective',layers:[{
    id:'s',shape:'tube',profile:line,size:240,x:45,y:-17,z:85,
    rx:23,ry:37,rz:14,pipe:.3,scale:.8,sy:.7,sz:1.6
  }]});
  motion.set(scene);
  const engine={motion,scene},lens=1.6*scene.width;
  const shot=motion.sample('s',0),m=shot.instances,geo=T.geometry(motion,null,shot,'auto');
  const box=[Infinity,Infinity,-Infinity,-Infinity];
  for(let i=0;i<geo.length;i+=8){
    const row=j=>m[j]*geo[i]+m[j+1]*geo[i+1]+m[j+2]*geo[i+2]+m[j+3];
    const w=1-row(8)/lens,x=row(0)/w,y=row(4)/w;
    box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
    box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
  }
  const exact=T.measure(engine,'s',0);
  assert.equal(exact.conservative,false);
  exact.box.forEach((v,i)=>near(v,box[i],.001));
  const w=1-m[11]/lens;
  assert.equal(T.pick(engine,m[3]/w,m[7]/w,0)?.id,'s');
  assert.equal(T.pick(engine,box[2]+2,box[3]+2,0),null);
}

function limits() {
  const max={shape:'tube',profile:ring(320),profile_closed:true,facets:32,growth:.99999};
  const reference=generate(max);
  assert.equal(reference.length,321*6*32*8);
  assert.ok(reference.every(Number.isFinite));
  const scene=T.project({projection:'ortho',layers:[{id:'p',...max,count:64}]});
  motion.set(scene);
  const batch=motion.sample('p',0);
  const mesh=T.geometry(motion,null,batch,'auto');
  assert.deepEqual(mesh,reference);
  const budget=new T.PreviewBudget(scene,{width:640,height:360},'pick');
  assert.throws(()=>budget.take(motion,null,batch,mesh),e=>e.cost==='vertices');
  const coarse=T.measure({motion,scene},'p',0),b=bounds(reference);
  assert.equal(coarse.conservative,true);
  const size=scene.layers[0].size;
  for(let k=0;k<2;k++){
    assert.ok(coarse.box[k]<=size*b[k]+.001);
    assert.ok(coarse.box[k+2]>=size*b[k+3]-.001);
  }

  // The raw Blood API returns required vertex count for smaller destinations.
  // Never write a partial vertex or a byte past the declared destination.
  T.work(motion,96,(ptr,buffer)=>{
    const dst=new Float32Array(buffer,ptr,24);
    dst.fill(7);
    const call=(sides,n)=>motion.e.tm_profile(0,0,0,sides,0,.12,1,0,0,ptr,n);
    const expected=call(16,0);
    assert.ok(expected>0);
    assert.equal(call(33,24),0);
    assert.ok(dst.every(x=>x===7));
    assert.equal(call(16,15),expected);
    assert.ok(dst.slice(0,8).every(x=>x!==7));
    assert.ok(dst.slice(8).every(x=>x===7));
  });
  const stress=process.argv.includes('--stress');
  if(stress){shell(reference);roundTrip(reference);}
  const heap=motion.e.memory.buffer;
  for(let i=0;i<(stress?32:3);i++){
    const shot=motion.sample('p',i/60);
    assert.deepEqual(T.geometry(motion,null,shot,'fast'),reference);
    assert.deepEqual(generate(max),reference);
  }
  if(stress)roundTrip(reference);
  assert.strictEqual(motion.e.memory.buffer,heap);
  assert.strictEqual(motion.f32.buffer,heap);
}

try {
  borrowed();
  surfaces();
  orientation();
  obj();
  reject();
  runtime();
  projection();
  limits();
  console.log('PASS profile meshes · caps, seams, normals, growth, OBJ, picking, bounds and Wasm arena');
} finally { motion.dispose(); }
