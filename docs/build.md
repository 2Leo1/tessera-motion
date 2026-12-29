# Build Tessera from source

Start in the root of a trusted Tessera checkout or extracted source archive. It contains `workspace.blood`, `engine/`, `studio/` and `tools/`. The build uses Python 3.12+ with its standard library, Blood 0.0.26 and LLVM. Building requires neither Git nor npm. Only the optional browser checks below use npm.

For a ready-made browser SDK and runnable projects, see the [Developer Kit](kit.md). For just the command-line renderer, `python3 tools/platform_build.py --bootstrap` downloads and verifies a temporary SDK, tests the host build and writes it to `build/`. See [platforms](platforms.md) for supported hosts, offline archives and Windows setup.

## Choose a compiler

1. Download your host archive and `SHA256SUMS.txt` from the [anomalyco/blood v0.0.26 release](https://github.com/anomalyco/blood/releases/tag/v0.0.26). Check the archive against the published digest. Use the compiler archive, which includes the matching standard library. The [workspace](../workspace.blood) pins this exact version.
2. Extract into a fresh directory, keeping the compiler, `std-store` and `share` together. Read the [Blood skill for this release](https://github.com/anomalyco/blood/blob/v0.0.26/skills/blood/SKILL.md) before editing Blood code. The Unix archive includes it at `share/skill/SKILL.md`.
3. Put the compiler directory on `PATH` for this shell. The following POSIX shell example assumes the macOS Arm archive is in Downloads. On Linux use the `linux-x86_64` or `linux-arm64` archive instead.

```sh
sdk="$HOME/tools/blood-0.0.26"
mkdir -p "$sdk"
tar -xzf "$HOME/Downloads/blood-0.0.26-macos-arm64.tar.gz" -C "$sdk"
export PATH="$sdk:$PATH"
export BLOOD_TOOLCHAIN=local
blood --version
```

Expect `blood 0.0.26`. Keep compiler state outside the checkout. If you override `BLOOD_DB` or `BLOOD_CACHE_DIR`, use separate writable directories outside this source tree.

On Windows, follow the [upstream Windows guide](https://github.com/anomalyco/blood/blob/v0.0.26/docs/windows-bootstrap.md). Use an x64 Visual C++ developer prompt with the Windows SDK, Clang and `lld-link`. Use `python` and `build\tessera.exe` in the commands below. Where the POSIX examples group a directory change in parentheses, run the inner command in that folder, then return to the root.

## Build the editor, CLI and native library

Native builds need Clang 16+ and the host linker. The [WebAssembly target](https://github.com/anomalyco/blood/blob/v0.0.26/docs/targets.md) needs Clang with the `wasm32` target and `wasm-ld`. When both are on `PATH` you can usually go straight to the build.

On Apple silicon, keep Xcode Command Line Tools for the native executable and use Homebrew LLVM and LLD for WebAssembly. Adjust these paths to match the installed tools.

```sh
export BLOOD_CC=/usr/bin/clang
export BLOOD_WASM_CC=/opt/homebrew/opt/llvm/bin/clang
export BLOOD_WASM_LD=/opt/homebrew/bin/wasm-ld
```

The [build script](../tools/build.py) selects `BLOOD_WASM_CC` for the web step only. It also checks the standard Homebrew LLVM locations. On Linux, paths such as `/usr/lib/llvm-18/bin/clang` and `/usr/lib/llvm-18/bin/wasm-ld` work with versioned installations. Give each variable the full path to its executable.

```sh
python3 tools/build.py --native
```

Open `build/Tessera.html` directly in a modern browser. The build also writes `build/tessera.js` for [web hosts](engine.md), `build/engine.wasm` for kernel tests and `build/tessera` for CPU rendering. The JS library already contains the WebAssembly bytes. For [Python](python.md) and [C](abi.md) hosts, the native step also builds `libtessera.dylib`, `libtessera.so` or `tessera.dll` with its import library, plus `build/tessera_generated.h` for compatibility tests.

The portable HTML also embeds a small [Blood decoder](../engine/library/library.blood) built as `build/library.wasm`. It expands the rendering kernel once at startup. The first example is ready to open immediately. Other examples are compressed individually when that saves space. Browsing poster thumbnails needs no scene decoding. Previewing a card or opening a project decodes its scene on demand. All of this works offline. The standalone `tessera.js` SDK embeds the original kernel and has no gallery dependency.

- Omit `--native` for a web-only build.
- Use `--skip-wasm` to reuse both `build/engine.wasm` and `build/library.wasm` after a web-only edit. Rebuild normally after changing Blood code or the catalog.
- To reproduce the kernel step in `engine/`, set `BLOOD_CC` to the WebAssembly compiler for that command and run `blood build tessera --target wasm32-unknown --emit cdylib --opt s -o ../build/engine.wasm`. The `s` optimization targets size.
- To reproduce the decoder step in `engine/library/`, use the same WebAssembly toolchain and run `blood build packlib --target wasm32-unknown --emit cdylib --opt z -o ../../build/library.wasm`. Rebundle with `python3 tools/build.py --skip-wasm` from the root after either command.

The build checks [catalog.json](../catalog.json) against the generated Blood module. If you edit the catalog, run `python3 tools/catalog.py` before rebuilding.

## Render a first frame

Run from the root. The generator replaces `polar.tessera` in its own directory. Choose an unused filename for the still.

```sh
(cd examples/blood/hello && blood run --offline)
./build/tessera validate examples/blood/hello/polar.tessera
./build/tessera frame examples/blood/hello/polar.tessera build/still.png --time 1.25
```

Expect a 1920 × 1080 PNG. For a program that renders without the CLI, see [the engine guide](engine.md).

## Verify your build

The first four commands use Blood and Python. The last uses Node.js 20+ with no npm packages.

```sh
(cd engine && blood test --release)
(cd engine && blood check && blood lint)
python3 tests/native.py build/tessera
python3 tests/doc_examples.py --blood-only
node tests/kernel.cjs
```

Browser checks use local Playwright and PNG tooling. The install steps below need network access on a fresh machine. The documentation test opens the example pages offline and compares the frame on the software canvas with the Blood PNG. Run it only on a trusted tree. It compiles selected code blocks straight from the checked-in guides.

```sh
npm install --prefix . --no-save --no-audit --ignore-scripts --no-package-lock playwright@1.66.1 pngjs@7.0.0
node node_modules/playwright/cli.js install chromium
python3 tests/doc_examples.py
python3 tools/verify.py --no-video
```

The [gallery test](../tests/library.cjs) in this suite checks that both WebAssembly modules have zero imports, compares every example with the source files, verifies that the editor reuses decoded scenes and opens an interactive export without WebGL. Run `node tests/library.cjs chromium` to check just the portable runtime.

For other browsers install `firefox` and `webkit` with the same Playwright CLI. Pass `--browser webkit` to the documentation test or `--all` to the [verification runner](../tools/verify.py). Some Studio checks require WebGL 2. Omit `--no-video` when FFmpeg and ffprobe are available for [film export tests](film.md).
