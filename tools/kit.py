"""Package an offline Tessera browser example and a local Blood workspace."""

import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import stat
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FOLDER = "Tessera-Developer-Kit"
# Other workspace members can be personal projects. Publish only the reviewed demos.
DEMOS = ("atelier", "automata", "frames", "hello", "orrery", "reel")
MODULES = """scene collections budget motion obj assets gpu engine drawing trace svg
             profile sketch type typography sequence cuts movie""".split()
PRIVATE = re.compile(
    rb"[/\\](?:Users|home|root|Volumes|private|tmp|\.ssh|\.codex|\.studio|\.git)[/\\]|/var/folders/"
    rb"|\bAKIA[A-Z0-9]{16}\b|\bsk-[a-z0-9_-]{20,}|\b[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b"
    rb"|(?:gh[pousr]_|github_pat_)[a-z0-9_]{12,}|-----BEGIN [^\n]{0,20}PRIVATE KEY-----",
    re.I,
)


def check(ok, message):
    if not ok:
        raise ValueError(message)


def portable(name):
    check(0 < len(name) <= 120, f"Bad filename length {name!r}")
    for part in name.split("/"):
        check(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", part) and not part.endswith(".")
              and not re.fullmatch(r"CON|PRN|AUX|NUL|COM\d|LPT\d", part.split(".")[0], re.I),
              f"Non-portable filename {name!r}")


def unlinked(path):
    check(not path.is_symlink() and not path.is_junction(), f"Linked input or output {path.name}")
    return path


def read(root, name, limit=256 * 1024, *, binary=False):
    """Only take regular files reached without following a link in the source tree."""
    portable(name)
    path = unlinked(root)
    for part in name.split("/"):
        path = unlinked(path / part)
    check(path.is_file() and 0 < path.stat().st_size <= limit, f"Missing or invalid {name}")
    data = path.read_bytes()
    check(not PRIVATE.search(data), f"Private path or credential in {name}")
    if binary:
        return data
    check(b"\0" not in data, f"Not text in {name}")
    return data.decode("utf-8").replace("\r\n", "\n")


def uint(data, offset):
    """Read one unsigned 32-bit WebAssembly section length or vector count."""
    value = 0
    for shift in range(0, 35, 7):
        check(offset < len(data), "Truncated WebAssembly integer")
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128 and value < 2**32:
            return value, offset
    raise ValueError("Invalid WebAssembly integer")


def kernel(data):
    check(data.startswith(b"\0asm\x01\0\0\0"), "Invalid engine.wasm")
    at, sections = 8, set()
    while at < len(data):
        kind = data[at]
        size, start = uint(data, at + 1)
        at = start + size
        check(at <= len(data), "Truncated WebAssembly section")
        if kind == 2:
            check(data[start:at] == b"\0", "Unexpected WebAssembly imports")
        sections.add(kind)
    check({1, 3, 5, 7, 10} <= sections and b"tm_frame" in data, "Missing Blood engine sections")


def browser_sdk(root, catalog):
    """Verify every bundled byte against the library inputs, without running JavaScript."""
    cap = 4 * 1024 * 1024
    wasm = read(root, "build/engine.wasm", cap, binary=True)
    kernel(wasm)
    sdk = read(root, "build/tessera.js", cap)
    shaders = {}
    for path in sorted(unlinked(root / "shaders").iterdir()):
        if re.fullmatch(r"[a-z][a-z0-9_]*\.(?:toy|vert|frag|glsl)", path.name):
            shaders[path.name] = read(root, "shaders/" + path.name)
    check(shaders, "Missing shader library")
    data = {"catalog": json.loads(catalog), "glsl": shaders, "binary": base64.b64encode(wasm).decode("ascii")}
    header = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    source = ["globalThis.Tessera = " + header + ";\n"]
    source.extend(read(root, f"studio/{module}.js") for module in MODULES)
    check(sdk == "\n".join(source), "Stale or modified build/tessera.js. Run tools/build.py first")
    return sdk


def package_files(root, directory, namespace):
    """A package contains its manifest and direct, namespaced Blood sources only."""
    base = unlinked(root / directory)
    manifest = f"{directory}/package.blood"
    package = read(root, manifest)
    check(re.search(r'\bname\s*:\s*"' + re.escape(namespace) + r'"', package)
          and re.search(r'\bentry\s*:\s*"' + re.escape(namespace) + r'\.main"', package),
          f"Unexpected package in {manifest}")
    yield manifest, package
    for path in sorted(base.iterdir()):
        if path.name.startswith(".") or path.suffix != ".blood" or path.name == "package.blood":
            continue
        name = f"{directory}/{path.name}"
        check(re.fullmatch(r"[a-z][a-z0-9_]*\.blood", path.name), f"Unexpected module name {name}")
        code = read(root, name)
        spaces = re.findall(r"^[ \t]*namespace[ \t]+([^\n]+)", code, re.M)
        check(spaces and all(re.fullmatch(re.escape(namespace) + r"(?:\.[a-z][a-z0-9_]*)*", s.strip())
                             for s in spaces), f"Unexpected namespace in {name}")
        yield name, code


def contents(root):
    page = read(root, "examples/web/index.html")
    src = 'src="../../build/tessera.js"'
    check(page.count(src) == 1, "Missing SDK link in examples/web/index.html")
    catalog = read(root, "catalog.json")
    files = {
        "Hello.html": page.replace(src, 'src="tessera.js"'),
        "README.md": read(root, "docs/kit.md"),
        "tessera.js": browser_sdk(root, catalog),
        "catalog.json": catalog,
    }
    for name in ("scene.js", "hello.js", "hello.css"):
        files[name] = read(root, "examples/web/" + name)
    for name in ("package.blood", "workspace.blood"):
        files[name] = read(root, name)
    files.update(package_files(root, "engine", "tessera"))
    for demo in DEMOS:
        directory = "examples/blood/" + demo
        files.update(package_files(root, directory, demo))
        check(directory + "/main.blood" in files, f"Missing main.blood in {directory}")
    required = ("engine/main.blood", "engine/catalog.blood", "engine/project.blood",
                "engine/author.blood", "engine/native.blood", "examples/blood/hello/main.blood")
    check(all(name in files for name in required), "Incomplete Blood workspace")
    check(len(files) <= 1024, "Too many sources")
    payload = {f"{FOLDER}/{name}": text.encode("utf-8") for name, text in files.items()}
    for name in payload:
        portable(name)
    check(len({name.lower() for name in payload}) == len(payload), "Duplicate paths")
    check(sum(map(len, payload.values())) <= 12 * 1024 * 1024, "Unexpected kit size")
    return payload


def package(root, output):
    check(output.suffix.lower() == ".zip", "Expected a .zip file")
    unlinked(output)
    unlinked(output.parent)
    files = contents(root)
    output.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        path = Path(temp) / "kit.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in files.items():
                entry = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = (stat.S_IFREG | 0o644) << 16
                archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(path) as archive:
            check(archive.namelist() == list(files), "Unexpected ZIP inventory")
            for name, data in files.items():
                check(archive.read(name) == data, f"Payload mismatch in {name}")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        path.replace(output)
    print(f"{output}   {len(files)} files   {output.stat().st_size:,} bytes   SHA-256 {digest}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("build", FOLDER + ".zip"),
                        help="output ZIP (default %(default)s)")
    args = parser.parse_args()
    try:
        package(ROOT, args.output)
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
