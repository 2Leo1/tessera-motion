"""Verify downloaded Tessera artifacts without launching foreign binaries."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import tarfile

from native import pixels, require


HOSTS = {"macos-arm64", "windows-x86_64", "linux-x86_64", "linux-arm64"}


def executable_host(data):
    if data.startswith(b"\xcf\xfa\xed\xfe") and struct.unpack_from("<I", data, 4)[0] == 0x0100000C:
        return "macos-arm64"
    if data.startswith(b"MZ"):
        offset = struct.unpack_from("<I", data, 60)[0]
        if data[offset : offset + 6] == b"PE\x00\x00\x64\x86":
            return "windows-x86_64"
    if data.startswith(b"\x7fELF\x02\x01"):
        machine = struct.unpack_from("<H", data, 18)[0]
        if machine == 62:
            return "linux-x86_64"
        if machine == 183:
            return "linux-arm64"
    raise AssertionError("Unrecognized 64-bit executable header")


def libraries(host):
    if host.startswith("windows-"):
        return ["tessera.dll", "tessera.lib"]
    return ["libtessera.dylib" if host.startswith("macos-") else "libtessera.so"]


def check_library(host, data):
    require(executable_host(data) == host, f"{host} wrong library architecture")
    for marker in (b"tessera_abi_version", b"tessera_open", b"tessera_render_frame", b"tessera_close"):
        require(marker in data, f"{host} missing {marker!r}")


def verify(folder):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    host = manifest["host"]
    require(host in HOSTS, f"Unknown target {host}")
    exe = "tessera.exe" if host == "windows-x86_64" else "tessera"
    libs = libraries(host)
    files = {exe, "orbit.tessera", "preview.png", *libs}
    bundle = f"tessera-{host}.tar.gz"
    if exe == "tessera":
        files.add(bundle)
    if "engine.wasm" in manifest["sha256"]:
        files.add("engine.wasm")
    require(files == set(manifest["sha256"]), f"{host} unexpected manifest contents")
    for name in sorted(files):
        with (folder / name).open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        require(digest == manifest["sha256"][name], f"{host} {name} checksum mismatch")
    require(executable_host((folder / exe).read_bytes()) == host, f"{host} wrong CPU or executable format")
    check_library(host, (folder / libs[0]).read_bytes())
    if "tessera.lib" in files:
        archive = (folder / "tessera.lib").read_bytes()
        require(archive.startswith(b"!<arch>\n") and b"tessera_open" in archive, "Invalid import library")
    if "engine.wasm" in files:
        require((folder / "engine.wasm").read_bytes()[:8] == b"\0asm\x01\0\0\0", "wrong WebAssembly format")
    if bundle in files:
        with tarfile.open(folder / bundle, "r:gz") as tar:
            names = tar.getnames()
            require(len(names) == len(files) - 1 and set(names) == files - {bundle}, "unexpected tar entries")
            for item in tar.getmembers():
                require(item.isfile(), f"{host} non-file archive member")
                require(bool(item.mode & 0o111) == (item.name == exe), f"{host} incorrect archive permissions")
                with tar.extractfile(item) as src:
                    digest = hashlib.file_digest(src, "sha256").hexdigest()
                require(digest == manifest["sha256"][item.name], f"{host} archived {item.name} changed")
    w, h, rgb = pixels((folder / "preview.png").read_bytes())
    require((w, h) == (640, 360) and len(set(rgb)) > 64, f"{host} invalid preview")
    print(f"PASS {host} executable format, {len(files)} checksums and preview")
    return manifest, rgb


def compare(directory, all_hosts, commit):
    folders = [directory] if (directory / "manifest.json").is_file() else sorted(directory.glob("tessera-*"))
    hosts = set()
    baseline = None
    for folder in folders:
        manifest, data = verify(folder)
        host = manifest["host"]
        require(host not in hosts, f"Duplicate artifact {host}")
        hosts.add(host)
        if commit:
            require(manifest["commit"] == commit, f"{host} wrong source commit")
        if all_hosts and host == "linux-x86_64":
            require("engine.wasm" in manifest["sha256"], "missing Linux WebAssembly build")
        if baseline is None:
            baseline, ref = manifest, data
            continue
        for key in ["commit", "version"]:
            require(baseline[key] == manifest[key], f"{host} mismatched {key}")
        require(baseline["sha256"]["orbit.tessera"] == manifest["sha256"]["orbit.tessera"],
                f"{host} input scene differs")
        differences = [abs(x-y) for x, y in zip(data, ref)]
        mean = sum(differences) / len(differences)
        print(f"  vs {baseline['host']} average error {mean:.6f}/255, max {max(differences)}/255")
        require(mean <= 1, f"{host} mean color difference exceeds one RGB level")
    require(hosts, f"No artifacts in {directory}")
    if all_hosts:
        require(hosts == HOSTS, f"Missing platforms {sorted(HOSTS - hosts)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--all", action="store_true", help="Require all four targets and Linux-built WebAssembly")
    parser.add_argument("--commit", help="Require this full source commit id")
    args = parser.parse_args()
    compare(args.directory, args.all, args.commit)
