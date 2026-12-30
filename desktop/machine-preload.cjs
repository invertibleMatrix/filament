// Another machine's page's bridges (the owner's of 11-08: a switcher in the top bar in the rail's place): what its
// chip left of Changes hears — the machine it is, its state, how many chats wait on you on the others, whether the
// popover is open, and the room the window's controls take over its top row — and its press, which opens the app's own
// popover under it; the colours it asks the window's controls to wear while it shows; and, showing a chat alone beside
// This computer's list (the remote desk of 11-22), its way to its whole page and the keys it hands that list, by their
// shortcut's id — never the list's words, nor any of This computer's state —, and a chat of its own the person asks to
// go on on This computer, which its page there asks about before anything goes; what This computer's Ctrl+K and keys ask
// of that chat, answered by the page (src/ui/harness/lib/chat-ask.js); and a chat it names on a machine by that
// machine's id, opened there where the window has it (a thread's lead). The same `filamentMachines`
// This computer's page has (harness-preload.cjs), so one chip serves both. And its Browser pane's `filamentBrowser`
// (b-remote), the shape This computer's page has: a chat's page this app holds for that machine — its browser switched
// on in Settings › Machines — drawn over the pane, parked, and the developer's hand on it; a tab the app holds
// not is refused, and the pane shows the page as that machine casts it. And, for one of the person's own machines shown
// whole, the desk as its own app would have it there: every other machine's Now and chats — This computer's among them —,
// their acts, and one of their chats shown in place beside its list; any other machine's page is answered null and told
// nothing (main.js `deskFrom`). Nothing else of the app's: no other machine's name, no other bridge (lib/rail.js). Given
// to the machines' views alone; the app hears it only from the view showing's main frame (lib/rail.js `hearsPage`,
// `machinePane`, `openedAt`). CommonJS: a sandboxed preload is no module.
const { contextBridge, ipcRenderer } = require("electron");

// A reload on another desktop can hear the window's state before the page starts.
let otherDesktop = false;
/** @type {((away: boolean) => void) | undefined} */
let motion;
ipcRenderer.on("filament:other-desktop", (_event, away) => {
  otherDesktop = away === true;
  motion?.(otherDesktop);
});

/** What answers for the page's chat (`onAsk`); none on a page of an older Filament. @type {((p: any) => Promise<any>) | null} */
let answers = null;
ipcRenderer.on("filament:machines-ask", async (_e, n, p) => {
  let a = null;
  try {
    a = (await answers?.(p)) ?? null;
  } catch {}
  ipcRenderer.send("filament:machines-answer", n, a);
});

const rectOf = (r) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, width: Number(r?.width) || 0, height: Number(r?.height) || 0 });
/** A word of the app's heard by the page; → what stops it. @param {string} channel @param {(...a: any[]) => void} fn */
const hear = (channel, fn) => {
  const heard = (_e, ...a) => fn(...a);
  ipcRenderer.on(channel, heard);
  return () => ipcRenderer.removeListener(channel, heard);
};

// Its page came to a new address of its machine's — opened, or moved to a better way (lib/rail.js `carryFor`): what it
// kept for this tab where it was — its drafts, its queued messages, the lines waiting for its server — put in place
// here before its own scripts run, else nothing; whatever this address kept from an earlier visit is let go, so nothing
// sent since comes back. A reload at the same address keeps its own.
try {
  const carried = ipcRenderer.sendSync("filament:machines-carry");
  if (Array.isArray(carried)) {
    sessionStorage.clear();
    for (const [k, v] of carried) sessionStorage.setItem(String(k), String(v));
  }
} catch {}

// The person's preferences, the same on every page the app shows (lib/page-keep.js), are in this page's storage before its
// scripts read it, and as one changes elsewhere: a page of an older Filament wears them too, from its next load. What it
// kept at the address this machine was last opened at comes with them where this is another one of its; and what it holds
// goes to the app as it moves.
/** @type {((values: Record<string, string | null>) => void) | null} */
let worn = null;
const wear = (values) => {
  for (const [k, raw] of Object.entries(values ?? {})) raw === null ? localStorage.removeItem(`filament.harness.${k}`) : localStorage.setItem(`filament.harness.${k}`, String(raw));
};
try {
  const start = ipcRenderer.sendSync("filament:page-opened");
  if (start) {
    if (Array.isArray(start.pairs)) {
      localStorage.clear();
      for (const [k, v] of start.pairs) localStorage.setItem(String(k), String(v));
    }
    wear(start.prefs);
    let last = "";
    const tell = () => {
      const pairs = Object.entries(localStorage);
      const said = JSON.stringify(pairs);
      if (said !== last) ipcRenderer.send("filament:page-holds", pairs);
      last = said;
    };
    setInterval(() => document.visibilityState === "visible" && tell(), 5000);
    addEventListener("pagehide", tell);
  }
} catch {}
ipcRenderer.on("filament:page-prefs", (_e, values) => {
  try {
    wear(values);
  } catch {}
  worn?.(values);
});

contextBridge.exposeInMainWorld("filamentMachines", {
  /** The person's preferences changed on this page, for the others to wear; what it starts with it was given. @param {Record<string, string | null>} values @param {boolean} [start] */
  prefs: (values, start) => void (start !== true && ipcRenderer.send("filament:page-prefs", { ...values }, false)),
  /** Those changed on another. @param {(values: Record<string, string | null>) => void} fn */
  onPrefs: (fn) => void (worn = fn),
  /** @param {(away: boolean) => void} fn */
  onOtherDesktop: (fn) => {
    motion = fn;
    fn(otherDesktop);
  },
  /** The popover opened under the chip, at its rectangle in the page's pixels. @param {{ x: number, y: number, width: number, height: number }} rect */
  open: (rect) => ipcRenderer.send("filament:machines-open", rectOf(rect)),
  /**
   * The chip's state as it moves, and once now: `{ shown, name, status, waiting, open, frame, over }`.
   * @param {(state: any) => void} fn @returns {() => void}  stops hearing it
   */
  onState: (fn) => {
    const heard = (_e, s) => fn(s);
    ipcRenderer.on("filament:machines", heard);
    ipcRenderer.send("filament:machines-ready");
    return () => ipcRenderer.removeListener("filament:machines", heard);
  },
  /** The colours of the page's top row, which the window's controls wear while it shows: two #rrggbb. @param {{ color: string, symbolColor: string }} c */
  titleBar: (c) => ipcRenderer.send("filament:machines-title-bar", { color: String(c?.color || ""), symbolColor: String(c?.symbolColor || "") }),
  /**
   * The page shows its chat alone, beside This computer's list (src/ui/harness/lib/chat-only.js): this machine's whole
   * page shown in the window at an address of its harness (`#/…`), the screen asked for there. @param {string} route
   */
  full: (route) => ipcRenderer.send("filament:machines-full", String(route ?? "").slice(0, 2000)),
  /** A key of This computer's list pressed in the chat shown alone, by its shortcut's id (chat-only.js `DESK_KEYS`): its page runs it. @param {string} id */
  deskKey: (id) => ipcRenderer.send("filament:machines-key", String(id ?? "").slice(0, 40)),
  /** What This computer asks of the chat shown alone in its place, answered by the page. @param {(p: any) => Promise<any>} fn */
  onAsk: (fn) => void (answers = fn),
  /**
   * A chat of this machine's the person asks, in the chat shown alone, to go on on This computer: its page there opens
   * the sheet for it, and their yes is a press in that. @param {string} chain
   */
  continueHere: (chain) => ipcRenderer.send("filament:machines-continue", String(chain ?? "").slice(0, 64)),
  /**
   * A chat on another machine this page names — a thread's lead, on the machine whose agents started it here (the
   * remote threads plan's rt3b) —, by that machine's Filament's id: shown in the window where it is This computer or a
   * machine the window keeps, at the chat's address (`#/task/…`). True once shown; false for any other id or address,
   * and no machine's name or list said. @param {string} id @param {string} route @returns {Promise<boolean>}
   */
  openOn: (id, route) => ipcRenderer.invoke("filament:machines-open-on", { id: String(id ?? "").slice(0, 64), route: String(route ?? "").slice(0, 2000) }),
  /**
   * The app's update page's acts (lib/rail.js `updatePage`): Open its page, or Update this app; `install`, Update
   * Filament on it. @param {string} [how]
   */
  update: (how) => ipcRenderer.send("filament:machines-update", ...(how === "install" ? ["install"] : [])),

  // The desk (harness-preload.cjs has the same for This computer's page, and says each whole): told and answered while
  // this is one of the person's own machines, shown whole.
  /** @param {(desk: any) => void} fn */
  onDesk: (fn) => {
    let live = true;
    const off = hear("filament:desk", fn);
    void ipcRenderer.invoke("filament:desk").then((d) => void (live && d && fn(d)), () => {});
    return () => {
      live = false;
      off();
    };
  },
  /** @param {string} id @param {string[]} chains */
  seen: (id, chains) => ipcRenderer.invoke("filament:desk-seen", { id: String(id), chains: Array.isArray(chains) ? chains.slice(0, 50).map(String) : [] }),
  /** One of the desk's operations, its fields checked by the app (lib/desk.js `OPS`). @param {any} p @returns {Promise<any>} */
  call: (p) => ipcRenderer.invoke("filament:desk-call", { ...p }),
  /** @param {any} p @returns {Promise<boolean>} */
  showChat: (p) =>
    ipcRenderer.invoke("filament:desk-show", { machine: String(p?.machine ?? ""), route: String(p?.route ?? ""), rect: rectOf(p?.rect), theme: p?.theme === "light" ? "light" : "dark", focus: p?.focus === true }),
  /** @param {any} rect @param {boolean} [keys] */
  placeChat: (rect, keys) => ipcRenderer.send("filament:desk-place", rect ? rectOf(rect) : null, keys === true),
  hideChat: () => ipcRenderer.send("filament:desk-hide"),
  /** @param {any} p @returns {Promise<any>} */
  askChat: (p) => ipcRenderer.invoke("filament:desk-ask", { ...p }),
  /** @param {(g: any) => void} fn */
  onGuest: (fn) => hear("filament:desk-guest", (g) => fn({ id: String(g?.id ?? ""), hash: typeof g?.hash === "string" ? g.hash : null })),
  /** @param {(id: string) => void} fn */
  onKey: (fn) => hear("filament:desk-key", (id) => fn(String(id))),
  /** @param {(c: { machine: string, chain: string }) => void} fn */
  onContinue: (fn) => hear("filament:desk-continue", (c) => fn({ machine: String(c?.machine ?? ""), chain: String(c?.chain ?? "") })),
  /** The new-chat menu's other machines, with their projects, and by their names alone. @returns {Promise<{ machines: any[] } | null>} */
  machineProjects: () => ipcRenderer.invoke("filament:machine-projects"),
  machineNames: () => ipcRenderer.invoke("filament:machine-names"),
});

contextBridge.exposeInMainWorld("filamentBrowser", {
  /**
   * The tab's page over the pane: true once it is there, false where the app holds no such tab of this machine's.
   * @param {string} tab @param {{ x: number, y: number, width: number, height: number }} rect  the pane's, in CSS pixels
   * @param {{ lock?: boolean }} [o]  `lock`: an agent drives it — the veil over it
   * @returns {Promise<boolean>}
   */
  place: (tab, rect, o) =>
    ipcRenderer.invoke("filament:browser-place", {
      tab: String(tab),
      rect: rect ? { x: Number(rect.x), y: Number(rect.y), width: Number(rect.width), height: Number(rect.height) } : null,
      lock: o?.lock === true,
    }),
  /** Every page this machine's view shows, parked again. */
  park: () => ipcRenderer.send("filament:browser-park"),
  /**
   * The developer's hand on the page, as the app says it: `{ state: "take" | "held" | "away" | "over", tab, left? }`.
   * @param {(m: any) => void} fn @returns {() => void}  stops hearing it
   */
  onHand: (fn) => {
    const heard = (_e, m) => fn(m);
    ipcRenderer.on("filament:browser-hand", heard);
    return () => ipcRenderer.removeListener("filament:browser-hand", heard);
  },
  /** The hold ended at the pane (Give back): the app stops watching the pointer. */
  handOff: () => ipcRenderer.send("filament:browser-hand-off"),
});
