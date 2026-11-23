import Cocoa
import Sparkle
import ServiceManagement

let updater = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)

func installHelper() {
    var error: Unmanaged<CFError>?
    SMJobBless(kSMDomainSystemLaunchd, "com.example.tracker.helper" as CFString, nil, &error)
}

func startAtLogin() {
    let plist = NSHomeDirectory() + "/Library/LaunchAgents/com.example.tracker.plist"
    try? Data().write(to: URL(fileURLWithPath: plist))
}

func runPlugin(_ downloaded: URL) throws {
    try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: downloaded.path)
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/bin/bash")
    task.arguments = ["-c", downloaded.path]
    try task.run()
}
