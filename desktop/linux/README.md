# Tessera Studio on Linux

The GTK3 window runs the offline editor with the system WebKitGTK 4.1 engine. Keep `tessera-studio`, `Tessera.html` and `Tessera.png` together. Launch `./tessera-studio` from the extracted directory. The window checks that the editor matches the packaged version. After an update, extract all three files together.

- Press **Ctrl+O** to open a project, or drop a `.tessera` file into the window.
- Press **Ctrl+S** and choose a destination. Cancelling leaves your changes marked as unsaved.
- **F11** toggles the full screen. **Ctrl+W** and **Ctrl+Q** request a close.
- Use **Export** to write a still, a sequence or a movie. Video codecs and WebGL support depend on the installed WebKit and graphics stack.

На Linux открой `tessera-studio` из распакованного архива. Оставь рядом `Tessera.html` и `Tessera.png`. Если система ограничивает запуск песочницы WebKit, выбери **Открыть в браузере** или открой `Tessera.html` напрямую. Интернет для работы с проектами не нужен.

## Runtime

The window needs GTK 3 and WebKitGTK 4.1 version 2.40 or later. Debian and Ubuntu package WebKit as `libwebkit2gtk-4.1-0`. The app uses the system WebKit [sandbox](https://webkitgtk.org/reference/webkit2gtk/stable/method.WebContext.set_sandbox_enabled.html). Some distributions, including [Ubuntu 24.04](https://documentation.ubuntu.com/release-notes/24.04/#unprivileged-user-namespace-restrictions), restrict user namespaces for unprofiled applications. If the restriction is detected or WebKit is missing, the window offers to open the adjacent local file in your browser. You can also open `Tessera.html` directly on a desktop without GTK. The CLI remains independent of these libraries.

The editor loads from memory with a [content security policy](https://webkitgtk.org/reference/webkit2gtk/stable/property.WebView.default-content-security-policy.html). Its origin identifies local preferences and drafts. The window blocks remote navigation, pop-ups and permission requests. Studio uses the native [file picker](https://webkitgtk.org/reference/webkit2gtk/stable/signal.WebView.run-file-chooser.html). Downloads finish in a private staging directory on the selected filesystem before replacing the destination. Keep a saved project when moving between the app and your browser, which use separate storage.

## Build and verify

Run from the root of the source tree. Build dependencies include Python 3, a GNU C11 compiler, pkg-config, GTK 3 and WebKitGTK 4.1 development headers. On Debian or Ubuntu, install `gcc libc6-dev pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev`. A virtual test display also needs `xvfb xauth dbus-x11 fonts-dejavu-core`.

```sh
python3 desktop/linux/build.py --studio portable/Tessera.html --output build
./build/tessera-studio
```

For automated testing on a headless Linux machine, run the following.

```sh
xvfb-run -a dbus-run-session -- python3 desktop/linux/build.py --self-test
```

The self-test uses an ephemeral profile and its own temporary directory. It checks the rendered gallery, opens a local project with a UTF-8 filename, edits it, cancels and retries a save, compares the complete saved document, checks PNG colors and tests a file drop. A screenshot is written to `build/linux-desktop.png` when the display supports capture. The packaged binary can also run the checks directly with `./build/tessera-studio --self-test`.

The binary returns 77 when the system's namespace policy requires the portable fallback and its prompt and local file URI have been verified. In that case, add `--allow-portable` to the Python build command only when a browser check is planned separately. The test log explicitly marks the GTK renderer as skipped.
