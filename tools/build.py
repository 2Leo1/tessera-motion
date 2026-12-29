"""Reproducible, offline-at-runtime build. Only stdlib, Blood and Clang required."""
from pathlib import Path
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build'
ENGINE = ROOT / 'engine'
WEB = ROOT / 'studio'
CORE = ['scene', 'motion', 'assets', 'gpu', 'engine', 'drawing']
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
    write(OUT/'tessera.js',bundle())
    print('Built',OUT/'tessera.js')
if __name__ == '__main__':
    main()
