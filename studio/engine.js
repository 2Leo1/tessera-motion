// Public browser API. GPU and software backends sample the very same Blood ABI.
(function (T) {
  'use strict';
  class Software {
    constructor(canvas) {
      this.kind='software';
      this.canvas=canvas;
      this.ctx=canvas.getContext('2d',{alpha:true});
      if (!this.ctx) throw new Error('Canvas 2D unavailable');
      this.images=new WeakMap();
    }
    render(motion,assets,time,{quality='auto',trails=true,budget=null,viewport=null,receive=null}={}) {
      const {width:w,height:h}=viewport||this.canvas, scene=motion.scene, warnings=new Set();
      const pixels=w*h;
      // The software path has a bounded, reusable framebuffer plus one sprite scratch tile.
      // Match the half-open interval used by tm_frame. Long caption tracks
      // should only populate the font cache for this moment's visible labels
      // and the hidden sources that actually provide their mattes.
      const active=layer=>time>=layer.start && time<(layer.end||scene.duration);
      const sources=motion.hasMasks?new Set():null;
      if(sources)for(const {layer,mask} of motion.byId.values()){
        if(mask && layer.enabled && active(layer))sources.add(mask.layer.id);
      }
      let scratch=0;
      for (const layer of scene.layers) if ((layer.enabled||sources?.has(layer.id))&&active(layer)) {
        const image=assets.mapped(layer);
        let bytes=image?image.width*image.height*4:0;
        if (layer.shape==='letters') {
          const label=assets.title(layer);
          bytes+=label?.vertices.byteLength || 0;
          if(label?.fallbacks)warnings.add('letterFallback');
        } else if (layer.shape==='solid') {
          bytes+=assets.solids.get(layer.id)?.mesh.byteLength||0;
        } else if (layer.shape==='mesh') {
          bytes+=assets.vertices(layer.asset)?.byteLength || 0;
        }
        scratch=Math.max(scratch,bytes);
      }
      const finish=motion.e.tm_finish_bytes(w,h,4,scene.bloom,scene.fringe,scene.mirror);
      // The completed depth buffer is available as post-processing scratch.
      // Only the largest layer and one resolved mask coexist with the
      // framebuffer. Grading borrows the same space after the last layer.
      const total=pixels*4+Math.max(pixels*4+scratch+(sources?.size?5*pixels:0),finish);
      if (motion.extra < total) motion.set(scene,total);
      const b=motion.ptr, ptr=b+motion.scratch, buf=motion.e.memory.buffer;
      const bytes=new Uint8ClampedArray(buf,ptr,pixels*4);
      const bg=scene.transparent?0x1000000:parseInt(scene.background.slice(1),16);
      // WebAssembly memory and the supported hosts are little-endian.
      new Uint32Array(buf,ptr,pixels).fill(scene.transparent?0:(255<<24)|((bg&255)<<16)|(bg&65280)|(bg>>16));
      const resolve=scene.transparent?motion.e.tm_matte_alpha:motion.e.tm_matte_mix;
      const extra=ptr+pixels*8,before=extra+scratch,coverage=before+4*pixels;
      let masking=false,kind=0,strength=0;
      const masks=sources?.size?{
        begin:(mode,amount,reuse,layer)=>{
          budget?.mask(layer,reuse);
          masking=!reuse;kind=mode;strength=amount;
          new Uint8Array(buf,before,pixels*4).set(bytes);
          if(!reuse)new Uint8Array(buf,coverage,pixels).fill(0);
        },
        cover:()=>{masking=false;},
        end:()=>{
          if(!resolve(ptr,pixels*4,before,pixels*4,coverage,pixels,strength,+(kind>=2)))
            throw new Error('Matte resolve');
        }
      }:null;
      // Consecutive exposures borrow the same tile. Its layout is
      // [texture][static mesh], so changing textures invalidates both.
      let stagedTexture=null,stagedMesh=null,lastDepthGroup=0;
      const stats=motion.each(time,s => {
        if (s.layer.shape==='shader') { warnings.add('gpuShader'); return; }
        if (!masking && s.values[T.P.glow]>0) warnings.add('gpuFX');
        const geo=T.geometry(motion,assets,s,quality);
        budget?.take(motion,assets,s,geo);
        if (!geo) return;
        const texture=assets.mapped(s.layer);
        const texBytes=texture?texture.width*texture.height*4:0;
        if (!texture && (s.layer.shape==='image' || s.layer.shape==='text')) return;
        if (texture!==stagedTexture) {
          stagedMesh=null;
          stagedTexture=texture;
          if(texture){
            let data=this.images.get(texture);
            if (!data) {
              data=texture.getContext('2d').getImageData(0,0,texture.width,texture.height).data;
              this.images.set(texture,data);
            }
            new Uint8Array(buf,extra,data.length).set(data);
          }
        }
        const animated=s.layer.shape==='text'&&s.layer.lettering!=='none';
        const model=s.layer.shape==='mesh'||s.layer.shape==='letters'||s.layer.shape==='solid';
        const geomPtr = geo.buffer===buf ? geo.byteOffset : animated ? motion.types.ptr :
          model ? extra+texBytes : b+motion.meshAt;
        if(geo.buffer!==buf && !(model&&stagedMesh===geo)){
          if(animated)motion.types.source=null;
          new Float32Array(buf,geomPtr,geo.length).set(geo);
          if(model)stagedMesh=geo;
        }
        const raster=motion.e.tm_surface;
        const group=masking?0:s.depthGroup;
        const pass=group?(lastDepthGroup===group?8:4):0;
        if (!raster(w,h,scene.width,scene.height,+(scene.projection==='ortho'),
            b+motion.valuesAt,T.WIDTH,b+motion.dstAt,16*s.count,b+motion.linksAt,16*s.segments,s.opacity,
            geomPtr,geo.length,masking?coverage:ptr,masking?pixels:4*pixels,ptr+pixels*4,pixels,
            extra,texBytes,texture?.width||0,texture?.height||0,masking?1+(kind&1):pass+(scene.transparent?3:0))) {
          throw new Error('Raster · '+s.layer.name);
        }
        lastDepthGroup=group;
      },{trails,masks});
      if (!motion.e.tm_finish(w,h,4,time,w/scene.width,scene.bloom,scene.fringe,scene.grain,scene.vignette,scene.mirror,bg,
          ptr,pixels*4,ptr+pixels*4,finish)) throw new Error('Post effects');
      if(receive)receive(bytes);
      else {
        if(viewport){
          this.ctx.fillStyle='#000';
          this.ctx.fillRect(0,0,this.canvas.width,this.canvas.height);
        }
        this.ctx.putImageData(new ImageData(bytes,w,h),viewport?.x||0,viewport?.y||0);
      }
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
    liveInput(on=true) {
      this.motion.livePointer=!!on;
      return this;
    }
    pointer(x,y,down=false) {
      const v=this.motion.pointer;
      v[0]=T.clamp(x,-1,1);
      v[1]=T.clamp(y,-1,1);
      v[2]=T.clamp(Number(down)||0,0,1);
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
