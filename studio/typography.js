// Platform fonts are shaped into a single padded atlas per style. Every visible
// unit gets a quad. The same Blood routine moves these and solid Signal Mono.
(function(T){
  'use strict';
  const CORNERS=[[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]];
  const key=l=>[l.text_unit,l.font,l.text].join('\0');
  function tokens(line,unit){
    if(unit==='line')return [line];
    if(unit==='word')return line.match(/\s+|\S+/gu)||[];
    if(globalThis.Intl?.Segmenter){
      const parts=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(line);
      return Array.from(parts,x=>x.segment);
    }
    return Array.from(line);
  }
  function atlas(layer) {
    const lines=layer.text.split(/\r\n?|\n/);
    const canvas=document.createElement('canvas');
    const g=canvas.getContext('2d',{willReadFrequently:true});
    const h=384,em=h*.81,desc=T.fontDescription(layer.font,em);
    const rowHeight=h, total=lines.length*h;
    const glyphs=new Map(), units=[];
    g.font=desc;
    g.textBaseline='alphabetic';
    g.textAlign='left';
    g.direction='ltr';
    const pad=em*.055;
    function glyph(text){
      let cell=glyphs.get(text);
      if(!cell){
        const m=g.measureText(text);
        const left=-(m.actualBoundingBoxLeft??0),right=m.actualBoundingBoxRight??m.width;
        const top=-(m.actualBoundingBoxAscent??em),bottom=m.actualBoundingBoxDescent??(.28*em);
        cell={text,advance:m.width,left:left-pad,top:top-pad,
          w:Math.max(1,right-left+2*pad),h:Math.max(1,bottom-top+2*pad)};
        glyphs.set(text,cell);
      }
      return cell;
    }
    // Local advances avoid measuring ever-longer prefixes for pasted paragraphs.
    // Keep shaped runs together in word or line mode.
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      if(!line.trim())continue;
      const rtl=/^[^\p{L}]*[\u0590-\u08ff]/u.test(line);
      const pieces=tokens(line,layer.text_unit);
      const begin=units.length;
      let x=0,previous='';
      for(const token of pieces){
        if(!token.trim()){
          x+=g.measureText(token.replace(/\t/g,'    ')).width;
          previous='';
          continue;
        }
        const cell=glyph(token);
        if(previous && previous.length+token.length<32){
          // Account for pair kerning while preserving independent outlines.
          x+=g.measureText(previous+token).width-glyph(previous).advance-cell.advance;
        }
        units.push({cell,x,y:(i+.78)*rowHeight-total*.5});
        x+=cell.advance;
        previous=token;
      }
      for(let j=begin;j<units.length;j++){
        const q=units[j];
        q.x=rtl?x*.5-q.x-q.cell.advance:q.x-x*.5;
      }
    }
    if(!units.length)return null;
    // Pack by height. Repeated graphemes share a cell even when their
    // positions, timings and parent transforms are different.
    const cells=[...glyphs.values()].sort((a,b)=>b.h-a.h);
    const area=cells.reduce((a,b)=>a+b.w*b.h,0);
    const maxW=cells.reduce((n,c)=>Math.max(c.w,n),0);
    let scale=Math.min(1,4090/maxW,3860/Math.sqrt(area));
    let width=0,height=0;
    for(let pass=0;pass<40;pass++){
      width=height=0;
      let x=0,y=0,bar=0;
      const cap=Math.min(4096,Math.max(256,Math.ceil(Math.max(maxW,Math.sqrt(area)*1.25)*scale)+6));
      for(const c of cells){
        const w=Math.ceil(c.w*scale)+4,h=Math.ceil(c.h*scale)+4;
        if(x>0 && x+w>cap){x=0;y+=bar;bar=0;}
        c.px=x+2;c.py=y+2;
        x+=w;
        bar=Math.max(bar,h);
        width=Math.max(width,x);
        height=Math.max(height,y+bar);
      }
      if(width<=4096 && height<=4096)break;
      scale*=.81;
    }
    if(!width || !height || width>4096 || height>4096)throw new RangeError('Glyph atlas · 4096 px');
    canvas.width=width;canvas.height=height;
    g.setTransform(scale,0,0,scale,0,0);
    g.font=desc;
    g.textBaseline='alphabetic';g.textAlign='left';g.direction='ltr';
    g.fillStyle='white';
    for(const c of cells){
      g.fillText(c.text,c.px/scale-c.left,c.py/scale-c.top);
    }
    const vertices=new Float32Array(units.length*6*8);
    const ranges=new Float32Array(units.length*5);
    let at=0;
    for(let index=0;index<units.length;index++){
      const {x,y,cell:c}=units[index],left=x+c.left,top=y+c.top;
      for(const [u,v] of CORNERS){
        vertices[at++]=(left+u*c.w)/h;
        vertices[at++]=(top+v*c.h)/h;
        vertices[at++]=0;
        vertices[at++]=0;
        vertices[at++]=0;
        vertices[at++]=1;
        vertices[at++]=(c.px+u*c.w*scale)/width;
        vertices[at++]=(c.py+v*c.h*scale)/height;
      }
      ranges.set([at/8,(left+c.w*.5)/h,(top+c.h*.5)/h,index,index],index*5);
    }
    return {canvas,vertices,ranges,lines:lines.length,units:units.length};
  }

  function rangeMap(motion,layer) {
    const {text,extrusion,tracking,leading}=layer;
    const bytes=new TextEncoder().encode(text),offset=16*Math.ceil(bytes.length/16);
    return T.work(motion,offset+bytes.length*20,(ptr,buf)=>{
      new Uint8Array(buf,ptr,bytes.length).set(bytes);
      const count=motion.e.tm_type_ranges(ptr,bytes.length,extrusion,tracking,leading,ptr+offset,bytes.length*5);
      if(count<=0||count>bytes.length)throw new RangeError('Signal Mono · grouping '+count);
      return new Float32Array(motion.e.memory.buffer,ptr+offset,count*5).slice();
    });
  }
  function reserve(motion,bytes){
    const heap=motion.types||(motion.types={ptr:0,bytes:0,source:null});
    if(bytes<=heap.bytes)return;
    const n=Math.ceil(bytes/65536)*65536;
    const ptr=motion.e.blood_alloc(n,16)>>>0;
    if(!ptr)throw new RangeError('Title buffer · '+n);
    if(heap.ptr)motion.e.blood_free(heap.ptr,heap.bytes);
    heap.ptr=ptr;heap.bytes=n;
    heap.source=null;
    if(motion.f32.buffer!==motion.e.memory.buffer)motion.refresh();
  }
  function animate(motion,title,values) {
    if(!title)return null;
    const {P}=T,style=values[P.lettering],t=values[P.typeset];
    if(!style||t>=1)return title.vertices;
    if(t<=0)return null;
    const {ranges,vertices}=title,heap=motion.types;
    const buffer=motion.e.memory.buffer;
    const src=heap.ptr,dst=src+vertices.byteLength,markers=dst+vertices.byteLength;
    if(!src || markers+ranges.byteLength>src+heap.bytes)throw new RangeError('Recompile after changing type');
    if(heap.source!==title){
      new Float32Array(buffer,src,vertices.length).set(vertices);
      new Float32Array(buffer,markers,ranges.length).set(ranges);
      heap.source=title;
    }
    const lift=values[P.lift];
    if(!motion.e.tm_lettering(style,values[P.text_unit],t,values[P.overlap],lift,
        markers,ranges.length,src,vertices.length,dst,vertices.length))throw new Error('Lettering · '+style);
    // This borrowed view is streamed immediately, never retained by the GPU cache.
    return new Float32Array(buffer,dst,vertices.length);
  }
  Object.assign(T,{atlas,atlasKey:key,rangeMap,reserveType:reserve,animateType:animate});
})(globalThis.Tessera);
