// What the made-up chats made and what their agents looked at, by its lists (src/app/sessions/made-list.js). What the
// person takes off one stays off while the app runs.
import { clears, putsBack, sees, type Lists, type MadeArtifact, type MadePicture } from "../../../src/ui/harness/lib/seen-words.js";

const MIN = 60_000;
const began = Date.now();
const page = (name: string, title: string, icon: string, type: string, v: number, ago: number, turn: number | null, more: Partial<MadeArtifact> = {}): MadeArtifact =>
  ({ kind: "artifact", key: `artifact:${name}`, name, title, icon, type, v, at: began - ago * MIN, turn, call: "c1", visual: null, helper: null, exchange: null, ...more });
const drawing = (id: string, ago: number, turn: number, more: Partial<MadePicture> = {}): MadePicture =>
  ({ kind: "picture", key: `picture:${id}`, id, title: id, at: began - ago * MIN, turn, own: false, helper: null, exchange: null, ...more });
const pictures = (name: string, from: number, n: number, ago: number) => Array.from({ length: n }, (_, i) => ({ ref: `${name}-${from + i}`, name: `The belt at ${360 + i * 24} px`, at: began - (ago + n - i) * MIN }));

const TOUCH: Lists = {
  made: [
    page("touch-report", "Touch test report", "check", "page", 3, 6, 2, { fresh: true }),
    drawing("stick_dead_zone", 9, 2, { fresh: true }),
    page("belt-balance", "Belt balance", "table", "app", 1, 38, 1),
    page("old-hud", "The old HUD, before the stick", "photo", "page", 2, 60 * 30, null),
  ],
  looked: [
    { key: "turn:2", turn: 2, at: began - 7 * MIN, pictures: pictures("float", 0, 5, 7), gone: 0 },
    { key: "turn:1", turn: 1, at: began - 42 * MIN, pictures: pictures("belt", 5, 14, 42), gone: 2 },
  ],
};

/** `turn`: a chat's last one; `n`: how many things it made there. */
export function createSeen() {
  const held = new Map<string, Lists>();
  const listsOf = (chain: string, turn: number, n: number): Lists => held.get(chain) ?? (chain === "touch" ? TOUCH : { made: Array.from({ length: n }, (_, i) => page(`${chain}-${i + 1}`, `Screenshot sheet ${i + 1}`, "photo", "page", 1, 12 + i, turn)), looked: [] });
  return function answer(chain: string, turn: number, n: number, change?: { close?: { key: string; at: number }[]; open?: string[]; seen?: number }): Lists {
    let lists = listsOf(chain, turn, n);
    for (const { as } of [...(change?.close ? [clears(change.close)] : []), ...(change?.open ? [putsBack(change.open)] : []), ...(change?.seen ? [sees(change.seen)] : [])])
      lists = { made: lists.made.map(as), looked: lists.looked.map(as) };
    held.set(chain, lists);
    return lists;
  };
}
