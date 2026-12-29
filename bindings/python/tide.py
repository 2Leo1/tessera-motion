"""Make a looping paper seascape. Run python tide.py in a writable folder."""
from math import cos, sin
from random import Random

from tessera import Scene

PAPER, SUN, INK = "#f4e3bf", "#e84124", "#10293b"


def tide():
    rng = Random(23)
    page = Scene(1440, 810, name="A change of tide", duration=8, projection="ortho",
                 background=PAPER, grain=.19, vignette=.08)

    def cut(name, paint, size, x, y, **settings):
        return page.add("disc", name=name, color=paint, palette="solid",
                        size=size, x=x, y=y, **settings)

    cut("Disc", SUN, 428, 141, -76).sweep("y", 0, 8, -76, -115)
    for i in range(13):
        length = rng.randrange(130, 420)
        x = rng.choice((-390, 288)) + rng.randrange(-160, 160)
        y = rng.randrange(-315, 0)
        cloud = cut("Wisp", PAPER, length, x, y, sy=rng.uniform(.012, .046),
                    opacity=.8, folder="Wind")
        cloud.sweep("x", 0, 8, x, x+rng.randrange(-260, 140))

    # Each bird has two unique ink drawings. A single oscillator makes it flap.
    def wings(tip):
        points = [-1, tip, .05, -.66, tip*.84-.11, .45, -.46, tip*.57-.17, .7,
                  -.29, tip*.33-.12, .91, 0, .1, 1, .2, tip*.29-.12, .87,
                  .44, tip*.49-.19, .62, .68, tip*.6-.13, .32, 1, tip*.84, .04]
        return {"strokes": [points]}

    for i in range(11):
        x, y, size = rng.randrange(-572, 163), rng.randrange(-260, -56), rng.randrange(24, 76)
        bird = page.add("sketch", name=f"Tern {i+1}", folder="Flock", size=size, y=y,
                        nib=.134, pointed=.87, color=INK, rz=rng.randrange(-17, 16),
                        cels=[wings(-.59), wings(.4)], pose=1.5)
        bird.sweep("x", 0, 8, x, x+size*3.5)
        bird.bind("pose", "sine", .5, rate=i%5+5, phase=i*.34)
        bird.bind("y", "sine", 36, rate=1+i%2, phase=i*.41)

    # Animate two coastlines by mixing between paths with matching vertices.
    # The hull rides one particular sample, following both waves and drift.
    for band, color in enumerate(("#a94532", "#285365", "#203f52", "#103049", INK)):
        direction = 1 if band%2 else -1
        for line in range(10):
            base = 41 + 90*band + line*8.6
            wave = page.add("disc", id=f"row{band}-{line}", name=f"{band+1} · {line+1}",
                            folder="Currents", size=1, layout="path", target="path",
                            links="chain", stroke=2 + .54*line, palette="solid", color=color,
                            radius=920, count=161)
            for i in range(161):
                x = (i-80)*11.5
                for target in [False, True]:
                    u = x*.007 + band*2.7 + line*.065 + (1.45 if target else 0)
                    y = base + (30+4*band)*sin(u) + 13*cos(3*u+band)
                    wave.point(round(x/920, 5), round(y/920, 5), target=target)
            wave.sweep("mix", 0, 8, 0, 1).sweep("x", 0, 8, -87*direction, 87*direction)
        if band == 1:
            for name, paint, outline in [
                    ("Hull", INK, [(-94, -13), (92, -15), (59, 9), (-62, 9)]),
                    ("Mast", INK, [(-.5, -168), (1, -168), (2, -11), (-.5, -11)]),
                    ("Pennant", INK, [(-4, -168), (-24, -163), (-4, -160)]),
                    ("Spinnaker", SUN, [(-2, -162), (-75, -24), (-2, -25)]),
                    ("Jib", INK, [(5, -135), (6, -26), (60, -26)])]:
                contour = [v for x, y in outline for v in (x/180, y/180, 0)]
                part = page.add("solid", name=name, folder="Sail", parent="row1-0", pin=58,
                                size=360, color=paint, extrusion=.01, contours=[contour])
                part.sweep("roll", 0, 8, -7, 4)
    return page


if __name__ == "__main__":
    scene = tide()
    with scene.render(samples=2) as film:
        film.save("Tide.png", seconds=1)
    scene.save("Tide.tessera")
    print("Open Tide.tessera in Studio to edit the waves, sail and birds.")
