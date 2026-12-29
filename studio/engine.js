// Public browser API. GPU and software backends sample the very same Blood ABI.
(function (T) {
  'use strict';
  class Software {
    constructor(canvas) {
      this.kind='software';
      this.canvas=canvas;
      this.ctx=canvas.getContext('2d',{alpha:false});
      if (!this.ctx) throw new Error('Canvas 2D unavailable');
      this.images=new WeakMap();
    }
    render(motion,assets,time,{quality='auto',trails=true}={}) {
      const {width:w,height:h}=this.canvas, scene=motion.scene, warnings=new Set();
      const pixels=w*h;
      // The software path has a bounded, reusable framebuffer plus one sprite scratch tile.
      let scratch=0;
      for (const layer of scene.layers) if (layer.enabled) {
        if (layer.shape==='image' || layer.shape==='text') {
          const image=assets.sprite(layer);
          if (image) scratch=Math.max(scratch,image.width*image.height*4);
        } else if (layer.shape==='letters') {
          const label=assets.title(layer);
          scratch=Math.max(scratch,label?.vertices.byteLength || 0);
          if(label?.fallbacks)warnings.add('letterFallback');
        } else if (layer.shape==='mesh') {
          scratch=Math.max(scratch,assets.vertices(layer.asset)?.byteLength || 0);
        }
      }
      const finish=motion.e.tm_finish_bytes(w,h,4,scene.bloom,scene.fringe,scene.mirror);
      // The completed depth buffer is available as post-processing scratch.
      const total=pixels*4+Math.max(pixels*4+scratch,finish);
      if (motion.extra < total) motion.set(scene,total);
      if (scene.transparent) warnings.add('gpuAlpha');
      const b=motion.ptr, ptr=b+motion.scratch, buf=motion.e.memory.buffer;
      const bytes=new Uint8ClampedArray(buf,ptr,pixels*4);
      const bg=parseInt(scene.background.slice(1),16);
      // WebAssembly memory and the supported hosts are little-endian.
      new Uint32Array(buf,ptr,pixels).fill((255<<24)|((bg&255)<<16)|(bg&65280)|(bg>>16));
      const extra=ptr+pixels*8;
      const stats=motion.each(time,s => {
        if (s.layer.shape==='shader') { warnings.add('gpuShader'); return; }
        if (s.values[T.P.glow]>0) warnings.add('gpuFX');
        const geo=T.geometry(motion,assets,s,quality);
        if (!geo) return;
        const texture=s.layer.shape==='image' || s.layer.shape==='text' ? assets.sprite(s.layer) : null;
        if (!texture && (s.layer.shape==='image' || s.layer.shape==='text')) return;
        if (texture) {
          let data=this.images.get(texture);
          if (!data) {
            data=texture.getContext('2d').getImageData(0,0,texture.width,texture.height).data;
            this.images.set(texture,data);
          }
          new Uint8Array(buf,extra,data.length).set(data);
        }
        const animated=s.layer.shape==='text'&&s.layer.lettering!=='none';
        const geomPtr = geo.buffer===buf ? geo.byteOffset : animated ? motion.types.ptr :
          (s.layer.shape==='mesh'||s.layer.shape==='letters') ? extra : b+motion.meshAt;
        if(geo.buffer!==buf){
          if(animated)motion.types.source=null;
          new Float32Array(buf,geomPtr,geo.length).set(geo);
        }
        if (!motion.e.tm_raster(w,h,scene.width,scene.height,+(scene.projection==='ortho'),
            b+motion.valuesAt,T.WIDTH,b+motion.dstAt,16*s.count,b+motion.linksAt,16*s.segments,s.opacity,
            geomPtr,geo.length,ptr,4*pixels,ptr+pixels*4,pixels,
            extra,texture?texture.width*texture.height*4:0,texture?.width||0,texture?.height||0)) {
          throw new Error('Raster · '+s.layer.name);
        }
      },{trails});
      if (!motion.e.tm_finish(w,h,4,time,w/scene.width,scene.bloom,scene.fringe,scene.grain,scene.vignette,scene.mirror,bg,
          ptr,pixels*4,ptr+pixels*4,finish)) throw new Error('Post effects');
      this.ctx.putImageData(new ImageData(bytes,w,h),0,0);
      return {...stats,warnings:[...warnings]};
    }
    dispose() { this.images = new WeakMap(); }
  }
  class Engine {
    constructor(canvas,source,options={}) {
      const project=T.project(source);
      this.canvas=canvas;
      this.trusted=options.trusted || new Set();
      this.options={...options,trusted:this.trusted};
      const gl=options.software ? null : T.getContext(canvas,options);
      this.backend = gl ? new T.GPU(canvas,gl,this.options) : new Software(canvas);
      this.assets=new T.Assets();
      this.motion=new T.Motion(project);
      this.ready=this.assets.load(project,this.motion);
    }
    get scene() { return this.motion.scene; }
    get kind() { return this.backend.kind; }
    // A replacement is committed only after all assets decode successfully.
    async open(source) {
      const scene=T.project(source), assets=new T.Assets();
      await assets.load(scene,this.motion);
      this.motion.set(scene);
      this.assets=assets;
      this.ready=Promise.resolve();
      return this;
    }
    compile() {
      this.motion.set(this.scene);
      this.ready=this.assets.load(this.scene,this.motion);
      return this.ready;
    }
    resize(w=this.scene.width,h=this.scene.height) {
      if (!Number.isInteger(w) || !Number.isInteger(h) || w*h>33554432 || w>8192 || h>8192 || w<=0 || h<=0) {
        throw new RangeError('Invalid canvas dimensions');
      }
      if (w!==this.canvas.width) this.canvas.width=w;
      if (h!==this.canvas.height) this.canvas.height=h;
      return this;
    }
    pointer(x,y,down=false) {
      const v=this.motion.pointer;
      v[0]=T.clamp(x,-1,1);
      v[1]=T.clamp(y,-1,1);
      v[2]=Number(down);
    }
    render(time=0,options) {
      if (!Number.isFinite(time)) throw new TypeError('Expected seconds');
      return this.backend.render(this.motion,this.assets,time,options);
    }
    useShader(source) {
      if (this.kind!=='webgl2') throw new Error('WebGL2 required');
      this.backend.shader(source);
      this.trusted.add(source);
    }
    dispose() {
      this.backend.dispose();
      this.motion.dispose();
    }
  }
  Object.assign(T,{Software,Engine});
})(globalThis.Tessera);
