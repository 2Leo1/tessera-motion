"""Reproducible, offline-at-runtime build. Only stdlib, Blood and Clang required."""
from pathlib import Path
import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import sys

from showcase import assemble

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build'
ENGINE = ROOT / 'engine'
WEB = ROOT / 'studio'
CORE = ['scene', 'collections', 'budget', 'motion', 'obj', 'assets', 'gpu', 'engine', 'drawing', 'trace', 'svg', 'profile', 'sketch', 'type', 'typography', 'sequence', 'cuts', 'movie']
def run(cmd, cwd=ENGINE, **kwargs):
    print('+', ' '.join(map(str,cmd)),flush=True)
    subprocess.run(cmd,cwd=cwd,check=True,**kwargs)

def build_wasm():
    env = os.environ.copy()
    cc = env.get('BLOOD_WASM_CC')
    if not cc:
        for folder in ['/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin']:
            if Path(folder,'clang').exists():
                cc = str(Path(folder,'clang'))
                break
    if cc:
        env['BLOOD_CC'] = cc
        env['PATH'] = str(Path(cc).parent) + os.pathsep + env['PATH']
    run(['blood','build','tessera','--target','wasm32-unknown','--emit','cdylib',
         '--opt','s','-o',str(OUT/'engine.wasm')],env=env)

def json_string(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')

def read(path):
    return path.read_text(encoding='utf-8')

def write(path,text):
    with open(path,'w',encoding='utf-8',newline='\n') as f:
        f.write(text)

def bundle(modules=CORE):
    data = {
        'catalog': json.loads(read(ROOT/'catalog.json')),
        'glsl': {f.name:read(f) for f in sorted((ROOT/'shaders').glob('*')) if f.is_file() and not f.name.startswith('.')},
        'binary':base64.b64encode((OUT/'engine.wasm').read_bytes()).decode('ascii'),
    }
    source = ['globalThis.Tessera = ' + json_string(data) + ';\n']
    for name in modules:
        source.append(read(WEB/(name+'.js')))
    return '\n'.join(source)

def posters(files):
    folder = WEB/'posters'
    manifest = folder/'sources.json'
    if not manifest.is_file():
        return {}
    known = json.loads(read(manifest))
    def shot(name, path):
        data = folder/(name+'.webp')
        if not data.is_file() or known.get(name) != hashlib.sha256(read(path).encode()).hexdigest():
            return ''
        return 'data:image/webp;base64,'+base64.b64encode(data.read_bytes()).decode('ascii')
    sims = json.loads(read(ROOT/'catalog.json'))['simulations'][1:]
    return {'example':[shot(f.stem,f) for f in files], 'lab':[shot('lab-'+s,WEB/'lab.js') for s in sims]}


def studio():
    runtime = bundle()
    write(OUT/'tessera.js',runtime)
    example_files = sorted((ROOT/'examples').glob('*.tessera'))
    library = [json.loads(read(f)) for f in example_files]
    ui = ['icons','labels','editor','panel','modifiers','timeline','organize','brush','handles','stage','record','performance','dialogs','media','sculpt','vectors','loft','inkpad','publish','gallery','ideas','lab','mattes','contact','pins','montage','splice','strip','find','boot']
    # A modal is mounted alongside the permanent editor. The first matching
    # ID wins in getElementById, even when the matching panel is hidden.
    ids = re.compile(r'(?<![\w:-])id="([\w-]+)"')
    page_ids = ids.findall(read(WEB/'index.html'))
    if len(set(page_ids)) != len(page_ids):
        raise ValueError('Duplicate ID in the editor shell')
    for module in ui:
        shared = sorted(set(ids.findall(read(WEB/(module+'.js')))).intersection(page_ids))
        if shared:
            raise ValueError(f'{module}.js shadows editor IDs {shared}')
    editor = ['(function (T) {', "'use strict';", 'const LIBRARY = '+json_string(library)+';',
              'const POSTERS = '+json_string(posters(example_files))+';',
              'const SHOWCASE = '+json_string(assemble(library, compact=True))+';']
    editor.extend(read(WEB/(module+'.js')) for module in ui)
    editor.append('})(globalThis.Tessera);')
    blocks = [('runtime',runtime), ('io',read(WEB/'exports.js')+'\n'+read(WEB/'sound.js')),
              ('editor','\n'.join(editor))]
    scripts = []
    for name,src in blocks:
        if '</script' in src.lower():
            raise ValueError(f'Raw script terminator in {name}')
        scripts.append(f'<script id="{name}">\n{src}\n</script>')
    css = '\n'.join(read(WEB/name) for name in ['interface.css','timeview.css','montage.css','pins.css','organize.css','brush.css','loft.css','inkpad.css'] if (WEB/name).exists())
    html = read(WEB/'index.html').replace('<!-- tessera-css -->','<style>\n'+css+'\n</style>')
    html = html.replace('<!-- tessera-scripts -->','\n'.join(scripts))
    write(OUT/'Tessera.html',html)
    print('Built',OUT/'Tessera.html',len(html.encode('utf-8')),'bytes')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--skip-wasm',action='store_true',help='Use an existing build/engine.wasm')
    parser.add_argument('--native',action='store_true',help='Build the native renderer as well')
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True)
    run([sys.executable,str(ROOT/'tools/catalog.py'),'--check'],cwd=ROOT)
    if args.native:
        cli = OUT/('tessera.exe' if os.name=='nt' else 'tessera')
        run(['blood','build','tessera.main','-o',str(cli)])
    if not args.skip_wasm:
        build_wasm()
    studio()
if __name__ == '__main__':
    main()
