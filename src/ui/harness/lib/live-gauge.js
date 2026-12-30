// @ts-check
// What a running turn's events say of its figures, for the page (app/meter.js) and for the phone's app: the prompt its
// newest round sent, or its agent counted, the window it runs against, its newest model call's prompt and how fast it
// writes.
import { fmt } from "../../lib/format.js";
import { callOf } from "./cache-words.js";

/**
 * Keeps on `live` what an event of its run says of the turn's figures, and answers which of them moved, "" for none:
 * `call` its newest model call's prompt (`round-cache`); `speed`, as the server measures it for the tray too (`tps`);
 * `chars` the calls a round writes, as the model writes their input (a file's whole text, an edit: writing all the same,
 * so the gauge measures it with the words, the owner's word of 10-27); `model` the one its rounds go to from a switch it
 * took; `window` the window it runs against, said at its start and again at that switch (the owner's of 12-05); `held`
 * the loop's own measure of what each round sends (BUG-20), or a coding agent's own count of its context as it works
 * (HarnessV3-ACP AC3-5), with the output streamed when it came (`base`).
 * @param {any} live @param {any} e @returns {"" | "call" | "speed" | "chars" | "model" | "window" | "held"}
 */
export function gaugeHeard(live, e) {
  switch (e?.type) {
    case "round-cache": {
      const call = callOf(e);
      if (call) live.call = call;
      return call ? "call" : "";
    }
    case "speed":
      live.tps = Number(e.tps);
      return "speed";
    case "round-writing":
      (live.callChars ||= {})[String(e.round)] = Number(e.chars) || 0;
      return "chars";
    case "switched":
      if (typeof e.model === "string" && e.model) live.model = e.model;
      return "model";
    case "window":
      live.window = { window: Number(e.window) > 0 ? Number(e.window) : null, source: e.source ?? null, usable: Number(e.usable) > 0 ? Number(e.usable) : null };
      return "window";
    case "round-start":
      if (!(Number(e.context) > 0)) return "";
      live.meter = { tokens: Number(e.context), base: live.out || 0 };
      return "held";
    case "held":
      if (!(Number(e.tokens) > 0)) return "";
      live.meter = { tokens: Number(e.tokens), window: e.window ?? null, exact: e.exact !== false, base: live.out || 0 };
      return "held";
    default:
      return "";
  }
}

/**
 * How many characters the running reply wrote: its words and thinking, and the input of the calls its rounds wrote. Its
 * tokens are kept on `live` (`out`): they are part of the next request's prompt.
 * @param {any} live @param {readonly any[] | undefined} blocks
 */
export function wroteNow(live, blocks) {
  const calls = Object.values(live.callChars || {}).reduce((/** @type {number} */ n, /** @type {any} */ c) => n + (Number(c) || 0), 0);
  const chars = calls + (blocks || []).reduce((/** @type {number} */ n, /** @type {any} */ b) => n + (b.text || "").length, 0);
  live.out = fmt.tokens(chars);
  return chars;
}
