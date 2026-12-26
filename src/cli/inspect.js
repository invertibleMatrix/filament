// @ts-check
// What Filament does, read from a terminal (the owner's of 12-26, with the old console gone): the model calls it
// carries (`filament requests`), everything it did besides (`filament log`), the coding agents' programs it runs
// (`filament agents running`), what one request would be sent as (`filament routes try`), and memory's backups.
import { OP_KIND_KEYS } from "../core/op-kinds.js";
import { askYes } from "./ask.js";
import { CliError, EXIT } from "./client.js";

export const REQUESTS_USAGE = "requests [--running | --failed] [--last <n>] | requests show <id> | requests stop <id>";
export const LOG_USAGE = "log [<words>] [--kind <kind>,… | --kind all] [--last <n>]";

/** @typedef {{ table: (rows: any[][]) => string }} Drawn */
const n = (/** @type {any} */ v) => Math.round(Number(v) || 0).toLocaleString("en-US");
const money = (/** @type {any} */ v) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Number(v) < 0.1 ? 4 : 2 })}`;
const took = (/** @type {any} */ ms) => (ms == null ? "" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
/** A moment here: today's by its clock, else its day too. @param {any} at */
const clock = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toTimeString().slice(0, 8);
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString("en-CA")} ${time}`;
};
const cut = (/** @type {any} */ s, /** @type {number} */ most) => {
  const one = String(s ?? "").replace(/\s+/g, " ").trim();
  return one.length > most ? `${one.slice(0, most - 1)}…` : one;
};
const read = (/** @type {any} */ t) => (t?.input || 0) + (t?.cacheRead || 0) + (t?.cacheWrite || 0);
const price = (/** @type {any} */ r) => (Number(r.cost) > 0 ? money(r.cost) : Number(r.listCost) > 0 ? `${money(r.listCost)} at list` : "");
const stands = (/** @type {any} */ r) =>
  r.status === "pending" ? "running" : r.status === "ok" ? "done" : r.status === "aborted" ? "stopped" : `failed${r.httpStatus ? ` ${r.httpStatus}` : ""}`;
/** How many rows `--last` asks for. @param {Record<string, any>} flags @param {number} usual @param {number} most */
const lastOf = (flags, usual, most) => {
  if (flags.last === undefined) return usual;
  const k = Number(flags.last);
  if (!Number.isInteger(k) || k < 1 || k > most) throw new CliError(`--last takes a number from 1 to ${most}`, EXIT.usage);
  return k;
};

/**
 * @param {any} client @param {string[]} words @param {Record<string, any>} flags @param {Drawn} o
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function requestsRead(client, words, flags, { table }) {
  const [sub = "list", id] = words;
  if ((sub === "show" || sub === "stop") && (!id || words.length > 2)) throw new CliError(`filament ${REQUESTS_USAGE}`, EXIT.usage);
  if (sub === "stop") {
    await client.post(`/requests/${encodeURIComponent(id)}/cancel`, {});
    return { lines: [`Stopped ${id}.`], json: { id, stopped: true } };
  }
  if (sub === "show") {
    const d = await client.get(`/requests/${encodeURIComponent(id)}`);
    const t = d.tokens || {};
    /** @type {[string, any][]} */
    const facts = [
      ["Asked for", d.model],
      ["Went to", [d.upstream, d.upstreamModel !== d.model && d.upstreamModel].filter(Boolean).join(" as ")],
      ["Stands", [stands(d), took(d.totalMs ?? d.elapsedMs)].filter(Boolean).join(", ")],
      ["When", d.ts && clock(d.ts)],
      ["Read", read(t) && `${n(read(t))} tokens${t.cacheRead ? `, ${n(t.cacheRead)} from the cache` : ""}${t.cacheWrite ? `, ${n(t.cacheWrite)} written to it` : ""}`],
      ["Wrote", t.output && `${n(t.output)} tokens${t.thinking ? `, ${n(t.thinking)} of them thinking` : ""}`],
      ["Cost", price(d)],
      ["From", d.source === "client" ? cut(d.ua, 100) : d.source],
      ["Chat", d.memory?.chain],
      ["Part of", d.agentOf || d.subagentOf],
      ["Failed with", d.error && cut(d.error, 600)],
      ["Passed over", (d.failover?.trail || []).map((/** @type {any} */ a) => `${a.upstream}${a.status ? ` ${a.status}` : ""}${a.text || a.reason ? ` (${cut(a.text || a.reason, 80)})` : ""}`).join("; ")],
    ];
    const changes = (d.changes || []).map((/** @type {any} */ c) => `  ${cut(c, 300)}`);
    return { lines: [...facts.filter(([, v]) => v).map(([k, v]) => `${k.padEnd(12)}${v}`), ...(changes.length ? ["What Filament changed or said on the way:", ...changes] : [])], json: d };
  }
  if (sub !== "list") throw new CliError(`filament ${REQUESTS_USAGE}`, EXIT.usage);
  const most = lastOf(flags, 20, 500);
  const narrowed = flags.running === true || flags.failed === true;
  /** @type {any[]} */
  const all = (await client.get(`/requests?scope=all&brief=1&limit=${narrowed ? 2000 : most}`)).requests || [];
  const rows = all.filter((r) => (flags.running === true ? r.status === "pending" : flags.failed === true ? !["pending", "ok", "aborted"].includes(r.status) : true)).slice(0, most);
  if (!rows.length) return { lines: [flags.running === true ? "Nothing is running." : flags.failed === true ? "None of the requests kept failed." : "No request yet."], json: [] };
  const said = [["ID", "WHEN", "MODEL", "WENT TO", "FROM", "STANDS", "READ", "WROTE", "TOOK", "COST"], ...rows.map((r) => [
    r.id, clock(r.ts), cut(r.model, 40), cut(r.upstream, 24), r.source === "client" ? cut(String(r.ua || "a program").split(/[/ ]/)[0], 20) : r.source,
    stands(r), read(r.tokens) ? n(read(r.tokens)) : "", r.tokens?.output ? n(r.tokens.output) : "", took(r.totalMs), price(r)])];
  return { lines: [table(said), "One whole: filament requests show <id>. More: --last <n>; --json has every field."], json: rows };
}

/** @param {any} client @param {string[]} words @param {Record<string, any>} flags @returns {Promise<{ lines: string[], json: any }>} */
export async function logRead(client, words, flags) {
  const kinds = flags.kind === undefined ? "" : String(flags.kind);
  const unknown = kinds && kinds !== "all" ? kinds.split(",").map((k) => k.trim()).filter((k) => !OP_KIND_KEYS.includes(k)) : [];
  if (flags.kind === true || unknown.length) throw new CliError(`--kind takes ${OP_KIND_KEYS.join(", ")} or all`, EXIT.usage);
  const q = new URLSearchParams({ limit: String(lastOf(flags, 40, 1000)), ...(kinds && { kinds }), ...(words.length && { q: words.join(" ") }) });
  const said = await client.get(`/ops?${q}`);
  /** @type {any[]} */
  const ops = said.ops || [];
  // The newest last, as a log is read.
  const lines = [...ops].reverse().map((o) => `${clock(o.ts)}  ${o.level === "info" ? "" : `${o.level}: `}${o.kind}${o.sub ? `/${o.sub}` : ""}  ${o.title}${o.ms != null ? ` (${took(o.ms)})` : ""}`);
  const hidden = Object.entries(said.counts || {}).filter(([k, c]) => Number(c) > 0 && !(said.kinds || []).includes(k));
  if (!lines.length) lines.push(words.length || kinds ? "Nothing in the log matches." : "The log is empty.");
  if (!kinds && hidden.length) lines.push(`Not shown: ${hidden.map(([k, c]) => `${k} (${c})`).join(", ")}. --kind all shows everything.`);
  return { lines, json: ops };
}

/** Which agent a program is, by its key: the rest of the key is its folder and settings. @param {any} p */
const programOf = (p) => String(p.key || "").split("|")[0];

/**
 * `filament agents running`, and `agents running stop <pid>`.
 * @param {any} client @param {string[]} words  after `running` @param {Drawn} o
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function agentsRunning(client, words, { table }) {
  const s = await client.get("/acp/status");
  // Cursor's SDK runs in Filament's own process: no program of its own, and none to stop.
  /** @type {any[]} */
  const programs = (s.processes || []).filter((/** @type {any} */ p) => p.startedAt);
  if (words.length) {
    if (words[0] !== "stop" || words.length !== 2) throw new CliError("filament agents running [stop <pid>]", EXIT.usage);
    const p = programs.find((x) => String(x.pid) === words[1]);
    if (!p) throw new CliError(`no coding agent Filament started has the process id ${words[1]}: filament agents running lists them`, EXIT.usage);
    const done = await client.post(`/acp/processes/${encodeURIComponent(p.key)}/kill`, {});
    if (done?.ok === false) throw new CliError(`${programOf(p)} (${p.pid}) had ended already`, EXIT.failed);
    return { lines: [`Stopped ${programOf(p)} (${p.pid}). Its chats go on in a new one at their next message.`], json: { pid: p.pid, stopped: true } };
  }
  if (!programs.length) return { lines: ["No coding agent's program runs now."], json: s };
  const now = Date.now();
  /** @type {any[]} */
  const turns = s.turns || [];
  const live = (s.conversations || []).filter((/** @type {any} */ c) => c.live).length;
  return {
    lines: [
      table([["PID", "AGENT", "STARTED", "LAST USED"], ...programs.map((p) => [p.pid ?? "", programOf(p), `${took(now - Number(p.startedAt)) || "?"} ago`, p.exited ? "ended" : `${took(p.idleMs)} ago`])]),
      `${turns.length} ${turns.length === 1 ? "turn runs" : "turns run"} in them, ${live} ${live === 1 ? "chat is" : "chats are"} open. Stop one: filament agents running stop <pid>.`,
    ],
    json: s,
  };
}

/**
 * `filament routes try <model>`: where a request for it goes and what is sent, with nothing sent.
 * @param {any} client @param {string} model @returns {Promise<{ lines: string[], json: any }>}
 */
export async function routeTried(client, model) {
  const d = await client.post("/dry-run", { body: { model, messages: [{ role: "user", content: "hello" }] } });
  if (!d.ok) throw new CliError(String(d.error), EXIT.failed);
  return {
    lines: [
      `${model} goes to ${d.upstream}, by the route ${d.route}, at ${d.url}`,
      `Sent as ${d.body?.model || model}, in ${d.upstreamFormat === "anthropic" ? "Anthropic's" : "OpenAI's"} format${d.translated ? ", translated" : ""}.`,
      ...(d.changes?.length ? ["What Filament changes on the way:", ...d.changes.map((/** @type {any} */ c) => `  ${c}`)] : ["Filament changes nothing in it."]),
      "Nothing was sent. --json has the whole request, its keys masked.",
    ],
    json: d,
  };
}

const size = (/** @type {any} */ b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);

/**
 * Memory's backups: `backups` lists the copies kept, `backup` takes one now, `restore <folder>` puts one back, asked
 * first. Null where the person said no.
 * @param {any} client @param {{ words: string[], flags: Record<string, any>, term: any }} r
 * @returns {Promise<{ lines: string[], json: any } | null>}
 */
export async function memoryCopies(client, r) {
  const [sub, dir] = r.words;
  if (r.words.length > (sub === "restore" ? 2 : 1) || (sub === "restore" && !dir)) throw new CliError("usage: filament memory backups | backup | restore <folder> [--yes]", EXIT.usage);
  if (sub === "backup") {
    const made = await client.post("/memory/backup", {});
    if (made?.ok === false) throw new CliError(made.error || "no backup was taken", EXIT.failed);
    return { lines: [`A backup was taken${made?.bytes ? `, ${size(made.bytes)}` : ""}${made?.dir ? `: ${made.dir}` : ""}.`], json: made };
  }
  const kept = await client.get("/memory/backups");
  /** @type {any[]} */
  const list = kept.backups || [];
  if (sub === "backups")
    return {
      lines: [
        ...(list.length ? list.map((b) => `${b.broken ? "cannot be read" : clock(b.at)}${b.bytes ? `, ${size(b.bytes)}` : ""}  ${b.dir}`) : ["No backup is kept."]),
        !kept.folder ? "No backup folder is named: filament settings set memory.backups.folder <folder>." : kept.destinationExists === false ? `Its folder is not there now: ${kept.folder}` : "Put one back: filament memory restore <folder>.",
      ],
      json: kept,
    };
  const b = list.find((x) => x.dir === dir);
  if (!b) throw new CliError(`no backup is kept at ${dir}: filament memory backups lists them`, EXIT.usage);
  if (r.flags.yes !== true) {
    if (!r.term.tty) throw new CliError("putting a backup back asks first: add --yes", EXIT.needsPerson);
    const ask = `Put memory and every chat's record back as they were ${clock(b.at)}? What was remembered or said since is gone from them.`;
    if (!(await askYes(r.term, ask, { fallback: false }))) return null;
  }
  const done = await client.post("/memory/restore", { dir });
  if (done?.ok === false) throw new CliError(done.error || "it was not put back", EXIT.failed);
  return { lines: [`Memory is back as it was ${clock(b.at)}.`], json: done };
}
