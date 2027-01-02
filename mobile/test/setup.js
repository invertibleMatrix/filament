require("react-native-gesture-handler/jestSetup");
// Under Jest, worklets run as they do on the web, which has no second runtime for the gestures to tie themselves to.
jest.mock("react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings", () => ({ installUIRuntimeBindings() {} }));
jest.mock("react-native-enriched-markdown", () => require("react-native-enriched-markdown/jest"));
jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
require("react-native-reanimated").setUpTests();
require("@shopify/flash-list/jestSetup");
// What only a phone has: its pickers, its pen and its ears, each still until a test says what it does.
jest.mock("expo-image-picker", () => ({ launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn(async () => ({ assets: null })), requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ assets: null })) }));
jest.mock("expo-speech-recognition", () => {
  const { useEffect } = require("react");
  const heard = {};
  return {
    ExpoSpeechRecognitionModule: { start: jest.fn(), stop: jest.fn(), abort: jest.fn(), isRecognitionAvailable: jest.fn(() => true), requestPermissionsAsync: jest.fn(async () => ({ granted: true })), /** For a test: the phone says this. */ say: (name, event) => heard[name]?.(event) },
    useSpeechRecognitionEvent: (name, hear) => useEffect(() => { heard[name] = hear; }),
  };
});
// A box's cursor can be put somewhere, which React Native's own stand-in for one leaves out.
require("react-native").TextInput.prototype.setSelection = jest.fn();
