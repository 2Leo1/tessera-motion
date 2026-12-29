"""Build, test and package the native Tessera CLI and library on the current host."""

import argparse
from decimal import Decimal
import gzip
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import zipfile

from shared_lib import build_library


ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "engine"
VERSION = "0.0.26"
RELEASE = f"https://github.com/anomalyco/blood/releases/download/v{VERSION}"
# Pinned to the archive digests in v0.0.26/SHA256SUMS.txt.
CHECKSUMS = {
    "linux-x86_64": "48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6",
    "linux-arm64": "5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870",
    "macos-arm64": "d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028",
    "windows-x86_64": "99ce754484151e748bb0a02d67c5e2889c25ba56f1b1a805a28bc4d96d3f3cbb",
}


def current_host():
    os_name = platform.system().lower().replace("darwin", "macos")
    cpu = platform.machine().lower().replace("amd64", "x86_64").replace("aarch64", "arm64")
    host = os_name + "-" + cpu
    if host not in CHECKSUMS:
        raise SystemExit(f"No pinned Blood SDK for {host}")
    return host


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(destination):
    url = f"{RELEASE}/{destination.name}"
    print(f"Downloading {url}", flush=True)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=90) as src, destination.open("wb") as target:
                if not src.url.startswith("https://"):
                    raise ValueError("SDK download requires HTTPS")
                shutil.copyfileobj(src, target, 1024 * 1024)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def unpack_windows(archive, sdk):
    # The ordinary ZIP dates are truncated. Blood's K2 proofs are timestamped
    # with a side table of .NET ticks in archive order. Preserve all 100 ns.
    with zipfile.ZipFile(archive) as source:
        dates = source.read(".blood-proof-mtimes")
        proofs = [item for item in source.infolist() if "/proofs/" in item.filename and not item.is_dir()]
        if len(dates) != len(proofs) * 8:
            raise ValueError("Unexpected Blood proof timestamp table")
        source.extractall(sdk)
        for item, (ticks,) in zip(proofs, struct.iter_unpack("<q", dates)):
            ns = (ticks - 621355968000000000) * 100
            os.utime(sdk / item.filename, ns=(ns, ns))
    return sdk / "bin/blood.exe", sdk / "share/blood/std-store"


def unpack_unix(archive, sdk):
    with tarfile.open(archive, "r:gz") as source:
        for member in source:
            if not (member.isdir() or member.isfile()):
                raise ValueError(f"Unexpected SDK archive entry {member.name}")
            source.extract(member, sdk, filter="data")
            if member.isfile() and "mtime" in member.pax_headers:
                # The float mtime on TarInfo loses the low bits of PAX times.
                ns = int(Decimal(member.pax_headers["mtime"]) * 1_000_000_000)
                os.utime(sdk / member.name, ns=(ns, ns))
    return sdk / "blood", sdk / "std-store"


def bootstrap(host, temporary, archive):
    windows = host.startswith("windows-")
    if not archive:
        suffix = ".zip" if windows else ".tar.gz"
        archive = temporary / f"blood-{VERSION}-{host}{suffix}"
        fetch(archive)
    if digest(archive) != CHECKSUMS[host]:
        raise ValueError(f"Invalid SHA-256 for Blood {VERSION} on {host}")
    sdk = temporary / "sdk"
    sdk.mkdir()
    compiler, store = (unpack_windows if windows else unpack_unix)(archive, sdk)
    if not compiler.is_file() or (store / "sysroot.k2").stat().st_size == 0:
        raise ValueError("Incomplete Blood SDK")
    return compiler, store


def environment(temporary, host, archive, install):
    env = os.environ.copy()
    if install or archive:
        compiler, store = bootstrap(host, temporary, archive)
        env["BLOOD_STD_STORE"] = str(store)
        env["BLOOD_HOME"] = str(temporary / "home")
        env["PATH"] = str(compiler.parent) + os.pathsep + env["PATH"]
    else:
        compiler = shutil.which("blood")
        if not compiler:
            raise SystemExit("Install Blood or pass --bootstrap")
    env.update(BLOOD_DB=str(temporary / "db"), BLOOD_CACHE_DIR=str(temporary / "cache"),
               BLOOD_TOOLCHAIN="local", PYTHONUTF8="1", PYTHONDONTWRITEBYTECODE="1")
    if host.startswith("macos-"):
        env["MACOSX_DEPLOYMENT_TARGET"] = "15.0"
        env["BLOOD_CPU"] = "apple-m1"
    else:
        # Keep the optional x86-64-v3 or Armv8.2 dot-product flags out of distributed CLIs.
        env["BLOOD_CPU"] = "generic"
    if host.startswith("windows-"):
        env["BLOOD_WIN_DIRECT_LLD"] = "1"
    return str(compiler), env


def run(cmd, env, cwd=ENGINE, capture=False):
    print("+", *cmd, flush=True)
    proc = subprocess.run(cmd, check=True, env=env, cwd=cwd,
                          stdout=subprocess.PIPE if capture else None)
    if capture:
        return proc.stdout.decode("utf-8").strip()


def package(files, host, build, details):
    # Actions' default ZIP transport resets execute bits. Preserve them in a
    # normalized tarball too, so Unix users can extract and run directly.
    if not host.startswith("windows-"):
        bundle = build / f"tessera-{host}.tar.gz"
        with bundle.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as gz:
            with tarfile.open(mode="w", fileobj=gz) as tar:
                for file in files:
                    info = tarfile.TarInfo(file.name)
                    info.mode = 0o755 if file.name == "tessera" else 0o644
                    info.size = file.stat().st_size
                    with file.open("rb") as src:
                        tar.addfile(info, src)
        files.append(bundle)
    details["sha256"] = {f.name: digest(f) for f in files}
    manifest = build / "manifest.json"
    manifest.write_text(json.dumps(details, indent=2) + "\n", encoding="utf-8")
    print(manifest.read_text(encoding="utf-8"), flush=True)


def build(args, tmp):
    host = current_host()
    if args.expect and host != args.expect:
        raise SystemExit(f"Expected {args.expect}, found {host}")
    compiler, env = environment(tmp, host, args.archive, args.bootstrap)
    sdk = run([compiler, "--version"], env, capture=True)
    if not sdk.startswith(f"blood {VERSION} "):
        raise SystemExit(f"Expected Blood {VERSION}, found {sdk}")
    cc = env.get("BLOOD_CC") or "clang"
    clang = run([cc, "--version"], env, capture=True).splitlines()[0]
    print(host, sdk, clang, sep="\n", flush=True)
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    exe = out / ("tessera.exe" if os.name == "nt" else "tessera")
    run([sys.executable, ROOT / "tools/catalog.py", "--check"], env, ROOT)
    run([compiler, "test", "--release"], env)
    run([compiler, "check"], env)
    run([compiler, "lint"], env)
    run([compiler, "build", "tessera.main", "-o", exe], env)
    run([sys.executable, ROOT / "tests/native.py", exe], env, tmp)
    run([sys.executable, ROOT / "tests/alpha_native.py", exe], env, tmp)
    run([sys.executable, ROOT / "tests/sequence_native.py", exe, "--long"], env, tmp)
    run([sys.executable, ROOT / "tests/parallel.py", exe, "--long"], env, tmp)
    scene = out / "orbit.tessera"
    still = out / "preview.png"
    run([exe, "example", scene, "--force"], env, tmp)
    run([exe, "frame", scene, still, "--scale", "0.5", "--time", "1.25", "--force"], env, tmp)
    files = [exe, scene, still, *build_library(out, compiler=compiler, env=env, verify=True)]
    if args.wasm:
        wasm_env = env.copy()
        wasm_env.pop("BLOOD_CPU", None)
        if env.get("BLOOD_WASM_CC"):
            wasm_env["BLOOD_CC"] = env["BLOOD_WASM_CC"]
        wasm = out / "engine.wasm"
        run([compiler, "build", "tessera", "--target", "wasm32-unknown", "--emit", "cdylib",
             "--opt", "s", "-o", wasm], wasm_env)
        wasm_env["TESSERA_WASM"] = str(wasm)
        run(["node", ROOT / "tests/kernel.cjs"], wasm_env, ROOT)
        files.append(wasm)
    package(files, host, out, {
        "host": host, "version": run([exe, "version"], env, tmp, True),
        "commit": env.get("GITHUB_SHA"), "blood": sdk, "compiler": clang, "cpu": env["BLOOD_CPU"],
        "platform": platform.platform(),
    })


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--bootstrap", action="store_true", help="Download and verify the pinned SDK in scratch")
    source.add_argument("--archive", type=Path, help="Verify and unpack an official release archive offline")
    parser.add_argument("--expect", choices=CHECKSUMS, help="Refuse a mismatched runner")
    parser.add_argument("--output", type=Path, default=ROOT / "build")
    parser.add_argument("--wasm", action="store_true", help="Build and smoke-test the web kernel too")
    with tempfile.TemporaryDirectory(prefix="tm-") as workdir:
        build(parser.parse_args(), Path(workdir).resolve())
