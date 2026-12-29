"""Verify the standalone SDK kit. --complete runs the native and browser examples."""

import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FOLDER = "Tessera-Developer-Kit"


def build(root, dest, error=None):
    # The packager must work even when Git, npm and Blood are absent.
    result = subprocess.run(
        [sys.executable, str(root / "tools/kit.py"), "--output", str(dest)],
        cwd=dest.parent, env={**os.environ, "PATH": ""}, capture_output=True, text=True, timeout=30,
    )
    if error is None:
        assert result.returncode == 0, result.stderr
    else:
        assert result.returncode != 0 and error in result.stderr, result.stderr


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in {"href", "src", "srcset", "action", "poster"}:
                self.links.append(value)


def inspect(path, target):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        names = archive.namelist()
        assert len(names) == len(set(n.lower() for n in names))
        assert not archive.comment
        for item in archive.infolist():
            parts = item.filename.split("/")
            assert parts[0] == FOLDER and all(p not in ("", ".", "..") for p in parts)
            assert item.filename.isascii() and "\\" not in item.filename and ":" not in item.filename
            assert item.date_time == (2000, 1, 1, 0, 0, 0)
            assert item.external_attr >> 16 == stat.S_IFREG | 0o644
        archive.extractall(target)
    root = target / FOLDER
    expected = {"Hello.html", "README.md", "scene.js", "hello.js", "hello.css", "catalog.json",
                "tessera.js", "workspace.blood", "package.blood"}
    source = [*ROOT.glob("engine/*.blood"), *ROOT.glob("examples/blood/*/*.blood")]
    for item in source:
        rel = item.relative_to(ROOT).as_posix()
        expected.add(rel)
        assert (root / rel).read_text("utf-8") == item.read_text("utf-8")
    assert set(names) == {FOLDER + "/" + name for name in expected}
    assert (root / "tessera.js").read_text("utf-8") == (ROOT / "build/tessera.js").read_text("utf-8")
    assert (root / "README.md").read_text("utf-8") == (ROOT / "docs/kit.md").read_text("utf-8")
    page = Page()
    page.feed((root / "Hello.html").read_text("utf-8"))
    assert page.links == ["hello.css", "tessera.js", "scene.js", "hello.js"]
    assert path.stat().st_size < 2 * 1024 * 1024
    return root


def tamper(extracted, tmp, original):
    # Synthesize a second checkout from only the inputs, with an unrelated
    # local scene and build products. Never mutate the caller's source tree.
    copy = tmp / "source"
    copy.mkdir()
    for name in ("engine", "examples/blood"):
        shutil.copytree(extracted / name, copy / name)
    for name in ("tools/kit.py", "docs/kit.md", "build/engine.wasm"):
        (copy / name).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(ROOT / name, copy / name)
    for name in ("catalog.json", "package.blood", "workspace.blood"):
        shutil.copyfile(extracted / name, copy / name)
    for folder, pattern in (("examples/web", "*"), ("shaders", "*"), ("studio", "*.js")):
        (copy / folder).mkdir(parents=True, exist_ok=True)
        for file in (ROOT / folder).glob(pattern):
            if file.is_file() and not file.is_symlink() and not file.name.startswith("."):
                shutil.copyfile(file, copy / folder / file.name)
    sdk = copy / "build/tessera.js"
    shutil.copyfile(extracted / "tessera.js", sdk)
    for name in ("build/Tessera.html", "engine/local.log", "examples/web/secret.txt",
                 "examples/blood/hello/old.tessera", "examples/blood/hello/desktop.png"):
        (copy / name).write_bytes(b"not part of the kit")
    personal = copy / "examples/blood/myfilm"
    personal.mkdir()
    (personal / "package.blood").write_text('Package { name: "myfilm" entry: "myfilm.main" }', "utf-8")
    (personal / "main.blood").write_text("namespace myfilm\npub fn main() {}", "utf-8")
    dest = tmp / "repeat.zip"
    build(copy, dest)
    assert dest.read_bytes() == original
    extra = copy / "engine/example.blood"
    extra.write_text("namespace other\n", "utf-8")
    build(copy, dest, "namespace")
    extra.write_text("namespace tessera\n// /Users/example/private\n", "utf-8")
    build(copy, dest, "Private path")
    extra.unlink()
    try:
        extra.symlink_to("project.blood")
    except OSError:
        pass  # Some Windows hosts restrict symlink creation.
    else:
        build(copy, dest, "Linked input")
        extra.unlink()
    kernel = copy / "build/engine.wasm"
    wasm = kernel.read_bytes()
    kernel.write_bytes(wasm[:8] + bytes([2, 1, 1]) + wasm[8:])
    build(copy, dest, "WebAssembly imports")
    kernel.write_bytes(wasm)
    sdk.write_bytes(sdk.read_bytes() + b"\n// local editor changes")
    build(copy, dest, "Stale or modified")
    assert dest.read_bytes() == original, "a failed rebuild replaced the previous kit"


# Run the actual file:// page in both browsers. No web server or local URL rewriting.
BROWSERS = r"""
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const pw=require('playwright');
const root=process.argv[2];
async function test(kind) {
  const b=await pw[kind].launch({args:kind==='chromium'?['--enable-unsafe-swiftshader']:[]});
  try {
    const mobile=kind==='webkit';
    const page=await b.newPage({
      viewport:mobile?{width:390,height:844}:{width:1240,height:800},
      hasTouch:true, offline:true, acceptDownloads:true,
      reducedMotion:mobile?'reduce':'no-preference', serviceWorkers:'block'
    });
    const faults=[],remote=[];
    page.on('pageerror',err=>faults.push(err.message));
    page.on('request',req=>{if(!/^(file|blob|data):/.test(req.url()))remote.push(req.url());});
    page.setDefaultTimeout(10000);
    await page.goto(pathToFileURL(path.join(root,'Hello.html')).href);
    const $=selector=>page.locator(selector);
    await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    assert.equal(await $('[role=alert]').isVisible(),false);
    assert.equal(await $('#play').getAttribute('aria-label'),mobile?'Play':'Pause');
    if(mobile)await $('#play').tap();
    await page.waitForFunction(()=>+document.querySelector('#seek').value>.05);
    await $('canvas').focus();
    await page.keyboard.press('Space');
    assert.equal(await $('#play').getAttribute('aria-label'),'Play');
    await $('#seek').focus();
    await page.keyboard.press('Home');
    await page.waitForFunction(()=>document.querySelector('#time').textContent==='0.00 s');
    const before=await $('canvas').screenshot();
    await $('#mix').focus();
    await page.keyboard.press('End');
    await $('#twist').focus();
    await page.keyboard.press('ArrowRight');
    await $('#hue').focus();
    await page.keyboard.press('End');
    await $('canvas').focus();
    await page.keyboard.press('ArrowRight');
    const box=await $('canvas').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    if(mobile) {
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+48,y+22,{steps:4});
      await page.mouse.up();
    } else {
      const session=await page.context().newCDPSession(page);
      for(const [type,points] of [['touchStart',[{x,y}]],['touchMove',[{x:x+52,y:y+30}]],['touchEnd',[]]])
        await session.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    }
    const after=await $('canvas').screenshot();
    assert.ok(before.length>4000&&after.length>4000&&!before.equals(after));
    await $('#source').click();
    assert.match(await $('dialog pre').textContent(),/new Tessera\.Engine/);
    await page.keyboard.press('Escape');
    await $('dialog').waitFor({state:'hidden'});
    const output=path.join(root,kind+'.tessera');
    const download=page.waitForEvent('download');
    await $('#save').click();
    const file=await download;
    assert.equal(file.suggestedFilename(),'phase-loom.tessera');
    await file.saveAs(output);
    const saved=JSON.parse(fs.readFileSync(output,'utf8'));
    const [layer]=saved.layers;
    assert.equal(saved.version,1);
    assert.equal(saved.width%2,0);assert.equal(saved.height%2,0);
    assert.equal(layer.mix,1);assert.equal(layer.hue,180);assert.equal(layer.twist,4.1);
    assert.ok(layer.rx<6&&layer.ry>-5,'drag did not rotate the saved scene');
    const blood=JSON.parse(fs.readFileSync(path.join(root,'examples/blood/hello/polar.tessera'),'utf8'));
    const samples=await page.evaluate(async scenes=>{
      const bytes=Uint8Array.from(atob(Tessera.binary),c=>c.charCodeAt(0));
      if(WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length)throw Error('kernel imports');
      const target=document.createElement('canvas');
      const film=new Tessera.Engine(target,{layers:[]},{software:true});
      const results=[];
      try {
        await film.ready;
        for(const scene of scenes){
          await film.open(scene);
          film.resize(360,200);
          film.render(1.25);
          const pixels=target.getContext('2d').getImageData(0,0,360,200).data;
          let bright=0;
          for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>75)bright++;
          results.push(bright);
        }
      } finally { film.dispose(); }
      return results;
    },[blood,saved]);
    assert.ok(samples.every(n=>n>100),'blank software rendering');
    await $('#reset').tap();
    assert.equal(await $('#mix').inputValue(),'12');
    await page.setViewportSize({width:mobile?880:360,height:mobile?580:720});
    await page.waitForFunction(()=>{
      const c=document.querySelector('canvas');
      return Math.abs(c.width/c.height-c.clientWidth/c.clientHeight)<.01;
    });
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.goto(pathToFileURL(path.join(root,'snippet.html')).href);
    await page.waitForFunction(()=>window.Tessera && document.querySelector('canvas'));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.ok((await $('canvas').screenshot()).length>4000,'blank documentation example');
    assert.deepEqual(remote,[]);assert.deepEqual(faults,[]);
    console.log('PASS '+kind+' offline page, touch, keyboard, resize, download and Blood scene');
  } finally { await b.close(); }
}
(async()=>{for(const kind of ['chromium','webkit'])await test(kind)})().catch(err=>{console.error(err);process.exitCode=1;});
"""


def complete(root, tmp):
    # Use a fresh store next to the caller's store if one was supplied.
    folder = Path(os.environ["BLOOD_DB"]).absolute().parent if os.environ.get("BLOOD_DB") else None
    if folder:
        folder.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=folder) as store:
        env = {**os.environ, "BLOOD_DB": str(Path(store) / "db")}

        def run(*cmd, cwd=root):
            subprocess.run(cmd, check=True, cwd=cwd, env=env, timeout=300)

        run("blood", "run", "--offline", cwd=root / "examples/blood/hello")
        exe = tmp / ("tessera.exe" if os.name == "nt" else "tessera")
        run("blood", "build", "tessera.main", "--offline", "-o", str(exe), cwd=root / "engine")
        readme = (root / "README.md").read_text("utf-8")
        snippet = readme.split("```html\n")[1].split("```")[0]
        (root / "snippet.html").write_text(snippet, "utf-8")
        subprocess.run(["node", "-", str(root)], input=BROWSERS, text=True, cwd=ROOT, timeout=120, check=True)
        for browser in ("chromium", "webkit"):
            run(str(exe), "validate", browser + ".tessera")
            run(str(exe), "frame", "--time", "1.25", "--scale", "0.25",
                browser + ".tessera", browser + ".png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--complete", action="store_true", help="Requires Blood, Node and local Playwright browsers")
    args = parser.parse_args()
    # Keep compiler output separate from the SDK's cache even when a
    # developer points TMPDIR at a shared parent checkout.
    with tempfile.TemporaryDirectory(dir=ROOT / "build" if args.complete else None) as temp:
        tmp = Path(temp)
        archive = tmp / "Tessera-Developer-Kit.zip"
        build(ROOT, archive)
        kit = inspect(archive, tmp / "Kit test #1 Тест")
        data = archive.read_bytes()
        tamper(kit, tmp, data)
        print(f"PASS offline kit inventory, reproducibility and rejection checks   {hashlib.sha256(data).hexdigest()}",
              flush=True)
        if args.complete:
            complete(kit, tmp)


if __name__ == "__main__":
    main()
