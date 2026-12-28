require("react-native-gesture-handler/jestSetup");
// Under Jest, worklets run as they do on the web, which has no second runtime for the gestures to tie themselves to.
jest.mock("react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings", () => ({ installUIRuntimeBindings() {} }));
jest.mock("react-native-enriched-markdown", () => require("react-native-enriched-markdown/jest"));
jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
require("react-native-reanimated").setUpTests();
require("@shopify/flash-list/jestSetup");
