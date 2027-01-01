// What is written on the phone's keyboard, as the page on the other machine is told it: a letter as the key it is, and
// what comes as a whole, a pasted line, a word the keyboard put right, as text put in.
import { keyEvents } from "../../../../src/core/browser.js";
import { changed } from "../keyboard/letters";

export type Input = { kind: "mouse" | "key" | "text"; [field: string]: unknown };
/** A key by its name: "Enter", "Tab", "Left". */
export function keyPress(name: string): Input[] {
  const said = keyEvents(name);
  return said.ok ? said.events.map((event) => ({ kind: "key", ...event })) : [];
}
/** Text put in where the page writes. */
export const textIn = (text: string): Input[] => (text ? [{ kind: "text", text }] : []);

/** What the page is told as what stands on the phone goes from `was` to `is`: the end of it is taken back, and what is new follows. */
export function typed(was: string, is: string): Input[] {
  const { back, more } = changed(was, is);
  // A plus parts the keys of a name, and a space is no name.
  return [...Array.from({ length: back }, () => keyPress("Backspace")).flat(), ...(more.length === 1 && /^[!-*,-~]$/.test(more[0]!) ? keyPress(more[0]!) : more.join("") === " " ? keyPress("Space") : textIn(more.join("")))];
}

/** The keyboard for the field a press went to, as the page says it (src/core/browser.js `FIELD_ASKED`). */
export const keyboardOf = (field: string) =>
  field === "email" ? "email-address" as const : field === "url" ? "url" as const : field === "search" ? "web-search" as const : field === "number" || field === "tel" ? "numbers-and-punctuation" as const : "default" as const;
