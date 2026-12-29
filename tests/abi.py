"""Build a C11 client and compare native Tessera ABI v1 to the command line renderer."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BINDINGS = ROOT / "bindings"
LIBRARY = {"darwin": "libtessera.dylib", "win32": "tessera.dll"}.get(sys.platform, "libtessera.so")
WINDOWS = sys.platform == "win32"
sys.path.insert(0, str(ROOT / "tools"))
from abi_import import windows_import_library


def run(cmd, cwd, capture=False):
    return subprocess.run(cmd, check=True, cwd=cwd, timeout=180,
                          stdout=subprocess.PIPE if capture else None).stdout


def compile_native(work, cli):
    source = BINDINGS / "blood"
    header = work / "tessera_generated.h"
    library = work / LIBRARY
    run(["blood", "test", "--release", "api_tests.blood"], source)
    run(["blood", "build", "tessera_c", "--emit", "cdylib", "--emit-header", header,
         "--rt-prefix", "tessera_rt", "-o", library], source)
    if cli is None:
        cli = work / ("tessera.exe" if WINDOWS else "tessera")
        run(["blood", "build", "tessera.main", "-o", cli], ROOT / "engine")
    return library, header, cli


def test(work, library, header, cli):
    # Compile a relocated copy, as if the user had extracted just native/.
    sample = work / "native"
    sample.mkdir()
    shutil.copyfile(library, sample / LIBRARY)
    for name in ("tessera.h", "hello.c"):
        shutil.copyfile(BINDINGS / "c" / name, sample / name)
    cc = [os.environ.get("BLOOD_CC", "clang"), "-O2", "-Wall", "-Wextra", "-Werror", "-pedantic", "-I."]
    if WINDOWS:
        # Exercise the actual packaged .lib when present.
        if library.with_suffix(".lib").is_file() and library.name == LIBRARY:
            shutil.copyfile(library.with_suffix(".lib"), sample / "tessera.lib")
        else:
            windows_import_library(sample / LIBRARY)
        cc.append("-D_CRT_SECURE_NO_WARNINGS")
        link = ["-fuse-ld=lld", "tessera.lib"]
    else:
        loader = "@loader_path" if sys.platform == "darwin" else "$ORIGIN"
        link = ["-pthread", "-L.", "-ltessera", "-Wl,-rpath," + loader]
    # The sample uses only the public header. Force the compiler-generated
    # signatures before that header for an independent ABI consistency check.
    generated = ["-DTESSERA_USE_GENERATED_TYPES", "-include", header] if header else []
    if header:
        run([*cc, "-std=c11", "-fsyntax-only", ROOT / "tests/abi.c"], sample)
    run([*cc, "-x", "c++", "-std=c++17", "-fsyntax-only", *generated, "hello.c"], sample)
    for name, source, extras in [("hello", "hello.c", []), ("abi", ROOT / "tests/abi.c", generated)]:
        executable = sample / (name + ".exe" if WINDOWS else name)
        run([*cc, "-std=c11", *extras, source, *link, "-o", executable], sample)
        run([executable], sample)

    rgb = (sample / "hello.rgb").read_bytes()
    rgba = (sample / "edit.rgba").read_bytes()
    if len(rgb) != 640 * 360 * 3 or len(rgba) != 32 * 24 * 4 * 48:
        raise ValueError("Unexpected raw output size")
    if cli:
        expected = run([cli, "render", "hello.tessera", "-", "--samples", "2",
                        "--start", "0.3", "--end", "0.31"], sample, True)
        if rgb != expected:
            raise ValueError("C frame 9 differs from the CLI render")
        expected = run([cli, "render", "edit.tessera", "-", "--fps", "48", "--samples", "2",
                        "--scale", "0.5", "--rgba"], sample, True)
        if rgba != expected:
            raise ValueError("C sequence differs from the CLI render")
        print("PASS C and CLI match byte for byte, 1 RGB frame and 48 RGBA frames")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, help="Test an existing native library without Blood")
    parser.add_argument("--header", type=Path, help="Also check the compiler-generated declarations")
    parser.add_argument("--cli", type=Path, help="Compare outputs against the supplied CLI")
    args = parser.parse_args()
    if args.header and not args.library:
        parser.error("--header requires --library")
    cli = args.cli.resolve(strict=True) if args.cli else None
    with tempfile.TemporaryDirectory(prefix="tm-abi-") as directory:
        work = Path(directory).resolve()
        if args.library:
            library = args.library.resolve(strict=True)
            header = args.header.resolve(strict=True) if args.header else None
        else:
            library, header, cli = compile_native(work, cli)
        test(work, library, header, cli)


if __name__ == "__main__":
    main()
