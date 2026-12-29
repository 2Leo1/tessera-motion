"""Build a GTK3 desktop window around one exact copy of offline Studio."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def flags(option, package):
    return shlex.split(subprocess.check_output(["pkg-config", option, package], text=True))


def build(studio, output, scratch):
    output.mkdir(parents=True, exist_ok=True)
    exe = output / "tessera-studio"
    digest = hashlib.sha256(studio.read_bytes()).hexdigest()
    script = (HERE / "selftest.js").read_text(encoding="utf-8")
    (scratch / "test-script.h").write_text(
        "static const char test_script[] = " + json.dumps(script, ensure_ascii=False) + ";\n", encoding="utf-8")
    subprocess.run(["pkg-config", "--atleast-version=2.40", "webkit2gtk-4.1"], check=True)
    subprocess.run([
        os.environ.get("CC", "cc"), "-std=gnu11", "-O2", "-Wall", "-Wextra", "-Werror",
        "-Wno-unused-parameter", "-Wformat=2", "-D_FORTIFY_SOURCE=2", "-fstack-protector-strong",
        "-fPIE", "-pie", "-Wl,-z,relro,-z,now", "-s", '-DSTUDIO_SHA256="' + digest + '"',
        "-I", scratch, *flags("--cflags", "webkit2gtk-4.1"), HERE / "studio.c",
        *flags("--libs", "gtk+-3.0"), "-ldl", "-o", exe,
    ], check=True)
    for src in (studio, HERE.parent / "assets/Tessera.png"):
        target = output / ("Tessera.html" if src == studio else "Tessera.png")
        if src.resolve() != target.resolve():
            shutil.copyfile(src, target)
    print(f"Built {exe} ({exe.stat().st_size:,} bytes)", flush=True)
    return exe


def smoke(exe, scratch, allow_portable):
    profile = scratch / "profile"
    home = profile / "home"
    home.mkdir(parents=True)
    env = dict(os.environ, HOME=str(home), TMPDIR=str(profile),
               XDG_CACHE_HOME=str(home / ".cache"), XDG_DATA_HOME=str(home / ".local/share"),
               XDG_CONFIG_HOME=str(home / ".config"))
    # Keep the caller's X11 cookie valid after isolating preferences.
    if "XAUTHORITY" not in env and (Path.home() / ".Xauthority").is_file():
        env["XAUTHORITY"] = str(Path.home() / ".Xauthority")
    env["TESSERA_TEST_CAPTURE"] = "1"
    check = subprocess.run([exe, "--self-test"], env=env, cwd=home, timeout=90, stdout=subprocess.PIPE)
    for line in check.stdout.splitlines():
        if line.startswith(b"SNAPSHOT "):
            data = base64.b64decode(line.split()[1], validate=True)
            if data.startswith(b"\x89PNG\r\n\x1a\n"):
                (exe.parent / "linux-desktop.png").write_bytes(data)
        else:
            print(line.decode("utf-8", "replace"), flush=True)
    if check.returncode == 77 and allow_portable:
        print("SKIP GTK renderer. System policy limits this runner to the portable editor.")
    else:
        check.check_returncode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--studio", type=Path, default=ROOT / "portable/Tessera.html")
    parser.add_argument("--output", type=Path, default=ROOT / "build")
    parser.add_argument("--self-test", action="store_true", help="Run the real window on the current display")
    parser.add_argument("--allow-portable", action="store_true",
                        help="Accept the offline fallback test on systems with restricted user namespaces")
    args = parser.parse_args()
    if not sys.platform.startswith("linux"):
        parser.error("Use a Linux machine with GTK3 and WebKitGTK 4.1 development files")
    with tempfile.TemporaryDirectory(prefix="tessera-linux-") as tmp:
        scratch = Path(tmp).resolve()
        exe = build(args.studio.resolve(), args.output.resolve(), scratch)
        if args.self_test:
            smoke(exe, scratch, args.allow_portable)


if __name__ == "__main__":
    main()
