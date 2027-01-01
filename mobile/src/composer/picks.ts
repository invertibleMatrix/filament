// What the phone hands over for a message: a picture taken now, pictures it has, files.
import { getDocumentAsync } from "expo-document-picker";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, UIImagePickerPreferredAssetRepresentationMode, type ImagePickerAsset, type ImagePickerResult } from "expo-image-picker";
import { Platform } from "react-native";
import type { Found } from "./attach";

const pictures = ({ assets }: ImagePickerResult, name: string): Found[] =>
  (assets ?? []).map((one: ImagePickerAsset, i) => ({ uri: one.uri, name: one.fileName ?? `${name}${i ? ` ${i + 1}` : ""}.jpg`, type: one.mimeType ?? "image/jpeg", size: one.fileSize ?? 0, wide: one.width, high: one.height }));

/** Each gives what was picked, nothing where the person went back, and fails in words where the phone does not let it. */
export const picks = {
  async camera() {
    const { granted } = await requestCameraPermissionsAsync();
    if (!granted) throw new Error(`Filament may not use the camera: allow it in ${Platform.OS === "ios" ? "Settings › Apps › Filament" : "this phone's settings"}`);
    return pictures(await launchCameraAsync({ mediaTypes: "images", quality: 1 }).catch(() => { throw new Error("The camera did not open"); }), "Photo");
  },
  /** `most`: as many as the message still takes. */
  photos: async (most: number) => pictures(await launchImageLibraryAsync({ mediaTypes: "images", quality: 1, allowsMultipleSelection: most > 1, selectionLimit: most, orderedSelection: true, preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current }), "Picture"),
  async files(): Promise<Found[]> {
    const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    return (assets ?? []).map(({ uri, name, mimeType = "", size = 0 }) => ({ uri, name, type: mimeType, size }));
  },
};
