"""Exercise the built Tessera editor, renderer and exports using local tools."""
import argparse
from pathlib import Path
import os
import subprocess
import sys
import time

from shared_lib import library_name

ROOT = Path(__file__).resolve().parents[1]
TESTS = ROOT / "tests"
BROWSERS = ("chromium", "firefox", "webkit")
PURE = ("kernel", "camera", "cuts", "loops", "obj", "profiles", "sound")
SPECIAL = (*PURE, "exports", "desktop", "gallery")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=BROWSERS, action="append", help="Repeat to select more than one")
    parser.add_argument("--all", action="store_true", help="Check all three browser engines")
    parser.add_argument("--long", action="store_true", help="Include 213 s videos and large meshes")
    parser.add_argument("--no-video", action="store_true", help="Skip tests requiring FFmpeg")
    parser.add_argument("--keep-going", action="store_true", help="Finish unrelated tests after a failure")
    args = parser.parse_args()
    browsers = BROWSERS if args.all else (args.browser or ["chromium"])
    start = time.monotonic()
    checks, failures = [], []

    def run(label, *cmd, **env):
        checks.append(label)
        print(f"\n[{len(checks):02d}] {label}", flush=True)
        result = subprocess.run(cmd, env={**os.environ, **env}, cwd=ROOT, check=False)
        if result.returncode:
            failures.append(label)
            print(f"FAILED {label} ({result.returncode})", flush=True)
            if not args.keep_going:
                raise SystemExit(1)

    py = sys.executable
    cli = ROOT / "build" / ("tessera.exe" if os.name == "nt" else "tessera")
    lib = ROOT / "build" / library_name()
    header = ROOT / "build/tessera_generated.h"
    for item in (cli, lib, header, ROOT / "build/Tessera.html", ROOT / "build/tessera.js"):
        if not item.is_file():
            raise SystemExit(f"Missing {item.name}. Run python3 tools/build.py --native first.")
    for tool in ("catalog", "showcase"):
        run(tool, py, ROOT / f"tools/{tool}.py", "--check")
    run("packaging", py, TESTS / "package_release.py")
    run("developer kit", py, TESTS / "kit.py", *(["--complete"] if args.long and args.all else []))
    run("C API", py, TESTS / "abi.py", "--library", lib, "--cli", cli, "--header", header)
    run("Python API", py, TESTS / "python_api.py", "--library", lib, "--cli", cli)
    if args.long:
        hosts = [arg for browser in browsers for arg in ("--browser", browser)]
        run("guide examples", py, TESTS / "doc_examples.py", *hosts)
    for name in ("native", "alpha_native", "sequence_native", "parallel"):
        extra = ["--long"] if name in ("sequence_native", "parallel") and args.long else []
        run(name, py, TESTS / f"{name}.py", cli, *extra)
    for name in PURE:
        extra = ["--stress"] if name in ("obj", "profiles") and args.long else []
        options = {"BROWSER": "webkit" if "webkit" in browsers else browsers[0]} if name == "loops" else {}
        run(name, "node", TESTS / f"{name}.cjs", *extra, **options)
    for path in sorted(TESTS.glob("*.cjs")):
        if path.stem not in SPECIAL:
            run(path.stem, "node", path, *browsers, REQUIRE_GL="1")
    for browser in browsers:
        for lang, soft in (("en", ""), ("ru", "1")):
            run(f"desktop {browser} {lang}", "node", TESTS / "desktop.cjs",
                TESSERA_BROWSER=browser, TESSERA_LANG=lang, TESSERA_SOFTWARE=soft,
                REQUIRE_GL="0" if soft else "1")
    if not args.no_video:
        extra = ["--long"] if args.long else []
        run("exports", "node", TESTS / "exports.cjs", "--runtime", *browsers, *extra)
        hosts = [arg for browser in browsers for arg in ("--browser", browser)]
        run("film", py, TESTS / "film.py", *hosts, *extra)
        run("film_sequence", py, TESTS / "film_sequence.py", *hosts)
    total = len(checks)
    print(f"\nPassed {total-len(failures)}/{total} suites in {time.monotonic()-start:.1f} s")
    if failures:
        raise SystemExit("Failed suites: " + ", ".join(failures))


if __name__ == "__main__":
    main()
