// @ts-check
// An IDE on this computer asks to press as the desktop app's window does (the owner's of 12-11: who tries Filament in
// a JetBrains IDE comes to the app after, and that must not break them). While the app holds its key, a browser here
// presses nothing (http/guards.js `pressRefusal`): the JetBrains plugin's page, signed in as one, would answer no ask
// once the app took its Filament over. So the plugin asks, and the app's window answers — one press of the person's,
// never a program's. Allowed, the IDE's page presses: its device is marked so (devices.js `allow`), or, where it is
// still to pair, the IDE is handed a code that pairs it so (`startPairing({ allowed })`).
// Any program running as the person can ask too, under any name: Filament cannot tell the plugin from it. What tells
// them apart is the IDE's own window, which no other program draws in: the IDE shows a number of two digits, the app's
// card three of them, and the person presses the one the IDE shows — that press is the Allow (as an authenticator's
// number matching is). A wrong one turns the ask away. A program's ask gets no Allow by chance but once in ninety.
// Kept in memory alone: an ask is a moment's, asked again by the IDE where Filament started anew. Each holds a secret
// the asker alone was handed, by which it takes the answer. Plain Node.
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { same } from "../core/hash.js";
import { cleanName } from "./machine.js";
import { CODE_TTL_MS } from "./devices.js";

/** How long an ask waits for its answer. */
export const IDE_ASK_MS = 10 * 60_000;
/** How long an answer can be taken: a code it hands runs out as soon. */
export const IDE_ANSWER_MS = CODE_TTL_MS;
/** How many asks wait at once: the oldest goes past them. */
export const IDE_ASKS_OPEN = 5;
/** How many numbers the app's card offers, the IDE's among them. */
export const IDE_CHOICES = 3;

/**
 * An ask as kept: `device`, the browser here it is for (its id), or null where the IDE is still to pair; `match`, the
 * number the IDE shows, among `choices`; `code` and `pageHost`, where its Allow made a code for it.
 * @typedef {{ id: string, secret: string, name: string, device: string | null, match: number, choices: number[], at: number,
 *   state: "waiting" | "allowed" | "declined" | "wrong", answeredAt: number, code?: string, pageHost?: string }} IdeAsk
 */
/** An ask as the app's window sees it: its numbers, never which is the IDE's, nor its secret or a code. @typedef {{ id: string, name: string, at: number, paired: boolean, choices: number[] }} ShownAsk */
/** What its asker takes: where it stands, and the code where its Allow made one. @typedef {{ state: "waiting" | "allowed" | "declined" | "wrong" | "gone", code?: string, pageHost?: string }} Taken */

/** A number of two digits. */
const twoDigits = () => randomInt(10, 100);

/** @param {{ now?: () => number }} [o] */
export function createIdeAsks({ now = Date.now } = {}) {
  /** @type {IdeAsk[]} */
  let asks = [];
  const sweep = () => {
    const t = now();
    asks = asks.filter((a) => (a.state === "waiting" ? t - a.at < IDE_ASK_MS : t - a.answeredAt < IDE_ANSWER_MS));
  };
  return {
    /**
     * A new ask: its id, the secret its asker takes the answer by, and the number the IDE shows. One of a device — the
     * caller proved it holds that device's sign-in — takes the place of that device's ask still waiting; an IDE still to
     * pair proves nothing, and replaces none.
     * @param {{ name?: unknown, device?: string | null }} o
     * @returns {{ id: string, secret: string, name: string, match: number }}
     */
    ask({ name, device = null }) {
      sweep();
      if (device) asks = asks.filter((a) => !(a.device === device && a.state === "waiting"));
      const kin = asks.filter((a) => a.state === "waiting");
      const goes = new Set(kin.slice(0, Math.max(0, kin.length - IDE_ASKS_OPEN + 1)));
      const match = twoDigits();
      const choices = [match];
      while (choices.length < IDE_CHOICES) {
        const n = twoDigits();
        if (!choices.includes(n)) choices.push(n);
      }
      for (let i = choices.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [choices[i], choices[j]] = [choices[j], choices[i]];
      }
      /** @type {IdeAsk} */
      const a = { id: randomUUID(), secret: randomBytes(24).toString("base64url"), name: cleanName(name) || "An IDE", device, match, choices, at: now(), state: "waiting", answeredAt: 0 };
      asks = [...asks.filter((x) => !goes.has(x)), a];
      return { id: a.id, secret: a.secret, name: a.name, match };
    },
    /** The asks waiting, oldest first. @returns {ShownAsk[]} */
    waiting() {
      sweep();
      return asks.filter((a) => a.state === "waiting").map((a) => ({ id: a.id, name: a.name, at: a.at, paired: a.device !== null, choices: [...a.choices] }));
    },
    /** The ask `id` while it waits, else null. @param {string} id @returns {IdeAsk | null} */
    get(id) {
      sweep();
      return asks.find((a) => a.id === id && a.state === "waiting") ?? null;
    },
    /**
     * The app window's answer to the ask `id`, while it waits: allowed (with the code it made, where it made one), Not
     * now, or a number that was not the IDE's. Whether it was waiting.
     * @param {string} id @param {"allowed" | "declined" | "wrong"} state @param {{ code?: string, pageHost?: string }} [made]
     */
    answer(id, state, made = {}) {
      sweep();
      const a = asks.find((x) => x.id === id && x.state === "waiting");
      if (!a) return false;
      a.state = state;
      a.answeredAt = now();
      if (state === "allowed" && made.code) Object.assign(a, { code: made.code, pageHost: made.pageHost });
      return true;
    },
    /**
     * What the asker of `id` takes by its secret: where its ask stands — an answer, again until it runs out, so one lost
     * on its way is taken again —; "gone" for an ask that ran out, or whose secret this is not.
     * @param {string} id @param {unknown} secret @returns {Taken}
     */
    take(id, secret) {
      sweep();
      const a = asks.find((x) => x.id === id);
      if (!a || typeof secret !== "string" || !same(a.secret, secret)) return { state: "gone" };
      return a.state === "allowed" && a.code ? { state: "allowed", code: a.code, pageHost: a.pageHost } : { state: a.state };
    },
  };
}

/** @typedef {ReturnType<typeof createIdeAsks>} IdeAsks */
