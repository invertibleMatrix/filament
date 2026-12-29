import "expo-dev-client";
import { registerRootComponent } from "expo";
import { createElement } from "react";
import App from "./App";
import { transport } from "./modules/filament-transport";
import { start } from "./src/machines/mine";
import { files } from "./src/store/sqlite";

const mine = start(transport!, files);
registerRootComponent(() => createElement(App, { mine }));
