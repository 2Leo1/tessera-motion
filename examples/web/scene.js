// A field of strips and a strand of beads share one animated curve.
function weave(canvas) {
  const curve = {
    layout: 'trefoil', target: 'rose', mix: .12, radius: 465, flatness: .42, depth: .55,
    motion: 'ribbon', turns: 3, rx: 6, ry: -10, amount: .75,
    color: '#67f5d2', end_color: '#fc7045', palette: 'pulse', shift: 1
  };
  return new Tessera.Engine(canvas, {
    name: 'Phase loom', width: 1200, height: 640, duration: 8, projection: 'ortho',
    background: '#0a1119', layers: [
      {...curve, name: 'Shuttle', shape: 'rect', count: 1200, size: 1.65,
        sy: 72, twist: 4, spin: 1, opacity: .63, blend: 'add'},
      {...curve, name: 'Thread', shape: 'disc', count: 180, size: 4,
        pulse: .85, spread: 2, opacity: .8, blend: 'add'}
    ]
  });
}
