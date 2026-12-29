import "expo-dev-client";
import { registerRootComponent } from "expo";
import { createElement } from "react";
import App from "./App";
import { transport } from "./modules/filament-transport";
import { start } from "./src/machines/mine";

const mine = start(transport!);
registerRootComponent(() => createElement(App, { mine }));
