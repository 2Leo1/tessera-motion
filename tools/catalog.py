"""Generate the shared Blood ABI and ergonomic scene parameters. No runtime deps."""
from pathlib import Path
import json,sys

root=Path(__file__).resolve().parents[1]
spec=json.loads((root/'catalog.json').read_text())
controls=spec["controls"]
selectors=spec["selectors"]
defaults=spec["defaults"]
tail=spec["tail"]
ids=list(controls)+list(selectors)+tail
assert len(set(ids))==len(ids)
out=['// Generated from catalog.json by tools/catalog.py. Edit that file instead.','namespace tessera', '']
def add(line=''):out.append(line)
def lit(value):
    return json.dumps(value,ensure_ascii=False)
add('/// A layer is one instanced draw with a shared transform, motion and material.')
add('/// Times are seconds. A zero end time follows the project duration.')
add('@derive(std.Json)')
add('pub struct Layer {')
for k,v in defaults.items():
    dtype={'start':'f64','end':'f64','extrusion':'f32','tracking':'f32','leading':'f32','path':'Vec<f32>','path2':'Vec<f32>','warp':'Vec<f32>','trace':'Vec<f32>','profile':'Vec<f32>','contours':'Vec<Vec<f32>>','cels':'Vec<Cel>','keys':'Vec<Key>','bindings':'Vec<Binding>','mods':'Vec<Modifier>','seed':'u32','pin':'u32','contact_pin':'u32'}.get(k,'bool' if isinstance(v,bool) else 'str')
    add(f'    pub {k}: {dtype} = {float(v) if dtype in ("f32","f64") else lit(v)}')
for k,v in controls.items():
    add(f'    pub {k}: f32 = {float(v[0])}')
add('}')
add()
add('pub const WIDTH: u64 = '+str(len(ids)))
add('pub const CHANNELS: u64 = '+str(len(controls)))
for i,k in enumerate(ids):add(f'pub const P_{k.upper()}: u64 = {i}')
add()
# Contiguous arrays on the wire. The step in the catalog is only an editing hint.
add('pub fn initial(l: Layer) -> Vec<f32> {')
add('    let data = Vec.filled<f32>(WIDTH, 0.0)')
for k in controls:
    add(f'    data[P_{k.upper()}] = l.{k}')
for k,v in selectors.items():
    add(f'    data[P_{k.upper()}] = {v}_id(l.{k}).to_f32()')
add('    data[P_SEED] = (l.seed % 16777216).to_f32()')
add('    set_colors(mut data, l.color, l.end_color)')
add("    data[P_TRACK] = if l.track { 1.0 } else { 0.0 }")
add("    data[P_LAB_AUTO] = if l.lab_auto { 1.0 } else { 0.0 }")
add('    data')
add('}')
add()
for kind in ['channels',*dict.fromkeys(selectors.values()),'signals','eases']:
    add(f'pub fn {kind}_id(key: str) -> i32 {{')
    for i,k in enumerate(controls if kind=='channels' else spec[kind]):
        add(f'    if key == "{k}" {{ return {i} }}')
    add('    -1')
    add('}')
    add()
add('pub fn clamp_control(id: u64, x: f32) -> f32 {')
add('    match id {')
for i,(k,(a,low,high,*_)) in enumerate(controls.items()):
    x='x.round()' if k in ['count','skip','echoes','facets'] else 'x'
    add(f'        {i} => {x}.clamp({float(low)}, {float(high)}),')
add('        _ => x,')
add('    }')
add('}')
add('')
add('pub fn validate_options(l: Layer) -> str {')
for k in controls:
    add(f'    if !l.{k}.is_finite() || l.{k} != clamp_control(P_{k.upper()}, l.{k}) {{ return "{k}" }}')
for k,v in selectors.items():add(f'    if {v}_id(l.{k}) < 0 {{ return "{k}" }}')
add('    ""')
add('}')
src='\n'.join(out)+'\n'
file=root/'engine/catalog.blood'
if '--check' in sys.argv:
    if src!=file.read_text():raise SystemExit('Run python3 tools/catalog.py to regenerate engine/catalog.blood.')
else:file.write_text(src)
