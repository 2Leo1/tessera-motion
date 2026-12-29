"""Rebuild the editable demo from the very scenes that ship with Studio."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / 'examples'
FILM = EXAMPLES / 'film'
PATH = FILM / 'signal-garden.tessera'

# Local input frames, edit length, rational speed, incoming overlap and effect.
# The opening observatory and closing horizon are the same source. A few
# straight cuts let a wave, a word and a wheel carry across the edit.
CUTS = [
    (9,   36, 215, 5, 4,  0, 'dissolve'),
    (5,   25, 104, 3, 2, 20, 'prism'),
    (8,   79, 125, 3, 2,  0, 'dissolve'),
    (4,   65, 110, 2, 1, 21, 'lattice'),
    (3,   76, 136, 2, 1, 18, 'dissolve'),
    (17,   4, 264, 4, 3, 24, 'iris'),
    (12,   0, 266, 7, 4, 31, 'curtain'),
    (13,   0, 263, 3, 2, 31, 'iris'),
    (1,   48, 147, 2, 1, 24, 'dissolve'),
    (10,   6, 164, 3, 2,  0, 'dissolve'),
    (2,   16, 125, 2, 1, 28, 'iris'),
    (16,   0, 318, 3, 2, 18, 'dissolve'),
    (6,   38,  96, 2, 1,  0, 'dissolve'),
    (15,  18, 256, 3, 2, 16, 'curtain'),
    (7,   60, 162, 2, 1, 22, 'lattice'),
    (14,  22, 234, 3, 2, 18, 'curtain'),
    (11,  51, 298, 4, 3, 24, 'push'),
    (9,  304, 126, 5, 4, 28, 'dissolve'),
    (0,    0, 240, 1, 1, 26, 'iris'),
]
GESTURE = [
    0, 0, 0, 0, .66, -.36, .12, 0, 1.09, -.12, -.46, 1,
    1.32, .20, -.54, 0, 1.78, .68, -.42, 0, 2.15, .81, -.12, 1,
    2.42, .87, .21, 0, 3.21, .29, .51, 0, 3.53, -.27, .35, 1,
    3.69, -.49, .19, 0, 4.12, -.82, -.22, 1, 4.92, -.48, -.48, 0,
    5.2, -.24, -.35, 0, 5.75, .52, .07, 0, 6.32, .68, -.13, 1,
    6.55, .42, -.28, 0, 7.24, .12, -.11, 0, 8, 0, 0, 0,
]


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def assemble(library, compact=False):
    selected = {row[0] for row in CUTS}
    scenes = {i + 1: raw for i, raw in enumerate(library) if i + 1 in selected}
    scenes[0] = read(FILM / 'end-slate.tessera')
    if selected != set(scenes):
        raise ValueError('Gallery is missing an edited source')
    tracks = {9: GESTURE, 12: read(FILM / 'jelly-gesture.json')}
    sources = []
    for i, p in scenes.items():
        doc = {'id': f'scene-{i}'}
        if compact and i:
            doc['library'] = i - 1
            if i in tracks:
                doc['performance'] = tracks[i]
        else:
            doc['project'] = dict(p, performance=tracks[i]) if i in tracks else p
        sources.append(doc)
    clips = []
    for index, (scene, offset, frames, num, den, overlap, effect) in enumerate(CUTS):
        row = dict(id=f'cut-{index+1}', source=f'scene-{scene}', in_frame=offset, frames=frames)
        if num != den:
            row.update(num=num, den=den)
        if overlap:
            row.update(overlap=overlap, transition=effect)
        clips.append(row)
    return dict(version=2, kind='sequence', name='Signal garden', width=1920, height=1080,
                fps=60, sources=sources, clips=clips)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    library = [read(f) for f in sorted(EXAMPLES.glob('[0-9][0-9]-*.tessera'))]
    film = assemble(library)
    data = json.dumps(film, ensure_ascii=False, separators=(',', ':')) + '\n'
    if args.check:
        if PATH.read_text(encoding='utf-8') != data:
            raise SystemExit('Rebuild with python3 tools/showcase.py')
    else:
        PATH.write_bytes(data.encode('utf-8'))
    frames = sum(c['frames'] - c.get('overlap', 0) for c in film['clips'])
    print(f'{len(film["sources"])} scenes, {len(CUTS)} clips, {frames} frames ({frames/60:.2f} s)')


if __name__ == '__main__':
    main()
