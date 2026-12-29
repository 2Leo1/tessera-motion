# Tessera Studio on macOS

Extract `Tessera Studio.app` and open it on an Apple silicon Mac running macOS 15 or later. Open a `.tessera` file with the app or press **⌘O**. Press **⌘S** to choose where to save a project. Press **⌘E** to export. The app has an ad hoc signature and is not notarized. If macOS prevents opening it, use `Tessera.html` in a browser.

Распакуй приложение **Tessera Studio**. Команда **⌘O** открывает проект, **⌘S** сохраняет его в выбранное место, **⌘E** открывает экспорт. Для запуска нужен Mac с процессором Apple и macOS 15 или новее. Если система блокирует запуск приложения, открой `Tessera.html` в браузере.

## Build and check

From the repository root with Xcode Command Line Tools and Python 3.12 or later, run

```sh
python3 desktop/macos/build.py --studio portable/Tessera.html --output build --self-test
```

The host uses AppKit and the system WebKit. It opens the bundled editor with [read access to that file](https://developer.apple.com/documentation/webkit/wkwebview/loadfileurl(_:allowingreadaccessto:)). [WKDownloadDelegate](https://developer.apple.com/documentation/webkit/wkdownloaddelegate) writes each export to a temporary file before replacing the chosen destination. No web server is required.

The self-test launches the signed app with a temporary profile. It verifies frame positions by reading rendered pixels, exercises cancel and replace with automated destinations, reopens saved JSON, and inspects the PNG exported by the editor. Codec choices depend on system WebKit. Save projects before switching between Studio and a browser. Each keeps its own recovery data.
