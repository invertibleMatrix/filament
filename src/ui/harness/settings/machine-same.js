// @ts-check
// What is the same on the person's machines, on this computer's page of Settings › Machines: its memories, and its
// settings, skills and saved agents, a switch each that says where it stands; and what stood differently before the
// machines met, folded, each with whose is to stand. Nothing of that is written over until the person picks.
import { keyWords } from "../../lib/format.js";
import { toggle } from "../lib/parts.js";
import { fold, foot, note, press, row } from "./machine-parts.js";
import { SAME, sameWords } from "./machine-words.js";

/** @typedef {import("./machines.js").Page} Page */
/** @typedef {import("../lib/config-rows.js").ConfigKit} ConfigKit */

/** The rows, none where no other machine of theirs tells of it. @param {Page} p @param {ConfigKit} kit @param {string} it  this machine, as its page names it */
export function sameRows(p, kit, it) {
  const { settings } = p.live.group ?? {};
  const shares = one(p, kit, it, "settings");
  return [
    one(p, kit, it, "memories"),
    shares,
    shares && settings?.differs ? differing(p, Number(settings.differs), it) : null,
    shares && settings?.left?.length ? notTaken(p, settings.left) : null,
    shares && settings?.held?.length ? staysHere(p, settings.held, it) : null,
  ].flat().filter(Boolean);
}

/** One of them: its switch, and where it is the same. @param {Page} p @param {ConfigKit} kit @param {string} it @param {keyof typeof SAME} what */
function one(p, kit, it, what) {
  const { m, live } = p;
  const { path, label, title } = SAME[what];
  if (!kit.leaf(path) || !live.yours().some((x) => x[what])) return null;
  const on = kit.value(path) !== false;
  // The page may know that it was switched on before the machines' own answer does.
  const kept = String(live.group?.[what]?.kept ?? "");
  const { words, warn } = sameWords(on ? (kept === "switched off" ? "" : kept) : null, live.yours(), it, what, ["differs", "left", "held"].reduce((n, k) => n + (live.group?.[what]?.[k]?.length ?? (Number(live.group?.[what]?.[k]) || 0)), 0));
  return row(m, { label, path, title, sub: words, warn, end: toggle(m, { label, on, onChange: (v) => void kit.setField(path, v) }) });
}

/** What a thing is called here: a setting by its row's words, a skill and an agent by its name. @param {any} d */
const nameOf = (d) => (d.kind === "setting" ? keyWords(d.name.split(".").pop()) : d.kind === "skill on" ? `Skill ${d.name} in every chat` : d.kind === "skill" ? `Skill ${d.name}` : `Agent ${d.name}`);

/** What stood differently as the machines met: each with what every machine has, and whose is to stand. @param {Page} p @param {number} n @param {string} it */
function differing(p, n, it) {
  const { m, live, acts } = p;
  const mine = it === "this computer" ? "This computer" : it;
  return fold(m, {
    label: `${n} ${n === 1 ? "was" : "were"} set differently`, sub: "Each machine keeps its own until you pick whose is to stand, or change it", warn: true,
    open: p.open("differs"), toggle: () => p.toggle("differs"),
    more: () => {
      const list = live.differsNow();
      if (!list) return [note(m, "Reading what differs…")];
      if (!Array.isArray(list)) return [note(m, `What differs could not be read: ${list.unread}`)];
      /** Every machine that has one of its own, once. @type {Map<string, string>} */
      const others = new Map(list.flatMap((d) => d.there.map((/** @type {any} */ t) => [t.mark, t.machine])));
      const rows = list.map((d) =>
        row(m, { title: d.kind === "setting" ? d.name : "", wide: [
          m("span", { class: "mch-l" }, nameOf(d)),
          m("div", { class: "mch-whose" }, ...[{ mark: null, machine: mine, words: d.here || "as it is here" }, ...d.there].flatMap((t) => [
            m("span", { class: "pt-d" }, t.machine), m("span", {}, t.words),
            press(m, t.mark ? "Use" : "Keep", () => void acts.stands([d.key], t.mark ? t : null, nameOf(d)), { label: `${t.mark ? `Use ${t.machine}'s` : `Keep ${it}'s`}: ${nameOf(d)}`, title: "On all of your machines", disabled: acts.picking() }),
          ])),
        ] }));
      if (list.length < 2) return rows;
      return [...rows, foot(m, m("span", { class: "pt-d" }, "All of them:"),
        press(m, `Keep ${it}'s`, () => void acts.standsAll(list.map((d) => d.key), null), { disabled: acts.picking() }),
        ...[...others].map(([mark, machine]) => press(m, `Use ${machine}'s`, () => void acts.standsAll(list.filter((d) => d.there.some((/** @type {any} */ t) => t.mark === mark)).map((d) => d.key), { mark, machine }), { disabled: acts.picking() })))];
    },
  });
}

/** What another machine has and this one could not take, and why. @param {Page} p @param {{ name: string, why: string, machine: string }[]} left */
const notTaken = (p, left) =>
  fold(p.m, {
    label: `${left.length} could not be taken`, sub: "They stay as they are here", warn: true, open: p.open("left"), toggle: () => p.toggle("left"),
    more: () => left.map((x) => note(p.m, `${x.name} from ${x.machine}: ${x.why}`)),
  });

/** What is here and cannot go to the others now, and why. @param {Page} p @param {{ name: string, why: string }[]} held @param {string} it */
const staysHere = (p, held, it) =>
  fold(p.m, {
    label: `${held.length} ${held.length === 1 ? "stays" : "stay"} on ${it}`, sub: "Nothing is written over them", warn: true, open: p.open("held"), toggle: () => p.toggle("held"),
    more: () => held.map((x) => note(p.m, `${x.name}: ${x.why}`)),
  });
