// Render the shipped film through the public runtime and the exact encoder
// used by Studio. No interchange bitmaps or audio are needed.
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const root=resolve(__dirname,'..');
async function render(){
  const target=process.argv[2]||'webkit';
  const data=fs.readFileSync(join(root,'examples/film/signal-garden.tessera'),'utf8');
  const output=resolve(process.argv[3]||join(root,'build/Signal-garden.mp4'));
  const browser=await require('playwright')[target].launch({
    args:target==='chromium'?['--enable-unsafe-swiftshader']:[]
  });
  const began=Date.now();
  try{
    const page=await browser.newPage({offline:true});
    page.on('console',m=>{if(m.type()!=='warning')console.log(m.text(),Math.round((Date.now()-began)/1000)+'s');});
    page.on('pageerror',err=>console.error(err.message));
    await page.addScriptTag({path:join(root,'build/tessera.js')});
    await page.addScriptTag({path:join(root,'studio/exports.js')});
    const result=await page.evaluate(async data=>{
      const T=Tessera,canvas=document.createElement('canvas'),movie=T.viewer(canvas,data);
      if(movie.kind!=='webgl2')throw Error('Requires WebGL 2');
      await movie.ready;movie.resize();
      const {fps,frames,duration}=movie.scene;
      const opts={canvas,duration,fps,quality:.98,bitrate:26200000,format:'mp4'};
      const support=await T.formats(opts);
      if(!support.mp4.ok)throw Error(support.mp4.reason);
      let prev=-1;
      const gl=movie.backend.gl;
      const blob=await T.exportMovie({...opts,
        async render(t,i){
          const stats=await movie.frame(i,fps,{aa:true,quality:'print'});
          if(stats.warnings.length)throw Error('Frame '+i+' '+stats.warnings);
          if(i%60===0&&gl.getError())throw Error('WebGL error near '+t);
        },
        progress(k){const n=Math.floor(k*50);if(n!==prev){console.log('Signal garden',n*2+'%');prev=n;}}
      });
      movie.dispose();
      window.part=async i=>{
        const bytes=new Uint8Array(await blob.slice(i,i+524288).arrayBuffer());
        let str='';
        for(let j=0;j<bytes.length;j+=8192)str+=String.fromCharCode(...bytes.subarray(j,j+8192));
        return btoa(str);
      };
      return {frames,duration,bytes:blob.size};
    },data);
    const chunks=[];
    for(let i=0;i<result.bytes;i+=524288)chunks.push(Buffer.from(await page.evaluate(i=>window.part(i),i),'base64'));
    const bytes=Buffer.concat(chunks);
    if(bytes.length!==result.bytes)throw Error('Incomplete file');
    const tmp=output+'.part.mp4';
    fs.writeFileSync(tmp,bytes);
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_streams',tmp],{encoding:'utf8'}));
    const s=probe.streams[0];
    if(probe.streams.length!==1||s.codec_name!=='h264'||s.width!==1920||s.height!==1080||
        s.r_frame_rate!=='60/1'||+s.nb_frames!==result.frames||Math.abs(+s.duration-result.duration)>.001)
      throw Error('Unexpected stream parameters '+JSON.stringify(s));
    execFileSync('ffmpeg',['-v','error','-xerror','-i',tmp,'-f','null','-'],{stdio:'inherit'});
    fs.renameSync(tmp,output);
    console.log('Verified',output,result);
  }finally{await browser.close();}
}
render().catch(error=>{console.error(error);process.exit(1);});
