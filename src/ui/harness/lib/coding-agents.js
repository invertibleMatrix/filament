// @ts-check
// Settings → Coding agents' entries as the page keeps them (HarnessV3-ACP AC3-8), the words they're said in, and an
// agent's mark. The state is the server's (`GET /api/coding-agents`): every agent Filament can drive — the ones it
// knows, ACP's registry's, any made by hand — and where each stands, how it installs, its install under way and its
// models. It is read while someone looks (the section, an install sheet) and read again whenever an entry moves, the
// configuration is saved or an agent's models answered; nobody looking, nothing is read. DOM-free: the mark is built
// with the page's `h`.

/**
 * An entry, as the server sends it (app/coding-agents.js `Entry`).
 * @typedef {{ id: string, name: string, about: string, authors: string[], license: string | null, docs: string | null,
 *   retired?: { leaves: boolean },
 *   from: "filament" | "registry" | "config", mark: string | null, version: string | null,
 *   state: "connected" | "off" | "ready" | "missing", upstreams: string[], primary: string | null,
 *   installed: { version: string, at: number } | null, runs: string | null, update: string | null, outdated?: string,
 *   tested?: string, updates?: AgentUpdates | null,
 *   install: { way: "npm" | "script" | "npx" | "uvx" | "binary", line: string, needs: "npm" | "uv" | null } | null,
 *   download: { url: string, program: string } | null, unavailable: boolean, waiting?: string, gone: boolean,
 *   changed?: { runs: string | null, at: number | null } | null,
 *   installing: { terminal: string, line: string, at: number, version: string | null } | null,
 *   lastInstall: { outcome: "installed" | "failed" | "cancelled", error: string | null, at: number } | null,
 *   models: { count: number, at: number } | null, asking: boolean, modelsError: string | null,
 *   profile: import("../../lib/agent-profile.js").AgentProfile | null, cli?: AgentCli }} CodingAgent
 */
/**
 * Claude Code's own CLI that Filament keeps beside its adapter, as the server sends it (app/coding-agents.js `CliView`).
 * @typedef {{ version: string, installed: boolean, installing: boolean, failed: string | null, runs: boolean, adapter: string | null }} AgentCli
 */

/**
 * The Claude Code CLI an adapter runs, in words for its card's menu: Filament's, newer than the adapter's own; one
 * installing; one that failed to install (the adapter's own runs); else the adapter's own, where it is known.
 * @param {AgentCli} c @returns {string | null}
 */
export function cliWords(c) {
  const theirs = c.adapter ? `the adapter's ${c.adapter}` : "the adapter's own";
  if (c.runs) return `Claude Code ${c.version} · Filament's, newer than ${theirs}`;
  if (c.installing) return `Installing Claude Code ${c.version}, newer than ${theirs}…`;
  if (c.failed) return `Claude Code ${c.version} couldn't be installed (${c.failed.length > 80 ? `${c.failed.slice(0, 79)}…` : c.failed}): it runs ${theirs}`;
  return c.adapter ? `Claude Code ${c.adapter} · the adapter's own` : null;
}
/**
 * Where Filament's own updates of an agent stand, as the server sends them (app/agent-updates.js `UpdatesView`).
 * @typedef {{ newest: string | null, readAt: number | null, unread: string | null, asked: boolean, checking: string | null,
 *   checkingFor: string | null, beforeTurns: { version: string, step: "waiting" | "installing" | "checking" | "moving" } | null,
 *   waiting: { version: string, asked: boolean } | null, ahead: { version: string, for: string } | null,
 *   failed: { version: string, step: string, why: string, at: number, again: boolean } | null,
 *   moved: { version: string, from: string, at: number, command: string, proven: boolean, failures: number,
 *     why: string | null, due: boolean } | null,
 *   previous: string | null, putBack: { version: string, to: string, at: number, why: string, asked: boolean } | null,
 *   refused: string[] }} AgentUpdates
 */
/**
 * The entries, the registry's age (when it was read, whether it's being read, why the last read failed), this
 * computer as the registry names systems, and whether Filament updates the agents' programs by itself (`held`: its
 * environment keeps that off, whatever the switch says; `newest`: past the versions this Filament was tested with too).
 * @typedef {{ entries: CodingAgent[], registry: { at: number | null, asking: boolean, error: string | null },
 *   computer: string | null, autoUpdate: { on: boolean, held: boolean, newest?: boolean } | null }} CodingAgents
 */
/**
 * The page's entries as it keeps them: the last read (null before the first), a hook on each new one (its undo
 * returned; the first hook starts the reading, the last one's undo stops it), and a route's answer kept in place of
 * the page's copy.
 * @typedef {{ now: () => CodingAgents | null, listen: (fn: (list: CodingAgents) => void) => () => void,
 *   keep: (list: any) => void }} AgentsKeeper
 */

/** What the bus says when an entry may have moved. */
const MOVES = new Set(["hello", "coding-agents", "config-changed", "models-discovered"]);

/**
 * @param {(fn: (msg: any) => void) => () => void} subscribe  the page's events feed
 * @param {() => Promise<any>} read  `GET /api/coding-agents`
 * @returns {AgentsKeeper}
 */
export function keepCodingAgents(subscribe, read) {
  /** @type {CodingAgents | null} */
  let now = null;
  /** @type {Set<(list: CodingAgents) => void>} */
  const hooks = new Set();
  /** @type {(() => void) | null} */
  let off = null;
  let busy = false;
  let again = false;
  const tell = () => {
    if (now) for (const fn of [...hooks]) fn(now);
  };
  /** @param {any} list */
  const keep = (list) => {
    if (!list || !Array.isArray(list.entries)) return;
    now = { entries: list.entries, registry: list.registry, computer: list.computer ?? null, autoUpdate: list.autoUpdate ?? null };
    tell();
  };
  const pull = () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    read()
      .then(keep, () => {})
      .finally(() => {
        busy = false;
        if (again && off) {
          again = false;
          pull();
        }
      });
  };
  return {
    now: () => now,
    listen(fn) {
      hooks.add(fn);
      if (now) fn(now);
      if (!off) {
        off = subscribe((msg) => {
          if (MOVES.has(msg?.type)) pull();
        });
        pull();
      }
      return () => {
        hooks.delete(fn);
        if (!hooks.size && off) {
          off();
          off = null;
        }
      };
    },
    keep,
  };
}

/**
 * An agent's move at this Filament's first start, which its chats wait for (app/agent-updates.js `beforeTurns`), as its
 * card and each chat that waits say it: the step it is at, and the version this Filament was tested with.
 * @param {{ version: string, step?: string }} b
 */
export function beforeTurnsWords(b) {
  const v = b.version;
  const step = b.step === "installing" ? `installing ${v}` : b.step === "checking" ? `checking ${v}` : b.step === "moving" ? `moving to ${v}` : `getting ${v} ready`;
  return `${step}, the version this Filament was tested with`;
}

/**
 * Where Filament's own updates of an agent stand, as its card says them: what is under way or waits (`now`: its move
 * at this Filament's first start, which its chats wait for; a version checked now, for this Filament or readied for
 * the next, or its Update asked for and not yet there, which spin; one waiting to be moved to; its Update's version
 * that failed its check; its newest release unread), what waits for the next Filament (`ahead`: the version that one
 * was tested with, readied as it downloads, which it moves to as it starts) and what was done (`then`: the last move —
 * `failing` where its program failed to start since —, or the last put back). Null where Filament doesn't update the
 * agent.
 * @param {CodingAgent} e @param {(at: number) => string} when  a moment as the page says it ("3 d ago")
 * @returns {{ now: { words: string, spin: boolean } | null, ahead: string | null, then: string | null, failing: boolean } | null}
 */
export function updatesWords(e, when) {
  const u = e.updates;
  if (!u) return null;
  const runs = e.runs || e.changed?.runs || e.installed?.version || "the version it runs";
  const now = u.beforeTurns
    ? { words: `Filament updates ${e.name} before its chats go on: ${beforeTurnsWords(u.beforeTurns)}…`, spin: true }
    : u.checking
    ? { words: u.checkingFor ? `Checking ${u.checking}, which Filament ${u.checkingFor} was tested with, for when Filament ${u.checkingFor} runs…` : `Checking ${u.checking} before ${e.name} moves to it…`, spin: true }
    : u.waiting
      ? { words: `${u.waiting.version} passed Filament's check: ${e.name} moves to it once ${u.waiting.asked ? "no turn runs on it" : "nobody has used it for an hour"}.`, spin: false }
      : u.asked
        ? { words: `Looking for a newer ${e.name}…`, spin: true }
        : u.failed && u.failed.version === e.update
          ? { words: `${u.failed.version} didn't pass Filament's check (${u.failed.why}): ${e.name} stays on ${runs}${u.failed.again ? ", and Filament tries it again later" : ""}.`, spin: false }
          : u.unread
            ? { words: `Filament couldn't look for a newer ${e.name}: ${u.unread}.`, spin: false }
            : null;
  const ahead = u.ahead ? `${u.ahead.version}, which Filament ${u.ahead.for} was tested with, passed Filament's check: ${e.name} moves to it as Filament ${u.ahead.for} starts, before its chats go on.` : null;
  const m = u.moved;
  const b = u.putBack;
  const failing = !!m && !m.proven && m.failures > 0;
  const then = m
    ? failing
      ? `${e.name} ${m.version} failed to start${m.failures > 1 ? ` ${m.failures} times` : ""}: ${m.why}.${m.due ? ` Filament puts ${m.from} back once no turn runs on it.` : ""}`
      : `Updated to ${m.version} from ${m.from} ${when(m.at)}.`
    : b
      ? `Put back to ${b.to} from ${b.version} ${when(b.at)}, as ${b.asked ? "you asked" : b.why}. Filament won't move it to ${b.version} again.`
      : null;
  return { now, ahead, then, failing };
}

/** Where to get an installer Filament lacks. */
export const NEEDS_PAGE = { npm: "https://nodejs.org/", uv: "https://docs.astral.sh/uv/getting-started/installation/" };

/**
 * How an agent installs, in a few words: for the whole computer its maker's way, into Filament's own folder (a program
 * there Filament downloads), as a program to download by hand, or not here at all.
 * @param {CodingAgent} e @returns {string}
 */
export function installWords(e) {
  const w = e.install?.way;
  if (w === "npm") return "npm, for the whole computer";
  if (w === "script") return `${e.name}'s install script`;
  if (w === "npx") return "npm, in Filament's folder";
  if (w === "uvx") return "uv, in Filament's folder";
  if (w === "binary") return "A download, in Filament's folder";
  if (e.download) return "A program to download";
  if (e.waiting) return "Its download isn't known yet";
  if (e.unavailable) return "No build for this computer";
  return "";
}

/**
 * What an agent Filament drives no more says wherever it stands (`retired`; the Fable 5.2 re-read's finding 7: its card
 * said nothing, and turned off said its accounts are kept): why (`about`), then what becomes of its connection — on,
 * that it still runs and what turning it off does; off, that it leaves the settings at the next start with its route,
 * what stays and what keeps it, or that it stays because it holds settings of the person's. "" for any other agent.
 * @param {CodingAgent} e @returns {string}
 */
export function retiredWords(e) {
  if (!e.retired) return "";
  const on = e.state === "connected";
  const it = on ? "This connection still runs as it is set up. Turned off, it" : "It";
  const keep = e.state === "off" ? " Turn it on to keep it." : e.state === "ready" ? " Connect it to keep it." : "";
  const fate = e.retired.leaves
    ? `${it} leaves your settings the next time Filament starts, and its route with it: neither holds a setting of yours. ${e.name} itself and its sign-in stay on this computer.${keep}`
    : `${it} stays in your settings: it holds settings of yours.`;
  return [e.about, fate].filter(Boolean).join(" ");
}

/** A count of models in words. @param {number} n */
export const modelCount = (n) => `${n} ${n === 1 ? "model" : "models"}`;

/**
 * An agent's mark on its tile: the registry's icon, which Filament serves and the page tints with the theme (a mask),
 * or, for an agent with none, its name's first letter.
 * @param {(tag: string, attrs?: any, ...kids: any[]) => any} m @param {{ mark: string | null, name: string }} e
 */
export function markTile(m, e) {
  if (!e.mark) return m("span", { class: "cag-mark", "aria-hidden": "true" }, m("span", { class: "cag-mark-letter" }, (/[\p{L}\p{N}]/u.exec(e.name)?.[0] || "?").toUpperCase()));
  const url = `/api/coding-agents/icons/${encodeURIComponent(e.mark)}`;
  return m("span", { class: "cag-mark", "aria-hidden": "true" },
    m("span", { class: "cag-mark-glyph", style: `-webkit-mask-image: url("${url}"); mask-image: url("${url}")` }));
}

/**
 * An author as a row names them: npm's "Name <email> (url)" is its name — no address on the page; an author the
 * registry gives only as an address keeps it.
 * @param {string} a
 */
const authorName = (a) => a.replace(/<[^<>]*@[^<>]*>|\(\s*https?:\/\/[^()]*\)/g, " ").replace(/\s+/g, " ").trim() || a;

/** Who makes an agent and its licence, as its row says them. @param {CodingAgent} e */
export const makerWords = (e) => {
  const names = e.authors.map(authorName);
  return [names.length ? `By ${names.slice(0, 2).join(", ")}${names.length > 2 ? " and others" : ""}` : "", e.license || ""].filter(Boolean).join(" · ");
};

/**
 * Whether an agent's row matches what's searched: each word searched starts a word of its name, id, what it says of
 * itself or who makes it — "ant" finds Antigravity, not an agent for "relevant".
 * @param {CodingAgent} e @param {string} q
 */
export function matches(e, q) {
  const hay = [e.name, e.id, e.about, ...e.authors].join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(hay));
}
