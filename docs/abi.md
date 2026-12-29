# Tessera from C and C++

Render a scene or a whole edit inside an application. The Blood library reads one UTF-8 `.tessera` document from memory. It prepares the scene once and writes each requested frame straight into a buffer you own. This is the native CPU renderer. It can run without a window or a graphics driver.

## Try a loop

Use the `native` folder in the package for your operating system and CPU. Run the commands there. The example creates or replaces `hello.tessera` and `hello.rgb`. Open the first in Studio to play the four-second loop. The second is frame 9 at 0.30 seconds, ready for a 640 × 360 RGB texture. Try changing `"skip"` from 70 to 35 in `hello.c` and running it again.

**macOS on Apple silicon**

```sh
clang -std=c11 -O2 hello.c -L. -ltessera -Wl,-rpath,@loader_path -o hello
./hello
```

**Linux on x86-64 or Arm64**

```sh
clang -std=c11 -O2 hello.c -L. -ltessera -Wl,-rpath,'$ORIGIN' -o hello
./hello
```

**Windows x64**

Use a Visual C++ x64 developer prompt with Clang available. Keep `tessera.dll` beside the executable. The import library `tessera.lib` is used when linking.

```powershell
clang -std=c11 -O2 -D_CRT_SECURE_NO_WARNINGS hello.c tessera.lib -o hello.exe
.\hello.exe
```

If FFmpeg is installed, you can turn the raw pixels into a PNG.

```sh
ffmpeg -f rawvideo -pixel_format rgb24 -video_size 640x360 -i hello.rgb -frames:v 1 still.png
```

## Use the renderer in a host

Copy `tessera.h` and the library for your platform. C++ consumers can include the same header. A host that loads symbols dynamically needs the C calling convention. The seven public functions and the field types in `tessera_film` are defined in `tessera.h`.

1. Check that `tessera_abi_version() == TESSERA_ABI_VERSION`. The current version is 1.
2. Call `tessera_open` with the bytes of a scene or sequence, the byte count excluding any NUL terminator, render settings, an unused `tessera_film` and a writable diagnostic buffer. Use `NULL, 0` to skip diagnostics. The input can be released as soon as the call returns.
3. On success allocate `film.bytes` bytes. This is `film.width * film.height * film.channels` after scaling. Reuse this memory across frames. The renderer writes from the top row down with no padding. Three channels mean RGB24, four mean straight RGBA8. An application expecting premultiplied alpha must multiply RGB by alpha before compositing.
4. Sample by time with `tessera_render(film.handle, seconds, pixels, capacity)` or by frame with `tessera_render_frame(film.handle, index, rate, pixels, capacity)`. Time starts at zero and must be less than `film.duration` seconds. Frames are zero-based. Use `film.fps` for the authored rate, or choose 1 to 240 fps for export. The frame call keeps edit boundaries precise across different source rates. Calls can seek in any order.
5. Call `tessera_close(film.handle)` once per successful open. The host still owns its pixel buffer. Copying `tessera_film` copies the same handle. It does not create another copy of the scene.

The renderer accepts `scale` from 0.1 to 4, `samples` from 1 to 4 per axis and `detail` from 0 to 4. Start with `1.0, 1, TESSERA_DETAIL_AUTO`. At two samples per axis the renderer evaluates four samples per pixel. Scale or sampling settings that exceed the memory or pixel limits are rejected at open time.

Keep all regions passed to a call valid, with disjoint writable buffers. A byte pointer may be null only with length zero. Keep the handle as a full 64-bit unsigned integer. Each open creates an independent renderer. Different handles can render in parallel. Serialize calls including close on any single handle. It can move between host threads. Keep the library loaded while the application is using its renderers.

## Results

Compare the result explicitly to `TESSERA_OK`. Negative values are errors too. After a negative render result the destination buffer is unchanged.

| Status | Meaning |
| --- | --- |
| `TESSERA_OK` (1) | Success. |
| `TESSERA_ABI_TRAP` (0) | The runtime refused a call. Inspect `tessera_rt_last_trap_code()` and copy `tessera_rt_last_trap_msg()` on the calling thread before the next API call. |
| `TESSERA_INVALID` (−1) | Read the UTF-8 diagnostic from `tessera_open`. Check the document and render settings. |
| `TESSERA_UNSUPPORTED` (−2) | A visible layer needs Studio, for example custom GLSL or a browser font. Try a PNG asset or built-in 3D lettering for portable scenes. |
| `TESSERA_HANDLE` (−3) | The handle is invalid, closed or in use. |
| `TESSERA_TIME` (−4) | Check time, frame number and frame rate. |
| `TESSERA_BUFFER` (−5) | Provide at least `film.bytes` bytes. |
| `TESSERA_ALLOCATION` (−6) | The runtime could not allocate another handle. |

## Building from the source checkout

Run `python3 tools/build.py --native` from the repository root with the documented Blood and Clang toolchain. The library lands in `build`. Copy the handwritten `bindings/c/tessera.h` and `bindings/c/hello.c` beside it to run the example. `build/tessera_generated.h` is for testing the ABI during the build.

Run `python3 tests/abi.py` to compile a fresh library and CLI in a temporary directory, compare a C11 client with the generated declarations, check C++ inclusion and compare actual RGB and RGBA frames to the CLI. To test a packaged library with a C toolchain alone, use `python3 tests/abi.py --library PATH`. The optional `--header PATH` takes the compiler-generated header and `--cli PATH` enables the frame comparison.
