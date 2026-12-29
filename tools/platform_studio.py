"""Run desktop smoke tests with temporary, version-pinned browser tooling."""

import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
DEPS = ["playwright@1.66.1", "pngjs@7.0.0"]


def find_chrome():
    if os.environ.get("TESSERA_CHROME"):
        return os.environ["TESSERA_CHROME"]
    if sys.platform == "win32":
        roots = [os.environ[k] for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA") if k in os.environ]
        candidates = [Path(base) / "Google/Chrome/Application/chrome.exe" for base in roots]
    elif sys.platform == "darwin":
        candidates = [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")]
    else:
        return shutil.which("google-chrome-stable") or shutil.which("google-chrome")
    return next((str(path) for path in candidates if path.is_file()), None)


def check(staging):
    runner = ROOT / "tests/desktop.cjs"
    studio = ROOT / "portable/Tessera.html"
    for path in (runner, studio):
        if not path.is_file():
            raise SystemExit(f"Desktop verification requires {path}")
    node = shutil.which("node")
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not node or not npm:
        raise SystemExit("Install Node.js and npm for desktop verification")

    modules = staging / "node_modules"
    env = os.environ.copy()
    env.update(NODE_PATH=str(modules), PLAYWRIGHT_BROWSERS_PATH=str(staging / "browsers"),
               npm_config_cache=str(staging / "npm-cache"))
    subprocess.run([npm, "install", "--no-audit", "--no-fund", "--ignore-scripts", "--no-save",
                    "--package-lock=false", "--prefix", str(staging), *DEPS],
                   cwd=staging, env=env, check=True)
    chrome = find_chrome()
    if chrome:
        env["TESSERA_CHROME"] = chrome
        print("Checking Studio in", chrome, flush=True)
    else:
        env.pop("TESSERA_CHROME", None)
        subprocess.run([node, modules / "playwright/cli.js", "install", "chromium"],
                       cwd=staging, env=env, check=True)
    output = ROOT / "build/desktop.png"
    output.parent.mkdir(exist_ok=True)
    prior = output.stat().st_mtime_ns if output.exists() else None
    subprocess.run([node, "tests/desktop.cjs", "portable/Tessera.html"], cwd=ROOT, env=env, check=True)
    if not output.is_file() or prior == output.stat().st_mtime_ns:
        raise SystemExit("Desktop smoke test did not produce build/desktop.png")
    with output.open("rb") as png:
        header = png.read(24)
    if len(header) != 24 or header[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit("Invalid desktop screenshot")
    width, height = struct.unpack_from(">II", header, 16)
    if width == 0 or height == 0:
        raise SystemExit("Empty desktop screenshot")
    print(f"PASS {width} x {height} desktop screenshot")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="studio-", dir=os.environ.get("RUNNER_TEMP")) as folder:
        check(Path(folder).resolve())
