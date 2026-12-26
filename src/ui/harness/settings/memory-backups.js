// @ts-check
// Memory's backups on Settings › Memory (the owner's of 12-26: what only the old console did): when the last was taken,
// one taken now, and each one kept, with Restore, which says first what it replaces and what it loses. The settings of
// the daily one stand above it (memory-engine.js).
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { sizeWords } from "../lib/labels.js";
import { confirmDialog } from "../lib/ui.js";

/** How many are listed before the rest are asked for. */
const SHOWN = 5;

/** @param {string | null | undefined} at */
const when = (at) => (at ? new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "at a time not kept");

/**
 * What stands over the list. @param {any} b  `GET /memory/backups`
 */
export function backupWords(b) {
  if (b.running) return "A backup is being taken…";
  if (!b.folder) return "Name a backup folder above, and one can be taken.";
  if (b.destinationExists === false) return "The backup folder is not there now: its drive may be away.";
  if (!b.last) return "None taken yet.";
  return `The last was taken ${when(b.last.at)}${b.last.bytes ? `, ${sizeWords(b.last.bytes)}` : ""}.`;
}

/**
 * @param {{ onToast?: (msg: string, kind?: string) => void }} [cb]
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, confirm?: typeof confirmDialog }} [io]
 * @returns {HTMLElement}
 */
export function memoryBackups(cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const ask = io.confirm || confirmDialog;
  const toast = cb.onToast || (() => {});
  const el = m("div", { class: "mbk" });
  let all = false;
  /** What is under way: "now", or the folder of the one being put back. */
  let busy = "";
  /** @type {any} */
  let got = null;

  const said = (/** @type {any} */ e) => String(e?.body?.error || e?.message || e);
  const read = async () => {
    try {
      got = await call("/memory/backups");
    } catch (/** @type {any} */ e) {
      return void el.replaceChildren(m("p", { class: "set-error" }, `The backups could not be read: ${said(e)}`));
    }
    draw();
  };
  /** @param {string} what @param {() => Promise<any>} fn @param {(r: any) => string} words */
  const act = async (what, fn, words) => {
    busy = what;
    draw();
    try {
      toast(words(await fn()));
    } catch (/** @type {any} */ e) {
      toast(said(e), "err");
    }
    busy = "";
    await read();
  };
  /** @param {any} b */
  const restore = async (b) => {
    const yes = await ask({
      title: `Put memory back as it was ${when(b.at)}?`,
      description: "The backup's files are checked first. Then memory and every chat's record are replaced by its copies, and memory's engine starts again. What was remembered or said since is lost, chats made since with it; chats deleted since come back. Where your machines share their memories, the others bring theirs back here: switch that off first to keep what the backup held.",
      confirmLabel: "Put it back",
      destructive: true,
    });
    if (yes) await act(String(b.dir), () => call("/memory/restore", { method: "POST", body: { dir: b.dir } }), () => `Memory is back as it was ${when(b.at)}`);
  };

  function draw() {
    const list = got?.backups || [];
    const may = !!got?.folder && got.destinationExists !== false && !got.running && !busy;
    const btn = (/** @type {string} */ label, /** @type {boolean} */ on, /** @type {() => void} */ onclick, title = "") =>
      m("button", { class: "ghost sm", type: "button", "data-writes": "", ...(title && { title }), ...(!on && { disabled: "" }), onclick }, label);
    el.replaceChildren(
      m("div", { class: "settings-row nset-row" },
        m("div", { class: "settings-row-text" }, m("div", { class: "settings-row-label" }, "Copies kept"), m("div", { class: "settings-row-desc" }, busy === "now" ? "Taking one…" : backupWords(got || {}))),
        m("div", { class: "nset-acts" }, btn("Back up now", may, () => void act("now", () => call("/memory/backup", { method: "POST", body: {} }), (r) => `A backup was taken${r?.bytes ? `, ${sizeWords(r.bytes)}` : ""}`)))),
      ...(all ? list : list.slice(0, SHOWN)).map((/** @type {any} */ b) => m("div", { class: "settings-row nset-row mbk-row" },
        m("div", { class: "settings-row-text", title: String(b.dir || "") },
          m("div", { class: "settings-row-label" }, when(b.at)),
          m("div", { class: "settings-row-desc" }, b.broken ? "It cannot be read." : [b.bytes ? sizeWords(b.bytes) : "", b.place ? "kept by Filament itself" : ""].filter(Boolean).join(" · "))),
        b.broken ? null : btn(busy === String(b.dir) ? "Putting it back…" : "Restore…", !busy && !got.running, () => void restore(b)))),
      ...(!all && list.length > SHOWN ? [m("button", { class: "ghost sm mbk-more", type: "button", onclick: () => { all = true; draw(); } }, `Show ${list.length - SHOWN} older`)] : []));
  }
  void read();
  return el;
}
