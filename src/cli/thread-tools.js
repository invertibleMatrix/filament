// @ts-check
// `filament threads …` (the owner's of 12-02: everything new in Filament is reached from the CLI too): a chat's threads
// and its lead, each with what it does now (one on another machine with that machine, and whether it answers); a
// thread started as the chat's agent starts one with its thread tool, every field the tool takes, through the route
// that holds the tool's checks (http/admin/sessions.js POST /sessions/:id/threads): the chat's switch for the tool, the
// starts the person's last message allows, how deep threads go. No turn runs to ask the person, so their yes comes on
// the command line: --yes for a folder that is not the chat's own, where the chat's mode and rules would ask (they run
// it unasked or refuse it as they would its agent's write there), --copy for a project's first copy to another machine,
// which is the person's press while the desktop app runs here, as Run on's send is. The chat's letters with its threads
// and its lead are read too (`letters`); a letter is written by a chat's agent, with its envelope tool.
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { need } from "./library.js";

export const THREADS_USAGE = "threads [list] <chat> | threads start <chat> --brief <words> [--title <t>] [--model <m>] [--provider <p>] [--effort <level>] [--folder <path>] [--on-machine <name>] [--notify] [--yes] [--copy] | threads letters <chat>";

const enc = encodeURIComponent;
/** What a thread does now, in words. */
const STATE_WORDS = /** @type {Record<string, string>} */ ({ asks: "waits on you", works: "at work", rests: "rests" });
/**
 * The start's flags that take words, by the thread tool's field each fills: `--on-machine` its machine, as `--machine`
 * names the Filament a command talks to (commands.js `ready`).
 */
const WORD_FLAGS = /** @type {const} */ ([["title", "title"], ["model", "model"], ["provider", "provider"], ["effort", "effort"], ["folder", "folder"], ["on-machine", "machine"]]);

/** A chat in a line's words: its title and id. @param {{ id: string, title?: string }} c */
const chatWords = (c) => `${c.title ? `"${c.title}" ` : ""}(${c.id})`;

/** One thread's line: its id, title, state, and where it runs. @param {any} t */
const threadLine = (t) => {
  const where = t.remote ? ` · on ${t.remote.machine}${t.remote.ended ? `, out of reach: ${t.remote.ended}` : t.remote.away ? `, which does not answer now (${t.remote.away})` : ""}` : "";
  return `- ${t.id}  ${t.title || "(untitled)"}  ${STATE_WORDS[t.state] || t.state}${where}${t.branch ? ` · branch ${t.branch}` : ""}${t.archived ? " · archived" : ""}`;
};

/** A letter's line: when, which way, with whom, its subject and its first words. @param {any} l */
const letterLine = (l) => {
  const first = String(l.text || "").split("\n")[0].slice(0, 100);
  const other = `${l.with?.title ? `"${l.with.title}" ` : ""}(${l.with?.id})${l.with?.machine ? ` on ${l.with.machine}` : ""}`;
  return `${new Date(Number(l.at) || 0).toISOString().slice(0, 16).replace("T", " ")}  ${l.way === "in" ? "from" : "to"} ${other}  ${l.subject}${first ? `: ${first}` : ""}`;
};

/** A start's input from its flags, each checked. @param {any} r */
const startInput = (r) => {
  const brief = flagValue(r.flags, "brief");
  if (!brief.trim()) throw new CliError("--brief takes the thread's first message: its role, its task, who leads, what it sends back and when", EXIT.usage);
  /** @type {Record<string, unknown>} */
  const input = { brief };
  for (const [flag, field] of WORD_FLAGS) {
    if (!(flag in r.flags)) continue;
    const v = flagValue(r.flags, flag);
    if (!v) throw new CliError(`--${flag} takes a value`, EXIT.usage);
    input[field] = v;
  }
  for (const k of ["notify", "yes", "copy"]) if (r.flags[k] === true) input[k] = true;
  return input;
};

/** A start that waits on the person's yes, said with the flag that gives it. @param {any} body */
const yesWords = (body) => {
  if (body?.yes === "folder") return `${body.fresh ? "A new project folder" : "Another folder than the chat's own"}, ${body.folder}, takes your yes: run it again with --yes to start the thread there.`;
  const c = body?.copy || {};
  const mb = (Number(c.bytes) || 0) / 1048576;
  const left = Array.isArray(c.left) && c.left.length ? ` ${c.left.length} left out: ${c.left.map((/** @type {any} */ x) => `${x.path} (${x.why})`).join(", ")}.` : "";
  return `A copy of ${c.project} goes to ${c.machine} for the thread to work in: ${c.files} files, ${mb < 0.1 ? "under 0.1" : mb.toFixed(1)} MB as a bundle.${left} Run it again with --copy to send it (asked once for this project and machine). While the desktop app runs on this computer, a copy goes on the person's press alone: ask for the thread in the chat, whose card asks them, or start it from a device paired with full control.`;
};

/**
 * How long a start may take: a project's first copy to another machine is the longest, its bundle taken there and
 * checked out, which a large project takes hours over (app/agent/remote-agents.js bounds each). A call cut short would
 * take the start back with it, as the server does where its caller hangs up.
 */
const START_MS = 3 * 3600_000;

/**
 * `filament threads …`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r  the command's run, its words after `threads`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runThreads(client, r) {
  const [first, ...rest] = r.words;
  const sub = first === "start" || first === "letters" || first === "list" ? first : "list";
  const chat = need(sub === "list" && first !== "list" ? first : rest[0], THREADS_USAGE);
  const at = `/sessions/${enc(chat)}`;
  if (sub === "letters") {
    /** @type {any} */
    const cards = await client.get(`${at}/thread-cards`);
    const letters = Array.isArray(cards.letters) ? cards.letters : [];
    return { lines: letters.length ? letters.map(letterLine) : [`Chat ${chat} has no letters with its threads or its lead.`], json: letters };
  }
  if (sub === "start") {
    try {
      /** @type {any} */
      const done = await client.post(`${at}/threads`, startInput(r), { timeoutMs: START_MS });
      const m = done.started.machine;
      const write = m ? `it is chat ${m.chat} on ${m.name}: write in it there, or send it a letter with the envelope tool` : `filament chat --chat ${done.started.id} writes in it`;
      return { lines: [`${done.text}: it reads its brief now. filament threads ${chat} lists it; ${write}.`], json: done };
    } catch (/** @type {any} */ e) {
      if (e?.body?.yes) throw new CliError(yesWords(e.body), EXIT.usage, e.body);
      throw e;
    }
  }
  /** @type {any} */
  const list = await client.get(`${at}/threads`);
  const head = `Chat ${chatWords(list)}${list.lead ? `, a thread of ${chatWords(list.lead)}${list.lead.machine ? ` on ${list.lead.machine}` : ""}` : ""}`;
  const threads = Array.isArray(list.threads) ? list.threads : [];
  return {
    lines: threads.length ? [`${head}: ${threads.length} thread${threads.length === 1 ? "" : "s"}`, ...threads.map(threadLine)] : [`${head}: no threads. filament threads start ${chat} --brief <words> starts one.`],
    json: list,
  };
}
