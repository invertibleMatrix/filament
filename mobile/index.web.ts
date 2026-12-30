// The app in a browser: its look and its lists, tried on a computer, with made-up machines, or with `?alone` none that is
// paired yet; `?asks=all` has one chat wait for something of every kind. A phone's build carries the fonts in itself.
import { registerRootComponent } from "expo";
import { loadAsync } from "expo-font";
import { createElement } from "react";
import App from "./App";
import { start } from "./src/machines/mine";
import { sampleTransport } from "./src/sample/machines";
import { SampleSetup } from "./src/sample/Setup";
import { noFiles } from "./src/store/disk";

document.head.insertAdjacentHTML("beforeend", "<style>input:focus,textarea:focus{outline:none}</style>");
const said = new URLSearchParams(location.search);
const asked = said.get("theme");
const theme = asked === "light" || asked === "dark" ? asked : undefined;
const mine = start(sampleTransport(!said.has("alone"), said.has("asks")), noFiles);

loadAsync({
  "Inter-Regular": require("./assets/fonts/Inter-Regular.ttf"),
  "Inter-Italic": require("./assets/fonts/Inter-Italic.ttf"),
  "Inter-Medium": require("./assets/fonts/Inter-Medium.ttf"),
  "Inter-SemiBold": require("./assets/fonts/Inter-SemiBold.ttf"),
  "Inter-Bold": require("./assets/fonts/Inter-Bold.ttf"),
  "JetBrainsMono-Regular": require("./assets/fonts/JetBrainsMono-Regular.ttf"),
  "JetBrainsMono-SemiBold": require("./assets/fonts/JetBrainsMono-SemiBold.ttf"),
}).finally(() => registerRootComponent(() => createElement(App, { mine, theme, Setup: SampleSetup })));
