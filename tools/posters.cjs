// Optional maintainer tool. Render the real scenes with the current runtime,
// encode the first view only. Studio falls back to live rendering on edits.
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=resolve(__dirname,'..'), examples=join(root,'examples'), out=join(root,'studio/posters');
const file=src=>fs.readFileSync(src,'utf8').replace(/\r\n?/g,'\n');
const digest=source=>createHash('sha256').update(source).digest('hex');
const scenes=fs.readdirSync(examples).filter(f=>f.endsWith('.tessera')).sort().map(f=>{
  const src=file(join(examples,f));
  const model=JSON.parse(src);
  return {name:f.slice(0,-8),model,offset:model.name==='Nocturne'?.275:model.name==='Heliotrope'?.4:model.name==='Cat & Clockwork'?.275:model.name==='Golden current'?.1375:model.name==='Aeolian engine'?.45625:model.name==='Snow line'?.60875:model.name==='Moon jelly'?.21875:.18,digest:digest(src)};
});
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await require('playwright').webkit.launch();
  try{
    const p=await browser.newPage();
    await p.addScriptTag({path:join(root,'build/tessera.js')});
    const lab=file(join(root,'studio/lab.js'));
    await p.addScriptTag({content:lab});
    const data=await p.evaluate(async scenes=>{
      const c=document.createElement('canvas'), e=new Tessera.Engine(c,{layers:[]});
      if(e.kind!=='webgl2')throw new Error('WebGL 2 required');
      let items=[];
      Object.assign(window,{T:Tessera,C:Tessera.catalog,engine:e,scene:{width:1920,height:1080},
        optionLabel:(g,v)=>v,tr:v=>v,L:v=>v,cardsDialog:(_,cards)=>{items=cards;}});
      newLab();
      const raw=[...scenes,...items.map(i=>({...i,name:'lab-'+i.layer.simulation}))];
      const result=[];
      e.resize(1152,648);
      const pad=document.createElement('canvas');
      pad.width=416;pad.height=234;
      const ctx=pad.getContext('2d',{alpha:false});
      ctx.imageSmoothingQuality='high';
      for(const row of raw){
        await e.open(row.model);
        const info=e.render((row.offset??.18)*e.scene.duration,{aa:true});
        if(info.warnings.length)throw new Error(row.name+' · '+info.warnings.join(', '));
        ctx.drawImage(c,0,0,pad.width,pad.height);
        result.push({name:row.name,checksum:row.digest,data:pad.toDataURL().split(',')[1]});
      }
      e.dispose();
      return result;
    },scenes);
    const manifest={};let sum=0;
    for(const {name,checksum,data:uri} of data){
      const frame=join(root,'build','poster-frame.png');
      fs.writeFileSync(frame,Buffer.from(uri,'base64'));
      const bytes=execFileSync('cwebp',['-quiet','-q','83','-m','6','-sharp_yuv',frame,'-o','-']);
      fs.unlinkSync(frame);
      fs.writeFileSync(join(out,name+'.webp'),bytes);sum+=bytes.length;
      manifest[name]=checksum||digest(lab);
    }
    fs.writeFileSync(join(out,'sources.json'),JSON.stringify(manifest,null,2)+'\n');
    console.log(data.length+' posters · '+sum+' bytes');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1);});
