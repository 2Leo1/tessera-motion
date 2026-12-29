"""Build a small Swift/AppKit host around the local offline editor."""
from __future__ import annotations

import argparse
from pathlib import Path
import os
import plistlib
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
APP = "Tessera Studio"
IDENTIFIER = "studio.tessera.motion"
VERSION = "0.1.0"
POLICY = ("default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; "
          "img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; "
          "font-src data:; worker-src blob:; connect-src 'none'; object-src 'none'; "
          "form-action 'none'; base-uri 'none'")


def metadata():
    return {
        "CFBundleExecutable": "Tessera", "CFBundleName": APP, "CFBundleDisplayName": APP,
        "CFBundleVersion": "1", "CFBundleShortVersionString": VERSION, "CFBundleIconFile": "Tessera",
        "CFBundleIdentifier": IDENTIFIER, "CFBundlePackageType": "APPL",
        "CFBundleDevelopmentRegion": "en", "CFBundleLocalizations": ["en", "ru"],
        "LSMinimumSystemVersion": "15.0", "NSHighResolutionCapable": True,
        "NSPrincipalClass": "NSApplication",
        "NSHumanReadableCopyright": "Tessera Motion",
        "UTExportedTypeDeclarations": [{
            "UTTypeIdentifier": IDENTIFIER + ".scene", "UTTypeConformsTo": ["public.json"],
            "UTTypeDescription": "Tessera project",
            "UTTypeTagSpecification": {"public.filename-extension": ["tessera"]}
        }],
        "CFBundleDocumentTypes": [{
            "CFBundleTypeName": "Tessera project", "CFBundleTypeRole": "Editor",
            "LSItemContentTypes": [IDENTIFIER + ".scene"], "LSHandlerRank": "Owner"
        }],
        "LSApplicationCategoryType": "public.app-category.graphics-design"
    }


def run(*cmd, **kw):
    print("+", *cmd, flush=True)
    subprocess.run(cmd, check=True, **kw)


def build(studio, output, test):
    raw = studio.read_text(encoding="utf-8")
    if raw.count("<head>") < 1 or '<script id="runtime">' not in raw or "downloaded," not in raw:
        raise ValueError(f"{studio} is missing the desktop interface. Rebuild Studio.")
    meta = '<meta http-equiv="Content-Security-Policy" content="' + POLICY + '">'
    raw = raw.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">' + meta, 1)
    if meta not in raw:
        raise ValueError("Missing HTML header")
    output.mkdir(exist_ok=True, parents=True)
    dest = output / (APP + ".app")
    if dest.is_symlink() or (dest.exists() and not (dest / "Contents/Info.plist").is_file()):
        raise ValueError(f"Unexpected output path {dest}")
    if dest.exists() and plistlib.loads((dest / "Contents/Info.plist").read_bytes()).get("CFBundleIdentifier") != IDENTIFIER:
        raise ValueError(f"Refusing to overwrite an unrelated app in {dest}")
    with tempfile.TemporaryDirectory(dir=output) as temp:
        work = Path(temp)
        app = work / dest.name
        base = app / "Contents"
        resources = base / "Resources"
        binary = base / "MacOS/Tessera"
        resources.mkdir(parents=True)
        binary.parent.mkdir()
        (base / "Info.plist").write_bytes(plistlib.dumps(metadata()))
        (resources / "Tessera.html").write_bytes(raw.encode())
        shutil.copyfile(HERE.parent / "assets/Tessera.icns", resources / "Tessera.icns")
        run("xcrun", "swiftc", "-swift-version", "5", "-Osize", "-whole-module-optimization",
            "-target", "arm64-apple-macos15.0", "-module-cache-path", output / "swiftcache",
            "-Xfrontend", "-file-prefix-map", "-Xfrontend", f"{HERE}=Sources",
            *sorted(HERE.glob("*.swift")), "-o", binary)
        run("xcrun", "strip", "-S", "-x", binary)
        run("codesign", "--force", "--sign", "-", "--timestamp=none", app)
        run("codesign", "--verify", "--strict", app)
        if test:
            sandbox = work / "test"
            sandbox.mkdir()
            env = dict(os.environ, HOME=str(sandbox), CFFIXED_USER_HOME=str(sandbox), TMPDIR=str(sandbox))
            run(binary, "--self-test", env=env, timeout=100)
        if dest.exists():
            dest.rename(work / "old.app")
        try:
            app.rename(dest)
        except BaseException:
            if (work / "old.app").exists():
                (work / "old.app").rename(dest)
            raise
    print("Built", dest, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--studio", type=Path, default=ROOT / "portable/Tessera.html")
    parser.add_argument("--output", type=Path, default=ROOT / "build")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    build(args.studio.resolve(), args.output.resolve(), args.self_test)
