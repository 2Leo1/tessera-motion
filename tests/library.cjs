// Check both Blood binaries, then exercise the lazy gallery on a real file:// page.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {inflateSync}=require('node:zlib');
const {pathToFileURL}=require('node:url');
const pw=require('playwright');
const root=path.join(__dirname,'..');
const source=path.resolve(process.env.TESSERA_STUDIO||path.join(root,'build/Tessera.html'));
const page=fs.readFileSync(source,'utf8');
const read=marker=>JSON.parse(page.split(marker)[1].split(';\n')[0]);
const runtime=read('globalThis.Tessera = '),rows=read('const LIBRARY = ');
const bytes=text=>Buffer.from(text,'base64');
const wasm=inflateSync(bytes(runtime.binary.packed));
assert.equal(wasm.length,runtime.binary.size);
for(const binary of [bytes(runtime.decoder),wasm])
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(binary)),[]);
if(!process.env.TESSERA_STUDIO){
  assert.deepEqual(wasm,fs.readFileSync(path.join(root,'build/engine.wasm')));
  assert.deepEqual(bytes(runtime.decoder),fs.readFileSync(path.join(root,'build/library.wasm')));
}
const files=fs.readdirSync(path.join(root,'examples')).filter(f=>f.endsWith('.tessera')).sort();
const scenes=files.map(f=>JSON.parse(fs.readFileSync(path.join(root,'examples',f),'utf8')));
assert.deepEqual(rows[0],scenes[0]);
assert.equal(rows.length,scenes.length);
const packed=rows.map((r,i)=>i).filter(i=>rows[i].packed).sort((a,b)=>rows[b].size-rows[a].size);
assert.ok(packed.length>=2);

// An exported interactive page carries the compressed runtime. Test it
// without WebGL, typed-array Base64 helpers, or a connection to Studio.
async function player(p,b,kind,errors){
  await p.evaluate(()=>Tessera.studio.open({
    width:320,height:180,background:'#000000',
    layers:[{shape:'disc',color:'#ffffff',size:40,
      bindings:[{field:'x',source:'pointerX',amount:160}]}]
  }));
  await p.locator('[data-go=export]:visible').first().click();
  await p.locator('#format').selectOption('html');
  const [file]=await Promise.all([p.waitForEvent('download'),p.locator('#form button[type=submit]').click()]);
  const folder=path.join(root,'build/editing');
  fs.mkdirSync(folder,{recursive:true});
  const destination=path.join(folder,kind+'-pointer.html');
  await file.saveAs(destination);
  const view=await b.newPage({offline:true,reducedMotion:'reduce'});
  view.on('pageerror',err=>errors.push(err.message));
  view.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('Unexpected request');});
  try{
    await view.addInitScript(()=>{
      Object.defineProperty(Uint8Array,'fromBase64',{value:undefined});
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(name,...args){
        return name==='2d'?original.call(this,name,...args):null;
      };
    });
    await view.goto(pathToFileURL(destination).href);
    await view.locator('button').waitFor({state:'visible',timeout:6500});
    const r=await view.locator('canvas').boundingBox();
    for(const x of [70,250]){
      await view.mouse.move(r.x+x*r.width/320,r.y+r.height/2);
      await view.waitForFunction(x=>{
        const ctx=document.querySelector('canvas').getContext('2d');
        return ctx.getImageData(x,90,1,1).data[0]>225&&ctx.getImageData(320-x,90,1,1).data[0]===0;
      },x,{timeout:3500});
    }
  }finally{await view.close();}
}

async function test(kind){
  const b=await pw[kind].launch({args:kind==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try{
    const p=await b.newPage({offline:true,viewport:{width:1380,height:910},reducedMotion:'no-preference'});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    await p.addInitScript(fallback=>{
      if(fallback)Object.defineProperty(Uint8Array,'fromBase64',{value:undefined});
      window.inflated=[];
      WebAssembly.Instance=new Proxy(WebAssembly.Instance,{construct(target,args){
        const instance=Reflect.construct(target,args),e=instance.exports;
        if(!e.tm_library)return instance;
        const exports={...e,tm_library(...args){
          window.inflated.push(args[3]);
          return e.tm_library(...args);
        }};
        return Object.create(instance,{exports:{value:exports}});
      }});
    },kind==='webkit');
    await p.goto(pathToFileURL(source).href+'#stilltest');
    await p.waitForFunction(()=>window.Tessera?.studio);
    const inflated=()=>p.evaluate(()=>window.inflated);
    assert.deepEqual(await inflated(),[wasm.length],'only the engine is needed for startup');
    await p.locator('[data-go=scenes]:visible').first().click();
    assert.equal(await p.locator('[data-example] .still').count(),rows.length);
    assert.deepEqual(await inflated(),[wasm.length],'poster labels must not inflate scenes');
    const card=i=>p.locator('[data-example="'+i+'"]');
    const [a,d]=packed;
    for(const i of [a,d,a]){
      await card(i).focus();
      await card(i).locator('.live').waitFor();
    }
    await card(a).dispatchEvent('click');
    await p.waitForFunction(name=>JSON.parse(Tessera.studio.save()).name===name,rows[a].name);
    assert.deepEqual(await inflated(),[wasm.length,rows[a].size,rows[d].size],'reuse after preview and open');
    assert.ok(await p.evaluate(raw=>Tessera.studio.save()===Tessera.serialize(Tessera.project(raw),true),scenes[a]));
    // Decode every payload with Blood, comparing to the shipped source documents.
    const decoded=await p.evaluate(entries=>{
      Tessera.studio.pause();
      const decode=new TextDecoder('utf-8',{fatal:true});
      return entries.map(row=>row.layers?row:JSON.parse(decode.decode(Tessera.unpack(row))));
    },rows);
    assert.deepEqual(decoded,scenes);
    // A failed decode must leave the arena reusable. Even an earlier result
    // remains intact when the next, much larger scene grows decoder memory.
    const rejected=await p.evaluate(([small,big])=>{
      const first=Tessera.unpack(small);
      const damaged=atob(small.packed).slice(0,-1);
      const cases=[{...small,size:small.size+1},{...small,size:0},
        {...small,packed:btoa(damaged)},{...small,packed:btoa(atob(small.packed)+'?')}];
      let count=0;
      for(const row of cases)try{Tessera.unpack(row);}catch{count++;}
      Tessera.unpack(big);
      const next=Tessera.unpack(small);
      return count===cases.length&&first.length===small.size&&first.every((v,i)=>v===next[i]);
    },[rows[packed.at(-1)],rows[a]]);
    assert.ok(rejected,'damage check or buffer reuse failed');
    await player(p,b,kind,errors);
    assert.deepEqual(errors,[]);
    console.log('PASS',kind,rows.length,'exact offline examples, lazy posters, preview reuse and pointer export without WebGL');
  }finally{await b.close();}
}
(async()=>{for(const kind of process.argv.length>2?process.argv.slice(2):['chromium'])await test(kind)})()
  .catch(err=>{console.error(err);process.exit(1);});
