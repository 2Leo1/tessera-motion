"""Exercise release packaging offline. Optionally pass a downloaded CI run directory."""

import argparse
import base64
import gzip
import hashlib
import io
import json
import os
import plistlib
import stat
from pathlib import Path
import struct
import sys
import tarfile
import tempfile
import unittest
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import package_release as release

COMMIT = "e8" * 20


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data, bytes) else data.encode())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def packed(data):
    return {"size": len(data), "packed": base64.b64encode(zlib.compress(data)).decode()}


def packed_scene(scene):
    raw = json.dumps(scene, ensure_ascii=False, separators=(",", ":")).encode()
    return dict(packed(raw), name=scene["name"], layerCount=len(scene["layers"]))


def write_studio(root):
    for name in release.NATIVE_KIT:
        put(root / name, "In-process API example")
    scenes = []
    for n in range(1, 10):
        scene = {"version": 1, "name": f"Scene {n}", "layers": [{"shape": "disc"}]}
        if n == 9:
            scene["layers"][0]["name"] = "Ночная звезда"
        name = release.DEMO if n == 2 else f"examples/{n:02}-scene.tessera"
        put(root / name, json.dumps(scene))
        scenes.append(scene)
    mesh = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"
    put(root / "examples/obj/iris.obj", mesh)
    put(root / "examples/obj/Iris.tessera", json.dumps({"assets": [{"kind": "obj", "data": mesh}]}))
    put(root / "examples/svg/flight.svg", "<svg/>")
    put(root / "examples/ink/Night-watch.tessera", '{"layers":[{"shape":"sketch"}]}')
    put(root / "catalog.json", "{}")
    put(root / "shaders/body.frag", "void main(){}")
    runtime = {"catalog": {}, "glsl": {"body.frag": "void main(){}"},
               "binary": packed(release.WASM), "decoder": base64.b64encode(release.WASM + b"tm_library").decode()}
    rows = [*scenes[:-1], packed_scene(scenes[-1])]
    film = dict(version=2, kind="sequence", sources=[dict(id="shot", library=0)])
    put(root / release.SHOWCASE, json.dumps(dict(film, sources=[dict(id="shot", project=scenes[0])])))
    put(root / "portable/Tessera.html",
        f'<script id="runtime">globalThis.Tessera = {json.dumps(runtime)};</script>'
        '<script id="io"></script>'
        f'<script id="editor">const LIBRARY = {json.dumps(rows)};const SHOWCASE = {json.dumps(film)};</script>')
    put(root / "docs/studio.md", "Open [Studio](../portable/Tessera.html) or read [the guide](studio-ru.md)")
    put(root / "docs/studio-ru.md", "Начни здесь")
    put(root / "docs/shaders.md", "Choose a shader\n\n## From code\nnever include")
    put(root / "docs/obj.md", "Open a model\n\n## SDK\nnever include")
    put(root / "docs/finish.md", "Use the [native CLI](platforms.md)\n\n## Blood API\nnever include")
    for name in ("examples/.DS_Store", "examples/private.tessera", "docs/blood.md", "engine/local.blood"):
        put(root / name, "never include")


def fake_executable(host):
    data = bytearray(80)
    if host.startswith("linux"):
        data[:6] = b"\x7fELF\x02\x01"
        struct.pack_into("<H", data, 18, 62 if host.endswith("x86_64") else 183)
    elif host == "macos-arm64":
        data[:8] = b"\xcf\xfa\xed\xfe\x0c\0\0\x01"
    else:
        data[:2] = b"MZ"
        struct.pack_into("<I", data, 60, 64)
        data[64:70] = b"PE\0\0\x64\x86"
    return bytes(data) + b"Draw Tessera animations on the CPU\0tessera frame\0" + release.VERSION.encode() + b"\0"


def write_ci(directory, host, *, binary=None, mode=0o755, extra=None):
    """Build small independent transport fixtures. No downloaded CLI is ever executed."""
    folder = directory / f"tessera-{host}"
    exe = "tessera.exe" if host == "windows-x86_64" else "tessera"
    files = {exe: binary or fake_executable(host), "orbit.tessera": b"{}", "preview.png": b"placeholder"}
    lib = release.libraries(host)[0]
    files[lib] = fake_executable(host) + b"tessera_open\0tessera_render_frame\0tessera_abi_version\0tessera_close\0"
    if exe == "tessera.exe":
        files["tessera.lib"] = b"!<arch>\ntessera_open"
    if host == "linux-x86_64":
        files["engine.wasm"] = release.WASM
    if exe == "tessera":
        payload = io.BytesIO()
        with tarfile.open(fileobj=payload, mode="w") as archive:
            for name, data in files.items():
                member = tarfile.TarInfo(name)
                member.mode = mode if name == exe else 0o644
                member.size = len(data)
                archive.addfile(member, io.BytesIO(data))
            if extra:
                archive.addfile(tarfile.TarInfo(extra))
        files[f"tessera-{host}.tar.gz"] = gzip.compress(payload.getvalue())
    for name, data in files.items():
        put(folder / name, data)
    manifest = {"host": host, "version": release.VERSION, "commit": COMMIT, "blood": "blood fixture",
                "cpu": "apple-m1" if host == "macos-arm64" else "generic",
                "sha256": {name: digest(data) for name, data in files.items()}}
    put(folder / "manifest.json", json.dumps(manifest))
    put(folder / "desktop.png", "never include")


def write_windows(source, directory, commit):
    shell = release.shell
    studio = source / "portable/Tessera.html"
    for host, names in shell.WINDOW_FILES.items():
        folder = directory / ("studio-" + host)
        exe = fake_executable(host)
        if host == shell.MAC:
            app = {name: b"app resource" for name in shell.MAC_FILES}
            app[shell.BINARY] = exe
            app[shell.APP + "Info.plist"] = plistlib.dumps({
                "CFBundleExecutable": "Tessera", "CFBundleIdentifier": "studio.tessera.motion",
            })
            tag = b'<meta http-equiv="Content-Security-Policy" content="default-src none">'
            app[shell.APP + "Resources/Tessera.html"] = tag + studio.read_bytes()
            folder.mkdir(parents=True)
            with zipfile.ZipFile(folder / names[0], "w") as archive:
                for name, data in app.items():
                    entry = zipfile.ZipInfo(name)
                    entry.external_attr = (stat.S_IFREG | 0o644) << 16
                    archive.writestr(entry, data)
            platform = "macos"
        elif host == shell.WINDOWS:
            put(folder / names[0], exe)
            put(folder / names[1], "WebView2 Notices")
            platform = "windows"
        else:
            put(folder / names[0], exe + digest(studio.read_bytes()).encode())
            put(source / "desktop/assets/Tessera.png", "icon")
            put(folder / names[1], "icon")
            platform = "linux"
        put(source / "desktop" / platform / "README.md", "Launch Studio")
        put(folder / "window.json", json.dumps(shell.manifest(host, commit, folder, studio)))


def inspect(test, destination, source, artifacts, commit):
    report = json.loads((destination / "release.json").read_bytes())
    test.assertEqual(report["commit"], commit)
    test.assertEqual(len(report["archives"]), 5)
    test.assertEqual({a["target"] for a in report["archives"]}, {"Portable", *release.HOSTS})
    checksums = {}
    for line in (destination / "SHA256SUMS.txt").read_text().splitlines():
        checksum, name = line.split("  ")
        test.assertEqual(checksum, digest((destination / name).read_bytes()))
        checksums[name] = checksum
    test.assertEqual(set(checksums), {"release.json", *(a["filename"] for a in report["archives"])})
    for package in report["archives"]:
        target = package["target"]
        path = destination / package["filename"]
        test.assertEqual(package["sha256"], checksums[path.name])
        test.assertEqual(package["bytes"], path.stat().st_size)
        if target in {"Portable", "windows-x86_64"}:
            with zipfile.ZipFile(path) as archive:
                files = {i.filename: archive.read(i) for i in archive.infolist()}
                test.assertTrue(all(i.external_attr >> 16 == 0o100644 for i in archive.infolist()))
        else:
            with tarfile.open(path, "r:gz") as archive:
                files = {}
                for item in archive:
                    test.assertTrue(item.isfile())
                    runnable = {"Tessera/tessera", "Tessera/tessera-studio",
                                "Tessera/Tessera Studio.app/Contents/MacOS/Tessera"}
                    test.assertEqual(item.mode, 0o755 if item.name in runnable else 0o644)
                    test.assertEqual((item.uid, item.gid, item.mtime), (0, 0, 0))
                    with archive.extractfile(item) as src:
                        files[item.name] = src.read()
        test.assertEqual(list(files)[:2], ["Tessera/START-HERE.txt", "Tessera/Tessera.html"])
        test.assertEqual(files["Tessera/Tessera.html"], (source / "portable/Tessera.html").read_bytes())
        test.assertEqual(list(files), [f["path"] for f in package["files"]])
        test.assertGreaterEqual(sum(name.endswith(".tessera") for name in files), 9)
        for f in package["files"]:
            name = f["path"]
            data = files[name]
            test.assertTrue(name.isascii() and name.startswith("Tessera/") and ".." not in name)
            test.assertEqual(f["bytes"], len(data))
            test.assertEqual(f["sha256"], digest(data))
            test.assertNotIn(b"never include", data)
        for asset in ["examples/ink/Night-watch.tessera", "examples/svg/flight.svg", "examples/obj/Iris.tessera", "examples/obj/iris.obj"]:
            test.assertEqual(files["Tessera/" + asset], (source / asset).read_bytes())
        intro = files["Tessera/START-HERE.txt"].decode("utf-8-sig")
        test.assertIn("double-click Tessera.html", intro)
        test.assertIn("Идеи движения", intro)
        executables = {"Tessera/tessera", "Tessera/tessera.exe"} & files.keys()
        if target == "Portable":
            test.assertFalse(executables)
            test.assertFalse(any(name.startswith("Tessera/native/") for name in files))
        else:
            for name in release.libraries(target):
                test.assertEqual(files["Tessera/native/" + name],
                                 (artifacts / f"tessera-{target}" / name).read_bytes())
            for name in release.NATIVE_KIT:
                test.assertEqual(files["Tessera/native/" + Path(name).name], (source / name).read_bytes())
            exe = "tessera.exe" if target == "windows-x86_64" else "tessera"
            test.assertEqual(executables, {"Tessera/" + exe})
            test.assertEqual(files["Tessera/" + exe], (artifacts / f"tessera-{target}" / exe).read_bytes())
            test.assertIn(f"{exe} frame {release.DEMO}", intro)
    return checksums


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        base = Path(temporary.name) / "локальная сборка (тест)"
        self.source = base / "source"
        self.artifacts = base / "ci"
        self.output = base / "output"
        write_studio(self.source)
        for host in release.HOSTS:
            write_ci(self.artifacts, host)

    def build(self, output=None):
        return release.package(self.artifacts, COMMIT, release.VERSION, output or self.output, self.source)

    def test_desktop(self):
        windows = self.artifacts.parent / "windows"
        write_windows(self.source, windows, COMMIT)
        report = release.package(self.artifacts, COMMIT, release.VERSION, self.output, self.source, windows)
        inspect(self, self.output, self.source, self.artifacts, COMMIT)
        for package in report["archives"]:
            target = package["target"]
            names = {item["path"] for item in package["files"]}
            self.assertEqual("Tessera/docs/desktop.md" in names, target != "Portable")
            if target == "Portable":
                continue
            components = release.shell.WINDOW_FILES[target]
            if target == release.shell.MAC:
                components = release.shell.MAC_FILES
            self.assertTrue(all("Tessera/" + name in names for name in components))

    def test_mixed_desktop(self):
        windows = self.artifacts.parent / "windows"
        write_windows(self.source, windows, COMMIT)
        host = "linux-x86_64"
        page = (self.source / "portable/Tessera.html").read_bytes()
        for commit, studio in [(COMMIT, page + b" "), ("a" * 40, page)]:
            with self.assertRaisesRegex(ValueError, "Wrong desktop"):
                release.window_files(self.source, windows, host, commit, studio)
        put(windows / ("studio-" + host) / "tessera-studio", "damaged")
        with self.assertRaisesRegex(ValueError, "Window checksum"):
            release.window_files(self.source, windows, host, COMMIT, page)
        app = windows / "studio-macos-arm64/Tessera-macOS.zip"
        with self.assertRaisesRegex(ValueError, "different Studio"):
            release.apple_app(app.read_bytes(), page + b" ")
        with zipfile.ZipFile(app, "a") as archive:
            archive.writestr("../foreign", "bad")
        with self.assertRaisesRegex(ValueError, "Unexpected app content"):
            release.apple_app(app.read_bytes(), page)

    def test_roundtrip(self):
        self.output.mkdir()
        report = self.build()
        first = inspect(self, self.output, self.source, self.artifacts, COMMIT)
        for archive in report["archives"]:
            paths = [f["path"] for f in archive["files"]]
            self.assertIn("Tessera/examples/09-scene.tessera", paths)
            for doc in ["studio", "studio-ru", "shaders", "obj", "finish"]:
                self.assertIn(f"Tessera/docs/{doc}.md", paths)
        with zipfile.ZipFile(next(self.output.glob("*Portable.zip"))) as archive:
            self.assertEqual(archive.read("Tessera/docs/finish.md"), b"Use the native CLI\n")
            self.assertIn(b"[Studio](../Tessera.html)", archive.read("Tessera/docs/studio.md"))
            self.assertIn(b"[the guide](studio-ru.md)", archive.read("Tessera/docs/studio.md"))
        for path in self.source.rglob("*"):
            if path.is_file():
                os.utime(path, (1234567890, 1234567890))
        second = self.output.with_name("another")
        self.build(second)
        self.assertEqual(inspect(self, second, self.source, self.artifacts, COMMIT), first)
        self.assertEqual(self.build(), report)
        receipt = self.output / "release.json"
        put(receipt, "preserve this")
        with self.assertRaises(ValueError):
            self.build()
        self.assertEqual(receipt.read_bytes(), b"preserve this")

    def test_wrong_commit_version_or_hash(self):
        for commit, version in (("4" * 40, release.VERSION), (COMMIT, "999.0.0"), ("short", "0.1.0"),
                                (COMMIT, "../../escape")):
            with self.assertRaises(ValueError):
                release.package(self.artifacts, commit, version, self.output, self.source)
        put(self.artifacts / "tessera-linux-arm64/tessera", b"changed")
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.build()
        self.assertFalse(self.output.exists())

    def test_artifacts_from_different_runs_or_with_unexpected_files(self):
        manifest = self.artifacts / "tessera-windows-x86_64/manifest.json"
        initial = json.loads(manifest.read_bytes())
        for change in ({"commit": "9" * 40}, {"host": "linux-x86_64"}, {"cpu": "something-else"},
                       {"sha256": {**initial["sha256"], "../other-project": ""}}):
            put(manifest, json.dumps({**initial, **change}))
            with self.subTest(field=list(change)), self.assertRaises(ValueError):
                self.build()
        self.assertFalse(self.output.exists())

    def test_mislabeled_build_and_unsafe_transport(self):
        host = "linux-arm64"
        for options in ({"mode": 0o644}, {"mode": 0o4755}, {"extra": "../out"}, {"extra": "/out"},
                        {"binary": fake_executable("linux-x86_64")}, {"binary": fake_executable(host)[:80]}):
            write_ci(self.artifacts, host, **options)
            with self.subTest(options=list(options)), self.assertRaises(ValueError):
                self.build()
        self.assertFalse(self.output.exists())

    def test_stale_studio_or_sensitive_material(self):
        page = self.source / "portable/Tessera.html"
        original = page.read_bytes()
        for data in (original + b"/Users/example/private",
                     original + b'<script src="https://invalid.test/script"></script>',
                     original.replace(b"Scene 9", b"stale"),
                     original.replace(b'"library": 0', b'"library": 2'),
                     original.replace(b"void main()", b"changed")):
            put(page, data)
            with self.assertRaises(ValueError):
                self.build()
        put(page, original)
        for leak in ("C:\\Users\\someone", "person@example.org", "ghp_" + "x" * 20):
            put(self.source / "docs/studio.md", leak)
            with self.assertRaises(ValueError):
                self.build()
        self.assertFalse(self.output.exists())

    def test_packed_gallery_tamper(self):
        page = self.source / "portable/Tessera.html"
        original = page.read_text("utf-8")
        rows = json.JSONDecoder().raw_decode(original.split("const LIBRARY = ")[1])[0]
        last = rows[-1]
        data = base64.b64decode(last["packed"])
        altered = packed(zlib.decompress(data).replace(b"disc", b"ring"))
        variants = [rows + [last], rows[:-1], rows[::-1], [packed_scene(rows[0]), *rows[1:]]]
        for field in ({"layerCount": True}, {"layerCount": 2}, {"size": last["size"] + 1},
                      {"extra": "scene"}, {"packed": "!?"}, altered):
            variants.append([*rows[:-1], dict(last, **field)])
        for body in (data[:-1], data + b"x", data + data, zlib.compress(b"x" * 100000)):
            variants.append([*rows[:-1], dict(last, packed=base64.b64encode(body).decode())])
        for i, bad in enumerate(variants):
            put(page, original.replace(json.dumps(rows), json.dumps(bad)))
            with self.subTest(case=i), self.assertRaises(ValueError):
                release.common_files(self.source)

    def test_packed_runtime(self):
        page = self.source / "portable/Tessera.html"
        original = page.read_text("utf-8")
        runtime = json.JSONDecoder().raw_decode(original.split("globalThis.Tessera = ")[1])[0]
        for field in ({"decoder": None}, {"decoder": base64.b64encode(release.WASM).decode()},
                      {"binary": packed(b"wrong")}, {"binary": packed(release.WASM + b"/Users/example/private")},
                      {"binary": dict(runtime["binary"], size=2**31)}):
            put(page, original.replace(json.dumps(runtime), json.dumps(dict(runtime, **field))))
            with self.subTest(field=field), self.assertRaises(ValueError):
                release.common_files(self.source)

    def test_path_validation(self):
        for path in ["/tmp/a", "../a", "C:/a", "a\\b", "a//b", "a/.", "a/x.", "a/NUL.zip", "cat\0", "кириллица"]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                release.safe_name(path)

    def test_symlink(self):
        guide = self.source / "docs/studio.md"
        guide.unlink()
        try:
            guide.symlink_to("studio-ru.md")
        except OSError as exc:
            self.skipTest(f"Symlinks unavailable ({exc})")
        with self.assertRaisesRegex(ValueError, "Linked input"):
            self.build()
        self.assertFalse(self.output.exists())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path)
    parser.add_argument("--commit", help="expected full commit ID for the optional integration run")
    parser.add_argument("--desktop", type=Path, help="directory with the matching desktop artifacts")
    args = parser.parse_args()
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ReleaseTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
    if args.directory:
        manifest = args.directory / "tessera-macos-arm64/manifest.json"
        commit = args.commit or json.loads(manifest.read_bytes())["commit"]
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            checksums = []
            for name in ("first", "second"):
                release.package(args.directory, commit, release.VERSION, folder / name, desktop=args.desktop)
                checksums.append(inspect(unittest.TestCase(), folder / name, ROOT, args.directory, commit))
            if checksums[0] != checksums[1]:
                raise AssertionError("Rebuilt packages differ")
        print(f"PASS five reproducible packages, CLI commit {commit}")


if __name__ == "__main__":
    main()
