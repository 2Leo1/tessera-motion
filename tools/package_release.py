"""Package offline Studio and four previously verified Tessera CI builds.

Run tests/native_artifacts.py DIRECTORY --all --commit SHA on a trusted Actions
download first. CI manifests check integrity, they do not establish authorship.
This step checks the inputs again and never runs a downloaded executable.
"""

import argparse
import base64
import gzip
import hashlib
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import posixpath
import plistlib
import re
import stat
import struct
import sys
import tarfile
import tempfile
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT / "tools"))
import window_manifest as shell
from native_artifacts import HOSTS, executable_host, check_library, libraries

NATIVE_KIT = ("bindings/c/tessera.h", "bindings/c/hello.c", "bindings/python/tessera.py",
              "bindings/python/tide.py", "docs/abi.md", "docs/python.md", "docs/python-ru.md")
VERSION = "0.1.0"
WINDOWS = "windows-x86_64"
WASM = b"\0asm\x01\0\0\0"
DEMO = "examples/02-china-blue.tessera"
GUIDES = ("studio.md", "studio-ru.md", "drawing.md", "drawing-ru.md", "sketch.md", "sketch-ru.md", "montage.md", "montage-ru.md", "timeline.md",
          "pins.md", "pins-ru.md", "time-brush.md", "time-brush-ru.md", "sound.md", "contact.md", "alpha.md", "paths.md", "routes.md", "mattes.md", "lab.md", "kinetic.md",
          "shaders.md", "obj.md", "modifiers.md", "type.md", "finish.md", "native-parallel.md")
SHOWCASE = "examples/film/signal-garden.tessera"
SDK_SECTIONS = {"sketch.md": "Developer API", "drawing.md": "Developer API", "native-parallel.md": "Blood SDK", "obj.md": "SDK", "contact.md": "Blood API", "alpha.md": "Reuse the pixels",
                "finish.md": "Blood API", "kinetic.md": "Blood API",
                "paths.md": "Work with Blood", "lab.md": "Blood and WebAssembly",
                "routes.md": "Browser example", "sound.md": "Check the adapter",
                "type.md": "Blood and WebAssembly", "modifiers.md": "Blood and WebAssembly"}
PRIVATE = re.compile(
    rb"[/\\](?:Users|home|root|Volumes|private|tmp|\.ssh|\.codex|\.studio|\.git)[/\\]|/var/folders/"
    rb"|\bAKIA[A-Z0-9]{16}\b|\bsk-[a-z0-9_-]{20,}|@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b"
    rb"|(?:gh[pousr]_|github_pat_)[a-z0-9_]{12,}|-----BEGIN [^\n]{0,20}PRIVATE KEY-----",
    re.I,
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def safe_name(name):
    """Accept the same paths in USTAR, ZIP, Finder and Windows Explorer."""
    check(0 < len(name) <= 100, f"Bad path length for {name!r}")
    if name.startswith("Tessera/") and name[len("Tessera/"):] in shell.MAC_FILES:
        return
    for part in name.split("/"):
        check(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", part) and not part.endswith(".")
              and not re.fullmatch(r"CON|PRN|AUX|NUL|COM\d|LPT\d", part.split(".")[0], re.I),
              f"Unsafe package path {name!r}")


def unlinked(path):
    check(not path.is_symlink() and not path.is_junction(), f"Linked input at {path.name}")
    return path


def read(root, name, limit=16 * 1024 * 1024):
    safe_name(name)
    path = unlinked(root)
    for part in name.split("/"):
        path = unlinked(path / part)
    check(path.is_file() and 0 < path.stat().st_size <= limit, f"Missing or invalid file {name}")
    return path.read_bytes()


def public(name, data):
    check(not PRIVATE.search(data), f"Private path or credential in {name}")
    return data


def mode(name):
    return 0o755 if name in ("tessera", "Tessera/tessera", "Tessera/tessera-studio",
                             "Tessera/" + shell.BINARY) else 0o644


def normalized_tar(files):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in files.items():
            safe_name(name)
            item = tarfile.TarInfo(name)
            item.mode = mode(name)
            item.size = len(data)
            tar.addfile(item, io.BytesIO(data))
    return buffer.getvalue()


def native_builds(directory, commit, version):
    """Read only allowlisted files. Match Unix tar bytes without extracting any members."""
    folders = {f"tessera-{host}" for host in HOSTS}
    check({d.name for d in unlinked(directory).glob("tessera-*")} == folders,
          "Expected four separate Tessera artifact folders from the same run")
    builds = {}
    orbit = None
    for host in sorted(HOSTS):
        folder = unlinked(directory / f"tessera-{host}")
        manifest = json.loads(read(folder, "manifest.json", 16384))
        check(manifest["host"] == host, f"{host} wrong manifest host")
        check(manifest["commit"] == commit, f"{host} wrong source commit")
        check(manifest["version"] == version, f"{host} wrong version")
        cpu = "apple-m1" if host == "macos-arm64" else "generic"
        check(manifest["cpu"] == cpu and isinstance(manifest["blood"], str) and manifest["blood"].startswith("blood "),
              f"{host} unexpected CPU or compiler")
        exe = "tessera.exe" if host == WINDOWS else "tessera"
        libs = libraries(host)
        names = [exe, "orbit.tessera", "preview.png", *libs]
        checksums = manifest["sha256"]
        check(isinstance(checksums, dict), f"{host} invalid checksum list")
        if host == "linux-x86_64" or "engine.wasm" in checksums:
            names.append("engine.wasm")
        archive = f"tessera-{host}.tar.gz"
        expected = set(names) | ({archive} if host != WINDOWS else set())
        check(set(checksums) == expected, f"{host} unexpected manifest contents")
        files = {name: read(folder, name) for name in names}
        if host != WINDOWS:
            files[archive] = read(folder, archive)
        for name, data in files.items():
            check(sha(data) == checksums[name], f"{host} {name} checksum mismatch")
        if host != WINDOWS:
            # platform_build.py uses this exact order, uid/gid, modes and zero times.
            # Bound decompression by the known files, reject extra members and links.
            packed = files.pop(archive)
            expected_tar = normalized_tar(files)
            decoder = zlib.decompressobj(wbits=31)
            actual = decoder.decompress(packed, len(expected_tar) + 1)
            check(decoder.eof and not decoder.unused_data and actual == expected_tar,
                  f"{host} unexpected tar contents or permissions")
        if "engine.wasm" in files:
            check(files["engine.wasm"].startswith(WASM), f"{host} invalid WebAssembly")
        check(orbit is None or orbit == files["orbit.tessera"], f"{host} different example scene")
        orbit = files["orbit.tessera"]
        binary = public(host, files[exe])
        check(executable_host(binary) == host, f"{host} wrong executable type or architecture")
        markers = (b"Draw Tessera animations on the CPU", b"tessera frame", b"\0" + version.encode() + b"\0")
        check(all(marker in binary for marker in markers), f"{host} unexpected Tessera executable")
        check_library(host, files[libs[0]])
        if host == WINDOWS:
            check(files["tessera.lib"].startswith(b"!<arch>\n") and b"tessera_open" in files["tessera.lib"],
                  "Invalid Windows import library")
        builds[host] = {exe: binary, **{"native/" + name: public(name, files[name]) for name in libs}}
    return builds


class StudioPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in {"href", "src", "srcset", "poster", "action", "xlink:href"}:
                check(value and value.startswith(("#", "data:")), f"Studio references an external {tag}")
        if tag == "script":
            self.scripts.append(dict(attrs).get("id"))


def unpack(entry):
    """Bound the output and require exactly one complete RFC 1950 stream."""
    size, payload = entry["size"], entry["packed"]
    check(type(size) is int and 0 < size <= 16 * 1024 * 1024 and isinstance(payload, str),
          "Invalid packed item")
    data = base64.b64decode(payload, validate=True)
    check(8 <= len(data) <= 16 * 1024 * 1024 and size <= len(data) * 1032, "Invalid packed length")
    check(base64.b64encode(data).decode("ascii") == payload, "Noncanonical packed data")
    decoder = zlib.decompressobj()
    try:
        raw = decoder.decompress(data, size + 1)
    except zlib.error as exc:
        raise ValueError("Invalid Studio zlib stream") from exc
    check(len(raw) == size and decoder.eof and not decoder.unused_data and not decoder.unconsumed_tail,
          "Truncated, oversized or trailing packed data")
    return raw


def gallery(rows, scenes):
    error = "Stale Studio gallery or unlisted scene"
    check(isinstance(rows, list) and len(rows) == len(scenes), error)
    for index, (row, scene) in enumerate(zip(rows, scenes)):
        check(isinstance(row, dict), error)
        if "layers" in row:
            check(row == scene, error)
            continue
        check(index > 0 and set(row) == {"name", "layerCount", "size", "packed"}, error)
        check(row["name"] == scene["name"] and type(row["layerCount"]) is int
              and row["layerCount"] == len(scene["layers"]), error)
        expected = json.dumps(scene, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        check(row["size"] == len(expected) and unpack(row) == expected, error)


def studio(root, scenes):
    data = read(root, "portable/Tessera.html")
    page = data.decode("utf-8")
    parser = StudioPage()
    parser.feed(page)
    parser.close()
    check(parser.scripts == ["runtime", "io", "editor"], "Expected the self-contained Studio page")

    def embedded(marker):
        position = page.find(marker)
        check(position >= 0, f"Missing Studio data {marker}")
        return json.JSONDecoder().raw_decode(page, position + len(marker))[0]

    runtime = embedded("globalThis.Tessera = ")
    binary = runtime["binary"]
    if isinstance(binary, dict):
        check(set(binary) == {"size", "packed"} and isinstance(runtime.get("decoder"), str),
              "Missing Studio decoder")
        codec = public("Studio decoder", base64.b64decode(runtime["decoder"], validate=True))
        check(codec.startswith(WASM) and b"tm_library" in codec, "Invalid Studio decoder")
        kernel = unpack(binary)
    else:
        check(isinstance(binary, str) and "decoder" not in runtime, "Invalid Studio binary")
        kernel = base64.b64decode(binary, validate=True)
    check(public("embedded engine", kernel).startswith(WASM), "Invalid Studio WebAssembly")
    check(runtime["catalog"] == json.loads(read(root, "catalog.json")), "Stale Studio catalog")
    shaders = {p.name: read(root, f"shaders/{p.name}").decode().replace("\r\n", "\n")
               for p in (root / "shaders").iterdir() if p.is_file() and not p.name.startswith(".")}
    check(shaders and runtime["glsl"] == shaders, "Stale Studio shaders")
    gallery(embedded("const LIBRARY = "), scenes)
    plan = embedded("const SHOWCASE = ")
    sources = []
    for entry in plan["sources"]:
        if "project" in entry:
            sources.append(entry)
            continue
        i = entry["library"]
        check(type(i) is int and 0 <= i < len(scenes), "Missing film source")
        project = dict(scenes[i])
        if "performance" in entry:
            project["performance"] = entry["performance"]
        sources.append({"id": entry["id"], "project": project})
    check(dict(plan, sources=sources) == json.loads(read(root, SHOWCASE)), "Stale sample film")
    return data


def guides(root, examples):
    """Keep the user sections of mixed guides, with no dangling SDK links."""
    names = {title: f"docs/{title}" for title in GUIDES if (root / "docs" / title).exists()}
    shipped = {*names.values(), *examples, "Tessera.html", "START-HERE.txt"}

    def link(match):
        label, target = match.groups()
        if target.startswith(("#", "https://")):
            return match.group()
        path = posixpath.normpath("docs/" + target.partition("#")[0])
        return match.group() if path in shipped else label

    for title, name in names.items():
        body = read(root, name).decode().replace("\r\n", "\n")
        if title in SDK_SECTIONS:
            body, sep, _ = body.partition("\n## " + SDK_SECTIONS[title])
            check(sep, f"Review user documentation boundary in {name}")
        if title == "shaders.md" and "\n## From code" in body:
            body, _, api = body.partition("\n## From code")
            body += "\n## Built-in effects\n\n"
            body += ("Generators include silk, bathysphere, interference, riso and tectonic. "
                     "Try fluted, plates and etch as filters. Use bounded loops and trusted GLSL.\n\n")
            body += next((line for line in api.splitlines() if line.startswith("Opening a project in Studio")), "")
        body = body.replace("](../portable/Tessera.html)", "](../Tessera.html)")
        body = re.sub(r"\[([^]\n]+)]\(([^\s()]+)\)", link, body)
        check("```blood" not in body and "../engine/" not in body, f"SDK content in {name}")
        yield name, (body.rstrip() + "\n").encode()


def common_files(root):
    examples = {}
    scenes = []
    for path in sorted((root / "examples").glob("[0-9][0-9]-*.tessera"), key=lambda p: p.name):
        name = "examples/" + path.name
        examples[name] = read(root, name)
        scene = json.loads(examples[name])
        check(isinstance(scene, dict) and scene.get("version", 1) == 1 and scene["layers"], f"Invalid example {name}")
        scenes.append(scene)
    check(len(scenes) >= 8 and DEMO in examples, "Missing gallery examples")
    for name in ("examples/obj/Iris.tessera", "examples/obj/iris.obj", "examples/svg/flight.svg", "examples/ink/Night-watch.tessera", SHOWCASE):
        examples[name] = read(root, name)
    mesh = examples["examples/obj/iris.obj"].decode().replace("\r\n", "\n")
    check(any(a["kind"] == "obj" and a["data"] == mesh
              for a in json.loads(examples["examples/obj/Iris.tessera"])["assets"]),
          "Iris scene and sample mesh disagree")
    files = {"Tessera.html": studio(root, scenes), **examples, **dict(guides(root, examples))}
    return {name: public(name, data) for name, data in files.items()}


def apple_app(payload, studio):
    files = {}
    with zipfile.ZipFile(io.BytesIO(payload)) as app:
        for info in app.infolist():
            if info.is_dir():
                continue
            name = info.filename
            check(name in shell.MAC_FILES and name not in files, "Unexpected app content")
            check(info.file_size <= 16 * 1024 * 1024, "Oversized app content")
            check(stat.S_ISREG(info.external_attr >> 16), "Unexpected app item type")
            files[name] = public(name, app.read(info))
    check(set(files) == set(shell.MAC_FILES), "Incomplete Mac app")
    meta = plistlib.loads(files[shell.APP + "Info.plist"])
    check(meta["CFBundleExecutable"] == "Tessera" and meta["CFBundleIdentifier"] == "studio.tessera.motion",
          "Unexpected Mac app")
    check(executable_host(files[shell.BINARY]) == shell.MAC, "Unexpected Mac app architecture")
    page = files[shell.APP + "Resources/Tessera.html"]
    tag = rb'<meta http-equiv="Content-Security-Policy" content="[^"]+">'
    original, count = re.subn(tag, b"", page)
    check(count == 1 and original == studio, "App contains a different Studio version")
    return {name: files[name] for name in shell.MAC_FILES}


def window_files(root, directory, target, commit, studio):
    folder = unlinked(directory / ("studio-" + target))
    info = json.loads(read(folder, "window.json", 16384))
    check(info["commit"] == commit and info["target"] == target and info["studio"] == sha(studio),
          "Wrong desktop commit, platform or editor")
    names = shell.WINDOW_FILES[target]
    check(set(info["sha256"]) == set(names), "Unexpected window manifest")
    files = {name: read(folder, name) for name in names}
    for name, data in files.items():
        check(sha(data) == info["sha256"][name], "Window checksum mismatch")
    if target == shell.MAC:
        files = apple_app(files[names[0]], studio)
        host = "macos"
    else:
        binary = public(names[0], files[names[0]])
        check(executable_host(binary) == target, "Wrong desktop executable")
        if target == WINDOWS:
            check(b"WebView2" in files[names[1]], "Missing WebView2 notices")
            host = "windows"
        else:
            check(files[names[1]] == read(root, "desktop/assets/Tessera.png"), "Stale icon")
            check(sha(studio).encode() in binary, "Wrong editor embedded in Linux host")
            host = "linux"
    files["docs/desktop.md"] = read(root, "desktop/" + host + "/README.md")
    return {name: public(name, data) for name, data in files.items()}


def first_steps(target, version, files):
    platforms = {
        "macos-arm64": ("Apple silicon • macOS 15+ • CLI is not notarized",
                        "Apple silicon • macOS 15+ • CLI без нотариального заверения Apple"),
        "linux-arm64": ("Linux ARM64 • glibc 2.36+",) * 2,
        "linux-x86_64": ("Linux x86-64 • glibc 2.36+",) * 2,
        WINDOWS: ("Windows x64 • UCRT • may need Microsoft Visual C++ v14 x64 Redistributable",
                  "Windows x64 • UCRT • может понадобиться Microsoft Visual C++ v14 x64 Redistributable"),
    }
    en = "For CPU rendering in a terminal, get a platform package with the CLI."
    ru = "Для рендера в терминале скачай сборку с CLI под свою систему."
    if target in platforms:
        command = r".\tessera.exe" if target == WINDOWS else "./tessera"
        terminal = "PowerShell" if target == WINDOWS else "Terminal"
        commands = f"    {command} help\n    {command} frame {DEMO} still.png --time 2"
        en = f"Optional CPU renderer • {platforms[target][0]}\nOpen {terminal} in the Tessera folder and try\n{commands}"
        ru = f"Рендер на процессоре • {platforms[target][1]}\nОткрой {terminal} в папке Tessera и попробуй\n{commands}"
        en += "\nOpen native/python.md or native/abi.md to use the renderer inside a program."
        ru += "\nКак использовать движок в коде — native/python-ru.md и native/abi.md."
    help_en = " Read docs/studio.md for more." if "docs/studio.md" in files else ""
    help_ru = " Подробнее в docs/studio-ru.md." if "docs/studio-ru.md" in files else ""
    text = f"""TESSERA   /   {version}   /   {target}                         Русский ниже

1. Extract the archive, then double-click Tessera.html. Studio runs offline
   in a recent desktop browser. Enable WebGL 2 for the full set of effects.
   To switch languages, open the Tessera menu at the top left.
2. Open Scenes → China blue, or drop a .tessera file from examples onto
   Studio. Space plays or pauses. Select Ink and preview Motion ideas.
   To record your own movement, press R and drag on the canvas.
3. Save downloads an editable .tessera project. Keep the original audio
   file and reconnect it when you reopen the project.
4. Choose Export → PNG frame → Render to save a still. For animation try
   GIF or a PNG sequence. MP4 and WebM depend on your browser's encoders.
   Ctrl+K (⌘K on Mac) finds commands.{help_en}
5. Open Scenes → Play the sample film to explore Signal garden. Press B
   to switch between your own scene and the montage. See docs/montage.md.

{en}

The CLI handles scenes, montages, 3D type, OBJ and PNG. Use Studio for
system fonts, other image formats, GLSL and per-layer glow.


TESSERA   /   Быстрый старт

1. Распакуй архив и дважды нажми на Tessera.html. Студия работает без
   интернета в современном браузере на компьютере. Для всех эффектов
   включи WebGL 2. Сменить язык можно в меню Tessera слева вверху.
2. Выбери «Сцены» → China blue или перетащи в студию файл .tessera из
   папки examples. Пробел запускает и ставит на паузу. Выдели слой Ink
   и загляни в «Идеи движения». Чтобы записать свой жест, нажми R
   и проведи по холсту с зажатой кнопкой мыши.
3. «Сохранить» скачает проект .tessera. Сохрани исходный аудиофайл
   отдельно и подключи его снова при открытии проекта.
4. Выбери «Экспорт» → «Кадр PNG» → «Создать» для одного кадра. Для
   анимации попробуй GIF или серию PNG. MP4 и WebM зависят от кодеков
   браузера. Ctrl+K (⌘K на Mac) открывает поиск команд.{help_ru}
5. Выбери «Сцены» → «Открыть демофильм». Клавиша B переключает между
   твоей сценой и монтажом. Разбор на русском в docs/montage-ru.md.

{ru}

CLI поддерживает сцены, монтаж, объёмный текст, OBJ и PNG. Для системных
шрифтов, других форматов картинок, GLSL и свечения отдельных слоёв
используй студию.
"""
    if "docs/desktop.md" in files:
        launch = {shell.MAC: "Tessera Studio.app", WINDOWS: "TesseraStudio.exe"}.get(target, "./tessera-studio")
        prefix = (f"Extract the complete folder and open {launch}.\n"
                  f"Распакуй папку целиком и открой {launch}.\n"
                  "Browser option / В браузере — Tessera.html\n\n")
        text = prefix + text
    return text.replace("\n", "\r\n").encode("utf-8-sig")


def write_archive(path, files):
    if path.suffix == ".zip":
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in files.items():
                entry = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = (stat.S_IFREG | mode(name)) << 16
                archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    else:
        with path.open("wb") as stream, gzip.GzipFile(
            filename="", fileobj=stream, mode="wb", mtime=0, compresslevel=9
        ) as compressed:
            compressed.write(normalized_tar(files))


def inspect_archive(path, files):
    """Check exact order, payload and modes from the finished archive."""
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as archive:
            check(archive.namelist() == list(files), "Unexpected ZIP inventory")
            for entry in archive.infolist():
                name = entry.filename
                check(entry.external_attr >> 16 == (stat.S_IFREG | mode(name)), f"Invalid ZIP mode for {name}")
                check(archive.read(entry) == files[name], f"ZIP payload mismatch for {name}")
    else:
        with tarfile.open(path, "r:gz") as archive:
            check(archive.getnames() == list(files), "Unexpected tar inventory")
            for item in archive.getmembers():
                check(item.isreg() and item.mode == mode(item.name), f"Invalid tar entry for {item.name}")
                with archive.extractfile(item) as src:
                    check(src.read() == files[item.name], f"Tar payload mismatch for {item.name}")


def bundle(folder, version, target, shared, native):
    payload = {"START-HERE.txt": first_steps(target, version, {**shared, **native}), **shared, **native}
    files = {f"Tessera/{name}": data for name, data in payload.items()}
    for name in files:
        safe_name(name)
    check(len({name.lower() for name in files}) == len(files), "Case-insensitive path collision")
    extension = "zip" if target in {"Portable", WINDOWS} else "tar.gz"
    path = folder / f"Tessera-{version}-{target}.{extension}"
    write_archive(path, files)
    inspect_archive(path, files)
    return {
        "filename": path.name, "target": target, "bytes": path.stat().st_size, "sha256": sha(path.read_bytes()),
        "files": [
            {"path": name, "bytes": len(data), "mode": f"{mode(name):04o}", "sha256": sha(data)}
            for name, data in files.items()
        ],
    }


def package(directory, commit, version, output, root=ROOT, desktop=None):
    check(re.fullmatch(r"[a-f0-9]{40}", commit), "Expected a full lowercase commit SHA")
    check(re.fullmatch(r"\d{1,5}\.\d{1,5}\.\d{1,5}", version, re.ASCII), "Expected version MAJOR.MINOR.PATCH")
    shared = common_files(root)
    builds = native_builds(directory, commit, version)
    kit = {"native/" + Path(name).name: public(name, read(root, name)) for name in NATIVE_KIT}
    check(len(kit) == len(NATIVE_KIT), "Conflicting SDK filenames")
    for host, native in builds.items():
        native.update(kit)
        if desktop is not None:
            native.update(window_files(root, unlinked(desktop), host, commit, shared["Tessera.html"]))
    unlinked(output).parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp) / "dist"
        stage.mkdir()
        archives = [bundle(stage, version, target, shared, binary)
                    for target, binary in {"Portable": {}, **builds}.items()]
        report = {"name": "Tessera", "version": version, "commit": commit, "archives": archives}
        (stage / "release.json").write_bytes((json.dumps(report, indent=2) + "\n").encode())
        entries = sorted(stage.iterdir(), key=lambda p: p.name)
        checksums = "".join(f"{sha(p.read_bytes())}  {p.name}\n" for p in entries)
        (stage / "SHA256SUMS.txt").write_bytes(checksums.encode("ascii"))

        # Never erase a previous release. Identical retries are a no-op.
        if output.exists() and any(output.iterdir()):
            expected = {p.name for p in stage.iterdir()}
            identical = {p.name for p in output.iterdir()} == expected and all(
                read(output, p.name, p.stat().st_size) == p.read_bytes() for p in stage.iterdir()
            )
            check(identical, "Output contains a different release or other files. Choose a new --output folder")
        else:
            if output.exists():
                output.rmdir()  # Windows cannot rename over an empty directory.
            stage.rename(output)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="directory with the four downloaded Tessera CI artifacts")
    parser.add_argument("--desktop", type=Path, help="directory with desktop.yml artifacts for the same commit")
    parser.add_argument("--commit", required=True, help="expected full commit ID from the trusted run")
    parser.add_argument("--version", default=VERSION, help="expected CLI version (default %(default)s)")
    parser.add_argument("--output", type=Path, default=Path("dist"), help="new or empty folder (default dist)")
    args = parser.parse_args()
    try:
        report = package(args.directory, args.commit, args.version, args.output, desktop=args.desktop)
    except (AssertionError, KeyError, TypeError, ValueError, OSError, EOFError,
            struct.error, tarfile.TarError, zipfile.BadZipFile, zlib.error) as error:
        parser.error(str(error))
    for archive in report["archives"]:
        print(f"{archive['filename']}   {archive['bytes']:,} bytes   {len(archive['files'])} files")
    print(f"Verified archives, SHA256SUMS.txt and release.json in {args.output}")


if __name__ == "__main__":
    main()
