// The app in a browser: its look and its lists, tried on a computer, with a made-up machine to pair with. A phone's build
// carries the fonts in itself.
import { registerRootComponent } from "expo";
import { loadAsync } from "expo-font";
import { createElement } from "react";
import App from "./App";
import { start } from "./src/machines/mine";
import { sampleTransport } from "./src/sample/machines";
import { noFiles } from "./src/store/disk";

document.head.insertAdjacentHTML("beforeend", "<style>input:focus,textarea:focus{outline:none}</style>");
const asked = new URLSearchParams(location.search).get("theme");
const theme = asked === "light" || asked === "dark" ? asked : undefined;
const mine = start(sampleTransport(), noFiles);

loadAsync({
  "Inter-Regular": require("./assets/fonts/Inter-Regular.ttf"),
  "Inter-Italic": require("./assets/fonts/Inter-Italic.ttf"),
  "Inter-Medium": require("./assets/fonts/Inter-Medium.ttf"),
  "Inter-SemiBold": require("./assets/fonts/Inter-SemiBold.ttf"),
  "Inter-Bold": require("./assets/fonts/Inter-Bold.ttf"),
  "JetBrainsMono-Regular": require("./assets/fonts/JetBrainsMono-Regular.ttf"),
  "JetBrainsMono-SemiBold": require("./assets/fonts/JetBrainsMono-SemiBold.ttf"),
}).finally(() => registerRootComponent(() => createElement(App, { mine, theme })));
