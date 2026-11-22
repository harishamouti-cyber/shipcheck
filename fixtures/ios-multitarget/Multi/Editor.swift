import Photos
import AVFoundation

func save(_ image: UIImage) async {
    _ = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
    UIImageWriteToSavedPhotosAlbum(image, nil, nil, nil)
}
let input = try? AVCaptureDeviceInput(device: AVCaptureDevice.default(for: .video)!)
