// @ts-check
// A machine is overloaded while chats work on it, at the sidebar's foot: its memory all but gone, its CPUs full for
// minutes, or a disk of theirs all but full (src/services/machine-overload.js says when) — with the chats that take the
// most of it, each with Move…, which opens the sheet that chat goes on elsewhere by. One card for this machine and every
// other one the desk tells. Not now holds for as long as it lasts, and an hour at least. Nothing is said that nothing
// here helps: no chat of Filament's takes much of it — a game does —, or there is no other machine to go to. What its
// chats take is asked of the very machine that is out of breath: where it does not answer, what it said last stands.
import { h, setHtml } from "../../lib/dom.js";
import { spellsOf } from "./desk.js";
import { ICONS } from "./icons.js";
import { sizeWords } from "./labels.js";

/** How often what the chats take is read again while it matters. */
export const READ_MS = 30_000;
/** How long Not now holds at least. */
export const LATER_MS = 60 * 60_000;
/** The most chats named. */
export const CHATS_MOST = 3;
/** The share of a machine's memory, and of its CPUs in %, a chat takes at least to be named: moving a lighter one helps nobody. */
export const MEMORY_SHARE = 0.03;
export const CPU_SHARE = 5;
/** What is worst comes first. */
const ORDER = ["memory", "cpu", "disk"];

/** @typedef {import("./desk.js").Spell} Spell */
/** @typedef {{ id: string, name: string, spells: Spell[] }} Machine  `id`: "" for this one */
/** @typedef {{ chat: string, memoryBytes: number, cpuPercent: number }} Takes */
/** @typedef {{ machine: Machine, spell: Spell, chats: { chat: string, title: string, takes: string }[] }} Said */

/** What is said of a spell: the card's line, and the one under it. @param {string} name @param {Spell} s */
export function overloadWords(name, s) {
  const left = s.totalBytes ? `${sizeWords(Number(s.freeBytes))} free of ${sizeWords(s.totalBytes)}` : "";
  if (s.of === "memory") return { title: `${name} is almost out of memory`, sub: left };
  if (s.of === "cpu") return { title: `${name} is at full load`, sub: "Its CPUs have been full for over 5 minutes" };
  return { title: `${name}: ${s.drive ? `disk ${s.drive}` : "its disk"} is almost full`, sub: [left, "builds and agents there can fail"].filter(Boolean).join(", ") };
}

/** The chats that take much of what a machine is out of, the most first. @param {Spell} s @param {readonly Takes[]} all @returns {{ chat: string, takes: string }[]} */
export function heaviest(s, all) {
  if (s.of === "disk") return [];
  const by = (/** @type {Takes} */ t) => (s.of === "memory" ? t.memoryBytes : t.cpuPercent);
  const least = s.of === "memory" ? (s.totalBytes ?? 0) * MEMORY_SHARE : CPU_SHARE;
  return all.filter((t) => by(t) > 0 && by(t) >= least).sort((a, b) => by(b) - by(a)).slice(0, CHATS_MOST)
    .map((t) => ({ chat: t.chat, takes: s.of === "memory" ? sizeWords(t.memoryBytes) : `${Math.round(t.cpuPercent)}%` }));
}

/**
 * Not now, kept in this browser: each machine's spell it was pressed for, by when that one began and when it was pressed.
 * @returns {{ get: () => Record<string, { since: number, at: number }>, set: (all: Record<string, { since: number, at: number }>) => void }}
 */
function laterKept() {
  const KEY = "harness.overload.later";
  return {
    get: () => {
      try {
        const v = JSON.parse(localStorage.getItem(KEY) || "{}");
        return v && typeof v === "object" ? v : {};
      } catch {
        return {};
      }
    },
    set: (all) => {
      try {
        localStorage.setItem(KEY, JSON.stringify(all));
      } catch {}
    },
  };
}

/**
 * @param {{ hear: (fn: (msg: any) => void) => unknown, name: () => string, others: () => readonly { id: string, name: string, overload: Spell[] }[],
 *   on: () => boolean, takes: (machine: string) => Promise<Takes[] | null>, elsewhere: () => Promise<boolean>, titleOf: (machine: string, chat: string) => string,
 *   move: (machine: string, chat: string) => void, later?: ReturnType<typeof laterKept>, now?: () => number, every?: (fn: () => void, ms: number) => unknown, shown?: () => boolean }} o
 *   `hear`: the events feed (lib/bus.js `onBus`); `name`: this machine's; `others`: the desk's other machines; `on`: whether the
 *   person wants it said here; `takes`: what a machine's chats take of it, "" for this one, null where it cannot tell;
 *   `elsewhere`: whether this machine's chats have another to go to; `titleOf`: a chat's, "" for one not listed
 * @returns {{ el: HTMLElement, look: () => void }}  `look`: what it is told by moved
 */
export function overloadCard({ hear, name, others, on, takes, elsewhere, titleOf, move, later = laterKept(), now = Date.now, every = setInterval, shown = () => globalThis.document?.visibilityState !== "hidden" }) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-overload", role: "status", "aria-live": "polite" }));
  el.hidden = true;
  /** @type {Spell[]} */
  let mine = [];
  let asked = 0;
  /** What was due as it was last read. */
  let dueNow = "[]";
  /** What the chats of each machine asked took, as it last said. @type {Map<string, Takes[]>} */
  let told = new Map();
  /** What is drawn, by its machines, spells and chats: figures alone move in place. */
  let drawn = "";

  const keyOf = (/** @type {Machine} */ m, /** @type {Spell} */ s) => `${m.id || "here"}/${s.of}`;
  /** Those that stand and were not put off, the worst first. @returns {{ machine: Machine, spell: Spell }[]} */
  const due = () => {
    if (!on()) return [];
    const kept = later.get();
    return [{ id: "", name: name(), spells: mine }, ...others().map((m) => ({ id: m.id, name: m.name, spells: m.overload }))]
      .flatMap((machine) => machine.spells.map((spell) => ({ machine, spell })))
      .filter(({ machine, spell }) => {
        const l = kept[keyOf(machine, spell)];
        return !l || (l.since !== spell.since && now() - l.at >= LATER_MS);
      })
      .sort((a, b) => ORDER.indexOf(a.spell.of) - ORDER.indexOf(b.spell.of) || a.spell.since - b.spell.since);
  };
  /** @param {{ machine: Machine, spell: Spell }[]} all @returns {Promise<Said[]>} */
  const worth = async (all) => {
    const reach = await elsewhere().catch(() => false);
    const read = new Map(await Promise.all([...new Set(all.filter((x) => x.spell.of !== "disk").map((x) => x.machine.id))].map(async (id) => /** @type {const} */ ([id, (await takes(id).catch(() => null)) ?? told.get(id)]))));
    told = new Map([...read].flatMap(([id, t]) => (t ? [[id, t]] : [])));
    return all.flatMap((x) => {
      if (!x.machine.id && !reach) return [];
      const take = read.get(x.machine.id);
      const chats = heaviest(x.spell, take ?? []).map((c) => ({ ...c, title: titleOf(x.machine.id, c.chat) || "A chat" }));
      return x.spell.of === "disk" || !take || chats.length ? [{ ...x, chats }] : [];
    });
  };

  /** @param {Said[]} all */
  const draw = (all) => {
    const [first, ...more] = all;
    el.hidden = !first;
    const key = JSON.stringify(all.map((x) => [keyOf(x.machine, x.spell), x.machine.name, x.spell, x.chats.map((c) => [c.chat, c.title])]));
    if (key === drawn) {
      for (const [i, fig] of Array.from(el.querySelectorAll(".ovl-takes")).entries()) fig.textContent = first.chats[i].takes;
      return;
    }
    drawn = key;
    if (!first) return void el.replaceChildren();
    const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
    setHtml(icon, ICONS.gauge);
    const words = overloadWords(first.machine.name, first.spell);
    el.replaceChildren(
      icon,
      h("div", { class: "upd-body" },
        h("div", { class: "upd-title" }, words.title),
        words.sub ? h("div", { class: "upd-sub" }, words.sub) : null,
        ...first.chats.map((c) => h("div", { class: "ovl-chat" },
          h("span", { class: "ovl-name", title: c.title }, c.title),
          h("span", { class: "ovl-takes" }, c.takes),
          h("button", { class: "ghost sm", type: "button", title: `Continue “${c.title}” on another machine`, onclick: () => move(first.machine.id, c.chat) }, "Move…"))),
        ...more.map((x) => h("div", { class: "upd-sub" }, `${overloadWords(x.machine.name, x.spell).title} too`)),
        h("div", { class: "upd-acts" }, h("button", { class: "ghost sm upd-later", type: "button", title: "Hide this until it happens again", onclick: () => {
          const at = now();
          later.set({
            ...Object.fromEntries(Object.entries(later.get()).filter(([, l]) => at - Number(l?.at) < 30 * 24 * LATER_MS)),
            ...Object.fromEntries(all.map((x) => [keyOf(x.machine, x.spell), { since: x.spell.since, at }])),
          });
          draw([]);
          look();
        } }, "Not now"))),
    );
  };
  async function paint() {
    const n = ++asked;
    const all = due();
    dueNow = JSON.stringify(all);
    const said = all.length ? await worth(all) : [];
    if (n === asked) draw(said);
  }

  const look = () => void (JSON.stringify(due()) !== dueNow && paint());

  hear((msg) => {
    if (msg?.type !== "hello" && msg?.type !== "overload") return;
    mine = spellsOf(msg.type === "hello" ? msg.overload : msg.spells);
    look();
  });
  every(() => void (shown() && due().length && paint()), READ_MS);
  return { el, look };
}
