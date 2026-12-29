# Tessera Studio on Windows x64

Extract the complete archive. Double-click `TesseraStudio.exe`, keeping `Tessera.html` and `WebView2-Notices.txt` beside it. The window uses the installed [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). If the runtime is missing, open `Tessera.html` in a recent browser. The desktop app does not download an installer.

Use **Ctrl+O** or drag a `.tessera` file into Studio. Press **Ctrl+S** and choose a destination. **Ctrl+E** opens the export panel. A save is acknowledged when Windows finishes the download. Canceling the save dialog leaves the edited project marked as unsaved. Local preferences and recovery data are stored under `%LOCALAPPDATA%\Tessera\Studio\WebView2`. A regular browser has its own separate profile.

## Build from source

Start a Visual Studio x64 developer prompt with a recent Windows SDK and Python 3.12+. From the repository root, run

```cmd
python desktop\windows\build.py --studio portable\Tessera.html --output build --self-test
```

The build verifies a pinned [Microsoft WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3650.58), statically links the x64 loader and copies its license and notices alongside the executable. Use `--sdk-file PATH` for a local copy of that NuGet package. The window and the portable page are separate files. The app reads the page beside the executable and [supplies the entire response in memory](https://learn.microsoft.com/microsoft-edge/webview2/how-to/webresourcerequested). It uses no web server. The desktop interface exposes no file-reading or messaging object to scripts.

The self-test needs an installed Evergreen Runtime. It opens a temporary window under a Unicode directory in a fresh profile, imports an in-memory File through the drop handler, verifies pixels at two times, saves the project and PNG through the real download handler, checks acknowledgement and tests the navigation block. Python reads the project and inspects the PNG samples and the actual window capture. The capture is retained as `build\windows-desktop.png`. This unattended test uses fixed destinations in an empty test directory in place of interacting with Windows file dialogs. Check the dialogs separately by opening, saving and canceling an edit manually.
