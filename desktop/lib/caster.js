// @ts-check
// A Browser tab as live video, for a page that watches it with no app of its own (browser-host.js `cast`): the app
// captures the tab — parked too, which paints then as one in sight does — and its machine's video encoder makes the
// pieces, in a window no one sees (caster.html, caster-page.js), made as the first is asked for and closed a while after
// the last ends. Measured on 12-30 on a parked page in motion, 1280 × 800: 60 frames a second in 2.4 Mbit/s, where its
// pictures were 4 in 6.8.
import { join } from "node:path";
import { nameRenderer } from "./renderer-names.js";

/** How long the window stays with nothing to cast: a pane covered a moment, or another tab, asks again soon. */
export const IDLE_MS = 60_000;
/** Its profile, in memory: of nothing of the person's. */
const PARTITION = "filament-caster";
const CHANNEL = "filament:caster";

/** @typedef {{ key: boolean, codec: string, data: Uint8Array }} Piece  a piece of the video; `key`: it stands by itself */
/** @typedef {{ stop: () => void, key: () => void, slower: () => void, hold: (on: boolean) => void }} Film  a tab's video: stopped, its next piece one that stands by itself, fewer bits a second; held still while the tab is drawn another way a moment */

/**
 * @param {{ electron: { BrowserWindow: any, ipcMain: any, session: any }, dir: string, idleMs?: number }} o  `dir`: the app's own folder, where its page is
 */
export function createCaster({ electron: { BrowserWindow, ipcMain, session }, dir, idleMs = IDLE_MS }) {
  /** @type {any} */
  let win = null;
  /** @type {Promise<any> | null} */
  let opened = null;
  /** @type {any} */
  let idle = null;
  let n = 0;
  /** @type {Map<string, { piece: (p: Piece) => void, lost: (why: string) => void }>} */
  const casts = new Map();

  /** The window gone, with all it cast. @param {string} why */
  const gone = (why) => {
    const was = win;
    win = null;
    opened = null;
    clearTimeout(idle);
    const all = [...casts.values()];
    casts.clear();
    for (const c of all) c.lost(why);
    if (was && !was.isDestroyed()) was.destroy();
  };
  const open = () => {
    if (opened) return opened;
    const mine = (async () => {
      const own = session.fromPartition(PARTITION);
      const its = (/** @type {any} */ wc, /** @type {string} */ what) => what === "media" && !!win && wc === win.webContents;
      own.setPermissionRequestHandler((/** @type {any} */ wc, /** @type {string} */ what, /** @type {(yes: boolean) => void} */ answer) => answer(its(wc, what)));
      own.setPermissionCheckHandler((/** @type {any} */ wc, /** @type {string} */ what) => its(wc, what));
      const w = new BrowserWindow({ show: false, skipTaskbar: true, title: "Filament's browser, live", webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: PARTITION, preload: join(dir, "caster-preload.cjs") } });
      win = w;
      nameRenderer(w.webContents, "the Browser pane's live video");
      w.webContents.on("render-process-gone", () => void (win === w && gone("its window went")));
      await w.loadFile(join(dir, "caster.html"));
      return w;
    })();
    opened = mine;
    mine.catch((/** @type {any} */ e) => void (opened === mine && gone(String(e?.message || e))));
    return mine;
  };
  const heard = (/** @type {any} */ e, /** @type {any} */ m) => {
    if (!win || e?.sender !== win.webContents) return;
    const c = casts.get(String(m?.id));
    if (m?.op === "piece") return c?.piece({ key: m.key === true, codec: String(m.codec), data: m.data });
    if (m?.op !== "lost" || !c) return;
    casts.delete(String(m.id));
    c.lost(String(m.why || "it stopped"));
    rests();
  };
  ipcMain.on(CHANNEL, heard);
  /** With nothing left to cast the window goes, a while later. */
  const rests = () => {
    clearTimeout(idle);
    if (casts.size || !win) return;
    idle = setTimeout(() => gone(""), idleMs);
    idle.unref?.();
  };

  return {
    /**
     * A tab's video from now on. @param {any} wc  its page
     * @param {{ width: number, height: number, full?: { width: number, height: number }, codecs: readonly string[] }} how  `full`: the size the tab
     *   is captured at, where the page is drawn in its top left corner alone: the video is that corner
     * @param {{ piece: (p: Piece) => void, lost: (why: string) => void }} to  `lost`: it ended by itself, or never began @returns {Film}
     */
    start(wc, { width, height, full = { width, height }, codecs }, to) {
      const id = String(++n);
      clearTimeout(idle);
      casts.set(id, to);
      let started = false;
      /** @param {Record<string, any>} m */
      const say = (m) => void (win && !win.isDestroyed() && win.webContents.send(CHANNEL, { id, ...m }));
      const began = open().then(
        (w) => {
          if (casts.get(id) !== to || wc.isDestroyed()) return;
          started = true;
          say({ op: "start", source: wc.getMediaSourceId(w.webContents), width, height, full, codecs });
        },
        () => {},
      );
      const then = (/** @type {string} */ op) => void began.then(() => started && say({ op }));
      return {
        stop: () => {
          if (!casts.delete(id)) return;
          then("stop");
          rests();
        },
        key: () => then("key"),
        slower: () => then("slower"),
        hold: (on) => then(on ? "hold" : "go"),
      };
    },
    /** The app quits. */
    close() {
      ipcMain.removeListener?.(CHANNEL, heard);
      casts.clear();
      gone("");
    },
  };
}
/** @typedef {ReturnType<typeof createCaster>} Caster */
