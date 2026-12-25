// The app's page's bridge (the owner's remote Filament of 11-06, Part 3; the popover in the rail's place since the
// owner's of 11-08): what that page may ask of the app — a machine picked in the popover, the popover closed, a
// machine's menu and its buttons, Settings › Machines, the Add sheet's steps and its tailnet's machines — and its state
// and the machines' loads as they move. Given to the app's page's
// own view alone (rail.html); the app hears it only from there (lib/rail.js `hears`). No machine's page has it.
// CommonJS: a sandboxed preload is no module.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("filamentRail", {
  /** A machine picked in the popover: shown, the popover closed. @param {string} id  `local` for this computer */
  select: (id) => ipcRenderer.send("filament:rail-select", String(id)),
  /** The popover closed: Escape, a press outside it. */
  close: () => ipcRenderer.send("filament:rail-close"),
  /** A machine's own menu, at the pointer. @param {string} id */
  menu: (id) => ipcRenderer.send("filament:rail-menu", String(id)),
  /** A machine's button in the popover: a new chat there, its chats in the left bar, its update, disconnected or connected. @param {string} id @param {string} act */
  act: (id, act) => ipcRenderer.send("filament:rail-act", { id: String(id), act: String(act) }),
  /** Settings › Machines, the popover closed. */
  openPage: () => ipcRenderer.send("filament:rail-page"),
  /** The Add sheet opened over the window. */
  openAdd: () => ipcRenderer.send("filament:rail-add-open"),
  /** The Add sheet closed. */
  closeAdd: () => ipcRenderer.send("filament:rail-add-close"),
  /** Update all machines: every machine's Filament older than this app updated to its version, asked first. */
  updateAll: () => ipcRenderer.send("filament:rail-update-all"),
  /**
   * One step of the Add sheet — `check` who answers at the address, `pair` with the code — answered by the app.
   * `expect`: at Pair, the machine Continue showed — another answering there now is refused (lib/rail.js `add`). `join`:
   * what the machine just paired (`id`) is to be, `as` one of yours, a rented server, or this window's alone; `network`: this
   * computer opened to your machines too.
   * @param {{ op: string, link?: string, code?: string, fingerprint?: string, expect?: string, startAgents?: boolean, id?: string, as?: string, network?: boolean }} input @returns {Promise<any>}
   */
  add: (input) =>
    ipcRenderer.invoke("filament:rail-add", {
      op: String(input?.op || ""),
      link: String(input?.link || ""),
      code: String(input?.code || ""),
      fingerprint: String(input?.fingerprint || ""),
      ...(input?.expect ? { expect: String(input.expect) } : {}),
      ...(input?.startAgents === true ? { startAgents: true } : {}),
      ...(input?.id ? { id: String(input.id) } : {}),
      ...(input?.as ? { as: String(input.as) } : {}),
      ...(input?.network === true ? { network: true } : {}),
    }),
  /**
   * Set up Filament on a machine over SSH: the Add sheet closed, and This computer's setup sheet opened with the SSH host
   * the address typed here names, where it names one (lib/ssh-route.js `sshHostOf`). @param {string} link
   */
  setupOverSsh: (link) => ipcRenderer.send("filament:rail-ssh-setup", String(link ?? "")),
  /** The machines of this computer's tailnet that answer as a Filament, for the Add sheet (lib/rail.js `tailnet`). @returns {Promise<any>} */
  tailnet: () => ipcRenderer.invoke("filament:rail-tailnet"),
  /** How loaded each connected machine is, as it moves while the popover is open. @param {(loads: unknown) => void} fn */
  onLoads: (fn) => void ipcRenderer.on("filament:rail-loads", (_e, loads) => fn(loads)),
  /** @param {(state: unknown) => void} fn */
  onState: (fn) => {
    ipcRenderer.on("filament:rail-state", (_e, state) => fn(state));
    ipcRenderer.send("filament:rail-ready");
  },
});
