"""Build the small x64 Tessera window in a Visual Studio x64 developer prompt."""

import argparse
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.request import urlopen
import zipfile

from smoke import self_test


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SDK = "1.0.3650.58"
URL = (f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK}/"
       f"microsoft.web.webview2.{SDK}.nupkg")
EXPECTED = "911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60"
EXE = "TesseraStudio.exe"
NOTICES = "WebView2-Notices.txt"


def fetch(package):
    print(f"Getting Microsoft.Web.WebView2 {SDK} build files from NuGet", flush=True)
    with urlopen(URL, timeout=60) as source, package.open("xb") as local:
        shutil.copyfileobj(source, local)


def unpack(file, stage):
    if sha256(file.read_bytes()).hexdigest() != EXPECTED:
        raise ValueError(f"Expected the official Microsoft.Web.WebView2 {SDK} package")
    # Explicit file allowlist. No NuGet build scripts run and no SDK folder ships.
    with zipfile.ZipFile(file) as package:
        for name in ("include/WebView2.h", "x64/WebView2LoaderStatic.lib"):
            (stage / Path(name).name).write_bytes(package.read("build/native/" + name))
        notice = (f"Microsoft.Web.WebView2 {SDK}\r\n\r\n".encode("ascii") +
                  package.read("LICENSE.txt") + b"\r\n\r\n" + package.read("NOTICE.txt"))
        (stage / NOTICES).write_bytes(notice)


def compile_window(stage):
    for file in ("native.h", "selftest.h", "studio.cpp", "studio.rc"):
        shutil.copyfile(HERE / file, stage / file)
    shutil.copyfile(HERE.parent / "assets/Tessera.ico", stage / "Tessera.ico")
    subprocess.run(["rc.exe", "/nologo", "/fo", "studio.res", "studio.rc"], cwd=stage, check=True)
    subprocess.run([
        "cl.exe", "/nologo", "/std:c++17", "/utf-8", "/EHsc", "/W4", "/MT", "/O2",
        "/Gy", "/Gw", "/guard:cf", "/I.", "studio.cpp", "/Fe:" + EXE, "/link",
        "/SUBSYSTEM:WINDOWS", "/MACHINE:X64", "/OPT:REF", "/OPT:ICF", "/DYNAMICBASE",
        "/NXCOMPAT", "/INCREMENTAL:NO", "/Brepro", "/GUARD:CF",
        "studio.res", "WebView2LoaderStatic.lib", "version.lib", "ole32.lib", "oleaut32.lib",
        "user32.lib", "gdi32.lib", "shell32.lib", "shlwapi.lib", "advapi32.lib", "dwmapi.lib",
        "uuid.lib",
    ], cwd=stage, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--studio", type=Path, default=ROOT / "portable/Tessera.html")
    parser.add_argument("--output", type=Path, default=ROOT / "build")
    parser.add_argument("--self-test", action="store_true", help="Run the real Evergreen Runtime in a fresh profile")
    parser.add_argument("--sdk-file", type=Path, help=f"Use a local official Microsoft.Web.WebView2 {SDK} nupkg")
    args = parser.parse_args()
    if os.name != "nt" or not all(shutil.which(x) for x in ("cl.exe", "rc.exe", "link.exe")):
        parser.error("Use a Visual Studio x64 developer command prompt with the Windows SDK installed")
    studio = args.studio.resolve(strict=True)
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    target = out / "Tessera.html"
    if target.exists() and target.read_bytes() != studio.read_bytes():
        parser.error("Select an empty output folder or pass the matching Studio page with --studio")
    if b"__TesseraDesktop" not in studio.read_bytes():
        parser.error("This build needs the Studio desktop download API")
    with tempfile.TemporaryDirectory(prefix="tessera-window-", dir=out) as work:
        stage = Path(work)
        package = args.sdk_file
        if not package:
            package = stage / "webview2.nupkg"
            fetch(package)
        unpack(package, stage)
        compile_window(stage)
        if args.self_test:
            self_test(stage / EXE, studio, stage, stage / "windows-desktop.png")
            os.replace(stage / "windows-desktop.png", out / "windows-desktop.png")
        if not target.exists():
            shutil.copyfile(studio, target)
        for name in (NOTICES, EXE):
            os.replace(stage / name, out / name)
        print(f"Built {out / EXE} ({(out / EXE).stat().st_size:,} bytes). Keep {NOTICES} alongside it.")


if __name__ == "__main__":
    main()
