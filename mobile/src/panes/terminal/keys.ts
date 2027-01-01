// What a key, a word and a paste are to a program in a terminal, as xterm says them.
import { changed } from "../keyboard/letters";

/** How the program in it wants its keys now: `app`, the arrows its own way; `whole`, a paste marked as one. */
export type Modes = { app: boolean; whole: boolean };

const PLAIN: Readonly<Record<string, string>> = { Escape: "\x1b", Tab: "\t", Enter: "\r", Backspace: "\x7f", PageUp: "\x1b[5~", PageDown: "\x1b[6~" };
const MOVES: Readonly<Record<string, string>> = { Up: "A", Down: "B", Right: "C", Left: "D", Home: "H", End: "F" };

/** A key by its name, as the row over the keyboard has it: "Up", "Escape", "Interrupt"; any other is its own sign. */
export function keyBytes(name: string, { app, ctrl }: { app: boolean; ctrl: boolean }): string {
  const move = MOVES[name];
  if (move) return ctrl ? `\x1b[1;5${move}` : `\x1b${app ? "O" : "["}${move}`;
  if (name === "Interrupt") return "\x03";
  return PLAIN[name] ?? (ctrl ? withCtrl(name) : name);
}

/** A letter pressed with Ctrl; one that has none with it is itself. */
export function withCtrl(letter: string): string {
  if (letter === " ") return "\x00";
  if (letter === "?") return "\x7f";
  const at = letter.toUpperCase().charCodeAt(0);
  return letter.length === 1 && at >= 0x40 && at <= 0x5f ? String.fromCharCode(at & 0x1f) : letter;
}

/** The phone's keyboard curls quotes and joins dashes by itself: no shell reads those. */
const STRAIGHT: Readonly<Record<string, string>> = { "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "–": "--", "—": "--", "…": "..." };

/** What was written as the field went from `was` to `is`. */
export function typedBytes(was: string, is: string, ctrl = false): string {
  const { back, more } = changed(was, is);
  const words = more.length === 1 ? STRAIGHT[more[0]!] ?? more[0]! : more.join("");
  return "\x7f".repeat(back) + (ctrl && more.length === 1 ? withCtrl(words) : words.replace(/\r?\n/g, "\r"));
}

/** Words put in at once. What would end the mark of a paste early is no part of it. */
export function pasteBytes(text: string, { whole }: Pick<Modes, "whole">): string {
  const words = text.replace(/\r?\n/g, "\r");
  return whole ? `\x1b[200~${words.replaceAll("\x1b[201~", "")}\x1b[201~` : words;
}
/** How many lines a paste would run one after another: 0 where the program takes it as one. */
export const runsOf = (text: string, { whole }: Pick<Modes, "whole">) => (whole ? 0 : text.trimEnd().split(/\r?\n/).length > 1 ? text.trimEnd().split(/\r?\n/).length : 0);
