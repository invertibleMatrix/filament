import "expo-dev-client";
import { registerRootComponent } from "expo";
import { createElement } from "react";
import App from "./App";
import { pieces } from "./src/composer/pieces";
import { notes, transport } from "./modules/filament-transport";
import { start } from "./src/machines/mine";
import { noFiles } from "./src/store/disk";
import { files } from "./src/store/sqlite";

// Set for a build that is tried with made-up machines, at work without a computer.
const sample = process.env.EXPO_PUBLIC_SAMPLES === "1";
const mine = sample ? start(require("./src/sample/machines").sampleTransport(), noFiles, pieces, require("./src/sample/notes").sampleNotes()) : start(transport!, files, pieces, notes);
registerRootComponent(() => createElement(App, { mine }));
