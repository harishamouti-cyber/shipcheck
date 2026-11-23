import AVFoundation

final class Capture {
    func start() throws {
        let device = AVCaptureDevice.default(for: .video)!
        let input = try AVCaptureDeviceInput(device: device)
        _ = input
    }
}
