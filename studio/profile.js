// Authoring helpers. All generation and the OBJ reader are shared Blood
// modules. These adapters manage temporary WASM buffers and the file format.
(function(T){
  'use strict';
  function validPoints(a){
    if(!Array.isArray(a)&&!ArrayBuffer.isView(a)||!Number.isInteger(a.length)||a.length%3)return false;
    for(let i=0;i<a.length;i++)if(!Number.isFinite(a[i])||Math.abs(a[i])>1)return false;
    return true;
  }
  function profileMesh(motion,{shape='tube',profile=[],profile_closed=false,pipe=.12,
    growth=1,ripple=0,phase=0,facets=16}={}){
    if(!['lathe','tube'].includes(shape)||!Number.isInteger(facets)||facets<3||facets>32||
       !profile||profile.length>960||profile.length===3||!validPoints(profile)||typeof profile_closed!=='boolean'||
       ![pipe,growth,ripple,phase].every(Number.isFinite)||growth<0||growth>1||pipe<.001||pipe>1||Math.abs(ripple)>1)
      throw new RangeError('Invalid 3D profile');
    // A scratch allocation may grow WASM memory and detach borrowed views.
    if(profile.buffer===motion.e.memory.buffer)profile=Float32Array.from(profile);
    const dc=profile.length*4,cap=321*6*32*8;
    return T.work(motion,dc+cap*4,(ptr,buf)=>{
      new Float32Array(buf,ptr,profile.length).set(profile);
      const n=motion.e.tm_profile(+(shape==='lathe'),ptr,profile.length,facets,+profile_closed,
        pipe,growth,ripple,phase,ptr+dc,cap);
      if(!n&&growth)throw new RangeError('Degenerate profile');
      return new Float32Array(motion.e.memory.buffer,ptr+dc,n*8).slice();
    });
  }
  const reliefReason=[
    ['No fillable contours','Нет контура с площадью'],
    ['Use closed paths with at least three points','Для замкнутого контура нужны три точки'],
    ['Coordinates must be in −1…1','Координаты должны лежать в пределах −1…1'],
    ['Thickness range 0.001…2','Допустимая толщина 0,001…2'],
    ['No filled area. Try a tube for lines.','Нет заполненной области. Для линии выбери трубку.'],
    ['Too many edges. Try a single contour.','Слишком много рёбер. Выбери один контур.'],
    ['Insufficient mesh space','Для модели мало памяти'],
    ['Paths overlap too closely. Simplify the outline.','Края контуров почти совпадают. Упрости рисунок.']
  ];
  function reliefError(code){
    const ru=globalThis.document?.documentElement?.lang?.startsWith('ru');
    const msg=reliefReason[Math.abs(code)]||reliefReason[0];
    const e=new RangeError(msg[ru?1:0]);
    e.code=code;return e;
  }
  function extrude(motion,contours,depth=.24){
    if(!contours?.length)throw reliefError(-1);
    if(!Number.isFinite(depth)||depth<.001||depth>2)throw reliefError(-3);
    if(!Number.isSafeInteger(contours.length)||contours.length>4096)throw reliefError(-5);
    const sets=Array.from(contours,q=>q?.points||q);
    let len=0;
    for(let i=0;i<sets.length;i++){
      const a=sets[i];
      if(!Array.isArray(a)&&!ArrayBuffer.isView(a)||!a.length||a.length%3)throw reliefError(-1);
      if(a.length>8192*3)throw reliefError(-5);
      if(!validPoints(a))throw reliefError(-2);
      if(a.buffer===motion.e.memory.buffer)sets[i]=Float32Array.from(a);
      len+=a.length;
    }
    const parts=sets.length;
    if(len>8192*3||parts>4096)throw reliefError(-5);
    const offset=4*(len+parts);
    function bake(vertices){
      return T.work(motion,offset+vertices*32,(ptr,buf)=>{
        const positions=new Float32Array(buf,ptr,len);
        const ends=new Uint32Array(buf,ptr+len*4,parts);
        let at=0;
        for(let i=0;i<parts;i++){
          positions.set(sets[i],at);at+=sets[i].length;ends[i]=at/3;
        }
        const n=motion.e.tm_relief(ptr,len,ptr+len*4,parts,depth,ptr+offset,vertices*8);
        if(n<=0)throw reliefError(n);
        if(n>300000||n%3)throw reliefError(-5);
        if(!vertices)return n;
        if(n!==vertices)throw reliefError(-6);
        return new Float32Array(motion.e.memory.buffer,ptr+offset,n*8).slice();
      });
    }
    return bake(bake(0));
  }
  // Deduplicate position, texture and normal indices independently.
  // Tessera uses +Y down. OBJ is right-handed with a bottom-left UV origin.
  function toOBJ(mesh){
    if(!mesh?.length||mesh.length%24||mesh.length>2400000)throw new RangeError('Expected a triangle mesh');
    const pos=new Map(),normal=new Map(),uv=new Map(),faces=[];
    const index=(table,text)=>{
      let id=table.get(text);
      if(id===undefined){id=table.size+1;table.set(text,id);}
      return id;
    };
    const number=v=>{
      if(!Number.isFinite(v))throw new RangeError('Non-finite mesh data');
      return String(v);
    };
    function item(i){
      const point=index(pos,number(mesh[i])+' '+number(-mesh[i+1])+' '+number(mesh[i+2]));
      const n=index(normal,number(mesh[i+3])+' '+number(-mesh[i+4])+' '+number(mesh[i+5]));
      const tex=index(uv,number(mesh[i+6])+' '+number(1-mesh[i+7]));
      return point+'/'+tex+'/'+n;
    }
    for(let i=0;i<mesh.length;i+=24){
      const ax=mesh[i+8]-mesh[i],ay=mesh[i+9]-mesh[i+1],az=mesh[i+10]-mesh[i+2];
      const bx=mesh[i+16]-mesh[i],by=mesh[i+17]-mesh[i+1],bz=mesh[i+18]-mesh[i+2];
      const area=Math.max(Math.abs(ay*bz-az*by),Math.abs(az*bx-ax*bz),Math.abs(ax*by-ay*bx));
      const size=Math.max(Math.abs(ax),Math.abs(ay),Math.abs(az),Math.abs(bx),Math.abs(by),Math.abs(bz));
      if(area<=size*size*1e-13)continue;
      faces.push('f '+item(i)+' '+item(i+16)+' '+item(i+8));
    }
    if(!faces.length)throw new RangeError('Empty mesh');
    const header=['# Tessera Motion'];
    for(const [table,prefix] of [[pos,'v '],[uv,'vt '],[normal,'vn ']])
      for(const value of table.keys())header.push(prefix+value);
    const text=header.join('\n')+'\n'+faces.join('\n')+'\n';
    if(text.length>32000000)throw new RangeError('OBJ exceeds 32 MB');
    return text;
  }
  Object.assign(T,{profileMesh,extrude,toOBJ});
})(globalThis.Tessera);
