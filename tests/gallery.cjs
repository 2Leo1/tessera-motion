// Make a contact sheet from real frames. No external images or fonts.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,webkit,firefox}=require('playwright');
const root=path.join(__dirname,'..');
const files=fs.readdirSync(path.join(root,'examples')).filter(f=>f.endsWith('.tessera')).sort();
const scenes=files.filter(f=>!process.env.MATCH||new RegExp(process.env.MATCH).test(f))
  .map(f=>JSON.parse(fs.readFileSync(path.join(root,'examples',f),'utf8')));
(async()=>{
  const col=Number(process.env.COL || 3), w=Number(process.env.WIDTH || 400), h=Math.round(w*9/16);
  const name=process.env.BROWSER || 'webkit';
  const browser=await ({chromium,webkit,firefox})[name].launch({args:name==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const page=await browser.newPage({viewport:{width:col*w,height:h*scenes.length}});
    page.on('pageerror',console.error);
    await page.setContent('<style>*{margin:0}body{display:grid;grid-template-columns:repeat('+col+',1fr);background:black}canvas{display:block;width:100%}</style>');
    await page.addScriptTag({path:path.join(root,'build/tessera.js')});
    const result=await page.evaluate(async({scenes,col,w,h,software})=>{
      const c=document.createElement('canvas'), e=new Tessera.Engine(c,{layers:[]},{software});
      e.resize(w*2,h*2);
      const logs=[];
      for (const scene of scenes) {
        await e.open(scene);
        for (let i=0;i<col;i++) {
          const s=e.render(e.scene.duration * ((i+.23)/col),{aa:true});
          const out=document.body.appendChild(document.createElement('canvas'));
          out.width=c.width;
          out.height=c.height;
          out.getContext('2d').drawImage(c,0,0);
          logs.push({name:scene.name,count:s.count,warning:s.warnings});
        }
      }
      const error=e.backend.gl?.getError();
      e.dispose();
      return {logs,error};
    },{scenes,col,w,h,software:!!process.env.SOFT});
    assert.ok(!result.error,'GL error '+result.error);
    await page.screenshot({path:process.env.FILE||path.join(root,'build/contact.png')});
    console.log('Rendered '+result.logs.length+' frames in '+name);
    for(const entry of result.logs.filter(x=>x.warning.length)) console.log(entry);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
