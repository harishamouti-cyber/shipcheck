import AVFoundation
import CoreLocation

final class Scanner {
    let manager = CLLocationManager()
    func start() throws {
        // AVCaptureDeviceInput in a comment must not count
        let device = AVCaptureDevice.default(for: .video)!
        let input = try AVCaptureDeviceInput(device: device)
        _ = input
        manager.requestWhenInUseAuthorization()
        let launched = ProcessInfo.processInfo.systemUptime
        UserDefaults.standard.set(launched, forKey: "launch")
    }
}
