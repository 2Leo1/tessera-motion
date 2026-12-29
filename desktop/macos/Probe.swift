import AppKit
import WebKit

// Isolated integration check. Run the signed executable with --self-test.
// There is no way for a document to choose where a test writes its files.
@MainActor
final class Probe {
    unowned let studio: Studio
    private let folder = FileManager.default.temporaryDirectory
        .appendingPathComponent("tessera-" + UUID().uuidString, isDirectory: true)
    var completed: [Bool] = []
    private var nextName: String?
    private var window: WKWebView { studio.web }

    init(_ studio: Studio) { self.studio = studio }
    func watchdog() {
        DispatchQueue.main.asyncAfter(deadline: .now()+70) { [weak self] in self?.fail("AppKit timeout") }
    }

    func destination(_ name: String) -> URL? {
        print("Native save", name)
        guard let nextName else { return nil }
        guard name == nextName else {
            fail("Unexpected download name \(name), expected \(nextName)")
            return nil
        }
        return folder.appendingPathComponent(nextName)
    }

    func fail(_ message: String) {
        FileHandle.standardError.write(Data(("AppKit test failed. " + message + "\n").utf8))
        try? FileManager.default.removeItem(at: folder)
        exit(1)
    }

    private func waitForDownload(_ index: Int, expected: Bool) async throws {
        for _ in 0..<300 {
            if completed.count > index {
                if completed[index] != expected { throw Notice("Unexpected save result") }
                return
            }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        let status = try? await window.evaluateJavaScript("document.getElementById('status')?.innerText")
        throw Notice("Download \(index) timed out \(status ?? "")")
    }

    private func check(_ expression: String) async throws {
        let response = try await window.evaluateJavaScript("Boolean(" + expression + ")")
        if (response as? Bool) != true { throw Notice("Check failed: " + expression) }
    }

    func exercise() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        let file = folder.appendingPathComponent("проба 42.tessera")
        let scene = """
        {"name":"Эскиз 42","width":256,"height":144,"duration":2,"fps":24,"background":"#0b1933",
        "layers":[{"id":"ball","name":"Ball","shape":"disc","color":"#f75b34","size":52,
        "keys":[{"field":"x","time":0,"value":-60},{"field":"x","time":1,"value":60}]}]}
        """
        try Data(scene.utf8).write(to: file)
        try await studio.loadProject(file)
        try await check("Tessera.studio.frame === 0 && !Tessera.studio.unsaved")
        let probe = """
        const s=Tessera.studio, c=document.createElement('canvas'), ctx=c.getContext('2d');
        c.width=256; c.height=144;
        function read(t) {
          s.seek(t); s.render(); ctx.drawImage(s.canvas,0,0,256,144);
          const f=x=>ctx.getImageData(x,72,1,1).data[0];
          return [f(68),f(188)];
        }
        const a=read(0),b=read(1);
        return (a[0]>210 && a[1]<40 && b[0]<40 && b[1]>210) ? s.renderer : JSON.stringify([a,b]);
        """
        let result = try await window.callAsyncJavaScript(probe, arguments: [:], in: nil, contentWorld: .page)
        guard let backend = result as? String, ["webgl2","software"].contains(backend) else {
            throw Notice("No motion in pixels \(result ?? "")")
        }
        print("Tessera renderer", backend)
        let edit = """
        const n=document.querySelector('input.value[data-field=size]');
        n.value=54; n.dispatchEvent(new Event('input',{bubbles:true}));
        n.dispatchEvent(new Event('change',{bubbles:true}));
        n.blur(); return true;
        """
        _ = try await window.callAsyncJavaScript(edit, arguments: [:], in: nil, contentWorld: .page)
        try await check("Tessera.studio.unsaved")
        studio.saveProject()
        try await waitForDownload(0, expected: false)
        try await check("Tessera.studio.unsaved")
        nextName = "Эскиз 42.tessera"
        let target = folder.appendingPathComponent(nextName!)
        try Data("previous".utf8).write(to: target)
        studio.saveProject()
        try await waitForDownload(1, expected: true)
        try await check("!Tessera.studio.unsaved")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: target)) as? [String:Any]
        let layers = json?["layers"] as? [[String:Any]]
        guard layers?.first?["size"] as? Int == 54, json?["name"] as? String == "Эскиз 42" else {
            throw Notice("Project round trip mismatch")
        }
        nextName = "Эскиз 42-000024.png"
        let image = folder.appendingPathComponent(nextName!)
        let png = """
        document.querySelector('[data-go=export]').click();
        const field=document.querySelector('#format');
        field.value='png';
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
        await new Promise(resolve=>setTimeout(resolve,150));
        document.querySelector('#form button[type=submit]').click();
        return true;
        """
        _ = try await window.callAsyncJavaScript(png, arguments: [:], in: nil, contentWorld: .page)
        try await waitForDownload(2, expected: true)
        guard let bitmap = NSBitmapImageRep(data: try Data(contentsOf: image)),
              bitmap.pixelsWide == 256, bitmap.pixelsHigh == 144,
              let lit = bitmap.colorAt(x:188,y:72)?.usingColorSpace(.sRGB),
              let dark = bitmap.colorAt(x:68,y:72)?.usingColorSpace(.sRGB),
              lit.redComponent > 0.81, dark.redComponent < 0.18 else {
            throw Notice("Native PNG pixels differ from the open scene")
        }
        try await check("!Tessera.studio.unsaved && Tessera.studio.frame===24")
        try FileManager.default.removeItem(at: folder)
        print("PASS macOS window, animated pixels, cancel, replace, UTF-8 project and PNG")
        exit(0)
    }
}
