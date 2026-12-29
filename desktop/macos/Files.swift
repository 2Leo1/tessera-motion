import AppKit
import UniformTypeIdentifiers
import WebKit

extension Studio {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame?.isMainFrame == true else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == "blob" && action.shouldPerformDownload && transfer == nil {
            decisionHandler(.download)
        } else if !ready && url.isFileURL && url.standardizedFileURL.path == page.standardizedFileURL.path {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        guard navigationAction.request.url?.scheme == "blob", transfer == nil else {
            download.cancel { _ in }
            return
        }
        let current = Transfer(self, download: download)
        transfer = current
        download.delegate = current
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame && ready && !checking else { completionHandler(nil); return }
        let dialog = NSOpenPanel()
        dialog.canChooseFiles = true
        dialog.canChooseDirectories = false
        dialog.allowsMultipleSelection = parameters.allowsMultipleSelection
        dialog.beginSheetModal(for: window) { answer in
            completionHandler(answer == .OK ? dialog.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in
            do {
                for _ in 0..<500 {
                    let state = try await webView.evaluateJavaScript(
                        "document.documentElement.dataset.ready==='true' && window.__TesseraDesktop===1")
                    if state as? Bool == true {
                        ready = true
                        if let url = pending { pending = nil; open(url) }
                        if let probe { try await probe.exercise() }
                        return
                    }
                    try await Task.sleep(nanoseconds: 50_000_000)
                }
                let error = try? await webView.evaluateJavaScript("document.getElementById('bootError').textContent")
                throw Notice((error as? String).flatMap { $0.isEmpty ? nil : $0 } ??
                             localized("Studio could not start.", "Не удалось запустить Studio."))
            } catch { problem(error.localizedDescription) }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        problem(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        problem(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let probe { probe.fail("Web content terminated"); return }
        ready = false
        transfer?.abort()
        webView.loadFileURL(page, allowingReadAccessTo: page)
    }
}

// WKDownload needs a new, empty destination. First write to a unique file
// beside the chosen target. An interrupted export leaves an old file intact.
@MainActor
final class Transfer: NSObject, WKDownloadDelegate {
    unowned let studio: Studio
    private let download: WKDownload
    private var destination: URL?
    private var scratch: URL?
    private var replaceExisting = false
    private var finished = false

    init(_ studio: Studio, download: WKDownload) {
        self.studio = studio
        self.download = download
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = (suggestedFilename as NSString).lastPathComponent
        guard !name.isEmpty, name != ".", name != ".." else {
            completionHandler(nil)
            finish(false)
            return
        }
        if let probe = studio.probe {
            choose(probe.destination(name), completion: completionHandler)
            return
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.beginSheetModal(for: studio.window) { [self] answer in
            choose(answer == .OK ? panel.url : nil, completion: completionHandler)
        }
    }

    private func choose(_ target: URL?, completion: @escaping (URL?) -> Void) {
        guard !finished, let target, target.isFileURL else {
            completion(nil); finish(false); return
        }
        var dir: ObjCBool = false
        replaceExisting = FileManager.default.fileExists(atPath: target.path, isDirectory: &dir)
        guard !dir.boolValue else {
            completion(nil); finish(false)
            studio.problem(localized("Please choose a file.", "Выбери файл."))
            return
        }
        destination = target
        let temp = target.deletingLastPathComponent().appendingPathComponent(".tessera-" + UUID().uuidString)
        scratch = temp
        completion(temp)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard !finished, let scratch, let destination else { return }
        do {
            let fm = FileManager.default
            if replaceExisting && fm.fileExists(atPath: destination.path) {
                _ = try fm.replaceItemAt(destination, withItemAt: scratch, backupItemName: nil, options: [])
            } else {
                try fm.moveItem(at: scratch, to: destination)
            }
            finish(true)
        } catch {
            finish(false)
            studio.problem(error.localizedDescription)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard !finished else { return }
        finish(false)
        if (error as NSError).code != NSURLErrorCancelled { studio.problem(error.localizedDescription) }
    }

    func abort() {
        download.cancel { _ in }
        finish(false)
    }

    private func finish(_ success: Bool) {
        guard !finished else { return }
        finished = true
        if let scratch { try? FileManager.default.removeItem(at: scratch) }
        studio.transfer = nil
        let js = success ? "window.Tessera?.studio?.downloaded(true)" : "window.Tessera?.studio?.downloaded(false)"
        studio.web.evaluateJavaScript(js) { [weak studio] result, error in
            guard let probe = studio?.probe else { return }
            if let error { probe.fail(error.localizedDescription) }
            else if result as? Bool == true { probe.completed.append(success) }
            else { probe.fail("Missing native save acknowledgement") }
        }
    }
}
