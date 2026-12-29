// Read geometry only. No SVG, script, style, image or link ever enters the
// live document. The numerical parser and adaptive flattening run in Blood.
(function(T) {
  'use strict';
  function svg(motion,d,tolerance=0) {
    if(typeof d!=='string')throw new TypeError('Expected SVG path data');
    const data=new TextEncoder().encode(d);
    if(data.length>1048576)throw new RangeError('SVG path over 1 MiB');
    const bytes=Math.max(16,Math.ceil(data.length/16)*16);
    const run=(points,parts)=>T.work(motion,bytes+12*points+20+12*parts,(p,buf)=>{
      const xyz=p+bytes, at=xyz+12*points;
      new Uint8Array(buf,p,data.length).set(data);
      const n=motion.e.tm_svg(p,data.length,tolerance,xyz,3*points,at,5+3*parts);
      const mem=motion.e.memory.buffer;
      const meta=new Float32Array(mem,at,5+3*parts);
      if(n<=0) {
        const problem=['invalid','syntax','coordinate out of range','too complex','empty path','invalid tolerance','buffer too small'][-n];
        const e=new Error('SVG · '+problem+' · byte '+meta[0]);e.code=n;e.at=meta[0];throw e;
      }
      if(!points)return [n,meta[0]];
      const coords=new Float32Array(mem,xyz,3*points);
      const paths=[];
      for(let i=0;i<parts;i++){
        const j=5+3*i, offset=meta[j]*3;
        paths.push({points:coords.slice(offset,offset+meta[j+1]*3),closed:!!meta[j+2]});
      }
      return {x:meta[2],y:meta[3],radius:meta[4],paths};
    });
    return run(...run(0,0));
  }
  // Matrix = [a,b,c,d,tx,ty]. Composition respects SVG's authored order.
  const identity=[1,0,0,1,0,0];
  const cat=([a,b,c,d,e,f],[u,v,w,x,y,z])=>
    [a*u+c*v,b*u+d*v,a*w+c*x,b*w+d*x,a*y+c*z+e,b*y+d*z+f];
  const numbers=/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
  function matrix(source){
    let out=identity;
    const rest=source.replace(/([a-zA-Z]+)\s*\(([^()]*)\)/g,(_,name,raw)=>{
      if(raw.replace(numbers,'').replace(/[\s,]/g,'')) throw new Error('SVG transform · '+name);
      const v=(raw.match(numbers)||[]).map(Number);
      const [x,y,z]=v, angle=x*Math.PI/180;
      let m;
      if(name==='matrix' && v.length===6)m=v;
      if(name==='translate'&&v.length>=1&&v.length<=2)m=[1,0,0,1,x,y??0];
      if(name==='scale'&&v.length>=1&&v.length<=2)m=[x,0,0,y??x,0,0];
      if(name==='rotate'&&(v.length===1||v.length===3)){
        const c=Math.cos(angle),s=Math.sin(angle);
        m=[c,s,-s,c,0,0];
        if(v.length===3)m=cat(cat([1,0,0,1,y,z],m),[1,0,0,1,-y,-z]);
      }
      if(name==='skewX'&&v.length===1)m=[1,0,Math.tan(angle),1,0,0];
      if(name==='skewY'&&v.length===1)m=[1,Math.tan(angle),0,1,0,0];
      if(!m || !m.every(Number.isFinite))throw new Error('SVG transform · '+name);
      out=cat(out,m);
      return '';
    });
    if(rest.replace(/[\s,]/g,''))throw new Error('SVG transform');
    return out;
  }
  function geometry(element,name) {
    const attr=k=>element.getAttribute(k)||'';
    const number=(k,def=0)=>{
      const s=attr(k).trim().replace(/px$/i,'');
      if(!s)return def;
      if(!Number.isFinite(+s)) throw new RangeError('SVG units · '+k+'='+s.slice(0,32));
      return +s;
    };
    if(name==='path')return attr('d');
    if(name==='line')return ['M',number('x1'),number('y1'),'L',number('x2'),number('y2')].join(' ');
    if(name==='polygon'||name==='polyline')return 'M '+attr('points')+(name==='polygon'?' Z':'');
    if(name==='rect'){
      const x=number('x'),y=number('y'),w=number('width'),h=number('height');
      if(w<=0 || h<=0)return '';
      const rx=T.clamp(number('rx',number('ry')),0,w/2),ry=T.clamp(number('ry',number('rx')),0,h/2);
      if(!rx||!ry)return ['M',x,y,'h',w,'v',h,'h',-w,'Z'].join(' ');
      const a=['a',rx,ry,0,0,1];
      return ['M',x+rx,y,'h',w-2*rx,...a,rx,ry,'v',h-2*ry,...a,-rx,ry,
        'h',2*rx-w,...a,-rx,-ry,'v',2*ry-h,...a,rx,-ry,'Z'].join(' ');
    }
    if(name==='circle'||name==='ellipse'){
      const x=number('cx'),y=number('cy'),rx=name==='circle'?number('r'):number('rx'),ry=name==='circle'?rx:number('ry');
      if(rx<=0||ry<=0)return '';
      return ['M',x-rx,y,'a',rx,ry,0,1,1,2*rx,0,'a',rx,ry,0,1,1,-2*rx,0,'Z'].join(' ');
    }
    return '';
  }
  function svgDrawing(motion,text) {
    if(typeof text!=='string'||text.length>4194304)throw new RangeError('SVG file exceeds 4 MiB');
    if(/<!\s*(doctype|entity)|<\?xml-stylesheet/i.test(text)) throw new Error('SVG · DTD and stylesheets are disabled');
    const paths=[];
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,points=0,nodes=0;
    function add(d,transform,normalized=false) {
      if(!d.trim())return;
      let result;
      try{ result=svg(motion,d); } catch(e){if(e.code===-4)return;throw e;}
      if(normalized){result.x=0;result.y=0;result.radius=1;}
      const [a,b,c,h,e,f]=transform;
      for(const path of result.paths){
        const p=Float64Array.from(path.points);
        const length=p.length;
        points+=length/3;
        if(points>262144||paths.length>=4096)throw new RangeError('SVG · over 262144 points or 4096 contours');
        let distance=0;
        for(let i=0;i<length;i+=3){
          const x=p[i]*result.radius+result.x, y=p[i+1]*result.radius+result.y;
          const u=p[i]=a*x+c*y+e, v=p[i+1]=b*x+h*y+f;
          x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);
          if(i)distance+=Math.hypot(u-p[i-3],v-p[i-2]);
        }
        if(distance>0)paths.push({points:p,length:distance,closed:path.closed});
      }
    }
    function visit(node,parent,depth) {
      if(++nodes>32768||depth>128)throw new RangeError('SVG · too many nodes');
      const name=node.localName;
      if(node.getAttribute('display')==='none'||node.getAttribute('visibility')==='hidden')return;
      if(!['svg','g','a','path','circle','line','rect','ellipse','polygon','polyline'].includes(name))return;
      const transform=cat(parent,matrix(node.getAttribute('transform')||''));
      if(['svg','g','a'].includes(name)){
        for(const child of node.children)visit(child,transform,depth+1);
      } else add(geometry(node,name),transform);
    }
    if(text.trimStart().startsWith('<')){
      const doc=new DOMParser().parseFromString(text,'application/xml');
      const root=doc.documentElement;
      if(root?.localName!=='svg'||doc.getElementsByTagName('parsererror').length)
        throw new Error('SVG · malformed XML');
      visit(root,identity,0);
    } else add(text,identity,true);
    const size=Math.max(x1-x0,y1-y0)/2;
    if(!paths.length||!Number.isFinite(size)||size<=0) throw new RangeError('SVG · no visible paths');
    const cx=(x0+x1)/2,cy=(y0+y1)/2;
    let length=0;
    for(const path of paths){
      for(let i=0;i<path.points.length;i+=3){
        path.points[i]=(path.points[i]-cx)/size;
        path.points[i+1]=(path.points[i+1]-cy)/size;
      }
      path.length/=size;
      length+=path.length;
    }
    return {paths,length,aspect:[(x1-x0)/size,(y1-y0)/size]};
  }
  Object.assign(T,{svg,svgDrawing});
})(globalThis.Tessera);
