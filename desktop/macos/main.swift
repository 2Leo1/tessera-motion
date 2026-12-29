import AppKit
import UniformTypeIdentifiers
import WebKit

func localized(_ en: String, _ ru: String) -> String {
    Locale.preferredLanguages.first?.hasPrefix("ru") == true ? ru : en
}

@MainActor
final class Studio: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    let checking = CommandLine.arguments.dropFirst().first == "--self-test"
    let page = Bundle.main.url(forResource: "Tessera", withExtension: "html")!
    var web: WKWebView!
    var window: NSWindow!
    var ready = false
    var pending: URL?
    var closing = false
    var transfer: Transfer?
    var probe: Probe?

    func applicationDidFinishLaunching(_ note: Notification) {
        let config = WKWebViewConfiguration()
        let signal = WKUserScript(source: "window.__TesseraDesktop=1;",
                                  injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(signal)
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        if checking { config.websiteDataStore = .nonPersistent() }
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.underPageBackgroundColor = NSColor(white: 0.073, alpha: 1)
        let space = NSScreen.main?.visibleFrame.size ?? CGSize(width: 1366, height: 800)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: min(1540, space.width*0.94),
                                              height: min(1000, space.height*0.9)),
                          styleMask: [.titled, .closable, .resizable, .miniaturizable],
                          backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentMinSize = NSSize(width: 540, height: 380)
        window.title = "Tessera Studio"
        window.appearance = NSAppearance(named: .darkAqua)
        window.tabbingMode = .disallowed
        window.contentView = web
        window.center()
        if checking {
            probe = Probe(self)
            window.orderBack(nil)
            probe?.watchdog()
        } else {
            setupMenus()
            window.setFrameAutosaveName("Tessera workspace")
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        let url = checking ? URL(string: page.absoluteString + "#stilltest")! : page
        web.loadFileURL(url, allowingReadAccessTo: page)
    }

    private func setupMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let group = NSMenu(title: title)
            bar.addItem(item)
            item.submenu = group
            return group
        }
        func add(_ menu: NSMenu, _ en: String, _ ru: String, _ key: String, _ action: Selector,
                 _ target: AnyObject? = nil) {
            let item = menu.addItem(withTitle: localized(en,ru), action: action, keyEquivalent: key)
            item.target = target
        }
        let app = menu("Tessera Studio")
        add(app, "About Tessera", "О Tessera", "", #selector(NSApp.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        add(app, "Hide Tessera", "Скрыть Tessera", "h", #selector(NSApp.hide(_:)))
        add(app, "Quit Tessera", "Выйти из Tessera", "q", #selector(NSApp.terminate(_:)))
        let file = menu(localized("File","Файл"))
        add(file, "New Scene", "Новая сцена", "n", #selector(newScene), self)
        add(file, "Open Project…", "Открыть проект…", "o", #selector(openProject), self)
        add(file, "Save Project…", "Сохранить проект…", "s", #selector(saveProject), self)
        add(file, "Export…", "Экспорт…", "e", #selector(export), self)
        file.addItem(.separator())
        add(file, "Close", "Закрыть", "w", #selector(NSWindow.performClose(_:)))
        let edit = menu(localized("Edit","Правка"))
        add(edit, "Undo", "Отменить", "z", #selector(undo), self)
        add(edit, "Redo", "Повторить", "Z", #selector(redo), self)
        edit.addItem(.separator())
        add(edit, "Cut", "Вырезать", "x", #selector(NSText.cut(_:)))
        add(edit, "Copy", "Скопировать", "c", #selector(NSText.copy(_:)))
        add(edit, "Paste", "Вставить", "v", #selector(NSText.paste(_:)))
        add(edit, "Select All", "Выбрать всё", "a", #selector(NSText.selectAll(_:)))
        let view = menu(localized("Window", "Окно"))
        add(view, "Minimize", "Свернуть", "m", #selector(NSWindow.performMiniaturize(_:)))
        add(view, "Zoom", "Масштаб", "", #selector(NSWindow.performZoom(_:)))
        NSApp.windowsMenu = view
        NSApp.mainMenu = bar
    }

    // Menu items go through the editor's ordinary controls, including text
    // input validation, sequence switching, local history and confirmation.
    func key(_ letter: String, shift: Bool = false) {
        guard ready, window.attachedSheet == nil else { return }
        let code = "Key" + letter.uppercased()
        let body = """
        const node = document.activeElement || document.body;
        if (letter==='z' && node.matches('input:not([type=range]), textarea, [contenteditable=true]')) {
            document.execCommand(shift ? 'redo' : 'undo');
        } else {
            node.dispatchEvent(new KeyboardEvent('keydown', {
              bubbles:true,cancelable:true,key:letter,code,metaKey:true,shiftKey:shift
            }));
        }
        """
        web.callAsyncJavaScript(body, arguments: ["letter":letter, "code":code, "shift":shift],
                                in: nil, in: .page, completionHandler: nil)
    }

    @objc func undo() { key("z") }
    @objc func redo() { key("z",shift: true) }
    @objc func export() { key("e") }
    @objc func saveProject() { key("s") }
    @objc func newScene() {
        guard ready else { return }
        web.evaluateJavaScript("if(!document.querySelector('dialog[open]'))document.querySelector('[data-go=begin]')?.click()")
    }

    @objc func openProject() {
        guard ready, window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [UTType(filenameExtension: "tessera") ?? .json, .json]
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { [weak self] result in
            if result == .OK, let url = panel.url { self?.open(url) }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        if let url = urls.first, !checking { open(url) }
    }

    func open(_ url: URL) {
        guard url.isFileURL, ["tessera","json"].contains(url.pathExtension.lowercased()) else { return }
        guard ready else { pending = url; return }
        window.makeKeyAndOrderFront(nil)
        Task { @MainActor in
            do {
                let canOpen = try await web.evaluateJavaScript("!document.querySelector('#dialog[open]')") as? Bool
                guard canOpen == true, transfer == nil else {
                    throw Notice(localized("Finish the current operation before opening a file.",
                                           "Сначала заверши текущую операцию."))
                }
                try await loadProject(url)
            } catch { problem(error.localizedDescription) }
        }
    }

    func loadProject(_ url: URL) async throws {
        let info = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard info.isRegularFile == true, let size = info.fileSize, size > 0, size <= 134217728 else {
            throw Notice(localized("Choose a project up to 128 MB.", "Выбери проект до 128 МБ."))
        }
        let source = try String(contentsOf: url, encoding: .utf8)
        _ = try await web.callAsyncJavaScript(
            "await Tessera.studio.open(source); return true",
            arguments: ["source": source], in: nil, contentWorld: .page)
    }

    func problem(_ message: String) {
        if let probe { probe.fail(message); return }
        let alert = NSAlert()
        alert.messageText = "Tessera Studio"
        alert.informativeText = message
        alert.beginSheetModal(for: window)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if closing || !ready { return true }
        confirmClose()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if closing || !ready { return .terminateNow }
        confirmClose()
        return .terminateCancel
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private var confirming = false
    private func confirmClose() {
        guard !confirming, window.attachedSheet == nil else { return }
        if transfer != nil {
            problem(localized("Wait for the file to finish saving.", "Дождись завершения записи файла."))
            return
        }
        confirming = true
        web.evaluateJavaScript("!!window.Tessera?.studio?.unsaved") { [weak self] value, error in
            guard let self else { return }
            self.confirming = false
            if error == nil && (value as? Bool) == false { self.exitWindow(); return }
            let alert = NSAlert()
            alert.messageText = localized("Close without saving?", "Закрыть без сохранения?")
            alert.informativeText = localized("Your window contains changes.", "В окне остались изменения.")
            alert.addButton(withTitle: localized("Keep editing","Вернуться к работе"))
            alert.addButton(withTitle: localized("Discard changes","Закрыть без сохранения"))
            alert.beginSheetModal(for: self.window) { response in
                if response == .alertSecondButtonReturn { self.exitWindow() }
            }
        }
    }

    private func exitWindow() {
        closing = true
        NSApp.terminate(nil)
    }
}

struct Notice: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = Studio()
    app.delegate = delegate
    app.setActivationPolicy(delegate.checking ? .accessory : .regular)
    withExtendedLifetime(delegate) { app.run() }
}
