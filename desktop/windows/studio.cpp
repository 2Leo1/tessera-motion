// Tessera's Windows adapter. The editor and renderer are the portable build.
// All communication is one way. No native object, file API or message bridge
// is exposed to scripts.
#include "native.h"
#include "selftest.h"

namespace {
constexpr auto home = L"https://studio.tessera.invalid/";
constexpr auto testPage = L"https://studio.tessera.invalid/#teststillen";
constexpr auto disallowed = L"https://navigation-test.invalid/";
constexpr auto headers =
    L"Content-Type: text/html; charset=utf-8\r\n"
    L"Cache-Control: no-store\r\n"
    L"X-Content-Type-Options: nosniff\r\n"
    L"Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; "
    L"style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; "
    L"object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; "
    L"frame-src 'none'; frame-ancestors 'none'\r\n";
constexpr UINT pickDestination = WM_APP + 1;
constexpr UINT finishDownload = WM_APP + 2;
constexpr UINT confirmClose = WM_APP + 3;
constexpr UINT fatal = WM_APP + 4;
constexpr UINT quit = WM_APP + 5;
constexpr UINT clockId = 1;
constexpr UINT probeId = 2;

enum class Step { inactive, ready, open, pixels, capture, save, confirmSave, png, submit,
                  confirmExport, navigate, blocked, complete };

struct Download {
    ComPtr<ICoreWebView2DownloadStartingEventArgs> args;
    ComPtr<ICoreWebView2Deferral> hold;
    ComPtr<ICoreWebView2DownloadOperation> operation;
    EventRegistrationToken changed{};
    bool watching = false;
    bool signaled = false;
};

class Studio {
    HWND window = nullptr;
    fs::path directory, profile, testRoot;
    std::vector<BYTE> page;
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> web;
    ComPtr<ICoreWebView2WebResourceResponse> blocked;
    Download transfer;
    bool testing = false, started = false, loaded = false, checking = false;
    bool ending = false, failed = false, waiting = false, feedback = false;
    Step step = Step::inactive;
    int delivered = 0;
    unsigned ticks = 0;
    int status = 0;

    static LRESULT CALLBACK route(HWND hwnd, UINT id, WPARAM w, LPARAM l) {
        auto app = reinterpret_cast<Studio*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
        if (id == WM_NCCREATE) {
            app = static_cast<Studio*>(reinterpret_cast<CREATESTRUCTW*>(l)->lpCreateParams);
            app->window = hwnd;
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));
        }
        return app ? app->receive(id, w, l) : DefWindowProcW(hwnd, id, w, l);
    }

    void note(const char* label, HRESULT hr = S_OK) {
        if (!testing || testRoot.empty()) return;
        std::ofstream log(testRoot / L"status.txt", std::ios::app);
        log << label << " | stage " << static_cast<int>(step)
            << " | 0x" << std::hex << static_cast<unsigned long>(hr) << "\n";
    }

    void reject(const char* label, HRESULT hr = E_FAIL) {
        if (failed || ending) return;
        failed = true;
        status = 2;
        note(label, hr);
        PostMessageW(window, fatal, 0, 0);
    }

    bool trusted() {
        native::Text url;
        if (!web || FAILED(web->get_Source(&url.value))) return false;
        return std::wstring_view(url.get()) == (testing ? testPage : home);
    }

    void layout() {
        if (!controller) return;
        RECT rect{};
        GetClientRect(window, &rect);
        const BOOL active = !IsIconic(window) && rect.right > 0 && rect.bottom > 0;
        if (active) controller->put_Bounds(rect);
        controller->put_IsVisible(active);
    }

    void start() {
        HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, profile.c_str(), nullptr,
            Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
                [this](HRESULT error, ICoreWebView2Environment* env) -> HRESULT {
                    if (ending) return S_OK;
                    if (FAILED(error) || !env) {
                        reject("No WebView2 Runtime or profile access", error);
                        return S_OK;
                    }
                    environment = env;
                    HRESULT result = env->CreateCoreWebView2Controller(window,
                        Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                            [this](HRESULT code, ICoreWebView2Controller* ctrl) -> HRESULT {
                                if (ending) return S_OK;
                                if (FAILED(code) || !ctrl) reject("WebView2 controller", code);
                                else {
                                    controller = ctrl;
                                    const HRESULT set = configure();
                                    if (FAILED(set)) reject("WebView2 setup", set);
                                }
                                return S_OK;
                            }).Get());
                    if (FAILED(result)) reject("Create controller", result);
                    return S_OK;
                }).Get());
        if (FAILED(hr)) reject("Create WebView2 Runtime", hr);
    }

    HRESULT serve(ICoreWebView2WebResourceRequestedEventArgs* args) {
        // Never translate a request path into a file-system path. Only the
        // specific top-level editor document gets the bytes read at startup.
        ComPtr<ICoreWebView2WebResourceRequest> request;
        native::Text name;
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT kind{};
        if (FAILED(args->get_Request(&request)) || !request ||
            FAILED(request->get_Uri(&name.value)) || FAILED(args->get_ResourceContext(&kind)))
            return args->put_Response(blocked.Get());
        const std::wstring_view uri(name.get());
        if (uri.find(L"blob:https://studio.tessera.invalid/") == 0) return S_OK;
        if (kind != COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT ||
            (uri != home && !(testing && uri == testPage))) return args->put_Response(blocked.Get());

        ComPtr<IStream> stream;
        stream.Attach(SHCreateMemStream(page.data(), static_cast<UINT>(page.size())));
        ComPtr<ICoreWebView2WebResourceResponse> output;
        if (!stream || FAILED(environment->CreateWebResourceResponse(
                stream.Get(), 200, L"OK", headers, &output)) || FAILED(args->put_Response(output.Get()))) {
            reject("Read bundled HTML");
            return args->put_Response(blocked.Get());
        }
        return S_OK;
    }

    HRESULT navigation(ICoreWebView2NavigationStartingEventArgs* args) {
        native::Text url;
        if (SUCCEEDED(args->get_Uri(&url.value))) {
            const std::wstring_view uri(url.get());
            if (!started && (uri == home || (testing && uri == testPage))) {
                started = true;
                return S_OK;
            }
            if (testing && step == Step::blocked && uri == disallowed) {
                if (FAILED(args->put_Cancel(TRUE))) reject("Could not block remote navigation");
                else {
                    step = Step::complete;
                    note("Remote navigation refused");
                }
                return S_OK;
            }
        }
        return args->put_Cancel(TRUE);
    }

    HRESULT configure() {
#define REQUIRE(call) do { const HRESULT checked = (call); if (FAILED(checked)) return checked; } while (0)
        REQUIRE(controller->get_CoreWebView2(&web));
        ComPtr<ICoreWebView2Settings> settings;
        REQUIRE(web->get_Settings(&settings));
        REQUIRE(settings->put_AreHostObjectsAllowed(FALSE));
        REQUIRE(settings->put_IsWebMessageEnabled(FALSE));
        REQUIRE(settings->put_AreDefaultContextMenusEnabled(FALSE));
        REQUIRE(settings->put_AreDefaultScriptDialogsEnabled(FALSE));
        REQUIRE(settings->put_AreDevToolsEnabled(FALSE));
        REQUIRE(settings->put_IsStatusBarEnabled(FALSE));
        REQUIRE(settings->put_IsZoomControlEnabled(FALSE));
        REQUIRE(settings->put_IsBuiltInErrorPageEnabled(FALSE));
        ComPtr<ICoreWebView2Settings3> keys;
        REQUIRE(settings.As(&keys));
        REQUIRE(keys->put_AreBrowserAcceleratorKeysEnabled(FALSE));
        ComPtr<ICoreWebView2Controller4> drag;
        if (SUCCEEDED(controller.As(&drag))) REQUIRE(drag->put_AllowExternalDrop(TRUE));
        ComPtr<ICoreWebView2Controller2> background;
        if (SUCCEEDED(controller.As(&background)))
            background->put_DefaultBackgroundColor(COREWEBVIEW2_COLOR{255, 24, 26, 30});

        EventRegistrationToken token{};
        REQUIRE(environment->CreateWebResourceResponse(
            nullptr, 403, L"Offline", L"Content-Length: 0\r\nCache-Control: no-store\r\n", &blocked));
        REQUIRE(web->AddWebResourceRequestedFilter(L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL));
        REQUIRE(web->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(
            [this](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
                return serve(args);
            }).Get(), &token));
        REQUIRE(web->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [this](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
                return navigation(args);
            }).Get(), &token));
        REQUIRE(web->add_FrameNavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
                return args->put_Cancel(TRUE);
            }).Get(), &token));
        REQUIRE(web->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) {
                return args->put_Handled(TRUE);
            }).Get(), &token));
        REQUIRE(web->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>(
            [this](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) {
                return permission(args);
            }).Get(), &token));
        REQUIRE(web->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [this](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
                if (!started || loaded || ending) return S_OK;
                BOOL ok = FALSE;
                if (FAILED(args->get_IsSuccess(&ok)) || !ok || !trusted()) {
                    reject("Bundled page navigation");
                    return S_OK;
                }
                loaded = true;
                KillTimer(window, clockId);
                controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                if (testing) {
                    note("Studio document loaded");
                    step = Step::ready;
                    SetTimer(window, clockId, 45000, nullptr);
                    SetTimer(window, probeId, 120, nullptr);
                }
                return S_OK;
            }).Get(), &token));
        ComPtr<ICoreWebView2_4> downloads;
        REQUIRE(web.As(&downloads));
        REQUIRE(downloads->add_DownloadStarting(Callback<ICoreWebView2DownloadStartingEventHandler>(
            [this](ICoreWebView2*, ICoreWebView2DownloadStartingEventArgs* args) {
                return beginSave(args);
            }).Get(), &token));
        layout();
        return web->AddScriptToExecuteOnDocumentCreated(
            L"if(self===top && location.origin==='https://studio.tessera.invalid') window.__TesseraDesktop=1;",
            Callback<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>(
                [this](HRESULT hr, LPCWSTR) -> HRESULT {
                    if (ending) return S_OK;
                    if (FAILED(hr)) reject("Desktop flags", hr);
                    else {
                        const HRESULT result = web->Navigate(testing ? testPage : home);
                        if (FAILED(result)) reject("Open Studio", result);
                    }
                    return S_OK;
                }).Get());
#undef REQUIRE
    }
    HRESULT permission(ICoreWebView2PermissionRequestedEventArgs* args) {
        // A PNG or movie completes asynchronously, after the click that
        // requested it. WebView2 can classify it as a second automatic
        // download. Permit this only for the local Studio origin and only
        // for this request. Each file still goes through beginSave and the
        // user's Save dialog. No file-system or other permission is granted.
        COREWEBVIEW2_PERMISSION_KIND kind{};
        native::Text url;
        ComPtr<ICoreWebView2PermissionRequestedEventArgs3> once;
        const bool transient = SUCCEEDED(args->QueryInterface(IID_PPV_ARGS(&once))) &&
                               SUCCEEDED(once->put_SavesInProfile(FALSE));
        bool allow = false;
        if (SUCCEEDED(args->get_PermissionKind(&kind)) &&
            kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS &&
            transient && loaded && !ending && !transfer.operation && trusted() &&
            SUCCEEDED(args->get_Uri(&url.value))) {
            const std::wstring_view origin(url.get());
            allow = origin == L"https://studio.tessera.invalid" || origin == home ||
                    (testing && origin == testPage) ||
                    origin.find(L"blob:https://studio.tessera.invalid/") == 0;
        }
        note(allow ? "Download permission for local document" : "Denied permission kind",
             static_cast<HRESULT>(kind));
        return args->put_State(allow ? COREWEBVIEW2_PERMISSION_STATE_ALLOW :
                                      COREWEBVIEW2_PERMISSION_STATE_DENY);
    }

    HRESULT beginSave(ICoreWebView2DownloadStartingEventArgs* args) {
        note("DownloadStarting");
        // WebView2 callbacks run on the window thread. Return to the message
        // pump before showing a native modal dialog, using a deferral to keep
        // the download pending until the user has chosen the path.
        if (ending || transfer.operation || !trusted()) return args->put_Cancel(TRUE);
        ComPtr<ICoreWebView2DownloadOperation> operation;
        native::Text url;
        if (FAILED(args->get_DownloadOperation(&operation)) || !operation ||
            FAILED(operation->get_Uri(&url.value)) ||
            std::wstring_view(url.get()).find(L"blob:https://studio.tessera.invalid/") != 0 ||
            FAILED(args->put_Handled(TRUE)) || FAILED(args->GetDeferral(&transfer.hold))) {
            PostMessageW(window, finishDownload, FALSE, E_ACCESSDENIED);
            return args->put_Cancel(TRUE);
        }
        transfer.operation = operation;
        transfer.args = args;
        PostMessageW(window, pickDestination, 0, 0);
        return S_OK;
    }

    void stateChanged(ICoreWebView2DownloadOperation* sender) {
        COREWEBVIEW2_DOWNLOAD_STATE state{};
        if (sender != transfer.operation.Get() || transfer.signaled) return;
        const HRESULT hr = sender->get_State(&state);
        if (SUCCEEDED(hr) && state == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS) return;
        transfer.signaled = true;
        if (testing && state == COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED) {
            COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON reason{};
            if (SUCCEEDED(sender->get_InterruptReason(&reason)))
                note("Download interrupted, reason", static_cast<HRESULT>(reason));
        }
        const bool ok = SUCCEEDED(hr) && state == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED;
        PostMessageW(window, finishDownload, ok, ok ? S_OK : E_FAIL);
    }

    HRESULT chooseResult(fs::path& path) {
        native::Text suggested;
        HRESULT hr = transfer.args->get_ResultFilePath(&suggested.value);
        if (FAILED(hr)) return hr;
        const auto name = fs::path(suggested.get()).filename();
        if (!testing) return native::chooseFile(window, name, path);

        // Only these two expected downloads are permitted in the isolated
        // self-test. A user-supplied path is never accepted in test mode.
        const bool first = delivered == 0 && name.extension() == L".tessera";
        const bool second = delivered == 1 && name.extension() == L".png";
        if (!first && !second) return E_INVALIDARG;
        path = testRoot / (first ? L"Линия света 42.tessera" : L"Кадр 24.png");
        return GetFileAttributesW(path.c_str()) == INVALID_FILE_ATTRIBUTES ? S_OK : E_ACCESSDENIED;
    }

    void pick() {
        if (!transfer.hold || ending) return;
        fs::path path;
        HRESULT hr = chooseResult(path);
        if (SUCCEEDED(hr)) hr = transfer.args->put_ResultFilePath(path.c_str());
        if (SUCCEEDED(hr)) {
            hr = transfer.operation->add_StateChanged(Callback<ICoreWebView2StateChangedEventHandler>(
                [this](ICoreWebView2DownloadOperation* sender, IUnknown*) -> HRESULT {
                    stateChanged(sender);
                    return S_OK;
                }).Get(), &transfer.changed);
            transfer.watching = SUCCEEDED(hr);
        }
        if (FAILED(hr)) transfer.args->put_Cancel(TRUE);
        const HRESULT resume = transfer.hold->Complete();
        transfer.hold.Reset();
        transfer.args.Reset();
        if (SUCCEEDED(hr)) hr = resume;
        if (FAILED(hr)) {
            if (!transfer.signaled) {
                transfer.signaled = true;
                PostMessageW(window, finishDownload, FALSE, hr);
            }
        } else stateChanged(transfer.operation.Get());
    }

    void endSave(bool ok, HRESULT error) {
        if (transfer.watching) transfer.operation->remove_StateChanged(transfer.changed);
        transfer = Download{};
        if (ending || !trusted()) return;
        feedback = true;
        HRESULT sent = web->ExecuteScript(
            ok ? L"Boolean(window.Tessera?.studio?.downloaded(true))"
               : L"Boolean(window.Tessera?.studio?.downloaded(false))",
            Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                [this, ok](HRESULT hr, LPCWSTR result) -> HRESULT {
                    feedback = false;
                    if (testing) {
                        if (FAILED(hr) || !result || wcscmp(result, L"true") || !ok)
                            reject("Download acknowledgement", hr);
                        else {
                            ++delivered;
                            note("Download completed");
                        }
                    }
                    return S_OK;
                }).Get());
        if (testing) {
            if (!ok) reject("Download failed", error);
            if (FAILED(sent)) reject("Download callback not sent", sent);
        } else if (FAILED(sent) || (!ok && error != HRESULT_FROM_WIN32(ERROR_CANCELLED))) {
            feedback = false;
            native::showError(window,
                L"Could not finish saving. Choose another location and try again.",
                L"Не удалось сохранить файл. Выбери другое место и повтори сохранение.");
        }
    }

    void requestClose() {
        if (ending || checking || transfer.hold) return;
        if (testing || !loaded || !trusted()) {
            DestroyWindow(window);
            return;
        }
        checking = true;
        auto ask = Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
            [this](HRESULT error, LPCWSTR result) -> HRESULT {
                const bool changed = transfer.operation || feedback || FAILED(error) ||
                    !result || wcscmp(result, L"false");
                PostMessageW(window, confirmClose, changed, 0);
                return S_OK;
            });
        // Failure to query the page is treated conservatively.
        if (FAILED(web->ExecuteScript(L"!!window.Tessera?.studio?.unsaved", ask.Get())))
            PostMessageW(window, confirmClose, TRUE, 0);
    }

    void closeIfAllowed(bool changed) {
        if (!checking || ending) return;
        if (!changed || MessageBoxW(window, native::russian()
                ? L"Остались несохранённые изменения или незавершённый экспорт. Закрыть Tessera?"
                : L"There are unsaved changes or an unfinished export. Close Tessera?",
                native::title, MB_ICONWARNING | MB_YESNO | MB_DEFBUTTON2) == IDYES) {
            DestroyWindow(window);
        } else {
            checking = false;
            if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        }
    }
void takeSnapshot() {
        ComPtr<IStream> out;
        const auto path = testRoot / L"studio.png";
        HRESULT hr = SHCreateStreamOnFileEx(path.c_str(), STGM_WRITE | STGM_SHARE_EXCLUSIVE,
                                            FILE_ATTRIBUTE_NORMAL, TRUE, nullptr, &out);
        if (FAILED(hr)) { reject("Create screenshot", hr); return; }
        waiting = true;
        hr = web->CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, out.Get(),
            Callback<ICoreWebView2CapturePreviewCompletedHandler>(
                [this, out](HRESULT result) -> HRESULT {
                    waiting = false;
                    if (FAILED(result)) reject("Capture Studio", result);
                    else {
                        out->Commit(STGC_DEFAULT);
                        step = Step::save;
                        note("Captured first frame");
                    }
                    return S_OK;
                }).Get());
        if (FAILED(hr)) reject("Start screenshot", hr);
    }

    void evaluate(LPCWSTR script, Step next) {
        waiting = true;
        const HRESULT hr = web->ExecuteScript(script,
            Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                [this, next](HRESULT error, LPCWSTR result) -> HRESULT {
                    waiting = false;
                    if (FAILED(error) || !result || wcscmp(result, L"null") == 0) {
                        reject("Test script failed", error);
                    } else if (wcscmp(result, L"true") == 0) {
                        step = next;
                        note("Script passed");
                    }
                    return S_OK;
                }).Get());
        if (FAILED(hr)) reject("Start test", hr);
    }

    void testFrame() {
        if (waiting || ending || failed) return;
        if (!trusted()) {
            reject("Unexpected WebView2 source");
            return;
        }
        if ((++ticks % 20) == 0) {
            web->ExecuteScript(probe::report,
                Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
                    [this](HRESULT error, LPCWSTR result) -> HRESULT {
                        if (FAILED(error) || !result) note("Page diagnostics failed", error);
                        else {
                            std::string info("Page ");
                            for (auto c = result; *c && info.size() < 1024; ++c)
                                info.push_back(*c >= 32 && *c < 127 ? static_cast<char>(*c) : '?');
                            note(info.c_str());
                        }
                        return S_OK;
                    }).Get());
        }
        switch (step) {
        case Step::ready: evaluate(probe::ready, Step::open); break;
        case Step::open: evaluate(probe::open, Step::pixels); break;
        case Step::pixels: evaluate(probe::pixels, Step::capture); break;
        case Step::capture: takeSnapshot(); break;
        case Step::save: evaluate(probe::save, Step::confirmSave); break;
        case Step::confirmSave:
            if (delivered == 1) evaluate(probe::confirm, Step::png);
            break;
        case Step::png: evaluate(probe::png, Step::submit); break;
        case Step::submit: evaluate(probe::submit, Step::confirmExport); break;
        case Step::confirmExport:
            if (delivered == 2) evaluate(probe::confirm, Step::navigate);
            break;
        case Step::navigate:
            step = Step::blocked;
            if (FAILED(web->Navigate(disallowed))) reject("Probe navigation");
            break;
        case Step::complete:
            note("PASS Windows WebView2");
            KillTimer(window, probeId);
            PostMessageW(window, quit, 0, 0);
            break;
        default: break;
        }
    }

    LRESULT receive(UINT id, WPARAM w, LPARAM l) {
        switch (id) {
        case WM_GETMINMAXINFO: {
            auto* limits = reinterpret_cast<MINMAXINFO*>(l);
            const int dpi = static_cast<int>(GetDpiForWindow(window));
            limits->ptMinTrackSize = {MulDiv(396, dpi, 96), MulDiv(422, dpi, 96)};
            return 0;
        }
        case WM_DPICHANGED: {
            const auto* rect = reinterpret_cast<RECT*>(l);
            SetWindowPos(window, nullptr, rect->left, rect->top,
                         rect->right - rect->left, rect->bottom - rect->top,
                         SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_SETFOCUS:
            if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            return 0;
        case WM_SIZE: layout(); return 0;
        case WM_MOVE:
            if (controller) controller->NotifyParentWindowPositionChanged();
            return 0;
        case WM_TIMER:
            if (w == clockId) reject("Timed out", HRESULT_FROM_WIN32(ERROR_TIMEOUT));
            if (w == probeId && testing) testFrame();
            return 0;
        case WM_CLOSE: requestClose(); return 0;
        case confirmClose: closeIfAllowed(w != FALSE); return 0;
        case pickDestination: pick(); return 0;
        case finishDownload: endSave(w != FALSE, static_cast<HRESULT>(l)); return 0;
        case fatal:
            if (!testing) native::showError(window,
                L"Studio could not start Microsoft Edge WebView2. Check that the Evergreen Runtime "
                L"is available, or open Tessera.html directly in a modern browser.",
                L"Не удалось запустить Microsoft Edge WebView2. Проверь наличие среды Evergreen "
                L"Runtime или открой Tessera.html в современном браузере.");
            DestroyWindow(window);
            return 0;
        case quit: DestroyWindow(window); return 0;
        case WM_DESTROY:
            ending = true;
            if (transfer.hold) {
                transfer.args->put_Cancel(TRUE);
                transfer.hold->Complete();
            }
            if (controller) controller->Close();
            PostQuitMessage(status);
            return 0;
        default: return DefWindowProcW(window, id, w, l);
        }
    }

public:
    int run(HINSTANCE instance, bool test) {
        testing = test;
        directory = native::applicationDirectory();
        if (directory.empty()) return 2;
        if (testing) {
            const auto folder = directory / L"self-test";
            if (!CreateDirectoryW(folder.c_str(), nullptr)) return 3;
            testRoot = folder;
            profile = folder / L"WebView2";
            note("Test starts");
        } else {
            profile = native::localProfile();
        }
        if (profile.empty() || !native::readPage(directory / L"Tessera.html", page)) {
            if (!testing) native::showError(nullptr,
                L"Extract the complete Tessera archive first. Keep Tessera.html next to TesseraStudio.exe.",
                L"Сначала распакуй весь архив. Tessera.html должен лежать рядом с TesseraStudio.exe.");
            note("Missing profile path or Tessera.html");
            return 4;
        }

        WNDCLASSEXW wc{};
        wc.cbSize = sizeof(wc);
        wc.lpfnWndProc = route;
        wc.hInstance = instance;
        wc.hbrBackground = reinterpret_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
        wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
        wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(101));
        wc.lpszClassName = L"Tessera.Studio.Window";
        if (!RegisterClassExW(&wc)) return 2;
        const int dpi = static_cast<int>(GetDpiForSystem());
        RECT work{};
        SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
        const int width = testing ? 1280 : std::min<int>(work.right - work.left, MulDiv(1420, dpi, 96));
        const int height = testing ? 800 : std::min<int>(work.bottom - work.top, MulDiv(892, dpi, 96));
        auto hwnd = CreateWindowExW(0, wc.lpszClassName, native::title, WS_OVERLAPPEDWINDOW,
            work.left + std::max<int>(0, (work.right - work.left - width) / 2),
            work.top + std::max<int>(0, (work.bottom - work.top - height) / 2),
            width, height, nullptr, nullptr, instance, this);
        if (!hwnd) return 2;
        const BOOL dark = TRUE;
        DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));
        ShowWindow(hwnd, testing ? SW_SHOWNOACTIVATE : SW_SHOWNORMAL);
        SetTimer(hwnd, clockId, 45000, nullptr);
        start();
        MSG message{};
        while (GetMessageW(&message, nullptr, 0, 0) > 0) {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        return testing && step != Step::complete ? 2 : status;
    }
};
}

int APIENTRY wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    const bool test = argv && argc == 2 && !wcscmp(argv[1], L"--self-test");
    LocalFree(argv);
    if (FAILED(OleInitialize(nullptr))) return 2;
    const int result = Studio{}.run(instance, test);
    OleUninitialize();
    return result;
}
