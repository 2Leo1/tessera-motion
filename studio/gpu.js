// WebGL2 is the presentation backend. One instance record or line segment
// from Blood maps to four attributes. No per-particle JS objects or uniforms.
(function (T) {
  'use strict';
  const {P,glsl} = T;
  function link(gl,vert,frag) {
    const program = gl.createProgram();
    function attach(type,source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(log || 'GLSL compilation failed');
      }
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    try {
      attach(gl.VERTEX_SHADER,vert);
      attach(gl.FRAGMENT_SHADER,frag);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program));
      }
      const uniforms = Object.create(null);
      for (let i=0; i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS); i++) {
        const {name,size} = gl.getActiveUniform(program,i);
        uniforms[name] = gl.getUniformLocation(program,name);
        if(name==='iChannelResolution[0]' && size>1)
          uniforms['iChannelResolution[1]']=gl.getUniformLocation(program,'iChannelResolution[1]');
      }
      return {program,u:new Proxy(uniforms,{get:(o,k) => o[k] ?? null})};
    } catch (e) {
      gl.deleteProgram(program);
      throw e;
    }
  }
  function texture(gl,w,h,source) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,source ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    if (source) {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.generateMipmap(gl.TEXTURE_2D);
    } else {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    return t;
  }
  class Target {
    constructor(gl,w,h,depth=false,samples=0,pair=depth) {
      this.gl=gl;
      this.w=w; this.h=h; this.samples=samples;
      this.fbo=gl.createFramebuffer();
      this.textures = [];
      this.buffers = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
      const colors = pair ? [gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1] : [gl.COLOR_ATTACHMENT0];
      const makeBuffer = (type, where) => {
        const b=gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER,b);
        if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,type,w,h);
        else gl.renderbufferStorage(gl.RENDERBUFFER,type,w,h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,where,gl.RENDERBUFFER,b);
        this.buffers.push(b);
      };
      for (const where of colors) {
        if (samples) makeBuffer(gl.RGBA8,where);
        else {
          const t = texture(gl,w,h);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,where,gl.TEXTURE_2D,t,0);
          this.textures.push(t);
        }
      }
      if (depth) makeBuffer(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT);
      gl.drawBuffers(colors);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {
        this.dispose();
        throw new Error('Unsupported render size or insufficient GPU memory');
      }
    }
    resolve(target) {
      const gl=this.gl;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,target.fbo);
      for (let i=0;i<2;i++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0+i);
        gl.drawBuffers(i ? [gl.NONE,gl.COLOR_ATTACHMENT1] : [gl.COLOR_ATTACHMENT0,gl.NONE]);
        gl.blitFramebuffer(0,0,this.w,this.h,0,0,this.w,this.h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
      }
      gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    }
    bind() {
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER,this.fbo);
      this.gl.viewport(0,0,this.w,this.h);
    }
    dispose() {
      for (const t of this.textures) this.gl.deleteTexture(t);
      for (const b of this.buffers) this.gl.deleteRenderbuffer(b);
      this.gl.deleteFramebuffer(this.fbo);
    }
  }
  function getContext(canvas,options = {}) {
    return canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false,
      preserveDrawingBuffer:options.preserve !== false, powerPreference:options.preference || 'default'});
  }
  const surfaceKeys=['target','aa','small','tmp','snapshot','under','matteImage'];
  const opaqueBlack=new Float32Array([0,0,0,1]);
  class GPU {
    constructor(canvas,gl,options = {}) {
      this.canvas = canvas;
      this.gl = gl;
      this.kind='webgl2';
      this.options = options;
      this.lost = false;
      this.losing = e => { e.preventDefault(); this.lost=true; options.onLost?.(); };
      this.restoring = () => { this.init(); this.lost=false; options.onRestore?.(); };
      canvas.addEventListener('webglcontextlost',this.losing);
      canvas.addEventListener('webglcontextrestored',this.restoring);
      this.init();
    }
    init() {
      const g = this.gl;
      this.shaders = new Map();
      this.matteProgram=null;
      this.joinProgram=this.secondary=null;
      this.sides=[null,null];
      this.matteImage=this.under=null;
      this.masking=false;
      this.masks={
        begin:(kind,strength,reuse,layer)=>{
          this.budget?.mask(layer,reuse);
          this.beginMatte(kind,strength,reuse);
        },
        cover:()=>this.coverMatte(),
        end:()=>this.mixMatte(true)
      };
      this.textures = new Map();
      this.unassociated = new WeakMap();
      this.texturePixels=0;
      this.aniso=g.getExtension('EXT_texture_filter_anisotropic');
      this.filter=this.aniso?Math.min(4,g.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1;
      this.geometries = new Map();
      this.screen = g.createVertexArray();
      this.lines = g.createVertexArray();
      this.instances = g.createBuffer();
      this.base = link(g, glsl['body.vert'],glsl['body.frag'].replace('#include "materials.glsl"',glsl['materials.glsl']));
      this.strokes = link(g,glsl['line.vert'],glsl['line.frag']);
      this.post = link(g,glsl['quad.vert'],glsl['post.frag']);
      this.blur = link(g,glsl['quad.vert'],glsl['blur.frag']);
      this.target=this.aa=this.small=this.tmp=this.snapshot=null;
      this.corners=g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER,this.corners);
      g.bufferData(g.ARRAY_BUFFER,new Float32Array([0,1,2,3,4,5]),g.STATIC_DRAW);
      for(const vao of [this.screen,this.lines]){
        g.bindVertexArray(vao);
        g.enableVertexAttribArray(0);
        g.vertexAttribPointer(0,1,g.FLOAT,false,0,0);
      }
      this.instanceLayout();
      g.bindVertexArray(null);
      g.depthFunc(g.GEQUAL);
      g.clearDepth(0);
      g.disable(g.CULL_FACE);
      g.disable(g.DITHER);
      g.disable(g.SCISSOR_TEST);
      // Both shader input channels use bottom-left UVs, even for an uploaded image.
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
      this.empty=texture(g,1,1);
      const sampleCounts=g.getInternalformatParameter(g.RENDERBUFFER,g.RGBA8,g.SAMPLES);
      const depths=g.getInternalformatParameter(g.RENDERBUFFER,g.DEPTH_COMPONENT24,g.SAMPLES);
      this.samples=Array.from(sampleCounts).find(n=>n>1 && n<=4 && depths.includes(n)) || 0;
      this.limit=Math.min(g.getParameter(g.MAX_TEXTURE_SIZE),g.getParameter(g.MAX_RENDERBUFFER_SIZE));
      this.bg = new Float32Array(4);
      this.zero = new Float32Array(4);
      this.drawSample = s=>this.batch(s);
    }
    shader(source) {
      const cached = this.shaders.get(source);
      if (cached) return cached;
      const program = link(this.gl,glsl['body.vert'],glsl['user.frag'].replace('#include "mainImage"',()=>source));
      if (this.shaders.size >= 24) {
        const key = this.shaders.keys().next().value;
        this.gl.deleteProgram(this.shaders.get(key).program);
        this.shaders.delete(key);
      }
      this.shaders.set(source,program);
      return program;
    }
    instanceLayout() {
      const g=this.gl;
      g.bindBuffer(g.ARRAY_BUFFER,this.instances);
      for (let i=0;i<4;i++) {
        g.enableVertexAttribArray(i+3);
        g.vertexAttribPointer(i+3,4,g.FLOAT,false,64,i*16);
        g.vertexAttribDivisor(i+3,1);
      }
    }
    upload(view) {
      const g=this.gl;
      g.bindBuffer(g.ARRAY_BUFFER,this.instances);
      // A complete new store lets the driver keep earlier draws in flight.
      // Reusing offset zero with bufferSubData can stall each layer.
      g.bufferData(g.ARRAY_BUFFER,view,g.STREAM_DRAW);
    }
    geometry(verts) {
      const g=this.gl;
      // One streaming VAO for all deformed titles. Its contents are consumed
      // by the next instanced draw before the shared Blood scratch is reused.
      const dynamic=verts.buffer===this.motion.e.memory.buffer;
      const key=dynamic?null:verts;
      let item=this.geometries.get(key);
      if (!item) {
        if (this.geometries.size >= 48) {
          const [k,v] = this.geometries.entries().next().value;
          g.deleteBuffer(v.buffer);
          g.deleteVertexArray(v.vao);
          this.geometries.delete(k);
        }
        item={vao:g.createVertexArray(),buffer:g.createBuffer()};
        this.geometries.set(key,item);
        g.bindVertexArray(item.vao);
        g.bindBuffer(g.ARRAY_BUFFER,item.buffer);
        if(!dynamic)g.bufferData(g.ARRAY_BUFFER,verts,g.STATIC_DRAW);
        for (let i=0;i<3;i++) {
          g.enableVertexAttribArray(i);
          g.vertexAttribPointer(i,i===2?2:3,g.FLOAT,false,32,i*12);
        }
        this.instanceLayout();
      }
      g.bindVertexArray(item.vao);
      if(dynamic){
        g.bindBuffer(g.ARRAY_BUFFER,item.buffer);
        g.bufferData(g.ARRAY_BUFFER,verts,g.STREAM_DRAW);
      }
    }
    image(source,plain=false) {
      if (!source) return this.empty;
      const g=this.gl;
      // Surface textures use associated colors through mipmap generation.
      // Imported GLSL expects unassociated image samples on its channels.
      if(plain&&!this.unassociated.has(source))this.unassociated.set(source,{width:source.width,height:source.height});
      const token=plain?this.unassociated.get(source):source;
      let t=this.textures.get(token);
      if (!t) {
        const pixels=source.width*source.height;
        while(this.textures.size && (this.textures.size>=24 || this.texturePixels+pixels>33554432)) {
          const key = this.textures.keys().next().value;
          this.texturePixels-=key.width*key.height;
          g.deleteTexture(this.textures.get(key));
          this.textures.delete(key);
        }
        g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!plain);
        t=texture(g,0,0,source);
        if(this.aniso)g.texParameterf(g.TEXTURE_2D,this.aniso.TEXTURE_MAX_ANISOTROPY_EXT,this.filter);
        this.texturePixels+=pixels;
        this.textures.set(token,t);
      }
      return t;
    }
    prepare(w,h,aa,paired) {
      if (w>this.limit || h>this.limit || w<1 || h<1) throw new RangeError('GPU size limit ' + this.limit);
      const samples = aa && w*h<=4194304 ? this.samples : 0;
      if(!paired)this.dropSecondary();
      if (this.target?.w===w && this.target?.h===h && (this.aa?.samples || 0)===samples) return;
      // Different aspect ratios can alternate every draw during a join.
      // Keep at most one alternate set, only while both views are active.
      if(paired&&this.target&&this.target.w*this.target.h+w*h<=8388608){
        if(this.secondary&&(this.secondary.target.w!==w||this.secondary.target.h!==h||
            (this.secondary.aa?.samples||0)!==samples))this.dropSecondary();
        const saved={};
        for(const key of surfaceKeys){saved[key]=this[key];this[key]=this.secondary?.[key]||null;}
        this.secondary=saved;
        if(this.target)return;
      }else this.dropTargets();
      const g=this.gl;
      this.target = new Target(g,w,h,true);
      if (samples) this.aa = new Target(g,w,h,true,samples);
      this.small = new Target(g,Math.ceil(w/4),Math.ceil(h/4));
      this.tmp = new Target(g,Math.ceil(w/4),Math.ceil(h/4));
    }
    dropSecondary(){
      if(this.secondary)for(const obj of Object.values(this.secondary))obj?.dispose();
      this.secondary=null;
    }
    dropTargets() {
      this.dropSecondary();
      for (const name of surfaceKeys) {
        this[name]?.dispose();
        this[name] = null;
      }
    }
    // Resolve a single channel pair only while masking. All masks reuse
    // these targets, with no second depth buffer even at four samples.
    beginMatte(kind,strength,reuse){
      const g=this.gl, active=this.aa||this.target, w=active.w,h=active.h;
      this.maskKind=kind;
      this.maskStrength=strength;
      if(!this.matteProgram)this.matteProgram=link(g,glsl['quad.vert'],glsl['matte.frag']);
      if(!this.matteImage)this.matteImage=new Target(g,w,h);
      if(!this.aa&&!this.under)this.under=new Target(g,w,h,false,0,true);
      // The final resolve target can double as the backdrop when AA is on.
      active.resolve(this.aa?this.target:this.under);
      if(reuse){active.bind();return;}
      if(this.aa){
        // Some MSAA drivers coalesce a clear with the preceding resolve and
        // discard layers already painted. A full-screen zero pass keeps the
        // dependency on the GPU. Never force a sync or read pixels back.
        this.mixMatte(false,true);
      }else{
        active.bind();
        g.clearBufferfv(g.COLOR,0,this.zero);
        g.clearBufferfv(g.COLOR,1,this.zero);
      }
      this.masking=true;
    }
    coverMatte(){
      const g=this.gl,active=this.aa||this.target, w=active.w,h=active.h;
      this.masking=false;
      g.bindFramebuffer(g.READ_FRAMEBUFFER,active.fbo);
      g.readBuffer(g.COLOR_ATTACHMENT0);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.matteImage.fbo);
      g.blitFramebuffer(0,0,w,h,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
      this.mixMatte(false);
    }
    mixMatte(commit,clear=false){
      const g=this.gl,under=this.aa?this.target:this.under,program=this.matteProgram,u=program.u;
      (this.aa||this.target).bind();
      g.useProgram(program.program);
      g.disable(g.DEPTH_TEST);
      g.bindVertexArray(this.screen);
      const bind=(unit,texture,location)=>{
        g.activeTexture(g.TEXTURE0+unit);
        g.bindTexture(g.TEXTURE_2D,texture);
        g.uniform1i(location,unit);
      };
      bind(0,under.textures[0],u.beforePaint);
      bind(1,under.textures[1],u.beforeLight);
      bind(2,this.matteImage.textures[0],u.shape);
      g.uniform1i(u.kind,this.maskKind);
      g.uniform1f(u.strength,this.maskStrength);
      if(commit){
        // Composite over the complete exposure stack. The destination factor
        // is the retained coverage, regardless of the layer's own blend mode.
        g.enable(g.BLEND);
        g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_ALPHA,g.ZERO,this.scene.transparent?g.ONE_MINUS_SRC_ALPHA:g.ONE);
        g.uniform1i(u.pass,1);
        g.drawArrays(g.TRIANGLES,0,3);
        if(this.scene.transparent){
          // Restore just the missing source alpha. No post-image copy needed.
          g.colorMask(false,false,false,true);
          g.blendFunc(g.ONE,g.ONE);
          g.uniform1i(u.pass,2);
          g.drawArrays(g.TRIANGLES,0,3);
          g.colorMask(true,true,true,true);
        }
      } else {
        g.disable(g.BLEND);
        g.uniform1i(u.pass,clear?-1:0);
        g.drawArrays(g.TRIANGLES,0,3);
        g.enable(g.BLEND);
      }
      for(let unit=2;unit>=0;--unit){
        g.activeTexture(g.TEXTURE0+unit);
        g.bindTexture(g.TEXTURE_2D,this.empty);
      }
    }
    // Resolve only the color attachment to a separate texture. Never sample
    // a texture bound for drawing and never depend on the previous frame.
    readBackdrop() {
      if(this.masking)return (this.aa?this.target:this.under).textures[0];
      const g=this.gl, active=this.aa||this.target, w=active.w,h=active.h;
      if(!this.snapshot)this.snapshot=new Target(g,w,h);
      g.bindTexture(g.TEXTURE_2D,this.empty);
      g.bindFramebuffer(g.READ_FRAMEBUFFER,active.fbo);
      g.readBuffer(g.COLOR_ATTACHMENT0);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.snapshot.fbo);
      g.blitFramebuffer(0,0,w,h,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
      active.bind();
      return this.snapshot.textures[0];
    }
    configure(program,s) {
      const g=this.gl, {u}=program, {values:v}=s;
      g.useProgram(program.program);
      g.uniform4f(u.view,2/this.scene.width,-2/this.scene.height,this.lens,this.ortho);
      g.uniform1f(u.density,this.density);
      g.uniform3f(u.exposure,s.opacity,v[P.glow],this.scene.bloom);
      if (v[P.glow]>0&&!this.masking) this.lit=true;
      const mode=this.masking?0:v[P.blend];
      const src=mode===2 ? g.DST_COLOR : g.ONE;
      const dst=mode===1 ? g.ONE : mode===3 ? g.ONE_MINUS_SRC_COLOR : g.ONE_MINUS_SRC_ALPHA;
      g.blendFuncSeparate(src,dst,g.ONE,g.ONE_MINUS_SRC_ALPHA);
      return u;
    }
    batch(s) {
      const {layer,values:v,segments,links,count,instances}=s;
      if (v[P.opacity]===0 || v[P.scale]===0 || v[P.reveal]===0) return;
      const g=this.gl, shape=v[P.shape], mat=v[P.material];
      const data=v[P.size]?T.geometry(this.motion,this.assets,s,this.quality):null;
      this.budget?.take(this.motion,this.assets,s,data);
      if (segments) {
        this.configure(this.strokes,s);
        g.disable(g.DEPTH_TEST);
        g.bindVertexArray(this.lines);
        this.upload(links);
        g.drawArraysInstanced(g.TRIANGLES,0,6,segments);
        this.vertices+=segments*6;
      }
      if (v[P.size]===0) return;
      if(shape===23 && this.assets.title(layer)?.fallbacks)this.warnings.add('letterFallback');
      if (!data) return;
      let prog=this.base;
      if (shape===20) {
        const custom = layer.source;
        if (custom && !this.options.trusted?.has(custom)) {
          this.warnings.add('shaderPermission');
          return;
        }
        const src = custom || glsl[layer.shader+'.toy'];
        if (!src) throw new Error('Missing GLSL · '+layer.shader);
        prog = this.shader(src);
      }
      const u=this.configure(prog,s);
      g.uniform1i(u.shape,shape);
      g.uniform1i(u.finish,mat);
      g.uniform4f(u.surface,v[P.size],v[P.stroke],v[P.bevel],v[P.shine]);
      const mapped=shape===18||shape===19||!!(layer.decal&&T.canMap(layer));
      g.uniform1i(u.mapped,+mapped);
      if (mapped||shape===20) {
        g.activeTexture(g.TEXTURE0);
        const sprite=this.assets.sprite(layer);
        if (shape!==20 && !sprite) return;
        if(shape===20) {
          const image=this.image(sprite,true);
          const input=layer.backdrop?this.readBackdrop():image;
          g.bindTexture(g.TEXTURE_2D,input);
          g.activeTexture(g.TEXTURE1);
          g.bindTexture(g.TEXTURE_2D,image);
          g.activeTexture(g.TEXTURE0);
          this.setShader(u,s,sprite);
        } else {
          g.bindTexture(g.TEXTURE_2D,this.image(sprite));
          g.uniform1i(u.picture,0);
        }
      }
      this.geometry(data);
      this.upload(instances);
      g.enable(g.DEPTH_TEST);
      const group=this.masking?0:s.depthGroup;
      if(!group||group!==this.lastDepthGroup)g.clear(g.DEPTH_BUFFER_BIT);
      this.lastDepthGroup=group;
      if ((shape>=8 && shape<=17 || shape===21 || shape>=23) && mat!==4 && (mat===3 || v[P.opacity]*s.opacity<.9999)) {
        g.colorMask(false,false,false,false);
        g.drawArraysInstanced(g.TRIANGLES,0,data.length/8,count);
        g.colorMask(true,true,true,true);
        this.vertices+=data.length/8*count;
      }
      g.drawArraysInstanced(g.TRIANGLES,0,data.length/8,count);
      this.vertices+=data.length/8*count;
    }
    setShader(u,s,sprite) {
      const g=this.gl, v=s.values;
      const width=Math.max(1e-5,v[P.size]*v[P.sx]*v[P.scale]), height=Math.max(1e-5,v[P.size]*v[P.sy]*v[P.scale]);
      const x=(v[P.pointer_x]+1)*.5*width, y=(1-v[P.pointer_y])*.5*height;
      g.uniform3f(u.iResolution,width,height,1);
      g.uniform1f(u.iTime,s.time);
      g.uniform1f(u.iTimeDelta,1/this.scene.fps);
      g.uniform1i(u.iFrame,Math.floor(s.time*this.scene.fps+1e-8));
      g.uniform4f(u.iMouse,x,y,v[P.press]?x:-x,v[P.press]?y:-y);
      g.uniform4f(u.iKnobs,v[P.p1],v[P.p2],v[P.p3],v[P.p4]);
      g.uniform4f(u.iAudio,v[P.low],v[P.mid],v[P.high],v[P.level]);
      g.uniform1f(u.iProgress,v[P.progress]*v[P.speed]+v[P.phase]);
      g.uniform1f(u.iBeat,v[P.beat]);
      g.uniform1f(u.iCue,v[P.cue]);
      g.uniform3f(u.iColor,s.instances[12],s.instances[13],s.instances[14]);
      g.uniform3f(u.iColor2,v[P.red2],v[P.green2],v[P.blue2]);
      g.uniform1i(u.iChannel0,0);
      g.uniform1i(u.iChannel1,1);
      const w=sprite?.width||1,h=sprite?.height||1;
      // The linker may expose just array element zero.
      g.uniform3f(u['iChannelResolution[0]'],s.layer.backdrop?this.target.w:w,s.layer.backdrop?this.target.h:h,1);
      g.uniform3f(u['iChannelResolution[1]'],w,h,1);
      g.uniform2f(u.iViewport,this.target.w,this.target.h);
      g.uniform1f(u.iFrameRate,this.scene.fps);
    }
    blurPass(source,target,x,y,down=false) {
      const g=this.gl, u=this.blur.u;
      target.bind();
      g.bindTexture(g.TEXTURE_2D,source);
      g.uniform2f(u.stepSize,x,y);
      g.uniform1i(u.downsample,+down);
      g.drawArrays(g.TRIANGLES,0,3);
    }
    finish(time,side,viewport) {
      const g=this.gl, {scene,small,tmp,target}=this;
      g.disable(g.BLEND);
      g.disable(g.DEPTH_TEST);
      if (this.aa) this.aa.resolve(target);
      g.bindVertexArray(this.screen);
      g.activeTexture(g.TEXTURE0);
      if (this.lit) {
        g.useProgram(this.blur.program);
        this.blurPass(target.textures[1],small,1/target.w,1/target.h,true);
        const radius=Math.max(.65,this.density*1.6);
        this.blurPass(small.textures[0],tmp,radius/small.w,0);
        this.blurPass(tmp.textures[0],small,0,radius/small.h);
      }
      if(side===0||side===1){
        const {width:w,height:h}=this.canvas;
        let output=this.sides[side];
        if(!output||output.w!==w||output.h!==h){
          output?.dispose();
          output=this.sides[side]=new Target(g,w,h);
        }
        output.bind();
      }else{
        g.bindFramebuffer(g.FRAMEBUFFER,null);
        g.viewport(0,0,this.canvas.width,this.canvas.height);
      }
      if(viewport){
        g.clearBufferfv(g.COLOR,0,opaqueBlack);
        g.viewport(viewport.x,this.canvas.height-viewport.height-viewport.y,viewport.width,viewport.height);
      }
      g.useProgram(this.post.program);
      const {u}=this.post;
      g.bindTexture(g.TEXTURE_2D,target.textures[0]);
      g.uniform1i(u.scene,0);
      g.activeTexture(g.TEXTURE1);
      g.bindTexture(g.TEXTURE_2D,this.lit ? small.textures[0] : this.empty);
      g.uniform1i(u.halo,1);
      g.uniform1i(u.mirror,scene.mirror);
      g.uniform1f(u.time,time);
      g.uniform2f(u.viewport,target.w,target.h);
      g.uniform4f(u.effects,scene.vignette,scene.fringe*this.density,scene.grain,Number(this.lit));
      g.drawArrays(g.TRIANGLES,0,3);
    }
    join(kind,progress) {
      const g=this.gl;
      if(!this.joinProgram)this.joinProgram=link(g,glsl['quad.vert'],glsl['join.frag']);
      const {program,u}=this.joinProgram;
      g.bindFramebuffer(g.FRAMEBUFFER,null);
      g.viewport(0,0,this.canvas.width,this.canvas.height);
      g.disable(g.BLEND);g.disable(g.DEPTH_TEST);
      g.bindVertexArray(this.screen);
      g.useProgram(program);
      for(let i=0;i<2;++i){
        g.activeTexture(g.TEXTURE0+i);
        g.bindTexture(g.TEXTURE_2D,this.sides[i].textures[0]);
        g.uniform1i(i?u.afterImage:u.beforeImage,i);
      }
      g.uniform1f(u.progress,progress);
      g.uniform1i(u.kind,kind);
      g.uniform2f(u.resolution,this.canvas.width,this.canvas.height);
      g.drawArrays(g.TRIANGLES,0,3);
      for(let i=1;i>=0;--i){g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,this.empty);}
    }
    render(motion,assets,time,{quality='auto',aa=false,trails=true,budget=null,viewport=null,side=-1}={}) {
      const g=this.gl;
      if (this.lost || g.isContextLost()) throw new Error('WebGL context lost');
      const scene=motion.scene;
      const extent=viewport||this.canvas;
      this.prepare(extent.width,extent.height,aa,side>=0);
      this.scene=scene; this.motion=motion; this.assets=assets; this.quality=quality; this.budget=budget;
      this.density=extent.width/scene.width;
      this.lens=1.6*Math.max(scene.width,scene.height);
      this.ortho=+(scene.projection==='ortho');
      this.lit=scene.bloom>0;
      this.vertices=0;
      this.warnings=new Set();
      this.masking=false;
      this.lastDepthGroup=0;
      const code=scene.transparent ? 0 : parseInt(scene.background.slice(1),16);
      this.bg[0]=(code>>16)/255;
      this.bg[1]=((code>>8)&255)/255;
      this.bg[2]=(code&255)/255;
      this.bg[3]=scene.transparent?0:1;
      // Post processing leaves the scene texture bound. Detach it from the
      // material sampler before that same texture becomes a render target.
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D,this.empty);
      (this.aa||this.target).bind();
      g.clearBufferfv(g.COLOR,0,this.bg);
      g.clearBufferfv(g.COLOR,1,this.zero);
      g.enable(g.BLEND);
      const stats=motion.each(time,this.drawSample,{trails,masks:this.masks});
      this.finish(time,side,viewport);
      return {...stats,vertices:this.vertices,warnings:[...this.warnings]};
    }
    dispose() {
      const g=this.gl;
      this.canvas.removeEventListener('webglcontextlost',this.losing);
      this.canvas.removeEventListener('webglcontextrestored',this.restoring);
      this.dropTargets();
      for (const t of this.textures.values()) g.deleteTexture(t);
      for (const {vao,buffer} of this.geometries.values()) {
        g.deleteBuffer(buffer);
        g.deleteVertexArray(vao);
      }
      if(this.matteProgram)g.deleteProgram(this.matteProgram.program);
      if(this.joinProgram)g.deleteProgram(this.joinProgram.program);
      for(const surface of this.sides)surface?.dispose();
      for (const s of [this.base,this.strokes,this.post,this.blur,...this.shaders.values()]) g.deleteProgram(s.program);
      g.deleteVertexArray(this.screen);
      g.deleteVertexArray(this.lines);
      g.deleteBuffer(this.corners);
      g.deleteBuffer(this.instances);
      g.deleteTexture(this.empty);
      this.shaders.clear();
      this.textures.clear();
      this.geometries.clear();
    }
  }
  Object.assign(T,{GPU,getContext});
})(globalThis.Tessera);
