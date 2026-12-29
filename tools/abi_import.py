"""Build a Microsoft x64 import library for the public Tessera C functions."""

from pathlib import Path
import re
import subprocess
import tempfile


# Keep the import table small and stable across Blood runtime revisions.
PUBLIC = (
    "tessera_abi_version", "tessera_open", "tessera_render", "tessera_render_frame",
    "tessera_close", "tessera_rt_last_trap_code", "tessera_rt_last_trap_msg",
)


def windows_import_library(dll: Path, destination: Path | None = None) -> Path:
    """Supply tessera.lib even when the SDK linker emits just tessera.dll."""
    dll = Path(dll)
    if not dll.is_file():
        raise FileNotFoundError(dll)
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.[dD][lL][lL]", dll.name):
        raise ValueError(f"Expected a simple DLL filename, got {dll.name!r}")
    output = Path(destination) if destination else dll.with_suffix(".lib")
    if output.suffix.lower() != ".lib":
        raise ValueError(f"Expected a .lib output, got {output}")
    description = f"LIBRARY {dll.name}\nEXPORTS\n" + "".join(f"  {item}\n" for item in PUBLIC)
    with tempfile.TemporaryDirectory(dir=output.parent, prefix="tm-lib-") as workdir:
        work = Path(workdir)
        (work / "tessera.def").write_text(description, encoding="ascii")
        subprocess.run(["lld-link", "/lib", "/machine:x64", "/def:tessera.def", "/out:tessera.lib"],
                       cwd=work, check=True)
        result = work / "tessera.lib"
        data = result.read_bytes()
        if (not data.startswith(b"!<arch>\n") or dll.name.encode("ascii") not in data or
                any(f"__imp_{name}\0".encode("ascii") not in data for name in PUBLIC)):
            raise ValueError("Missing or incomplete Tessera x64 import table")
        result.replace(output)
    return output
