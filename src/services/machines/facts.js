// @ts-check
// What another machine has to work with, as its Filament says it to a device of its: its processors and how busy they
// are, its memory, the room on the disk work goes to, the models that answer there. Read alike by Run on (app/agent/remote-agents.js `placesFor`) and by
// the list of machines a chat can go on on, this Filament's (app/move-places.js) and the desktop app's
// (desktop/lib/chat-moves.js). Its words are another machine's: each a number, or cut and cleaned.
import { addressWords } from "../../core/notices.js";
import { readLoad, workDisk } from "./gauges.js";

/** The longest model id another machine's list names: a longer one is no model's, and is not said. */
export const MODEL_ID_MOST = 256;
/** The most models read of one. */
const MODELS_MOST = 300;
/** A number another machine sends, where it is one. @param {unknown} x */
export const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/**
 * The models a machine's GET /models says answer there: those it marks answering, where it marks any; else every one
 * but an effort's variant. @param {any} j @returns {any[]}
 */
export const answering = (j) => {
  /** @type {any[]} */
  const all = (Array.isArray(j?.models) ? j.models : []).filter((x) => x && typeof x === "object");
  const said = all.some((x) => "answers" in x);
  return all.filter((x) => (said ? x.answers === true : x.source !== "effort-variant"));
};

/**
 * @typedef {{ cpus: number | null, load1: number | null, busy: number | null, memFree: number | null, memTotal: number | null, diskFree: number | null, models: string[] | null }} Facts
 *   its processors and how busy they are now (`busy` percent; `load1`, a Unix load, where its Filament is too old to
 *   say that), its memory and the disk's room in bytes, the models that answer there; null what it did not say
 */
/** What a machine said nothing of. @type {Readonly<Facts>} */
export const NO_FACTS = Object.freeze({ cpus: null, load1: null, busy: null, memFree: null, memTotal: null, diskFree: null, models: null });

/**
 * The machine's facts. @param {(path: string) => Promise<any>} ask  one read of its admin API: its JSON, null where it gave none
 * @returns {Promise<Facts>}
 */
export async function factsOf(ask) {
  const [caps, now, models] = await Promise.all([ask("/machine/caps"), ask("/machine/load"), ask("/models")]);
  const cpu = caps?.cpu || {};
  const load = readLoad(now);
  const busy = load?.busy ?? num(cpu.busyPercent);
  return {
    cpus: load?.cpus ?? num(cpu.count),
    load1: busy === null ? num(cpu.load1) : null,
    busy,
    memFree: load?.memory?.availableBytes ?? num(caps?.memory?.freeBytes),
    memTotal: load?.memory?.totalBytes ?? num(caps?.memory?.totalBytes),
    diskFree: (load && workDisk(load.disks)?.freeBytes) ?? null,
    models: models ? answering(models).slice(0, MODELS_MOST).map((x) => addressWords(x?.id, { most: MODEL_ID_MOST })) : null,
  };
}

/**
 * Why a chat cannot go on on a machine from here, by what its GET /remote/me says of the device asking, in words; null
 * where it can: the device has full access there, and that Filament takes chats.
 * @param {any} me @param {string} name  the machine's
 */
export function moveRefusal(me, name) {
  const d = me?.who === "device" ? me.device : null;
  if (d?.scope !== "full" && !(d?.scope === "agent" && d.grants?.agents === true && d.grants?.full === true))
    return `${name} gives this machine no full access: pair with it as Full, or switch on Full control for it, in Settings › Remote access`;
  if (!Array.isArray(me.desk) || !me.desk.includes("move")) return `${name} runs an older Filament, which takes no chats: update it there`;
  return null;
}
