"""Small Python interface to the native Tessera animation engine.

    from tessera import Scene
    scene = Scene(960, 540, duration=4)
    scene.add("disc", color="#6ee5f0").sweep("x", 0, 4, -280, 280)
    scene.save("arc.tessera")
    with scene.render() as film:
        film.save("arc.png", seconds=1.5)

Only the Python standard library is needed. The native Blood renderer is
loaded on demand, so a scene can also be authored on another machine.
"""
from __future__ import annotations

import ctypes as C
from functools import lru_cache
import json
import math
import operator
import os
from pathlib import Path
import struct
import sys
import tempfile
import threading
import weakref
import zlib

__all__ = ["Scene", "Layer", "Film", "TesseraError", "StudioRequired"]


class TesseraError(RuntimeError):
    """The native engine could not open or render a project."""


class StudioRequired(TesseraError):
    """This scene uses a feature such as a custom GPU shader. Open it in Studio."""


class _Film(C.Structure):
    _fields_ = [
        ("handle", C.c_uint64), ("duration", C.c_double), ("bytes", C.c_uint64),
        ("width", C.c_uint32), ("height", C.c_uint32), ("fps", C.c_uint32),
        ("channels", C.c_uint32),
    ]


def _library_path(library=None):
    if library is None:
        library = os.environ.get("TESSERA_LIBRARY")
    if library:
        return Path(library).expanduser().resolve(strict=True)
    name = {"darwin": "libtessera.dylib", "win32": "tessera.dll"}.get(sys.platform, "libtessera.so")
    here = Path(__file__).resolve().parent
    places = [here]
    if here.name == "python" and here.parent.name == "bindings":
        places.extend((here.parent.parent / "build", here.parent.parent))
    for directory in places:
        if (directory / name).is_file():
            return directory / name
    raise FileNotFoundError(f"Place {name} beside tessera.py or set TESSERA_LIBRARY to its full path")


@lru_cache(maxsize=8)
def _load(path):
    if C.sizeof(_Film) != 40 or C.alignment(_Film) != 8 or C.sizeof(C.c_void_p) != 8:
        raise TesseraError("Tessera needs a 64-bit Python interpreter")
    lib = C.CDLL(os.fspath(path))

    def export(name, result, *args):
        f = getattr(lib, "tessera_" + name)
        f.argtypes = args
        f.restype = result
        return f

    u32, u64, size, ptr = C.c_uint32, C.c_uint64, C.c_size_t, C.c_void_p
    version = export("abi_version", u32)()
    if version != 1:
        raise TesseraError(f"Incompatible Tessera ABI {version}, expected version 1")
    export("open", C.c_int32, C.c_char_p, size, C.c_double, u32, u32, C.POINTER(_Film), ptr, size)
    export("render", C.c_int32, u64, C.c_double, ptr, size)
    export("render_frame", C.c_int32, u64, u64, u32, ptr, size)
    export("close", C.c_int32, u64)
    export("rt_last_trap_code", C.c_int32)
    export("rt_last_trap_msg", C.c_char_p)
    return lib


def _check(lib, result, message=None):
    if result == 1:
        return
    if result == 0:
        code = lib.tessera_rt_last_trap_code()
        detail = lib.tessera_rt_last_trap_msg() or b"Unknown error"
        raise TesseraError(f"Blood runtime error {code}. {detail.decode('utf-8', 'replace')}")
    reason = message.value.decode("utf-8", "replace") if message is not None else ""
    if result == -2:
        raise StudioRequired(reason or "This scene needs Tessera Studio")
    if result == -4:
        raise IndexError("Time falls outside the film")
    if result == -5:
        raise BufferError("The destination is too small")
    if result == -6:
        raise MemoryError(reason or "Could not allocate a Tessera film")
    if result == -3:
        raise TesseraError("Invalid or busy film")
    raise TesseraError(reason or f"Tessera error {result}")


def _index(name, value, low, high):
    if isinstance(value, bool):
        raise TypeError(f"{name} must be an integer")
    i = operator.index(value)
    if not low <= i <= high:
        raise ValueError(f"{name} must be between {low} and {high}")
    return i


def _encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def _atomic(path, write):
    path = Path(path)
    with tempfile.NamedTemporaryFile(mode="wb", dir=path.parent, delete=False) as out:
        temporary = Path(out.name)
        try:
            write(out)
            out.close()
            os.replace(temporary, path)
        except BaseException:
            out.close()
            temporary.unlink(missing_ok=True)
            raise
    return path


class Layer(dict):
    """An ordinary scene layer with chainable animation helpers."""

    def key(self, field: str, time: float, value: float, ease: str = "smooth") -> Layer:
        """Add a key at an absolute time in seconds. Ease controls the next interval."""
        self.setdefault("keys", []).append(dict(field=field, time=time, value=value, ease=ease))
        return self

    def sweep(self, field: str, start: float, end: float, a: float, b: float) -> Layer:
        """Move from a to b and back with a smooth turnaround."""
        if start >= end:
            raise ValueError("A sweep needs a positive duration")
        return (self.key(field, start, a, "sine")
                .key(field, (start + end) / 2, b, "sine")
                .key(field, end, a, "sine"))

    def bind(self, field: str, source: str, amount: float, *, rate=1, phase=0) -> Layer:
        self.setdefault("bindings", []).append(dict(field=field, source=source, amount=amount,
                                                   rate=rate, phase=phase))
        return self

    def point(self, x, y, z=0, *, target=False) -> Layer:
        """Append a point to the source or destination path, in units of radius."""
        self.setdefault("path2" if target else "path", []).extend((x, y, z))
        return self


class Scene(dict):
    """Editable JSON for Studio. Layer properties match the Tessera catalog."""

    def __init__(self, width=1280, height=720, *, duration=6, fps=60, **properties):
        super().__init__(width=width, height=height, duration=duration, fps=fps, **properties)
        self.setdefault("layers", [])

    def add(self, shape: str, **properties) -> Layer:
        """Append an element in front of existing artwork."""
        layer = Layer(shape=shape, **properties)
        self["layers"].append(layer)
        return layer

    def save(self, path) -> Path:
        """Write editable JSON. Studio-only effects are allowed."""
        data = _encode(self)
        return _atomic(path, lambda out: out.write(data))

    def render(self, **options) -> Film:
        """Compile a snapshot. Later changes to this scene do not affect the film."""
        return Film(self, **options)
def _source_bytes(source):
    if isinstance(source, dict):
        return _encode(source)
    if isinstance(source, (bytes, bytearray, memoryview)):
        return bytes(source)
    return Path(source).read_bytes()


def _png(stream, width, height, channels, pixels):
    """Stream plain sRGB rows in PNG chunks without a second image buffer."""
    def chunk(tag, data):
        stream.write(struct.pack(">I", len(data)))
        stream.write(tag)
        stream.write(data)
        stream.write(struct.pack(">I", zlib.crc32(data, zlib.crc32(tag))))

    stream.write(b"\x89PNG\r\n\x1a\n")
    chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6 if channels == 4 else 2, 0, 0, 0))
    chunk(b"sRGB", b"\x00")
    codec = zlib.compressobj(5)
    stride = width * channels
    for start in range(0, height * stride, stride):
        data = codec.compress(b"\x00") + codec.compress(pixels[start:start+stride])
        if data:
            chunk(b"IDAT", data)
    chunk(b"IDAT", codec.flush())
    chunk(b"IEND", b"")


class Film:
    """A seekable CPU renderer. Use with Film(path) as film to release it promptly.

    Source may be a path, scene or sequence dictionary, or raw JSON bytes.
    A frame is packed top to bottom in RGB or straight RGBA. Calls against
    one film are serialized. Separate films can render in parallel.
    """

    def __init__(self, source, *, scale=1.0, samples=1, detail=4, library=None):
        data = _source_bytes(source)
        samples = _index("samples", samples, 1, 4)
        detail = _index("detail", detail, 0, 4)
        scale = float(scale)
        if not .1 <= scale <= 4:
            raise ValueError("scale must be between 0.1 and 4")
        lib = self._lib = _load(_library_path(library))
        self._lock = threading.Lock()
        meta = self._meta = _Film()
        error = C.create_string_buffer(4096)
        result = lib.tessera_open(data, len(data), scale, samples, detail, C.byref(meta),
                                  error, C.sizeof(error))
        _check(lib, result, error)
        self._finalize = weakref.finalize(self, lib.tessera_close, meta.handle)

    @property
    def width(self) -> int:
        return self._meta.width

    @property
    def height(self) -> int:
        return self._meta.height

    @property
    def fps(self) -> int:
        return self._meta.fps

    @property
    def duration(self) -> float:
        return self._meta.duration

    @property
    def channels(self) -> int:
        return self._meta.channels

    @property
    def mode(self) -> str:
        return "RGBA" if self.channels == 4 else "RGB"

    @property
    def nbytes(self) -> int:
        return self._meta.bytes

    @property
    def closed(self) -> bool:
        return not self._finalize.alive

    def close(self):
        """Release native memory. Repeated calls are harmless."""
        with self._lock:
            if not self.closed:
                _check(self._lib, self._finalize())

    def __enter__(self) -> Film:
        if self.closed:
            raise ValueError("This film is closed")
        return self

    def __exit__(self, exc_type, exc_value, tb):
        self.close()

    def __copy__(self):
        raise TypeError("Open another film to make an independent renderer")

    def __deepcopy__(self, memo):
        return self.__copy__()

    def _rate(self, fps):
        return self.fps if fps is None else _index("fps", fps, 1, 240)

    def frame_count(self, fps=None) -> int:
        """Count samples with start time strictly before the film end."""
        rate = self._rate(fps)
        n = math.ceil(self.duration * rate)
        while n and (n - 1) / rate >= self.duration:
            n -= 1
        while n / rate < self.duration:
            n += 1
        return n

    def __len__(self):
        return self.frame_count()

    def _draw(self, command, args, into):
        if into is None:
            data = C.create_string_buffer(self.nbytes)
        else:
            view = memoryview(into)
            if view.readonly or not view.c_contiguous:
                raise BufferError("A writable C-contiguous buffer is required")
            if view.nbytes < self.nbytes:
                raise BufferError(f"Need {self.nbytes} bytes, got {view.nbytes}")
            target = view.cast("B")[:self.nbytes]
            data = (C.c_ubyte * self.nbytes).from_buffer(target)
        with self._lock:
            if self.closed:
                raise ValueError("This film is closed")
            _check(self._lib, command(self._meta.handle, *args, data, self.nbytes))
        return data.raw if into is None else target

    def at(self, seconds: float, *, into=None) -> bytes | memoryview:
        """Sample an arbitrary time. With into=, return a view of the written prefix."""
        t = float(seconds)
        if not 0 <= t < self.duration:
            raise IndexError(f"Time must fall in [0, {self.duration})")
        return self._draw(self._lib.tessera_render, (t,), into)

    def frame(self, index: int, *, fps=None, into=None) -> bytes | memoryview:
        """Draw an absolute frame at the project rate or a specified output rate."""
        rate = self._rate(fps)
        i = operator.index(index)
        if not 0 <= i < self.frame_count(rate):
            raise IndexError(f"Frame {i} is outside this film at {rate} fps")
        return self._draw(self._lib.tessera_render_frame, (i, rate), into)

    def frames(self, start=0, stop=None, *, fps=None, into=None):
        """Iterate [start, stop). Supplying into= reuses the same memory on each step."""
        rate = self._rate(fps)
        n = self.frame_count(rate)
        end = n if stop is None else _index("stop", stop, 0, n)
        for i in range(_index("start", start, 0, end), end):
            yield self.frame(i, fps=rate, into=into)

    def save(self, path, *, seconds=0.0) -> Path:
        """Write one RGB or RGBA PNG at the requested time in seconds."""
        pixels = self.at(seconds, into=bytearray(self.nbytes))
        return _atomic(path, lambda out: _png(out, self.width, self.height, self.channels, pixels))
