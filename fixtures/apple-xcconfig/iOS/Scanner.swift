import AVFoundation

func scan() throws {
    let device = AVCaptureDevice.default(for: .video)!
    _ = try AVCaptureDeviceInput(device: device)
}
