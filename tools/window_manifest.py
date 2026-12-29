"""Record the native window payload and the offline editor it was built against."""

from hashlib import sha256
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WINDOWS = "windows-x86_64"
MAC = "macos-arm64"
LINUX = ("linux-arm64", "linux-x86_64")
WINDOW_FILES = {
    WINDOWS: ("TesseraStudio.exe", "WebView2-Notices.txt"),
    MAC: ("Tessera-macOS.zip",),
    **{target: ("tessera-studio", "Tessera.png") for target in LINUX},
}
APP = "Tessera Studio.app/Contents/"
BINARY = APP + "MacOS/Tessera"
MAC_FILES = (
    APP + "Info.plist", BINARY, APP + "_CodeSignature/CodeResources",
    APP + "Resources/Tessera.icns", APP + "Resources/Tessera.html",
)


def manifest(target, commit, output, studio):
    def checked(path):
        if not path.is_file() or path.is_symlink() or path.stat().st_size == 0:
            raise ValueError(f"Missing desktop component {path.name}")
        return sha256(path.read_bytes()).hexdigest()

    return {"target": target, "commit": commit, "studio": checked(studio),
            "sha256": {name: checked(output / name) for name in WINDOW_FILES[target]}}


if __name__ == "__main__":
    folder = ROOT / "build"
    data = manifest(os.environ["PLATFORM"], os.environ["GITHUB_SHA"], folder, ROOT / "portable/Tessera.html")
    document = json.dumps(data, indent=2) + "\n"
    (folder / "window.json").write_text(document, encoding="utf-8")
    print(document, end="")
