import SwiftUI
import AVFoundation
import ServiceManagement

@main
struct NotesApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
        Settings { SettingsView() }
    }
}

struct SettingsView: View {
    @State private var launchAtLogin = SMAppService.mainApp.status == .enabled
    var body: some View {
        Toggle("Launch at login", isOn: $launchAtLogin)
            .onChange(of: launchAtLogin) { _, on in
                // Only when the user turns the setting on.
                try? on ? SMAppService.mainApp.register() : SMAppService.mainApp.unregister()
            }
    }
}

final class Sync {
    func pull(_ url: URL) async throws -> Data {
        let (data, _) = try await URLSession.shared.data(from: url)
        return data
    }
    func export() {
        let panel = NSSavePanel()
        panel.runModal()
        let open = NSOpenPanel()
        open.runModal()
    }
    func scan() throws {
        let device = AVCaptureDevice.default(for: .video)!
        _ = try AVCaptureDeviceInput(device: device)
    }
}
