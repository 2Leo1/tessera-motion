// Scene interchange. A project is inert data, even when it contains shader text.
// Only known properties enter the normalized model. Keep drafts small on disk.
(function (T) {
  'use strict';
  const C = T.catalog;
  const numeric = Object.keys(C.controls), selectors = Object.keys(C.selectors);
  const fields = [...numeric, ...selectors, ...C.tail];
  const P = Object.freeze(Object.fromEntries(fields.map((f, i) => [f, i])));
  const layerDefaults = Object.freeze({...C.defaults,
    ...Object.fromEntries(numeric.map(k => [k, C.controls[k][0]]))});
  const projectDefaults = Object.freeze({
    version: 1, name: 'Untitled', width: 1920, height: 1080, fit_aspect: 0, duration: 6, fps: 60, bpm: 120,
    background: '#0b0c10', projection: 'perspective',
    bloom: 0, fringe: 0, grain: 0, vignette: 0, mirror: 0, transparent: false
  });
  const integer = new Set(['count','skip','echoes','facets']);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const adjust = (k, x) => {
    const [def, a, b] = C.controls[k];
    if (!Number.isFinite(x)) return def;
    return clamp(integer.has(k) ? Math.round(x) : x, a, b);
  };
  class SceneError extends Error {
    constructor(path, reason) {
      super(path + ' · ' + reason);
      this.name = 'SceneError';
      this.path = path;
      this.reason = reason;
    }
  }
  function check(ok, path, reason = 'invalid value') {
    if (!ok) throw new SceneError(path, reason);
  }
  function number(n, path, min, max, whole = false) {
    check(Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)),
          path, (whole ? 'integer ' : '') + min + '…' + max);
    return n;
  }
  function word(s, path, size = 512) {
    check(typeof s === 'string' && s.length <= size, path, 'text up to ' + size + ' characters');
    return s;
  }
  function color(s, path) {
    check(typeof s === 'string' && /^#[\da-f]{6}$/i.test(s), path, '#RRGGBB');
    return s.toLowerCase();
  }
  function list(v, path, max) {
    check(Array.isArray(v) && v.length <= max, path, 'array ≤ ' + max);
    return v;
  }
  function record(v, path) {
    check(v && typeof v === 'object' && !Array.isArray(v), path, 'object required');
    return v;
  }
  function pick(v, path, choices) {
    check(choices.includes(v), path, choices.join(' / '));
    return v;
  }
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  function put(o, base, path) {
    const a = {};
    for (const k in base) {
      const v = own(o,k) ? o[k] : base[k];
      check(typeof v === typeof base[k], path + k, 'expected ' + typeof base[k]);
      a[k] = v;
    }
    return a;
  }
  function control(v, path, k) {
    const d = C.controls[k];
    return number(v, path, d[1], d[2], integer.has(k));
  }
  const modSources=['',...C.signals.slice(0,8),'cue'];
  function modifier(input={},path='mod.') {
    const m=record(input,path);
    const out={kind:pick(m.kind??'flow',path+'kind',C.modifiers),
      source:pick(m.source??'',path+'source',modSources),enabled:m.enabled??true};
    check(typeof out.enabled==='boolean',path+'enabled','boolean required');
    for (const [k,[base,min,max]] of Object.entries(C.modifierControls))
      out[k]=number(m[k]??base,path+k,min,max);
    return out;
  }
  function stack(mods) {
    const a=[];
    for (const m of mods) if(m.enabled) {
      const i=m.source==='cue'?P.cue:m.source?P.beat+C.signals.indexOf(m.source):0;
      a.push(C.modifiers.indexOf(m.kind),m.amount,m.rate,m.phase,m.spread,m.turns,m.x,m.y,m.z,m.reach,i,m.gain);
    }
    return new Float32Array(a);
  }
  function layer(data = {}, path = '') {
    const a = put(record(data, path), layerDefaults, path);
    for (const k of numeric) control(a[k], path + k, k);
    for (const k of selectors) pick(a[k], path + k, C[C.selectors[k]]);
    for (const k of ['name','id','font','shader','parent','matte','contact','asset','decal']) word(a[k], path+k);
    word(a.folder,path+'folder',120);
    word(a.text,path+'text',16384);
    number(a.extrusion,path+'extrusion',.01,2);
    number(a.tracking,path+'tracking',-.06,1);
    number(a.leading,path+'leading',1,3);
    word(a.source,path+'source',262144);
    for (const k of ['color','end_color']) a[k] = color(a[k],path+k);
    number(a.seed,path+'seed',0,4294967295,true);
    number(a.pin,path+'pin',0,4294967295,true);
    number(a.contact_pin,path+'contact_pin',0,4294967295,true);
    number(a.start,path+'start',0,1e9);
    number(a.end,path+'end',0,1e9);
    check(!a.end || a.end > a.start, path+'end', 'must be after start');
    for (const which of ['path','path2']) {
      const points = list(a[which], path+which, 65536 * 3);
      check(points.length%3 === 0, path+which, 'XYZ triples');
      a[which] = points.map(n => number(n, path+which, -1e6, 1e6));
    }
    const cels=list(a.cels,path+'cels',32);
    check(a.shape!=='sketch'||cels.length,path+'cels','at least one drawing required');
    let all=0;
    a.cels=cels.map((cel,i)=>{
      const name=path+'cels['+i+']';
      const lines=list(record(cel,name).strokes,name+'.strokes',128);
      check(lines.length,name,'at least one stroke required');
      let total=0;
      const strokes=lines.map((stroke,j)=>{
        const id=name+'.strokes['+j+']';
        const points=list(stroke,id,4096*3);
        total+=points.length/3;
        check(points.length&&points.length%3===0&&total<=4096,id,'XY pressure triples, up to 4096 points per drawing');
        return points.map((n,k)=>number(n,id,k%3===2?0:-1,1));
      });
      all+=total;
      check(all<=32768,name,'up to 32768 points per layer');
      return {strokes};
    });
    const rings=list(a.contours,path+'contours',4096);
    check(a.shape!=='solid'||rings.length,path+'contours','at least one contour required');
    let vertices=0;
    a.contours=rings.map((ring,i)=>{
      const name=path+'contours['+i+']';
      const xyz=list(ring,name,8192*3);
      vertices+=xyz.length/3;
      check(xyz.length&&xyz.length%3===0&&vertices<=8192,name,'XYZ triples, up to 8192 points in total');
      return xyz.map(v=>number(v,name,-1,1));
    });
    const profile=list(a.profile,path+'profile',320*3);
    check(profile.length%3===0&&profile.length!==3,path+'profile','expected 2 to 320 XYZ triples or empty array');
    a.profile=profile.map((n,i)=>number(n,path+'profile['+i+']',-1,1));
    const trace=list(a.trace,path+'trace',65536*3);
    check(trace.length%3===0,path+'trace','expected [fraction, dirX, dirY] per copy');
    a.trace=trace.map((n,i)=>number(n,path+'trace['+i+']',i%3||n===-1?-1:0,1));
    const pins=list(a.warp,path+'warp',64*7);
    check(pins.length%7===0,path+'warp','expected [u, v, du, dv, radius, phase, z] per pin');
    a.warp=pins.map((n,i)=>number(n,path+'warp['+i+']',
      [0,0,-1,-1,.01,-10,-1][i%7],[1,1,1,1,2,10,1][i%7]));
    a.mods=list(a.mods,path+'mods',16).map((obj,i)=>modifier(obj,path+'mods['+i+'].'));
    a.keys = list(a.keys, path+'keys', 262144).map((obj,i) => {
      const p = path+'keys['+i+'].';
      const {field,time,value,ease='smooth'} = record(obj,p);
      pick(field,p+'field',numeric);
      const key={field,time:number(time,p+'time',0,1e9),value:control(value,p+'value',field),
                 ease:pick(ease,p+'ease',C.eases)};
      if(ease==='bezier') {
        key.x1=number(obj.x1??.25,p+'x1',0,1);
        key.x2=number(obj.x2??.25,p+'x2',0,1);
        key.y1=number(obj.y1??.1,p+'y1',-4,4);
        key.y2=number(obj.y2??1,p+'y2',-4,4);
      }
      return key;
    });
    a.bindings = list(a.bindings, path+'bindings', 1024).map((obj,i) => {
      const p = path+'bindings['+i+'].';
      const {field, source, amount=1, rate=1, phase=0} = record(obj,p);
      return {field:pick(field,p+'field',numeric), source:pick(source,p+'source',C.signals),
        amount:number(amount,p+'amount',-1e6,1e6), rate:number(rate,p+'rate',-1e6,1e6),
        phase:number(phase,p+'phase',-1e6,1e6)};
    });
    return a;
  }
  function graph(layers) {
    const byId = new Map();
    layers.forEach((l,i) => {
      if (!l.id) return;
      check(!byId.has(l.id), 'layers['+i+'].id', 'duplicate ' + l.id);
      byId.set(l.id,l);
    });
    const checked = new Set();
    for (const layer of layers) {
      if(layer.contact){
        const source=byId.get(layer.contact);
        check(layer.shape!=='camera'&&source&&source!==layer&&source.shape!=='camera'&&source.screen===layer.screen,
          'contact','expected another drawable layer in the same space as '+layer.name);
      }
      if(layer.matte){
        const source=byId.get(layer.matte);
        check(layer.shape!=='camera'&&source&&source!==layer&&source.shape!=='camera',
          'matte','expected another drawable layer for '+layer.name);
      }
      const path = new Set();
      for (let l = layer; l && l.parent && !checked.has(l); l = byId.get(l.parent)) {
        check(!path.has(l), 'parent', 'cycle at ' + l.name);
        check(byId.has(l.parent), 'parent', 'missing ' + l.parent);
        path.add(l);
      }
      for (const l of path) checked.add(l);
    }
    return byId;
  }
  function project(raw) {
    const q = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const d = put(record(q,'project'),projectDefaults,'');
    check(d.version === 1,'version','supported version 1');
    word(d.name, 'name');
    number(d.width,'width',16,8192,true);
    number(d.height,'height',16,8192,true);
    if(d.fit_aspect!==0)number(d.fit_aspect,'fit_aspect',1/512,512);
    check(d.width*d.height <= 33554432,'resolution','up to 32 megapixels');
    number(d.duration,'duration',0.01,3600);
    number(d.fps,'fps',1,240,true);
    number(d.bpm,'bpm',0,999);
    number(d.bloom,'bloom',0,3);
    number(d.fringe,'fringe',0,40);
    number(d.grain,'grain',0,1);
    number(d.vignette,'vignette',0,2);
    number(d.mirror,'mirror',0,16,true);
    d.background = color(d.background, 'background');
    pick(d.projection,'projection',['perspective','ortho']);
    d.cues = list(q.cues ?? [],'cues',262144).map((v,i) =>
      number(v,'cues',i ? q.cues[i-1] : 0,1e9));
    const take=list(q.performance??[],'performance',524288*4);
    check(take.length%4===0,'performance','expected time, x, y and pressure');
    d.performance=take.map((value,i)=>{
      const part=i%4;
      if(!part)check(!i||value>take[i-4],'performance','times must increase');
      return number(value,'performance['+i+']',!part||part===3?0:-1,!part?1e9:1);
    });
    d.analyzer = list(q.analyzer ?? [],'analyzer',4*60*3600).map(v => number(v,'analyzer',0,1));
    check(d.analyzer.length%4 === 0, 'analyzer', 'groups of four bands');
    d.layers = list(q.layers, 'layers', 1024).map((l,i) => layer(l,'layers['+i+'].'));
    const byId = graph(d.layers);
    let next = 0;
    for (const l of d.layers) if (!l.id) {
      do l.id = 'l' + (++next); while (byId.has(l.id));
      byId.set(l.id, l);
    }
    d.assets = list(q.assets ?? [],'assets',256).map((obj,i) => {
      const p = 'assets['+i+'].';
      const {id,kind,name='',data} = record(obj,p);
      check(word(id,p+'id').length > 0,p+'id');
      pick(kind,p+'kind',['image','obj']);
      word(data,p+'data',32000000);
      if (kind === 'image') check(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data),p+'data','embedded PNG, WebP or JPEG');
      return {id,kind,name:word(name,p+'name'),data};
    });
    const ids = new Map(d.assets.map(a => [a.id,a.kind]));
    check(ids.size===d.assets.length, 'assets', 'duplicate id');
    for(const l of d.layers)if(l.decal)check(ids.get(l.decal)==='image',l.name,'missing texture '+l.decal);
    for (const l of d.layers) if (l.shape === 'image' || l.shape === 'mesh' || (l.shape==='shader' && l.asset)) {
      check(ids.get(l.asset)===(l.shape==='mesh'?'obj':'image'),l.name,'missing asset ' + l.asset);
    }
    return d;
  }
  function compact(model, defaults) {
    const result = {};
    for (const [k,v] of Object.entries(model)) {
      if (v !== defaults[k] && !(Array.isArray(v) && v.length===0)) result[k] = v;
    }
    return result;
  }
  function projectData(model) {
    const scene = compact(model,projectDefaults);
    scene.version = 1;
    scene.layers = model.layers.map(l => compact(l,layerDefaults));
    return scene;
  }
  function serialize(model,pretty=false){
    return JSON.stringify(model.kind==='sequence'?T.sequenceData(model):projectData(model),null,pretty?2:0);
  }
  // Floats are packed in the same order as engine/catalog.blood.
  function pack(layer, out) {
    for (const k of numeric) out[P[k]] = layer[k];
    for (const k of selectors) out[P[k]] = C[C.selectors[k]].indexOf(layer[k]);
    out[P.track] = Number(layer.track);
    out[P.lab_auto] = Number(layer.lab_auto);
    out[P.seed] = layer.seed & 0xffffff;
    const a = parseInt(layer.color.slice(1),16), b = parseInt(layer.end_color.slice(1),16);
    for (let i=0; i<3; i++) {
      out[P.red+i] = ((a >> (16-i*8))&255)/255;
      out[P.red2+i] = ((b >> (16-i*8))&255)/255;
    }
  }
  function tracks(layer) {
    const out = [], map = new Map();
    for (const key of layer.keys) {
      if (!map.has(key.field)) map.set(key.field, []);
      map.get(key.field).push(key);
    }
    for (const [k, group] of map) {
      const custom=group.some(q=>q.ease==='bezier');
      out.push(P[k],custom?-group.length:group.length);
      for (const key of group.sort((a,b) => a.time-b.time)) {
        out.push(key.time,key.value,C.eases.indexOf(key.ease));
        if(custom) out.push(key.x1??.25,key.y1??.1,key.x2??.25,key.y2??1);
      }
    }
    for (const b of layer.bindings) out.push(P[b.field],0,C.signals.indexOf(b.source),b.amount,b.rate,b.phase);
    return new Float64Array(out);
  }
  Object.assign(T, {P, WIDTH: fields.length, numeric, layerDefaults, projectDefaults, project, layer,
    graph, serialize, projectData, rules:Object.freeze({check,number,word,list,record,pick,put,compact}), pack, tracks, modifier, modSources, stack, clamp, adjust, SceneError});
})(globalThis.Tessera);
