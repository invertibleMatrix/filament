// What is written on the phone's keyboard, as the page on the other machine is told it: a letter as the key it is, and
// what comes as a whole, a pasted line, a word the keyboard put right, as text put in.
import { keyEvents } from "../../../../src/core/browser.js";

export type Input = { kind: "mouse" | "key" | "text"; [field: string]: unknown };
/** A key by its name: "Enter", "Tab", "Left". */
export function keyPress(name: string): Input[] {
  const said = keyEvents(name);
  return said.ok ? said.events.map((event) => ({ kind: "key", ...event })) : [];
}
/** Text put in where the page writes. */
export const textIn = (text: string): Input[] => (text ? [{ kind: "text", text }] : []);

/** A face of several signs is taken back as one: a skin, a flag's two halves, those joined to one another. */
function letters(text: string): string[] {
  const all: string[] = [];
  let flag = false;
  for (const sign of text) {
    const at = sign.codePointAt(0)!;
    const half = at >= 0x1f1e6 && at <= 0x1f1ff;
    const joins = at === 0x200d || at === 0xfe0f || at === 0xfe0e || at === 0x20e3 || (at >= 0x1f3fb && at <= 0x1f3ff) || (at >= 0xe0020 && at <= 0xe007f);
    if (all.length && (joins || all.at(-1)!.endsWith("\u200d") || (half && flag))) all[all.length - 1] += sign;
    else all.push(sign);
    flag = half && !flag;
  }
  return all;
}

/** What the page is told as what stands on the phone goes from `was` to `is`: the end of it is taken back, and what is new follows. */
export function typed(was: string, is: string): Input[] {
  const before = letters(was);
  const now = letters(is);
  let same = 0;
  while (same < before.length && before[same] === now[same]) same++;
  const back = before.slice(same).flatMap(() => keyPress("Backspace"));
  const more = now.slice(same);
  // A plus parts the keys of a name, and a space is no name.
  return [...back, ...(more.length === 1 && /^[!-*,-~]$/.test(more[0]!) ? keyPress(more[0]!) : more.join("") === " " ? keyPress("Space") : textIn(more.join("")))];
}

/** The keyboard for the field a press went to, as the page says it (src/core/browser.js `FIELD_ASKED`). */
export const keyboardOf = (field: string) =>
  field === "email" ? "email-address" as const : field === "url" ? "url" as const : field === "search" ? "web-search" as const : field === "number" || field === "tel" ? "numbers-and-punctuation" as const : "default" as const;
