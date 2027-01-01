// @ts-check
// What a phone is told while its app is out of sight: a note for each thing that waits for the person, and one for each
// chat done and not read, made of the feed's rows (lib/feed-rows.js) as its Inbox is (mobile/src/inbox/gather.ts). The
// server says which of them are new and sends them (app/phone-notes.js). Pure.
//
// A note may carry its Allow and Deny (`act`), where a yes is given to what it shows and to nothing else: a command or a
// change that stands in it whole, asked for this once. Whatever it cannot show whole is answered in the app.
import { heldTitle } from "./held-words.js";
import { plainWords } from "./plain-words.js";
import { permissionSaid } from "./turn-ask.js";

/**
 * `id`: what it is about, its own among this machine's; `act`: the path its two answers go to, under /api, and their bodies.
 * @typedef {{ id: string, chain: string, kind: "needs" | "finished", title: string, sub: string, body: string,
 *   act?: { path: string, allow: object, deny: object } }} PhoneNote
 */

const TITLE_MOST = 80;
const BODY_MOST = 400;
/** A notification shows this many lines before it is cut, opened as it is for its buttons. */
const LINES_MOST = 12;
/** What a command may hide by: characters nobody sees, and room enough to push its end out of sight. */
const HIDES = /[^\P{C}\n\t]|\p{Default_Ignorable_Code_Point}|[^\S\n]{16}|\n\s*\n\s*\n|…\[truncated \d+ chars\]$/u;
const FROM_CHAT = ["chat", "coding-agent"];

/** @param {unknown} s @param {number} most */
const within = (s, most) => {
  const t = String(s ?? "").trim();
  return t.length > most ? `${t.slice(0, most - 1).trimEnd()}…` : t;
};
/** Whether it stands in a note whole, with nothing of it out of sight. @param {string} said */
const whole = (said) => said.length <= BODY_MOST && said.split("\n").length <= LINES_MOST && !HIDES.test(said);

/** A change's own lines, what it takes out and what it puts in. @param {string} patch */
const moved = (patch) => patch.slice(Math.max(0, patch.indexOf("@@"))).split("\n").filter((line) => /^[+-]/.test(line)).join("\n");

/** What a permission asks, and whether all of it is said. @param {any} ask */
function permission(ask) {
  const judged = ask.judged ?? ask.form?.judged;
  const { command, changes, more, words } = permissionSaid({ paused: { ...judged, tool: ask.tool, command: ask.command, question: ask.form?.title || ask.question } });
  if (command) return { body: `Run a command?\n${command}`, all: whole(command) };
  if (!changes.length) return { body: words || "It asks for your yes.", all: !!words && whole(words) };
  const [{ file, name, tag, patch, added, removed, more: left }] = changes;
  if (changes.length > 1 || more) return { body: `Change ${more ? "several" : changes.length} files?\n${changes.map((c) => c.name).join(", ")}`, all: false };
  const does = `${tag === "New file" ? "Make" : tag === "Deleted" ? "Delete" : "Change"} ${file}?`;
  const lines = moved(patch);
  const all = !left && !!lines && !tag.startsWith("Every") && whole(`${does}\n${lines}`);
  return { body: all ? `${does}\n${lines}` : `${does.replace(file, name)}\n${added} added, ${removed} removed`, all };
}

/** What an ask says, and where its two answers go. @param {string} chain @param {any} ask @returns {Pick<PhoneNote, "body" | "act">} */
function askSaid(chain, ask) {
  const { form, options = [] } = ask;
  if (ask.kind === "permission") {
    const { body, all } = permission(ask);
    const pressed = options.length === 2 && ["allow", "deny"].every((id) => options.some((/** @type {any} */ o) => o.id === id));
    if (!all || !pressed || ask.loopOnly || ask.formApart || (ask.judged ?? form?.judged)?.always) return { body };
    const answer = (/** @type {string} */ choice) => ({ choice, stream: true });
    return { body, act: { path: `/sessions/${encodeURIComponent(chain)}/asks/${encodeURIComponent(ask.id)}/answer`, allow: answer("allow"), deny: answer("deny") } };
  }
  const says = String(form?.title || ask.question || "");
  if (form?.kind === "secret") return { body: `It asks for a secret: ${form.secret?.label || says}` };
  if (form?.kind === "link") return { body: `It asks you to open a link.\n${says}` };
  if (form?.kind === "plan" || ask.kind === "plan") return { body: ["It has a plan for you.", form?.plan?.name || says].filter(Boolean).join("\n") };
  const [first, ...rest] = form?.questions ?? [];
  return { body: rest.length ? `${rest.length + 1} questions for you.\n${first.prompt || says}` : String(first?.prompt || says) || "It waits for you." };
}
/** @param {any} card */
const cardSaid = ({ held, side, worker }) =>
  held ? `${heldTitle(held)}.\n${held.launches.map((/** @type {any} */ l) => l.description).join(", ")}`
    : side ? `Your agent suggests running ${side.tasks.length} tasks in parallel.\n${side.tasks.map((/** @type {any} */ t) => t.name).join(", ")}`
      : worker ? "A sub-agent needs an answer about its account to start." : "It waits for you.";

/**
 * Every note that stands now. A thread that runs on another machine, or a chat that went there, is that machine's to tell.
 * @param {ReadonlyMap<string, any>} rows  the feed's, by their ids @param {string} machine  this one's name @returns {PhoneNote[]}
 */
export function notesOf(rows, machine) {
  /** @type {PhoneNote[]} */
  const notes = [];
  const all = [...rows.values()];
  /** Whose asks and cards are told: Now's row of one says no more. */
  const asked = new Set();
  /** @param {string} id @param {string} chain @param {string} agent @param {PhoneNote["kind"]} kind @param {Pick<PhoneNote, "body" | "act">} said */
  const put = (id, chain, agent, kind, { body, ...act }) => {
    const chat = rows.get(`chat:${chain}`);
    if (chat?.runsOn || chat?.away) return;
    const place = [chat?.project, machine].filter(Boolean).join(" on ");
    notes.push({ id, chain, kind, title: within(chat?.title || "A chat", TITLE_MOST), sub: within([agent, place].filter(Boolean).join(" · "), TITLE_MOST), body: within(body, BODY_MOST + 60), ...act });
  };
  for (const { id, chain, ask, card } of all) {
    if (ask) {
      const agent = FROM_CHAT.includes(ask.from) ? "" : String(ask.from);
      asked.add(`${chain}/${agent}`);
      put(id, chain, agent && String(rows.get(`now:thread:${agent}`)?.agent || ask.form?.agent || "A sub-agent"), "needs", askSaid(chain, ask));
    } else if (card) {
      asked.add(`${chain}/`);
      put(id, chain, "", "needs", { body: cardSaid(card) });
    }
  }
  for (const row of all) {
    if (!row.id.startsWith("now:") || !row.chain) continue;
    const end = row.thread ? null : rows.get(`end:${row.chain}`);
    if (row.group === "needs" && row.tone === "error") put(`failed:${row.key}`, row.chain, row.thread ? String(row.agent || "") : "", "needs", { body: String(end?.why || row.fact || "It failed.") });
    else if (row.group === "needs" && !asked.has(`${row.chain}/${row.thread ?? ""}`)) put(`waits:${row.key}`, row.chain, row.thread ? String(row.agent || "") : "", "needs", { body: `It ${row.fact || "waits for you"}` });
    else if (row.group === "done" && end && !end.failed && !end.stays && !led(rows, row.chain)) put(`end:${row.chain}:${end.turn}`, row.chain, "", "finished", { body: plainWords(String(end.text || "")) || "Finished." });
  }
  return notes;
}
/** Whether a chat is a thread whose lead stands: its end is the lead's agent's to hear. @param {ReadonlyMap<string, any>} rows @param {string} chain */
function led(rows, chain) {
  const chat = rows.get(`chat:${chain}`);
  return !!chat?.leadThere || !!(chat && [chat.threadOf, chat.threadUnder].some((lead) => lead && rows.has(`chat:${lead}`)));
}
