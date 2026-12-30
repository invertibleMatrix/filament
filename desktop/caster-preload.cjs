// The bridge of the window no one sees that makes a Browser tab's video (lib/caster.js, caster-page.js): which tab to
// cast and how, and each piece of its video back. CommonJS: a sandboxed preload is no module.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("filamentCaster", {
  /** @param {(m: any) => void} fn */
  on: (fn) => void ipcRenderer.on("filament:caster", (_e, m) => fn(m)),
  /** @param {any} m */
  say: (m) => ipcRenderer.send("filament:caster", m),
});
