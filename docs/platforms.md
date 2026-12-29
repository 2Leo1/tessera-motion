# Native builds

Download a [release package](../README.md#get-started) and extract the entire folder. Each platform package includes a desktop window, the portable editor, a command-line renderer, examples and the C and Python interfaces. The command-line renderer draws procedural scenes without a browser, a graphics card or an installed Blood SDK. Use Studio when a scene depends on GPU-only features such as GLSL.

## Open Studio

- [Windows x64](../desktop/windows/README.md) runs `TesseraStudio.exe` with the WebView2 Runtime.
- [macOS on Apple silicon](../desktop/macos/README.md) runs `Tessera Studio.app` with the system WebKit.
- [Linux](../desktop/linux/README.md) runs `./tessera-studio` with GTK 3 and WebKitGTK 4.1. On systems with restricted user namespaces, the launcher may offer to open the local editor in your browser.

The HTML editor in each package opens directly as a file. You can use it even if your system blocks an unsigned app. The Mac app has an ad hoc signature and no notarization. Windows builds have no publisher certificate.

## Choose a command-line build

| Target | Build and test host | Running the binary |
|---|---|---|
| `linux-x86_64` | Ubuntu 24.04 x64 | x86-64 Linux with glibc 2.36 or newer |
| `linux-arm64` | Ubuntu 24.04 Arm | AArch64 Linux with glibc 2.36 or newer |
| `macos-arm64` | macOS 15 on Apple silicon | Apple silicon, macOS 15 or newer |
| `windows-x86_64` | Windows Server 2025 x64 | x64 Windows with UCRT and the Visual C++ v14 runtime |

Both Linux builds use [DT_RELR relocations](https://github.com/bminor/glibc/blob/glibc-2.36/NEWS#L8-L16). On older glibc systems, build from source on the target distribution. On Windows, a missing `VCRUNTIME140.dll` can be resolved with the official [Microsoft Visual C++ x64 Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist?view=msvc-170). Blood links [the dynamic C runtime](https://github.com/anomalyco/blood/blob/v0.0.26/compiler/drive_core/link_policy.blood#L1678-L1713) and classifies [Windows support as experimental](https://github.com/anomalyco/blood/blob/v0.0.26/docs/windows-bootstrap.md). The Mac CLI has an ad hoc linker signature. These developer builds have no notarization or organizational certificate.

On Linux or macOS, extract the `.tar.gz` to preserve executable permissions. For example, with the Linux x64 release package, run

```sh
tar -xzf Tessera-0.1.0-linux-x86_64.tar.gz
cd Tessera
./tessera validate examples/02-china-blue.tessera
./tessera frame examples/02-china-blue.tessera still.png --time 2.75
```

In PowerShell, open the extracted `Tessera` folder.

```powershell
.\tessera.exe validate examples/02-china-blue.tessera
.\tessera.exe frame examples/02-china-blue.tessera still.png --time 2.75
```

Give PNG files and frame sequences an output path. When consuming raw RGB24 on Windows, use a binary pipe such as Python's `subprocess` stream to avoid text conversion by older shells.

## Build and test locally

Run from the root of this repository with Python 3.12+, Clang 16+ and host linker tools. On Windows, open an x64 Visual C++ developer prompt with the Windows SDK installed and put Clang and `lld-link` on `PATH`. The upstream [Blood compiler archives](https://github.com/anomalyco/blood/releases/tag/v0.0.26) have their own CPU requirements. The script sets [BLOOD_CPU](https://github.com/anomalyco/blood/blob/v0.0.26/docs/blood-defaults.md#cpu) to `generic` when compiling the Linux and Windows executables, and to `apple-m1` for macOS.

```sh
python3 tools/platform_build.py --bootstrap
```

Use `python` in place of `python3` on Windows if needed. The command downloads one pinned SDK into a temporary directory, verifies its SHA-256 before extraction and cleans it up afterward. It leaves shell profiles and the system `PATH` untouched. The SDK and its standard library remain adjacent. Native tests run in release mode, followed by `blood check`, `blood lint`, the build and end-to-end CLI checks. A successful build writes the executable, `orbit.tessera`, `preview.png` and a checksum manifest to `build/`.

- Omit `--bootstrap` to use an installed `blood 0.0.26`.
- Use `--archive PATH` to verify and install a locally cached official archive for this run.
- Use `--output DIRECTORY` for an independent build directory.
- Add `--wasm` to compile the web kernel and run the Node test. This needs Node 20+, a WebAssembly-capable Clang and `wasm-ld`. The environment variables `BLOOD_WASM_CC` and `BLOOD_WASM_LD` can point to those tools separately from the native compiler.

The normalized Unix archive preserves permissions and omits machine-specific ownership and modification times. The manifest records the compiler and actual test environment. The build also runs the [C](abi.md) and [Python](python.md) interfaces against the compiled library and compares their output to the CLI. The corresponding library is `libtessera.dylib`, `libtessera.so` or `tessera.dll` with `tessera.lib`. Runner images and linkers change over time, so compare executable checksums against the manifest from the same build.

## Manual verification on GitHub

[The workflow](../.github/workflows/portable.yml) runs only on manual dispatch. The four jobs run on separate [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). The Linux x64 job also builds and tests the WebAssembly kernel. Standard repository Actions usage applies. The workflow retains artifacts for seven days and publishes no release.

```sh
gh workflow run portable.yml --ref main
gh run list --workflow portable.yml --limit 3
```

For one platform, add `-f target=windows-x86_64` or another target from the table. Add `-f studio=true` to test the checked-in `portable/Tessera.html` in a browser after the native tests on Windows, Linux x64 and macOS. This optional step needs `tests/desktop.cjs` and the HTML file on the selected branch. The Linux Arm job runs the native test suite only. The default dispatch skips all browser tests.

The [desktop runner](../tools/platform_studio.py) puts Playwright 1.66.1, pngjs 7.0.0 and the npm cache in a temporary directory on the runner. It prefers installed Chrome and downloads Playwright Chromium when Chrome is unavailable. The screenshot `desktop.png` is included in each successful desktop artifact. To reproduce locally with Node.js and npm installed, run `python3 tools/platform_studio.py`. Optionally set `TESSERA_CHROME` to the absolute path of a Chrome executable.

Use the resulting run identifier in the next commands.

```sh
gh run watch RUN_ID --exit-status
gh run download RUN_ID -D artifacts/RUN_ID
python3 tests/native_artifacts.py artifacts/RUN_ID --all
```

Omit `--all` for a single platform. Pass `--commit FULL_SHA` to check the exact revision. The verifier checks the binary format and architecture, every recorded checksum, Unix archive permissions and the same frame rendered at 1.25 seconds on each host. It prints the largest and mean absolute RGB differences and fails if the mean exceeds one 8-bit channel value. No downloaded executable runs during this verification.

For a separate local smoke test of a trusted build, run `python3 tests/native.py build/tessera` or `python tests/native.py build\tessera.exe`. This compares six independently requested frames with the PNG sequence and raw RGB24 stream, validates exact color bytes and tests Unicode paths, bad inputs and overwrite protection.
## Package a release

Use the [native](../.github/workflows/portable.yml) and [desktop](../.github/workflows/desktop.yml) workflows on the same commit, with all four targets. The desktop jobs build the platform windows against the checked-in editor. An Ubuntu job reporting `SKIP GTK renderer` tested the local fallback dialog and file URI only. Check the job output before describing platform coverage.

After both runs succeed, set `NATIVE_RUN` and `WINDOW_RUN` to their run IDs. Run the following in a clean checkout of that exact commit with Python 3.12 or newer and the GitHub CLI. Use trusted runs only. The manifests verify integrity and matching revisions, they cannot establish authorship.

```sh
rev=$(git rev-parse HEAD)
gh run download "$NATIVE_RUN" -D "artifacts/$NATIVE_RUN"
gh run download "$WINDOW_RUN" -D "artifacts/$WINDOW_RUN"
python3 tests/native_artifacts.py "artifacts/$NATIVE_RUN" --all --commit "$rev"
python3 tests/package_release.py "artifacts/$NATIVE_RUN" --desktop "artifacts/$WINDOW_RUN" --commit "$rev"
python3 tools/package_release.py "artifacts/$NATIVE_RUN" --desktop "artifacts/$WINDOW_RUN" --commit "$rev" --output dist/packages
```

The package test creates two sets of archives and compares their hashes. The final command writes four platform packages, a portable ZIP, a file inventory and checksums. The [Developer Kit](kit.md) is built separately.
