// Text is shaped by the platform and rasterized once per distinct style.
// Assets are embedded. Opening a project never resolves a URL or loads a font.
(function (T) {
  'use strict';
  function canvas(w,h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  function fontDescription(font,em) {
    const mono = font === 'monospace' || font === 'ui-monospace';
    const name = font.replace(/[^ \p{L}\d,_-]/gu,'').trim() || 'sans-serif';
    const family = mono ? 'ui-monospace,Menlo,Consolas,monospace' : name;
    return (mono?600:750)+' '+em+'px '+family;
  }
  function textMask(text,font='sans-serif',height=256) {
    const lines = text.split(/\r\n?|\n/);
    const c = canvas(1,1);
    const g = c.getContext('2d',{willReadFrequently:true});
    // Baselines, not bounding-box centres, keep successive lines aligned.
    const em = Math.max(12, height*.81);
    const desc = fontDescription(font,em);
    g.font = desc;
    const total = lines.length*height;
    let width = height*.25;
    for (const line of lines) width = Math.max(width,g.measureText(line).width+em*.22);
    const scale = Math.min(1,4096/width,4096/total);
    c.width = Math.max(1,Math.ceil(width*scale));
    c.height = Math.max(1,Math.ceil(total*scale));
    g.scale(scale,scale);
    g.font = desc;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = 'white';
    lines.forEach((s,i) => g.fillText(s,width/2,(i+.78)*height));
    return c;
  }
  async function imageData(data) {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((ok,fail) => {
      img.onload = ok;
      img.onerror = () => fail(new Error('Cannot decode image'));
      img.src = data;
    });
    const w=img.naturalWidth,h=img.naturalHeight;
    if (!w || !h || w*h>64000000) throw new RangeError('Image exceeds 64 megapixels');
    const scale = Math.min(1,4096/Math.max(w,h));
    const out = canvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
    out.getContext('2d').drawImage(img,0,0,out.width,out.height);
    return out;
  }
  function canMap(layer) {
    const n=T.catalog.shapes.indexOf(layer.shape);
    return n>=3&&n<=17||n===21||n===23;
  }
  class Assets {
    constructor() {
      this.files = new Map();
      this.labels = new Map();
      this.labelPixels=0;
      this.titles=new Map();
      this.atlases=new Map();
    }
    load(scene,motion) {
      const current = new Map(), pending=[];
      for (const asset of scene.assets) {
        const cached = this.files.get(asset.id);
        if (cached && cached.data === asset.data && cached.kind === asset.kind) {
          current.set(asset.id,cached);
          if (cached.promise) pending.push(cached.promise);
        } else {
          const row = {kind:asset.kind,data:asset.data};
          if (asset.kind === 'image') {
            row.promise = imageData(asset.data).then(image => {
              row.image = image;
              row.promise = null;
            });
            pending.push(row.promise);
          } else {
            if (!T.decodeObj) throw new Error('OBJ module unavailable');
            row.mesh = T.decodeObj(asset.data,motion);
          }
          current.set(asset.id,row);
        }
      }
      this.prepareType(scene,motion);
      this.files = current;
      return pending.length ? Promise.all(pending) : Promise.resolve();
    }
    prepareType(scene,motion) {
      const current=new Map(),atlases=new Map();
      let bytes=0,scratch=0;
      for(const l of scene.layers){
        const solid=l.shape==='letters';
        if(!solid && !(l.shape==='text' && l.lettering!=='none'))continue;
        const key=solid?T.typeKey(l):T.atlasKey(l);
        const target=solid?current:atlases, cache=solid?this.titles:this.atlases;
        const mesh=target.has(key)?target.get(key):cache.has(key)?cache.get(key):
          solid?T.typeMesh(motion,l):T.atlas(l);
        if(mesh && l.lettering!=='none'){
          if(!mesh.ranges)mesh.ranges=T.rangeMap(motion,l);
          scratch=Math.max(scratch,mesh.vertices.byteLength*2+mesh.ranges.byteLength);
        }
        if(!target.has(key)&&mesh){
          bytes+=mesh.vertices.byteLength+(mesh.ranges?.byteLength||0);
          if(mesh.canvas)bytes+=mesh.canvas.width*mesh.canvas.height*4;
          if(bytes>192*1024*1024)throw new RangeError('Typography · 192 MiB');
        }
        target.set(key,mesh);
      }
      T.reserveType(motion,scratch);
      this.titles=current;
      this.atlases=atlases;
    }
    title(layer) {
      return this.titles.get(T.typeKey(layer));
    }
    sprite(layer) {
      if (layer.shape === 'text') {
        if(layer.lettering!=='none')return this.atlases.get(T.atlasKey(layer))?.canvas;
        const displayHeight=layer.size*Math.max(layer.sx,layer.sy)*layer.scale;
        const resolution=displayHeight>540?768:displayHeight>146?512:256;
        const key = resolution+' '+layer.font + '\n' + layer.text;
        if (!this.labels.has(key)) {
          const label=textMask(layer.text,layer.font,resolution);
          const pixels=label.width*label.height;
          while(this.labels.size && (this.labels.size>=24 || this.labelPixels+pixels>16777216)) {
            const [k,img]=this.labels.entries().next().value;
            this.labelPixels-=img.width*img.height;
            this.labels.delete(k);
          }
          this.labelPixels+=pixels;
          this.labels.set(key,label);
        }
        return this.labels.get(key);
      }
      return this.files.get(layer.decal&&canMap(layer)?layer.decal:layer.asset)?.image || null;
    }
    mapped(layer) {
      return (layer.shape==='image'||layer.shape==='text'||(layer.decal&&canMap(layer))) ? this.sprite(layer) : null;
    }
    vertices(assetId) {
      return this.files.get(assetId)?.mesh;
    }
  }
  function detail(n,quality) {
    if (quality === 'fast') return 3;
    if (quality === 'draft') return n>1024 ? 3 : 0;
    if (quality === 'print' && n<=12) return 2;
    return n<=96 ? 1 : n<=1024 ? 0 : 3;
  }
  function geometry(motion,assets,sample,quality) {
    const {layer,count,values} = sample;
    const shape = values[T.P.shape];
    if (shape===18 && values[T.P.lettering]){
      const title=assets.atlases.get(T.atlasKey(layer));
      if(title?.lines>1)motion.e.tm_linescale(title.lines,motion.ptr+motion.dstAt,16*count);
      return T.animateType(motion,title,values);
    }
    if (shape === 18 || shape === 19) {
      const canvas = assets.sprite(layer);
      if (canvas) motion.e.tm_aspect(canvas.width/canvas.height, motion.ptr+motion.dstAt,16*count);
    }
    if (shape === 21) return assets.vertices(layer.asset);
    if (shape === 23) return T.animateType(motion,assets.title(layer),values);
    if (shape <= 2 || shape >= 18) return motion.mesh(0);
    return motion.mesh(shape, detail(count,quality));
  }
  Object.assign(T,{Assets,geometry,textMask,imageData,detail,fontDescription,canMap});
})(globalThis.Tessera);
