"""Build Tessera's in-process library using the same Blood compiler as the CLI."""

from pathlib import Path
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BINDING = ROOT / "bindings/blood"


def library_name(host=sys.platform):
    if host.startswith("win"):
        return "tessera.dll"
    if host == "darwin" or host.startswith("macos"):
        return "libtessera.dylib"
    return "libtessera.so"


def build_library(out, *, compiler="blood", env=None, verify=False):
    """Return all transportable library files. Keep the generated ABI check header local."""
    out = Path(out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    lib = out / library_name()
    header = out / "tessera_generated.h"

    def run(*cmd, cwd=BINDING):
        print("+", *cmd, flush=True)
        subprocess.run(cmd, check=True, env=env, cwd=cwd)

    if verify:
        for args in (["test", "--release", "api_tests.blood"], ["check"], ["lint"]):
            run(compiler, *args)
    run(compiler, "build", "tessera_c", "--emit", "cdylib", "--emit-header", header,
        "--rt-prefix", "tessera_rt", "-o", lib)
    files = [lib]
    if os.name == "nt":
        from abi_import import windows_import_library
        files.append(windows_import_library(lib))
    if verify:
        cli = out / ("tessera.exe" if os.name == "nt" else "tessera")
        run(sys.executable, ROOT / "tests/abi.py", "--library", lib, "--cli", cli,
            "--header", header, cwd=out)
        run(sys.executable, ROOT / "tests/python_api.py", "--library", lib, "--cli", cli, cwd=out)
    return files
