import AVFoundation
import CoreLocation

final class Capture {
    let location = CLLocationManager()
    func start() throws {
        location.requestWhenInUseAuthorization()
        let device = AVCaptureDevice.default(for: .video)!
        _ = try AVCaptureDeviceInput(device: device)
    }
}
