// @ts-check
// The lists of what a chat made and what its agent looked at, in words and by their rules, pure, for the page's line over
// the box (conversation/seen-line.js) and the phone's app alike: what stands and what was cleared, how many, and each of
// the person's marks with the lists as it leaves them, drawn before Filament answers (app/sessions/made-list.js).
import { typeWord } from "./artifacts.js";

/**
 * The chat's lists, as Filament answers them (app/sessions/made-list.js says what each field is).
 * @typedef {{ key: string, title: string, at: number, turn: number | null, helper: string | null, exchange: number | null, closed?: true, fresh?: true }} Made
 * @typedef {Made & { kind: "artifact", name: string, icon: string, type: string, v: number, call: string | null, visual: string | null }} MadeArtifact
 * @typedef {Made & { kind: "picture", id: string, own: boolean }} MadePicture
 * @typedef {{ key: string, turn: number, at: number, pictures: { ref: string, name: string, at: number }[], gone: number, closed?: true }} LookedAt
 * @typedef {{ made: (MadeArtifact | MadePicture)[], looked: LookedAt[] }} Lists
 * @typedef {"made" | "looked"} Which
 * @typedef {{ change: { close?: { key: string, at: number }[], open?: string[], seen?: number }, as: (x: any) => any }} Mark  what Filament is told, and each thing as it leaves it
 */

export const count = (/** @type {number} */ n, /** @type {string} */ thing) => `${n} ${thing}${n === 1 ? "" : "s"}`;
/** A thing's name as a person reads it: a drawing's is its agent's own, `difficulty_curve`. @param {MadeArtifact | MadePicture} x */
export const madeName = (x) => (x.kind === "artifact" ? x.title : x.title.replace(/_+/g, " ").trim().replace(/^./, (c) => c.toUpperCase()));
/** What it is. @param {MadeArtifact | MadePicture} x */
export const madeKind = (x) => (x.kind === "artifact" ? `${typeWord(x.type)} · v${x.v}` : "Drawing");
/** The pictures of some groups, the newest first. @param {readonly LookedAt[]} groups */
export const newestFirst = (groups) => groups.flatMap((g) => [...g.pictures].reverse());
/** Those on a list, and those cleared off it. @template {{ closed?: true }} T @param {readonly T[]} list @returns {{ standing: T[], cleared: T[] }} */
export const standingOf = (list) => ({ standing: list.filter((x) => !x.closed), cleared: list.filter((x) => x.closed) });
/** How many some things of a list are, as its tab and its Undo count them. @param {Which} which @param {readonly any[]} things */
export const countOf = (which, things) => (which === "made" ? things.length : newestFirst(things).length);
/** @param {Which} which @param {readonly any[]} things */
export const countWords = (which, things) => count(countOf(which, things), which === "made" ? "thing" : "picture");
/** A list with nothing left on it. @param {Which} which */
export const emptyWords = (which) => `Everything here is cleared. What the agent ${which === "made" ? "makes" : "looks at"} next shows here.`;
/** Pictures Filament no longer keeps, "" for none. @param {LookedAt} g */
export const goneWords = (g) => (g.gone ? `${count(g.gone, "more picture")} no longer kept` : "");

/** Things taken off their list, each as far as it has come: one that changes after stands in it again. @param {readonly { key: string, at: number }[]} things @returns {Mark} */
export const clears = (things) => {
  const at = new Map(things.map((x) => [x.key, x.at]));
  return { change: { close: [...at].map(([key, t]) => ({ key, at: t })) }, as: (x) => (at.has(x.key) ? { ...x, closed: true } : x) };
};
/** Things put back on it. @param {readonly string[]} keys @returns {Mark} */
export const putsBack = (keys) => ({ change: { open: [...keys] }, as: (x) => (keys.includes(x.key) ? { ...x, closed: undefined } : x) });
/** What is new on the list of what was made. @param {Lists} lists */
export const newsOf = (lists) => lists.made.filter((x) => x.fresh && !x.closed);
/** All of it looked at, up to a time of its own. @param {number} to @returns {Mark} */
export const sees = (to) => ({ change: { seen: to }, as: (x) => (x.fresh ? { ...x, fresh: undefined } : x) });
