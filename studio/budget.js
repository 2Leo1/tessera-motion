// An opt-in per-frame allowance for the editor. Raw rendering and export
// never change quality or skip exposures on account of these limits.
(function(T){
  'use strict';
  const P=T.P, M=1024*1024;
  class PreviewLimit extends RangeError{
    constructor(layer,cost,actual,limit){
      const label=layer?.name||layer?.id||'';
      super((label?label+' · ':'')+'Preview limit ('+cost+')');
      this.name='PreviewLimit';
      this.layer=layer?.id||'';
      this.label=label;
      this.cost=cost;
      this.actual=actual;
      this.limit=limit;
    }
  }

  class PreviewBudget {
    constructor(scene,canvas,kind='webgl2',budgetScale=1){
      if(!(budgetScale>0 && Number.isFinite(budgetScale)))throw new RangeError('budgetScale');
      const {width:w,height:h}=canvas,pixels=w*h,cpu=kind==='software';
      this.w=w;this.h=h;
      this.width=scene.width;this.height=scene.height;
      this.ortho=+(scene.projection==='ortho');
      this.pick=kind==='pick';
      this.limits={batches:512,copies:262144,lines:131072,vertices:2*M,
        // Up to 16 layers of full-screen ink at HD (including masked
        // sources), converging to the 8-layer budget on larger canvases.
        coverage:cpu?Math.max(16*M,Math.min(16*pixels,32*M),8*pixels):Math.max(64*M,8*pixels),
        masks:Math.max(pixels*2,(cpu?96:192)*M)};
      for(const key in this.limits)this.limits[key]*=budgetScale;
      this.batches=this.copies=this.vertices=this.lines=this.coverage=this.masks=0;
    }
    add(layer,cost,amount){
      const actual=this[cost]+=amount;
      if(actual>this.limits[cost])throw new PreviewLimit(layer,cost,actual,this.limits[cost]);
    }
    mask(layer,reuse){
      // A repeated source skips mask rasterization but still resolves a full frame.
      this.add(layer,'masks',this.w*this.h*(reuse?1:2));
    }
    take(motion,assets,sample,geometry){
      const {values:v,layer,count,segments,instances,links}=sample;
      const shape=v[P.shape],material=v[P.material];
      const solid=(shape>=8&&shape<=17)||shape===21||shape>=23;
      const depth=!this.pick&&solid&&material!==4&&(material===3||v[P.opacity]*sample.opacity<.9999);
      const n=v[P.size]?(geometry?.length||0)/8:0;
      this.add(layer,'batches',1);
      this.add(layer,'copies',count);
      this.add(layer,'lines',segments);
      this.add(layer,'vertices',segments*6+n*count*(depth?2:1));
      if(this.pick||(!n&&!segments))return;
      // Image aspect and line spacing have already been applied in geometry().
      // For active lettering use the actual deformed vertices, without a
      // second pass over every particle in JS or allocations in the sampler.
      let x=1,y=1,z=solid?1:0,ptr=0,len=0;
      if(n&&(shape>=23&&shape<=25 || shape===27 || (shape===18 && v[P.lettering]) || (shape===19 && layer.warp.length))){
        if(geometry.buffer===motion.e.memory.buffer){
          ptr=geometry.byteOffset;len=geometry.length;
        }else if(shape===23){
          const title=assets.title(layer);
          x=title.width;y=title.height;z=layer.extrusion;
        }else{
          // A completed variable-width title lives in JS. Borrow the
          // reserved type arena. The next animation must refresh its source.
          ptr=motion.types.ptr;len=geometry.length;
          motion.types.source=null;
          new Float32Array(motion.e.memory.buffer,ptr,len).set(geometry);
        }
      }
      const area=motion.e.tm_coverage(this.w,this.h,this.width,this.height,this.ortho,x,y,z,
        instances.byteOffset,n?instances.length:0,links.byteOffset,links.length,ptr,len);
      if(!(area>=0))throw new RangeError('Coverage · '+layer.name);
      this.add(layer,'coverage',area);
    }
  }

  function preview(backend,motion,assets,time,options={}){
    const run=cfg=>backend.render(motion,assets,time,{...cfg,
      budget:new PreviewBudget(motion.scene,backend.canvas,backend.kind,options.budgetScale)});
    try{return run(options);}
    catch(error){
      if(!(error instanceof PreviewLimit))throw error;
      if(options.quality==='fast'&&options.trails===false)throw error;
      const stats=run({...options,quality:'fast',trails:false,aa:false});
      stats.warnings.push('previewReduced');
      return stats;
    }
  }
  Object.assign(T,{PreviewLimit,PreviewBudget,preview});
})(globalThis.Tessera);
