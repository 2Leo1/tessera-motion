"""Run reviewed Tessera guide examples in a disposable local workspace."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
# This is an explicit list of examples in this source tree. Never interpret
# shell fences, download code, or discover programs by walking Markdown.
PROGRAMS = {
    "engine": ("myfilm", "dial.tessera"),
    "blood": ("hello", "polar.tessera"),
    "paths": ("myfilm", "curves.tessera"),
    "native-parallel": ("myfilm", None),
    "nib-kernel": ("myfilm", "quill.tessera"),
    "inbetween": ("myfilm", None),
    "relief-kernel": ("myfilm", None),
}


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def local(name):
    path = ROOT / name
    require(path.is_file() and path.resolve() == path, f"Expected a local source file: {path}")
    return path


def blocks(guide, language="blood", count=1):
    path = local(f"docs/{guide}.md")
    text = path.read_text("utf-8")
    found = re.findall(rf"^```{language}\n(.*?)^```[ \t]*$", text, re.M | re.S)
    require(len(found) == count, f"Review {guide}.md: expected {count} {language} blocks")
    return found


def block(guide):
    return blocks(guide)[0]


def check_png(path, width, height):
    data = path.read_bytes()
    require(data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR"
            and struct.unpack(">II", data[16:24]) == (width, height)
            and data[-8:-4] == b"IEND", f"Bad PNG: {path.name}")


def check_scene(path):
    scene = json.loads(path.read_text("utf-8"))
    require(scene["version"] == 1 and scene["layers"], f"Missing layers in {path.name}")
    return scene


def fragment_tests(nib):
    # These helpers use namespace tessera, so compile them inside the
    # temporary engine package. Only the image data comes from a JSON fence.
    uri = json.loads(blocks("png", "json", 2)[0])["assets"][0]["data"]
    require(re.fullmatch(r"data:image/png;base64,[a-zA-Z0-9+/]+=*", uri), "Unexpected PNG fixture")
    helpers = block("obj") + "\n" + block("png")
    tests = {
        "obj": ("", "", "assert triangle()?.len()==24"),
        "png": ("", f'let asset=Asset {{ id:"gradient", kind:"image", data:"{uri}" }}',
                "let img=embedded_png(asset)?\nassert img.width==5 && img.height==3"),
        "finish": (block("finish"), "let w=32u32\nlet h=24u32\nlet time=0.25f64\n"
                   "let pixels=Vec.filled<u8>(32*24*3,96)", "assert ok"),
        "routes": (block("routes"), "", "assert count==2 && dst[0]<0.0 && dst[3]>0.0"),
        "kinetic": (block("kinetic"), "", "assert ok==1 && dst!=src"),
        "lab": (block("lab"), "", "assert needed==241*144*3 && written==needed"),
        "nib": (nib, "", "assert n>0 && n%3==0"),
    }
    source = [helpers, block("bounds"), block("warp-kernel")]
    for name, (example, before, after) in tests.items():
        source.append(f'test "guide {name}" {{\n{before}\n{example}\n{after}\n}}\n')
    return "\n".join(source)


def fragment_program(binding, saves):
    # Use the documented local names, effects and context for statements
    # that appear inside a function in a larger program.
    return f"""namespace myfilm
{block("sequence-native")}
pub fn main() needs {{ std.sys.Fs }} fails {{ tessera.native.Invalid, std.sys.IoError }} {{
    let film=tessera.Project {{ width:160, height:90 }}
    let silk=tessera.Layer {{ size:24.0 }}
    {binding}
    film.add(move silk)
    {saves}
    build_reel()?
}}
"""


def run_blood(root, store):
    engine = root / "engine"
    engine.mkdir()
    for path in (ROOT / "engine").glob("*.blood"):
        shutil.copyfile(local(path.relative_to(ROOT)), engine / path.name)
    shutil.copyfile(local("workspace.blood"), root / "workspace.blood")
    hello = root / "examples/blood/hello"
    myfilm = root / "examples/blood/myfilm"
    for package in (hello, myfilm):
        package.mkdir(parents=True)
    shutil.copyfile(local("examples/blood/hello/package.blood"), hello / "package.blood")
    polar, manifest, binding, saves = blocks("blood", count=4)
    require(polar == local("examples/blood/hello/main.blood").read_text("utf-8"),
            "The complete hello program in blood.md has drifted from examples/blood/hello")
    (myfilm / "package.blood").write_text(manifest, "utf-8")
    (hello / "main.blood").write_text(polar, "utf-8")
    (myfilm / "main.blood").write_text(block("engine"), "utf-8")
    spiral, nib = blocks("nib-kernel", count=2)
    morph, signature = blocks("inbetween", count=2)
    def normalized(text):
        return "".join(text.split())

    require(normalized(signature) + "{" in normalized((engine / "inbetween.blood").read_text("utf-8")),
            "The inbetween.md declaration differs from tessera.inbetween.draw")

    def execute(cwd, name, *args):
        print(f"Checking {name}", flush=True)
        subprocess.run(["blood", *args, "--offline"], cwd=cwd, check=True, timeout=300,
                       env={**os.environ, "BLOOD_DB": str(store / "db")})

    (engine / "doc_fragments.blood").write_text(fragment_tests(nib), "utf-8")
    execute(engine, "Blood fragments", "test", "doc_fragments.blood", "--release")
    (engine / "doc_fragments.blood").unlink()
    known = {"blood": polar, "nib-kernel": spiral, "inbetween": morph}
    for guide, (namespace, output) in PROGRAMS.items():
        source = known.get(guide) or block(guide)
        require(source.startswith("namespace " + namespace + "\n"), f"Unexpected namespace in {guide}.md")
        directory = hello if namespace == "hello" else myfilm
        (directory / "main.blood").write_text(source, "utf-8")
        execute(directory, guide + ".md", "run")
        if output:
            check_scene(directory / output)
    check_png(myfilm / "dial.png", 480, 270)
    for i in range(12):
        check_png(myfilm / f"light-{i}.png", 320, 180)
    require((myfilm / "light-0.png").read_bytes() != (myfilm / "light-11.png").read_bytes(),
            "Native batch frames did not move")

    (myfilm / "main.blood").write_text(fragment_program(binding, saves), "utf-8")
    execute(myfilm, "scene and sequence fragments", "run")
    check_png(myfilm / "start.png", 160, 90)
    check_png(myfilm / "cover.png", 160, 90)
    check_png(myfilm / "reveal.png", 640, 360)
    film = check_scene(myfilm / "film.tessera")
    require(film["layers"][0]["bindings"][0]["source"] == "sine", "Missing binding")
    reel = json.loads((myfilm / "reel.tessera").read_text("utf-8"))
    require(reel["kind"] == "sequence" and len(reel["clips"]) == 2, "Bad reel")
    return myfilm / "dial.png"


BROWSER_TEST = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');
const [root, browser] = process.argv.slice(2);
const url = name => pathToFileURL(join(root, name)).href;

async function examine(context, guide, software) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const local = [url(guide+'.html'),url('tessera.js')];
  page.on('request', request => {
    if (!local.includes(request.url())) errors.push('Unexpected request: '+request.url());
  });
  // Request the normal WebGL path first and separately force the software
  // fallback. The page itself is exactly the example in the guide.
  if (software) await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type,...args) {
      return type === 'webgl2' ? null : get.call(this,type,...args);
    };
  });
  await page.goto(local[0]);
  if (guide==='routes') {
    const report = await page.evaluate(() => result);
    assert.deepEqual(report,[10800,10800,1,'plates']);
  } else {
    await page.evaluate(() => film.ready);
  }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const canvas = page.locator('canvas');
  const first = await canvas.screenshot();
  assert(first.length > 3000, guide+' looks blank');
  if (guide === 'engine') {
    const frame = page.locator('input[type=range]');
    assert.equal(await frame.inputValue(),'24');
    if (software) {
      // The motion definition and the clock are shared. One flat-color
      // software render should agree with the PNG written by the Blood program.
      const distance = await page.evaluate(async base64 => {
        if (film.kind !== 'software') throw Error('Expected software fallback');
        const bitmap = await createImageBitmap(new Blob(
          [Uint8Array.from(atob(base64), c => c.charCodeAt(0))], {type:'image/png'}));
        const other = document.createElement('canvas');
        other.width=bitmap.width; other.height=bitmap.height;
        const ctx = other.getContext('2d');
        ctx.drawImage(bitmap,0,0);
        const expected = ctx.getImageData(0,0,other.width,other.height).data;
        const actual = film.canvas.getContext('2d').getImageData(0,0,other.width,other.height).data;
        let delta=0;
        for (let i=0; i<actual.length; i++) delta+=Math.abs(expected[i]-actual[i]);
        return delta/actual.length;
      },fs.readFileSync(join(root,'dial.png')).toString('base64'));
      assert(distance<0.25, 'Dial disagrees with native frame by '+distance+' levels per channel');
      const reel=JSON.parse(fs.readFileSync(join(root,'reel.tessera'),'utf8'));
      await page.evaluate(async data => {
        const player=Tessera.viewer(document.createElement('canvas'),data,{software:true});
        try {
          await player.ready;
          player.resize(320,180);
          await player.render(112 / 60);
        } finally { player.dispose(); }
      },reel);
    }
    await frame.press('End');
    await frame.blur();
    assert.equal(await frame.inputValue(),'95');
    assert(!first.equals(await canvas.screenshot()),'Scrubbing did not change the picture');
    await frame.fill('24');
    await frame.blur();
    assert(first.equals(await canvas.screenshot()),'Seeking to frame 24 changed the picture');
    const dial = JSON.parse(fs.readFileSync(join(root,'dial.tessera'),'utf8'));
    const keys = await page.evaluate(async data => {
      await film.open(data);
      film.render(1);
      return JSON.parse(Tessera.serialize(film.scene)).layers[0].keys;
    },dial);
    assert.deepEqual(keys.map(key=>key.value),[0,3,0]);
    assert(first.equals(await canvas.screenshot()),'The saved scene disagrees with the web example');
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS '+browser+' '+guide+'.md'+(software?' software':'')+' offline');
}

(async () => {
  const host=await require('playwright')[browser].launch();
  try {
    const context=await host.newContext({offline:true});
    await examine(context,'engine',false);
    await examine(context,'engine',true);
    await examine(context,'kit',false);
    await examine(context,'routes',false);
  } finally { await host.close(); }
})().catch(err => {console.error(err); process.exitCode=1;});
"""


def run_browser(directory, png, browsers):
    shutil.copyfile(local("build/tessera.js"), directory / "tessera.js")
    shutil.copyfile(png, directory / "dial.png")
    shutil.copyfile(png.with_suffix(".tessera"), directory / "dial.tessera")
    shutil.copyfile(png.parent / "reel.tessera", directory / "reel.tessera")
    for guide in ("engine", "kit"):
        page = blocks(guide, "html")[0]
        require('<script src="tessera.js"></script>' in page, "Expected the local browser SDK")
        (directory / (guide + ".html")).write_text(page, "utf-8")
    # routes.md supplies a complete async body. The other guides depend
    # on an existing engine or a caller-provided File, both local here.
    route_page = f"""<!doctype html><meta charset="utf-8"><canvas></canvas>
<script src="tessera.js"></script><script>
const result = (async () => {{
{blocks("routes", "js")[0]}
const engine = film, file = new File(['v 0 0 0\\nv 1 0 0\\nv 0 1 0\\nf 1 2 3'], 'triangle.obj');
{blocks("obj", "js")[0]}
{blocks("shaders", "js")[0]}
return [film.scene.layers[0].path.length, film.scene.layers[0].path2.length,
        triangleCount, Tessera.layer(filter).shader];
}})();
</script>"""
    (directory / "routes.html").write_text(route_page, "utf-8")
    for browser in browsers:
        subprocess.run(["node", "-", str(directory), browser], input=BROWSER_TEST, text=True,
                       cwd=ROOT, timeout=120, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--blood-only", action="store_true", help="Skip the browser checks")
    parser.add_argument("--browser", choices=("chromium", "firefox", "webkit"), action="append",
                        help="Playwright browser, repeat to select several (default chromium)")
    args = parser.parse_args()
    if not args.blood_only and not (ROOT / "build/tessera.js").is_file():
        parser.error("Build the browser SDK first with python3 tools/build.py")
    # Keep compiler state out of the scratch workspace. Blood rejects stores
    # inside a checkout, including a temporary copy under build/.
    db_parent = Path(os.environ["BLOOD_DB"]).absolute().parent if os.environ.get("BLOOD_DB") else None
    if db_parent:
        db_parent.mkdir(exist_ok=True, parents=True)
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as directory, \
            tempfile.TemporaryDirectory(dir=db_parent) as store:
        root = Path(directory)
        png = run_blood(root, Path(store))
        print("PASS documented Blood programs, fragments, scenes and frames", flush=True)
        if not args.blood_only:
            run_browser(root, png, args.browser or ["chromium"])


if __name__ == "__main__":
    main()
