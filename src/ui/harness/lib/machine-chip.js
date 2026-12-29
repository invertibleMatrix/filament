// @ts-check
// The machine chip (the owner's of 11-08, from the Mac over LAN: a dropdown left of Changes in the rail's place): in the
// desktop app, once another machine is kept beside this one, the header's chip says which machine this page is — its
// state's dot, its icon in its colour (the remote desk of 11-22), its name —, whether a machine is overloaded, and how
// many chats wait on you on the others; a press opens the app's own popover under it
// (desktop/lib/rail.js), where another machine is picked or added. What it hears and asks goes through the app's
// `filamentMachines` — This computer's page has it (harness-preload.cjs), another machine's page in the window has it
// alone (machine-preload.cjs) —; in a browser there is none, and no chip.
import { h, setHtml } from "../../lib/dom.js";
import { ICONS as GLYPHS, glyphOf, icon } from "./icons.js";
import { tooltip } from "./ui.js";
// The colours a machine wears, a class of the chip's icon each, and its icons: one the app says that the page has not
// drawn none.
import { MACHINE_COLORS as COLORS, MACHINE_ICONS as ICONS } from "./desk.js";

/** The state's words, as the popover says them. */
const STATE_WORDS = { online: "connected", reconnecting: "reconnecting", offline: "offline" };

/** A machine's icon in its colour, drawn in `face`; nothing where the app says neither. @param {any} face @param {any} m */
function drawFace(face, m) {
  const ic = ICONS.includes(m?.icon) ? String(m.icon) : "";
  const tone = COLORS.includes(m?.color) ? String(m.color) : "";
  face.hidden = !ic;
  face.className = `mc-ic${tone ? ` c-${tone}` : ""}`;
  setHtml(face, ic ? glyphOf(ic) : "");
}

/** The tags drawn as the app says the machines, held weakly: a page gone takes its tag with it. @type {Set<WeakRef<HTMLElement>>} */
const tags = new Set();
/** How each is drawn. @type {WeakMap<HTMLElement, (s: any) => void>} */
const drawOf = new WeakMap();
/** The state the app said last, and the bridge it is heard from: once for every tag. @type {{ bridge: any, state: any }} */
const heard = { bridge: null, state: null };

/**
 * An element drawn by the machines' state for as long as the page keeps it. @template {HTMLElement} T
 * @param {any} bridge @param {T} el @param {(s: any) => void} draw @returns {T}
 */
function drawnBy(bridge, el, draw) {
  if (!bridge || typeof bridge.onState !== "function") return el;
  drawOf.set(el, draw);
  tags.add(new WeakRef(el));
  if (heard.bridge !== bridge) {
    heard.bridge = bridge;
    heard.state = null;
    bridge.onState((/** @type {any} */ s) => {
      heard.state = s;
      for (const ref of tags) {
        const tag = ref.deref();
        if (tag) drawOf.get(tag)?.(s);
        else tags.delete(ref);
      }
    });
  } else if (heard.state) draw(heard.state);
  return el;
}

/**
 * The machine a page is of, first in the path at its top (Settings › Accounts, Library › Memory): its icon and its name,
 * once another machine is kept beside this one. Hidden until then, and in a browser.
 * @param {{ bridge?: any }} [o] @returns {HTMLElement}
 */
export function machineCrumb({ bridge = /** @type {any} */ (globalThis).filamentMachines } = {}) {
  const face = h("span", { class: "mc-ic", "aria-hidden": "true", hidden: true });
  const name = h("span", { class: "mc-at-name" });
  const el = h("span", { class: "mc-at", hidden: true }, face, name, h("span", { class: "mc-at-sep", "aria-hidden": "true" }, "›"));
  return drawnBy(bridge, el, (s) => {
    el.hidden = !s?.shown || !s.name;
    if (el.hidden) return;
    drawFace(face, s);
    name.textContent = String(s.name);
  });
}

/**
 * Where a chat runs, under its box: said only while it is shown over another machine's page, whose name the top bar's
 * button wears (desktop/lib/rail.js `pageState`'s `runs`).
 * @param {{ bridge?: any }} [o] @returns {HTMLElement}
 */
export function runsOnTag({ bridge = /** @type {any} */ (globalThis).filamentMachines } = {}) {
  const face = h("span", { class: "mc-ic", "aria-hidden": "true", hidden: true });
  const name = h("span", { class: "mc-runs-name" });
  const el = h("span", { class: "mc-runs", hidden: true }, face, name);
  let titled = "";
  tooltip(el, { title: () => titled });
  return drawnBy(bridge, el, (s) => {
    const who = String(s?.runs?.name || "");
    el.hidden = !who;
    if (!who) return;
    drawFace(face, s.runs);
    name.textContent = `Runs on ${who}`;
    titled = `This chat runs on ${who}${s.name ? `. Settings and the other pages here are ${s.name}'s.` : ""}`;
  });
}

/**
 * What this computer is overloaded in (services/machine-overload.js), and whether the person wants any machine's said
 * (`ui.desk.overload`), handed to the app as either moves: its chips and its popover say it for every machine. Nothing
 * where the page has no such bridge — a browser, another machine's page, an app from before it.
 * @param {{ bridge?: any, hear: (fn: (msg: any) => void) => unknown, said: () => boolean, onMoved: (fn: () => void) => unknown }} o
 *   `hear`: the events feed (lib/bus.js `onBus`); `onMoved`: told as the configuration moves
 */
export function tellOverload({ bridge = /** @type {any} */ (globalThis).filamentMachines, hear, said, onMoved }) {
  if (typeof bridge?.overload !== "function") return;
  /** @type {any[]} */
  let spells = [];
  let told = "";
  const tell = () => {
    const now = { said: said(), spells };
    const key = JSON.stringify(now);
    if (key !== told) (told = key), bridge.overload(now);
  };
  hear((msg) => {
    if (msg?.type !== "hello" && msg?.type !== "overload") return;
    spells = (msg.type === "hello" ? msg.overload : msg.spells) ?? [];
    tell();
  });
  onMoved(tell);
}

/**
 * The chip, or null where no bridge is: hidden until the app says another machine is kept, then drawn as each state
 * the app sends says — and its press asks the app for the popover at its rectangle.
 * @param {{ bridge?: any, tip?: (el: HTMLElement, o: { title: string | (() => string) }) => void }} [o]  `bridge`: the app's
 *   `filamentMachines`; `tip`: the header's tooltip
 * @returns {{ el: HTMLButtonElement, stop: () => void } | null}
 */
export function machineChip({ bridge = /** @type {any} */ (globalThis).filamentMachines, tip } = {}) {
  if (!bridge || typeof bridge.onState !== "function" || typeof bridge.open !== "function") return null;
  const dot = h("i", { class: "mc-dot", "aria-hidden": "true" });
  const face = h("span", { class: "mc-ic", "aria-hidden": "true", hidden: true });
  const name = h("span", { class: "pbtn-label mc-name" });
  const over = h("span", { class: "mc-over", "aria-hidden": "true", hidden: true, html: GLYPHS.gauge });
  const count = h("span", { class: "mc-count", hidden: true });
  const el = /** @type {HTMLButtonElement} */ (
    h("button", { class: "pbtn hdr-machine hidden", type: "button", "aria-haspopup": "menu", "aria-expanded": "false" }, dot, face, name, h("span", { class: "pbtn-chev", html: icon("chevronDown") }), over, count)
  );
  /** The icon drawn now, by its name and colour: drawn again only when either moves. */
  let faced = "";
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = el.getBoundingClientRect();
    bridge.open({ x: r.left, y: r.top, width: r.width, height: r.height });
  });
  /** Its tooltip's words, as the last state said them. */
  let titled = "";
  if (tip) tip(el, { title: () => titled });
  const stop = bridge.onState((/** @type {any} */ s) => {
    const shown = !!s?.shown;
    el.classList.toggle("hidden", !shown);
    if (!shown) return;
    const status = s.status === "online" || s.status === "offline" ? s.status : "reconnecting";
    const n = Math.max(0, Math.floor(Number(s.waiting) || 0));
    const who = String(s.name || "");
    dot.className = `mc-dot s-${status}`;
    // Its icon in its colour, where the app says one (an app before the remote desk says none).
    const look = `${s.icon} ${s.color}`;
    if (look !== faced) {
      faced = look;
      drawFace(face, s);
    }
    name.textContent = who;
    count.hidden = !n;
    count.textContent = n ? (n > 99 ? "99+" : String(n)) : "";
    el.classList.toggle("on", !!s.open);
    el.setAttribute("aria-expanded", String(!!s.open));
    // What this one is overloaded in, and how many others are (rail.js `pageState`).
    const [full, others] = [String(s.over?.here || ""), Math.max(0, Math.floor(Number(s.over?.others) || 0))];
    over.hidden = !full && !others;
    const loads = `${full ? ` · ${full}` : ""}${others ? ` · ${others === 1 ? "another machine is" : `${others} other machines are`} overloaded` : ""}`;
    const away = `${loads}${n ? ` · ${n} chat${n === 1 ? " waits" : "s wait"} on you on another machine` : ""}`;
    el.setAttribute("aria-label", `Machine: ${who}, ${STATE_WORDS[status]}${away}`);
    titled = `${who} — ${STATE_WORDS[status]}${away}. Switch machine`;
    if (!tip) el.title = titled;
  });
  return { el, stop: typeof stop === "function" ? stop : () => {} };
}
