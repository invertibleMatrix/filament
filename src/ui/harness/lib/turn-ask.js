// @ts-check
// What a turn stops to ask the person, in plain values, for the page (conversation/interaction.js) and for the phone's
// app: a permission, with the command or the change it asks for and the answers it offers (`permissionSaid`), a question
// of the model's, with its choices (`questionSaid`), and whether an answer is one an agent reads (`replyProblem`).
import { keepsWords, offerWords } from "./labels.js";

/** @typedef {import("./labels.js").Offer} Offer */
/** @typedef {import("./labels.js").Keeps} Keeps */

/** Why a request whose agent offers only to always allow it asks, under its command or its changes. */
export const ALWAYS_ONLY = "The agent offers only to always allow this: once allowed, it runs calls like it without asking again for the rest of its session, whatever the switch says then.";

/** What a permission is answered with: the press decides, never the words. @typedef {{ allow: boolean, words: string }} PermissionAnswer */

/**
 * A change as a card gets it, the server's `FileChange`: the file by its path in the folder, a unified patch, what it
 * adds and removes, and the rows the patch leaves out.
 * @typedef {{ file: string, patch: string, added: number, removed: number, created: boolean, deleted: boolean,
 *   every: boolean, omitted: number }} Change
 */

/**
 * An answer the card offers: its name, what it means (`marked`: with the commands it names in code), `button`, what the
 * confirm button says while it is chosen, and `words`, where it takes the person's own.
 * @typedef {{ id: string, label: string, line: string, marked?: boolean, title?: string, button: string, words?: boolean }} AskAnswer
 */

/**
 * A change a permission asks about (HarnessV3-ACP, AC3's drive D5): its file — the name, then the folder it is in —,
 * what it makes of the file and its line counts, and its patch. A diff cut short says how many lines it left out.
 * @param {Change} c
 */
export function changeSaid(c) {
  const file = String(c.file || "");
  const at = file.lastIndexOf("/");
  return {
    file,
    name: at >= 0 ? file.slice(at + 1) : file,
    dir: at > 0 ? file.slice(0, at) : "",
    tag: c.created ? "New file" : c.deleted ? "Deleted" : c.every ? "Every occurrence" : "",
    patch: String(c.patch || ""),
    added: c.added,
    removed: c.removed,
    more: c.omitted ? `${c.omitted} more line${c.omitted === 1 ? "" : "s"} not shown` : "",
  };
}

/**
 * A permission as its card shows it. A command shows whole, then why it asks (HarnessV3-Views V6-9); a change to a file
 * as its file and its diff (HarnessV3-ACP, AC3's drive D5). The question's words are written for clients that draw no
 * card — a command cut at 160 characters, a file by the path the call names, the way to answer in chat — so the card
 * shows them only for another call.
 *
 * Its answers: Allow, this time — or, for an agent that offers only to always allow it (`always`), Allow always —;
 * Always allow, one row at most: in this project where the ask carries a rule for its call's shape (`paused.offer`,
 * HarnessV3-Views V3), else in this chat (`paused.keeps`, d-allow) where the card can keep one (`inChat`), its row
 * saying exactly what it keeps — the commands in code, or "this command" where that is the one shown above it or too
 * long for the row, the kept text then its title —; and Deny, which takes the words the model reads instead of a bare
 * "no".
 * @param {any} turn @param {{ inChat?: boolean }} [o]
 */
export function permissionSaid(turn, { inChat = false } = {}) {
  const p = turn.paused || {};
  /** @type {Change[]} */
  const changes = Array.isArray(p.changes) ? p.changes : [];
  const left = Number(p.changesLeft) || 0;
  const words = String((p.command || changes.length ? p.reason : p.question) || "");
  /** @type {Offer | null} */
  const offer = p.offer?.shape && !p.always ? p.offer : null;
  /** @type {Keeps | null} */
  const keeps = inChat && p.keeps?.commands?.length && !offer && !p.always ? p.keeps : null;
  const kept = keeps ? keepsWords(keeps, p.command) : null;
  /** @type {AskAnswer[]} */
  const answers = [
    p.always
      ? { id: "allow", label: "Allow always", line: "it runs calls like it without asking again this session", button: "Allow always" }
      : { id: "allow", label: "Allow", line: "only this time", button: "Allow" },
    ...(offer ? [{ id: "project", label: "Always allow in this project", line: offerWords(offer), button: "Always allow in this project" }] : []),
    ...(kept ? [{ id: "chat", label: "Always allow in this chat", line: kept.words, marked: true, title: kept.title, button: "Always allow in this chat" }] : []),
    { id: "deny", label: "Deny", line: "reject it for now", button: "Deny", words: true },
  ];
  return {
    title: "Permission required",
    tool: String(p.tool || ""),
    command: String(p.command || ""),
    changes: changes.map(changeSaid),
    more: left ? `${left} more file${left === 1 ? "" : "s"} in this change` : "",
    words,
    /** Said under the card's own reason, where the agent's question is not that already. */
    only: p.always && words !== String(p.question || "") ? ALWAYS_ONLY : "",
    offer,
    keeps,
    answers,
    hint: "Tell the model what to do instead (optional)",
  };
}

/**
 * Whether the person's answer to one question of an agent's form is one its agent reads: a number where it wants one, an
 * answer where it needs one. Returns why not, or "".
 * @param {{ words?: string, required?: boolean }} q @param {number} chosen  how many of its choices are chosen @param {string} words
 */
export function replyProblem(q, chosen, words) {
  if (words && q.words === "integer" && !/^-?\d+$/.test(words)) return "This one takes a whole number.";
  if (words && q.words === "number" && !/^-?\d+(\.\d+)?$/.test(words)) return "This one takes a number.";
  if (q.required && !chosen && !words) return "This one needs an answer.";
  return "";
}

/**
 * A question of the model's as its card shows it. With its choices (`paused.options`, TL-D11) they are its answers — its
 * recommendation first —, each sent by its whole label, and Other… takes the person's own words; without, `answers` is
 * null and a text box takes them.
 * @param {any} turn
 */
export function questionSaid(turn) {
  const p = turn.paused || {};
  /** @type {any[]} */
  const choices = Array.isArray(p.options) ? p.options : [];
  /** @type {AskAnswer[] | null} */
  const answers = choices.length
    ? [...choices.map((o) => ({ id: "choice", label: String(o.fullLabel ?? o.label), line: String(o.description || ""), button: String(o.label) })),
        { id: "own", label: "Other…", line: "answer in your own words", button: "Send", words: true }]
    : null;
  return { title: "Input required", words: String(p.question || ""), answers, hint: answers ? "Your answer, in your own words" : "Enter your answer..." };
}
