import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";

export default function Home() {
  const [permission, requestPermission] = useCameraPermissions();
  async function tag() {
    await Location.requestForegroundPermissionsAsync();
    return Location.getCurrentPositionAsync({});
  }
  return <CameraView style={{ flex: 1 }} />;
}
