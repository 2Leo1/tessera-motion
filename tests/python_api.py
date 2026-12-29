"""Exercise the small Python SDK and compare native frames to the CLI."""

from array import array
import argparse
from concurrent.futures import ThreadPoolExecutor
import copy
import gc
import json
import math
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import weakref

from native import pixels
from sequence_native import clip, doc, scene

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bindings/python"))
from tessera import Film, Scene, Layer, StudioRequired, TesseraError

CLI = ROOT / ("build/tessera.exe" if os.name == "nt" else "build/tessera")


def design(alpha=False):
    view = Scene(128, 72, duration=2, fps=30, name="Вечер ⌘", transparent=alpha)
    view.add("rect", size=120, layout="ring", radius=27, color="#e52744", opacity=.19)
    view.add("disc", size=17, color="#66e5c1").sweep("x", 0, 2, -44, 44).bind("y", "sine", 11)
    dots = view.add("ring", count=9, layout="path", radius=18, size=6)
    dots.point(-1, -1).point(0, 0).point(1, -1).point(0, 1, target=True)
    return view


class PythonAPI(unittest.TestCase):
    def setUp(self):
        cache = tempfile.TemporaryDirectory()
        self.addCleanup(cache.cleanup)
        self.folder = Path(cache.name)

    def cli(self, *args):
        return subprocess.run([CLI, *args], stdout=subprocess.PIPE, timeout=30, check=True).stdout

    def test_documented_examples(self):
        # Exercise the flat layout that ships inside a platform archive.
        from tessera import _library_path
        lib = _library_path()
        target = self.folder / "native"
        target.mkdir()
        shutil.copyfile(lib, target / lib.name)
        for script in ("tessera.py", "tide.py"):
            shutil.copyfile(ROOT / "bindings/python" / script, target / script)
        env = os.environ.copy()
        for key in ("PYTHONPATH", "TESSERA_LIBRARY"):
            env.pop(key, None)
        def examples(lang):
            doc = (ROOT / f"docs/python{lang}.md").read_text(encoding="utf-8")
            return re.findall(r"```python\n(.*?)\n```", doc, re.S)
        snippets = examples("")
        self.assertEqual(len(snippets), 2)
        self.assertEqual(examples("-ru"), snippets)
        for script in ["tide.py", *snippets]:
            cmd = ["tide.py"] if script == "tide.py" else ["-c", script]
            subprocess.run([sys.executable, "-B", *cmd], check=True, env=env, cwd=target, timeout=60)
        self.assertEqual((target / "orbit.rgb").stat().st_size, 96*480*270*3)
        for project, w, h in [("orbit.tessera", 960, 540), ("Tide.tessera", 1440, 810)]:
            still = "still.png" if project == "orbit.tessera" else "Tide.png"
            self.assertEqual(pixels((target / still).read_bytes())[:2], (w, h))
            self.cli("validate", target / project)

    def test_editable(self):
        view = design()
        self.assertIsInstance(view["layers"][1], Layer)
        path = view.save(self.folder / "тестовая сцена.tessera")
        with Film(path, samples=2) as film, Film(path.read_bytes(), samples=2) as second:
            self.assertEqual((film.width, film.height, film.channels, film.mode), (128, 72, 3, "RGB"))
            self.assertEqual(len(film), 60)
            self.assertEqual(film.frame_count(24), 48)
            prior = film.at(.75)
            self.assertEqual(prior, second.frame(18, fps=24))
            self.assertEqual((128, 72, prior), pixels(self.cli("frame", path, "-", "--time", ".75", "--samples", "2")))
            view["layers"].clear()
            self.assertEqual(prior, film.at(.75))
            with view.render() as third:
                self.assertNotEqual(prior, third.at(.75))
            self.assertEqual(film.frame(0), film.frame(0))
            self.assertEqual(prior, film.at(.75))
        self.assertTrue(film.closed)
        film.close()
        with self.assertRaises(ValueError):
            film.at(0)
        with self.assertRaises(ValueError):
            with film:
                pass

    def test_png(self):
        path = self.folder / "частицы.png"
        for alpha in (False, True):
            with design(alpha).render(scale=.5, samples=3) as film:
                self.assertEqual(film.nbytes, 64*36*(3+alpha))
                self.assertEqual(film.mode, "RGBA" if alpha else "RGB")
                expected = film.at(1.22)
                if alpha:
                    self.assertTrue(any(0 < a < 255 for a in expected[3::4]))
                self.assertEqual(film.save(path, seconds=1.22), path)
                self.assertEqual(pixels(path.read_bytes(), film.channels), (64, 36, expected))
                with self.assertRaises(IndexError):
                    film.save(path, seconds=2)
                self.assertEqual(pixels(path.read_bytes(), film.channels), (64, 36, expected))
        self.assertEqual(list(self.folder.iterdir()), [path])

    def test_reuse(self):
        with design(True).render() as film:
            buf = bytearray(film.nbytes + 29)
            buf[film.nbytes:] = b"\xef"*29
            result = film.frame(7, into=buf)
            self.assertIs(result.obj, buf)
            self.assertEqual(result.tobytes(), film.frame(7))
            for i, image in enumerate(film.frames(8, 24, fps=24, into=buf), 8):
                self.assertEqual(image, film.at(i/24))
                self.assertIs(image.obj, buf)
            self.assertEqual(buf[film.nbytes:], b"\xef"*29)
            words = array("I", [0] * (film.nbytes // 4))
            self.assertEqual(film.frame(9, into=words), film.frame(9))
            for bad in (b" " * film.nbytes, memoryview(buf)[::2], bytearray(film.nbytes-1)):
                with self.assertRaises(BufferError):
                    film.at(0, into=bad)

    def test_sequence_and_clocks(self):
        first = design()
        second = scene(128, 72, "#072655", fps=60, duration=3)
        movie = doc(128, 72, 30, {"first": first, "second": second},
                    [clip("first", 12), clip("second", 9),
                     clip("first", 11, reverse=True, in_frame=14)])
        path = self.folder / "cuts.tessera"
        path.write_text(json.dumps(movie), encoding="utf-8")
        with Film(movie) as film:
            self.assertEqual(len(film), 32)
            stream = self.cli("render", path, "-", "--fps", "24")
            self.assertEqual(b"".join(film.frames(fps=24)), stream)
            for i in [31, 2, 20, 12, 0]:
                self.assertEqual(film.frame(i), film.at(i/30))
        for end in (7/25, 29/30, 2.67, .0100001):
            with Scene(20, 18, duration=end).render() as film:
                for rate in (1, 25, 30, 60, 240):
                    n = film.frame_count(rate)
                    self.assertLess((n-1)/rate, end)
                    self.assertGreaterEqual(n/rate, end)
                    film.frame(n-1, fps=rate)
                    with self.assertRaises(IndexError):
                        film.frame(n, fps=rate)

    def test_invalid(self):
        for args in ({"scale": float("nan")}, {"samples": 5}, {"detail": -1},
                     {"detail": 2**32+1}, {"scale": .001}):
            with self.assertRaises(ValueError):
                Film(design(), **args)
        with self.assertRaises(TesseraError):
            Film(b"bad")
        with self.assertRaises(StudioRequired):
            Film({"layers": [{"shape": "shader"}]})
        with design().render() as film:
            for t in (math.inf, math.nan, -.1, 2):
                with self.assertRaises(IndexError):
                    film.at(t)
            for i in (-1, 60, 2**66):
                with self.assertRaises(IndexError):
                    film.frame(i)
            for fps in (0, 241, -1, 2**32+2):
                with self.assertRaises(ValueError):
                    film.frame(0, fps=fps)
            with self.assertRaises(TypeError):
                copy.copy(film)
            with self.assertRaises(TypeError):
                copy.deepcopy(film)

    def test_threads(self):
        with design().render() as film:
            order = [17, 0, 8, 21, 59, 39, 3, 42] * 4
            refs = [film.frame(i) for i in order]
            def sample(i):
                with design().render() as other:
                    return other.frame(i)
            with ThreadPoolExecutor(max_workers=4) as pool:
                self.assertEqual(list(pool.map(film.frame, order)), refs)
                self.assertEqual(list(pool.map(sample, order)), refs)
        unclosed = design().render()
        ref = weakref.ref(unclosed)
        cleanup = unclosed._finalize
        del unclosed
        gc.collect()
        self.assertIsNone(ref())
        self.assertFalse(cleanup.alive)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, default=CLI)
    parser.add_argument("--library", type=Path)
    args = parser.parse_args()
    CLI = args.cli.resolve()
    if args.library:
        os.environ["TESSERA_LIBRARY"] = str(args.library.resolve())
    unittest.main(argv=[sys.argv[0]], verbosity=2)
