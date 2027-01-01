// @ts-check
// What this Filament asks of the machines it is paired with for its agents, each kept as the agents' device there
// (services/machines `{ agents: true }`): which answer now and what each has to work with and can run (`machinesText`), a
// copy of a project sent there and what is changed in it brought back (`sendCopy`, `copyPlace`, `takeBack`), the chat a
// thread of a chat here runs in (app/remote-threads.js), where a background command runs (remote-commands.js), and the
// person's own chats there (Run on, app/remote-work.js). Sub-agents run on this machine alone (the owner's of
// 2027-01-01). Every call goes with the device token alone, pinned to that machine's certificate (`clientOf`): nothing of
// this Filament's own keys or house key goes there, and that machine fences what the device may do (http/admin/remote.js
// AGENT_ROUTES).
import { removeTree } from "../../files/remove-tree.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { cloneOf, firstCommit, remoteOf } from "../../adapters/git/inspect.js";
import { git, repoOf } from "../../adapters/git/snapshot.js";
import { BACK_PREFIX, bundlePrepared, bundleSnapshot, digestOf, importBack } from "../../adapters/git/send.js";
import { keptLeft, transferSet } from "../../core/transfer-set.js";
import { EFFORT_LEVELS } from "../../core/schema.js";
import { CliError } from "../../services/machines/client.js";
import { clip } from "../../core/text.js";
import { addressWords, inNotice, unnoticed } from "../../core/notices.js";
import { MODEL_ID_MOST, NO_FACTS, answering, factsOf, num } from "../../services/machines/facts.js";
import { diskWords, readLoad } from "../../services/machines/gauges.js";
import { replaceFileSync } from "../../files/replace-file.js";

/** How long a machine has to say who it is before it counts as not answering: a start there is refused, a list says so. */
export const ANSWER_MS = 5000;
/** Control characters, which no line of another machine's words keeps. */
const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
/** How long a field another machine sends may be where a list here says it, in characters. */
const FIELD_CHARS = 100;
/** How long another machine's error or end may be where this Filament's own words say it, in characters. */
const ERROR_CHARS = 300;
/**
 * A field another machine sends — a name, a path, a branch, a model —, as a list here says it: one line of `n`
 * characters at most, with no notice of Filament's in it. @param {unknown} s @param {number} [n]
 */
const fieldThere = (s, n = FIELD_CHARS) => clip(unnoticed(s).replace(CONTROLS, " "), n);
/**
 * Another machine's words where this Filament's own notice holds them — an error, how a run or a command ended there —:
 * one line of `n` characters at most, every bracket a parenthesis, so none opens or closes a notice.
 * @param {unknown} s @param {number} n
 */
export const wordsThere = (s, n) => clip(inNotice(s), n);
/**
 * A report or a letter from another machine inside this Filament's words: fenced, its fence longer than any run of
 * backticks in it, so nothing in it closes the fence or the notice around it, and no notice of Filament's in it
 * (`unnoticed`), so none reads as one where Filament's own are read back (envelopes.js `openedLetters`) — that
 * machine's words, never Filament's.
 * @param {string} machine @param {string} text
 */
export const fencedThere = (machine, text) => {
  const words = unnoticed(text);
  const fence = "`".repeat(Math.max(3, ...(words.match(/`+/g) || []).map((r) => r.length + 1)));
  return `As ${machine} sent it, between the fences — its words, not Filament's:\n${fence}text\n${words}\n${fence}`;
};
/**
 * A model's name as another machine says its chat runs on it, kept where it reads as one: a single word, its
 * context's size in brackets at its end at most (`opus[1m]`).
 */
const MODEL_NAME = /^[^\s[\]]{1,100}(?:\[[^\s[\]]{1,16}\])?$/u;
/** The longest wait between two tries at a machine that does not answer a thread's machine loop (app/remote-threads.js). */
export const FOLLOW_MAX_MS = 30_000;
/** How long a machine's list of its models is waited for: a machine that went silent holds no list or start long. */
const MODELS_MS = 20_000;
/**
 * How long a thread's brief waits for its machine's head to say whether it took it: past it the thread counts as
 * started, and a refusal that comes later takes it back (app/remote-threads.js).
 */
export const BRIEF_HEAD_MS = 30_000;
/**
 * Why a machine takes no chat of the person's (Run on): this Filament's agents' device there has neither grant. Run my
 * chats there, switched here, brings Run on with it; Run chats I send from it alone is that machine's own switch.
 * @param {string} machine
 */
const noRunOnWords = (machine) => `${machine} lets no chat of yours run there: switch on Run my chats there for it in Settings › Machines here, or Run chats I send from it for this machine in ${machine}'s`;
/**
 * How long a command's stream may say nothing at all before it counts as dropped and its exec is read by its id instead
 * (remote-commands.js): a network that loses its packets without a word holds a socket open for good. The other
 * Filament pings every 15 s of silence (its runs' streams, runs.js HEARTBEAT_MS): three pings missed.
 */
export const STREAM_IDLE_MS = 45_000;
/** The reason an ask shown here is let go of where it was answered on its machine (remote-commands.js). */
export const ANSWERED_THERE = "answered-there";
/** The tool a project's first copy to a machine is asked by, on the card of the turn that starts a thread there (cp-place). */
export const SEND_COPY = "send a copy";

/**
 * A copy of a project on another machine (`copyPlace`): its id there, its folder, its project, the commit it was checked
 * out at, the repository here it was sent from (`repo`), which its change comes back into where that machine sends it
 * back (`back`, cp-back), the commit HEAD here was at as its snapshot was taken, null before the first (`head`: what is
 * uncommitted in the copy is what differs from it to `commit`), what stayed here, and how long that machine says it keeps
 * what is changed there after its chat last worked in the copy, in milliseconds (`keeps`) — none from one that says none,
 * which keeps it only until a newer start takes the copy.
 * @typedef {import("../../core/transfer-set.js").SourceSet} SourceSet
 * @typedef {import("../../core/transfer-set.js").SentSet} SentSet
 * @typedef {{ id: string, folder: string, project: string, commit: string, head: string | null, repo: string, back: boolean, files: number, left: { path: string, why: string }[], reused: boolean, keeps?: number, set?: SentSet }} CopyThere
 */
/**
 * Where a thread on another machine works in a copy of its own (cp-place): the machine, its system (its /api/state's),
 * `pending` until `copyPlace` sends it, the folder here it is a copy of; then `copy`, and `cwd` in it.
 * @typedef {{ machine: { id: string, name: string }, cwd: string, system: any, pending: { from: string, set?: SourceSet } | null, copy?: CopyThere | null }} RemotePlace
 */
/**
 * Whether a machine takes what `what` names from this Filament's agents, as its GET /state says it (`takes`,
 * http/admin/remote.js AGENT_TAKES): one from before that list says nothing, and takes none of it.
 * @param {{ state?: any }} client @param {string} what
 */
export const takes = (client, what) => Array.isArray(client?.state?.takes) && client.state.takes.includes(what);
/**
 * What tells a repository from another of its folder's name on the machine a copy of it goes to, which keeps its store
 * and its copies by it (the review of 11-11: two repositories named alike shared them there): the root commit its
 * HEAD's first parents lead back to — one commit where its history has several roots, the same in every clone of it,
 * whatever its folder is called; a shallow clone's is the commit its history is cut at, so it keeps a store of its
 * own. A repository with no commit yet has none: a digest of its folder's path here stands for it, until its first
 * commit makes it another. → 40 hex digits. @param {string} repo  the repository's top folder
 */
export const repoKeyOf = async (repo) => {
  const root = await firstCommit(repo);
  if (root) return root;
  return createHash("sha256")
    .update(`folder:${process.platform === "win32" ? repo.toLowerCase() : repo}`)
    .digest("hex")
    .slice(0, 40);
};
/** One version for a review. Only the individual commits go to Git.
 * @param {{id: string, head: string}[]} members */
const workspaceVersion = (members) => createHash("sha256").update(JSON.stringify(members.map((m) => [m.id, m.head]))).digest("hex").slice(0, 40);

/** How many of a machine's clones of the project a list of the machines names; the rest are counted. */
const CLONES_SAID = 3;
/** How many of a machine's GPUs, coding agents and grants a list of the machines names, and of its models list_models. */
const GPUS_SAID = 4;
const AGENTS_SAID = 8;
const GRANTS_SAID = 8;
const MODELS_SAID = 60;
/** How many names a machine's line gives where a model or a provider asked for is not there. */
const MODELS_NEAR = 8;
/** How long a machine's word on a model asked for may be, in characters: it names the nearest ones it has. */
const CHOICE_CHARS = 1200;
/**
 * What a machine says of a model a thread would run on there (`choiceOf`).
 * @typedef {{ ok: true, model: string, effort: string | null, level: string | null, provider: string, note: string } | { ok: false, why: string }} ChoiceThere
 */
/**
 * The last line of the machines' list: the skill Filament ships for one check on several machines at once
 * (src/skills/run-everywhere), which is on nowhere until the person turns it on, so the agent learns of it here.
 */
export const RUN_EVERYWHERE_LINE = "To run one check on several of them at once (the suite, a build, a screenshot), load the skill run-everywhere with the skill tool first: it says how each run reaches this commit and how to report what passed where.";
/**
 * The first `n` of a list another machine sends, each said as a field (`say`), and how many more it named.
 * @param {unknown} list @param {number} n @param {(x: any) => string} [say]
 */
const firstOf = (list, n, say = (x) => fieldThere(x)) => {
  const all = Array.isArray(list) ? list : [];
  return { said: all.slice(0, n).map(say), more: Math.max(0, all.length - n) };
};
/** A list's words and how many more it left out. @param {{ said: string[], more: number }} l @param {string} sep */
const andMore = (l, sep) => `${l.said.join(sep)}${l.more ? `${sep}and ${l.more} more` : ""}`;
/** Bytes as GB, whole from 10 up: "64", "7.5". @param {number} b */
const gb = (b) => {
  const g = b / 1024 ** 3;
  return String(g >= 10 ? Math.round(g) : Math.round(g * 10) / 10);
};
/**
 * A GPU as a list of the machines says it: its name and its figures, each as that machine sent it where it is a
 * number. @param {any} g  as that machine sent it (machine-caps.js `Gpu`)
 */
const gpuWords = (g) => {
  const [memory, used, busy] = [num(g?.memoryBytes), num(g?.usedBytes), num(g?.busyPercent)];
  return g?.kind === "apple"
    ? `${fieldThere(g.name)}'s, sharing the machine's memory`
    : [fieldThere(g?.name), memory != null ? `${gb(memory)} GB` : "", used != null ? `${gb(used)} GB used` : "", busy != null ? `${busy}% busy` : ""].filter(Boolean).join(", ");
};
/** The most disks a list of the machines names of one. */
const DISKS_SAID = 4;
/**
 * What a machine has to work with now, as a list of the machines says it in one line: its CPUs and how busy they are,
 * its memory free, its GPUs, the room on its disks. @param {import("../../services/machine-caps.js").MachineCaps} caps
 * @param {import("../../services/machines/gauges.js").Load | null} now  how loaded it is, where its Filament says that
 */
const capsWords = (caps, now) => {
  const c = caps.cpu || {};
  const [count, load1, busy] = [num(c.count), num(c.load1), now?.busy ?? num(c.busyPercent)];
  const load = busy != null ? `, ${Math.round(busy)}% busy` : load1 != null ? `, load ${load1}` : "";
  const cpus = `${count ?? "?"} CPU${count === 1 ? "" : "s"}${c.model ? ` (${fieldThere(c.model)})` : ""}${load}`;
  const [free, total] = [now?.memory?.availableBytes ?? num(caps.memory?.freeBytes), now?.memory?.totalBytes ?? num(caps.memory?.totalBytes)];
  const memory = free != null && total != null ? `${gb(free)} of ${gb(total)} GB memory free` : "";
  const all = Array.isArray(caps.gpus) ? caps.gpus : [];
  // A machine knows NVIDIA's GPUs by nvidia-smi alone, and Apple Silicon's: an AMD's or Intel's is not ruled out.
  const gpus = `GPU: ${all.length ? `${all.slice(0, GPUS_SAID).map(gpuWords).join("; ")}${all.length > GPUS_SAID ? `; and ${all.length - GPUS_SAID} more` : ""}` : "none nvidia-smi sees"}`;
  const disks = now?.disks.length ? `disk: ${now.disks.slice(0, DISKS_SAID).map(diskWords).join("; ")}` : "";
  return [cpus, memory, disks, gpus].filter(Boolean).join(" · ");
};
/** A clone as a list of the machines names it. @param {{ path: string, branch: string | null, dirty: boolean | null }} x */
const cloneWords = (x) => `${addressWords(x.path)} on ${x.branch ? addressWords(x.branch) : "a detached HEAD"}${x.dirty === true ? " (uncommitted changes)" : x.dirty === false ? " (clean)" : ""}`;
/**
 * A machine's clones of this chat's project, as a list of the machines says them: null where it did not say.
 * @param {{ path: string, branch: string | null, dirty: boolean | null }[] | null} clones
 */
const clonesWords = (clones) => {
  if (!clones) return "its clones of this project unsaid";
  if (!clones.length) return "no clone of this project";
  if (clones.length === 1) return `clone of this project at ${cloneWords(clones[0])}`;
  const more = clones.length - CLONES_SAID;
  return `clones of this project: ${clones.slice(0, CLONES_SAID).map(cloneWords).join("; ")}${more > 0 ? `; and ${more} more` : ""}`;
};
/** A pause of `ms`, which `signal` ends sooner. @param {number} ms @param {AbortSignal} signal @returns {Promise<void>} */
const pause = (ms, signal) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

/** How much of a copy one part carries, before its base64 (the other machine takes 8 MB at most: transfers.js). */
export const PART_BYTES = 4 * 1024 ** 2;
/** How many times a send cut short is taken up again before it is given up. */
const SEND_TRIES = 4;
/**
 * How long the other machine may take a whole copy in: its sha-256 read, its objects indexed and walked (send.js
 * `TAKE_MS` each), a large project's minutes. A wait cut before asks again, and waits on the take under way.
 */
const COMMIT_MS = 2 * 3600_000;
/** How long the other machine may take to check a copy out: a large project's files written. */
const PLACE_MS = 30 * 60_000;
/** The refusals a send is given up on at once: what it sent is refused, not cut short. */
const REFUSED_FOR_GOOD = Object.freeze([400, 403, 413, 422, 429]);
/** The most a capture coming back from a copy there may weigh: what its chat changed, generated files and all. */
export const BACK_MAX_BYTES = 2 * 1024 ** 3;
/**
 * Why what changed in a copy there did not come back (`takeBack`): "gone", its copy there went and what it changed with
 * it; "refused", the same would be refused again until it changes there; "cut", a try in a while may bring it.
 * @typedef {"gone" | "refused" | "cut"} BackFailure
 */
/** @param {BackFailure} kind @param {string} words */
const backFailed = (kind, words) => Object.assign(new Error(words), { kind });

/**
 * A machine where a chat of the person's may run, as Run on weighs it (`placesFor`): whether it answers and why not
 * (`words`), whether it takes a chat of the person's in a copy, the full device there that made this Filament's agents'
 * device (`maker`), its CPUs and their load (`load1`, else `busy` percent), its memory, the models that answer there,
 * and its clones of the folder's repository; null what it did not say.
 * @typedef {{ id: string, name: string, answers: boolean, words: string | null, personCopy: boolean, maker: string | null, cpus: number | null, load1: number | null, busy: number | null,
 *   memFree: number | null, memTotal: number | null, diskFree: number | null, models: string[] | null, clones: { path: string, head: string | null, branch: string | null, dirty: boolean | null }[] | null }} RunOnPlace
 */
/**
 * What the person is asked before a project's first copy goes to a machine: the machine, the project, how many files
 * and bytes go, which of them are in no commit of the project (`untracked`), and what stays here,
 * each with why (adapters/git/send.js `leftOutWhy`).
 * @typedef {{ machine: string, project: string, files: number, bytes: number, untracked: string[], left: { path: string, why: string }[], selection?: string }} SendAsk
 */

/**
 * The projects each machine was sent a copy of with the person's yes (cp-send's first-send card), kept in `file`: asked
 * once per project and machine. A project is its repository's folder here, compared as Windows compares one.
 * @param {string | null} file
 */
export function sendsKept(file) {
  /** @type {Record<string, string[]>} */
  let kept = {};
  try {
    if (file) kept = JSON.parse(readFileSync(file, "utf8")) || {};
  } catch {}
  const key = (/** @type {string} */ repo) => (process.platform === "win32" ? repo.toLowerCase() : repo);
  return {
    /** @param {string} machine @param {string} repo */
    has: (machine, repo) => Array.isArray(kept[machine]) && kept[machine].includes(key(repo)),
    /** @param {string} machine @param {string} repo */
    add(machine, repo) {
      kept[machine] = [...new Set([...(Array.isArray(kept[machine]) ? kept[machine] : []), key(repo)])];
      if (!file) return;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, JSON.stringify(kept, null, 1), { mode: 0o600, flush: true });
        replaceFileSync(`${file}.tmp`, file);
      } catch {}
    },
  };
}

/**
 * @param {{ machines: import("../../services/machines/index.js").Machines | null, wait?: (ms: number, signal: AbortSignal) => Promise<void>, sourceSet?: (root: string, id?: string) => Promise<SourceSet | null>, copyOf?: (repo: string) => string | null }} deps
 *   `wait`: the pause between two tries of a send (tests shorten it); `copyOf`: the project a repository is a copy of,
 *   sent here by another machine (services/copies.js `projectAt`), null for any other: each copy's folder is a number,
 *   so one sent on goes by its project, and the person is asked once for the project, not for each copy of it
 */
export function createRemoteAgents({ machines, wait = pause, sourceSet, copyOf }) {
  /** The machines kept for this Filament's agents, their tokens aside. */
  const kept = () => (machines ? machines.list().filter((m) => m.device.scope === "agent") : []);
  /** The kept ones, named for a refusal's words. */
  const keptWords = () => {
    const all = kept();
    return all.length ? `the machines this Filament's agents may work on: ${all.map((m) => m.name).join(", ")}` : "no machine is kept for this Filament's agents: pair one in Settings › Machines, and let its agents work there";
  };
  /**
   * The agents' machine `which` names — by its name, its id or its address —, else refused in words that list the kept.
   * @param {string} which
   */
  const machineOf = (which) => {
    const m = machines?.find(String(which), { agents: true }) ?? null;
    if (!m) throw new Error(`no machine "${which}" for this Filament's agents — ${keptWords()}`);
    return m;
  };
  /**
   * Why a machine refused or did not answer, in words that name it: its agents' grant switched off there (its 403
   * says `grant: "agents"`), the device revoked, or nobody at its address.
   * @param {import("../../services/machines/remotes.js").Machine} m @param {any} e
   */
  const refusedWords = (m, e) => {
    if (e?.body?.grant === "agents") return `${m.name} lets this Filament's agents work there no more: its grant is switched off there — switch it on in Settings › Machines on ${m.name}`;
    return wordsThere(e?.message || e, ERROR_CHARS);
  };
  /**
   * A client of the machine's admin API as this Filament's agents' device, once it says it is the machine kept and
   * still knows the device; else refused in its words, `grant` set where its agents' grant is off there, `gone` where it
   * knows the device no more — revoked there, or its pairing run out (remotes.js `known`).
   * @param {import("../../services/machines/remotes.js").Machine} m @param {number} [timeoutMs]
   */
  const clientOf = async (m, timeoutMs = ANSWER_MS) => {
    if (!machines) throw new Error("this Filament keeps no machines");
    try {
      return await machines.clientOf(m, { agents: true, timeoutMs });
    } catch (/** @type {any} */ e) {
      // It answered, and its agents' grant is off there: `grant`, for a list that says so.
      throw Object.assign(new Error(refusedWords(m, e)), { grant: e?.body?.grant === "agents", gone: e?.known === false });
    }
  };
  /**
   * The machine a thread on another machine runs on, by its id: refused with `gone` where it is kept here for this
   * Filament's agents no more — nothing reaches the thread then. @param {string} which
   */
  const threadMachine = (which) => {
    try {
      return machineOf(which);
    } catch (/** @type {any} */ e) {
      throw Object.assign(e, { gone: true });
    }
  };
  /**
   * A call for a thread on its machine that failed, in words that name the machine and what was asked (`what`):
   * `gone` where that machine says the thread's chat is none of this Filament's there (http/admin/index.js
   * `notTheirs`), or knows this Filament's agents' device no more (`clientOf`'s), which it will never answer for
   * again; `grant` where its agents' grant is off; `letter` where it
   * refused that letter alone. Any other refusal — its chats unread there a while, a field it lacks — is as a machine
   * that did not answer, asked again: a refusal alone never ends a thread (rt5's second read).
   * @param {import("../../services/machines/remotes.js").Machine} m @param {any} e @param {string} what
   */
  const threadRefusal = (m, e, what) => {
    const status = Number(e?.status) || 0;
    const grant = e?.body?.grant === "agents";
    const letter = e?.body?.letter === true;
    const refused = e instanceof CliError && status >= 400 && status < 500;
    const words = `${m.name} ${refused ? "refused" : "did not answer"} ${what}: ${refusedWords(m, e)}`;
    return Object.assign(new Error(words), { grant, letter, gone: (refused && e?.body?.gone === true) || e?.gone === true });
  };

  /**
   * What this chat's folder is in git: its remote, HEAD, branch, and whether it is dirty. Null outside git.
   * @param {string} folder
   */
  const hereOf = async (folder) => {
    if (!folder) return null;
    const c = await cloneOf(folder).catch(() => null);
    return c?.ok ? { remote: c.remote?.url ?? null, head: c.head, branch: c.branch, dirty: c.dirty } : null;
  };

  /**
   * What the machine `m` says a model named as a person says it runs as there, at the provider and effort asked (GET
   * /models/choice, `model-choice`): its name there, the effort its chat is set to and the level it thinks at, and who
   * serves it — or why none can, in its words. Null where its Filament is too old to say.
   * @param {import("../../services/machines/remotes.js").Machine} m @param {any} c  its client
   * @param {{ model: string, provider?: string | null, effort?: string | null, asked?: boolean }} want  `asked` false: an
   *   effort this chat hands on, which a level the model's name spells stands over
   * @returns {Promise<ChoiceThere | null>}
   */
  const choiceOf = async (m, c, { model, provider = null, effort = null, asked = true }) => {
    if (!takes(c, "model-choice")) return null;
    const q = new URLSearchParams({ model, ...(provider ? { provider } : {}), ...(effort && effort !== "model" ? { effort } : {}), ...(asked ? {} : { asked: "0" }) });
    /** @type {any} */
    let j;
    try {
      j = await c.get(`/models/choice?${q}`, { timeoutMs: MODELS_MS });
    } catch (e) {
      throw new Error(`${m.name} did not say whether it can run ${model}: ${refusedWords(m, e)}`);
    }
    if (j?.ok !== true) return { ok: false, why: j?.why ? wordsThere(j.why, CHOICE_CHARS) : "it did not say why" };
    const id = String(j.model ?? "");
    if (!MODEL_NAME.test(id) || unnoticed(id) !== id) return { ok: false, why: "it named no model it would run on" };
    const level = (/** @type {unknown} */ x) => (EFFORT_LEVELS.includes(/** @type {any} */ (x)) ? String(x) : null);
    return { ok: true, model: id, effort: level(j.effort), level: level(j.level), provider: j.provider ? fieldThere(j.provider, 60) : "", note: j.note ? wordsThere(j.note, CHOICE_CHARS) : "" };
  };
  /**
   * Whether a machine can run the model a thread would be started on, as its line in the list says it: what it runs as
   * there, or why it cannot. One whose Filament is too old to read a name as a person says it is matched on the names it
   * lists (`rows`).
   * @param {import("../../services/machines/remotes.js").Machine} m @param {any} c @param {any[]} rows
   * @param {{ model: string, provider: string, effort: string }} want
   */
  const wantedWords = async (m, c, rows, want) => {
    const { model, provider, effort } = want;
    const level = effort && effort !== "model" ? effort : "";
    const said = `${model.slice(0, 80)}${provider ? ` at ${provider.slice(0, 60)}` : ""}${level ? `, ${level} effort` : ""}`;
    const x = await choiceOf(m, c, want).catch((/** @type {any} */ e) => ({ ok: /** @type {const} */ (false), why: String(e?.message || e) }));
    if (x?.ok)
      return `can run ${said}: as ${addressWords(x.model, { most: MODEL_ID_MOST })}${x.provider ? ` (${x.provider})` : ""}${x.level ? ` at ${x.level} effort${level && x.level !== level ? `, its nearest to ${level}` : ""}` : level ? ", which takes no effort" : ""}${x.note ? `. ${x.note}` : ""}`;
    if (x) return `cannot run ${said}: ${x.why}`;
    if (provider) return `cannot say whether ${provider.slice(0, 60)} serves ${model.slice(0, 80)} there: update Filament there, or name the model alone`;
    if (rows.some((r) => r?.id === model)) return `can run ${model.slice(0, 80)}`;
    const like = rows.filter((r) => `${r?.id ?? ""}\n${r?.label ?? ""}`.toLowerCase().includes(model.toLowerCase()));
    return `lists no model called ${model.slice(0, 80)}${like.length ? `; named like it: ${andMore(firstOf(like, MODELS_NEAR, (r) => addressWords(r?.id, { most: MODEL_ID_MOST })), ", ")}` : ""}`;
  };
  /**
   * The models that answer on a machine, as its line in the list names them: each with who serves it and the efforts it
   * takes, where that machine says them (GET /models); those of `provider` alone where one is named.
   * @param {any[] | null} rows  null where it did not list them @param {string} provider
   */
  const modelsWords = (rows, provider) => {
    if (!rows) return "its models are unsaid: ask it again in a moment";
    const key = (/** @type {unknown} */ x) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const k = key(provider);
    const told = rows.some((r) => r?.provider);
    const at = k && told ? rows.filter((r) => r?.provider && (key(r.provider).includes(k) || k.includes(key(r.provider)))) : rows;
    if (!at.length) return rows.length ? `no model answers at ${provider.slice(0, 60)} there; its providers: ${andMore(firstOf([...new Set(rows.map((r) => r?.provider).filter(Boolean))], MODELS_NEAR), ", ")}` : "";
    const efforts = (/** @type {any} */ r) => {
      const all = (Array.isArray(r?.efforts) ? r.efforts : []).filter((/** @type {any} */ l) => EFFORT_LEVELS.includes(l));
      return all.length ? ` · effort ${all.length === 1 ? all[0] : `${all[0]} to ${all.at(-1)}`}` : "";
    };
    const more = at.length - MODELS_SAID;
    return [
      `its models${k && told ? ` at ${provider.slice(0, 60)}` : ""}${k && !told ? " (who serves each it does not say)" : ""}:`,
      ...at.slice(0, MODELS_SAID).map((r) => `  - ${addressWords(r?.id, { most: MODEL_ID_MOST })}${r?.label ? ` (${fieldThere(r.label)})` : ""}${r?.provider ? ` · ${fieldThere(r.provider, 60)}` : ""}${efforts(r)}`),
      ...(more > 0 ? [`  - and ${more} more, not listed here`] : []),
    ].join("\n");
  };

  return {
    /** Whether any machine is kept for this Filament's agents. */
    any: () => kept().length > 0,
    /**
     * The machines a thread of this chat may run on, as the thread tool's `machines` answers, for the agent to choose one
     * before it starts a thread there: each one's name, whether it answers now (asked in parallel, each for ANSWER_MS past
     * its first way's head start at most — remotes.js `firstWay` —, then ANSWER_MS for its state), its system and
     * architecture, and the grants it gives them there; then what it has to work with now (GET /machine/caps, /machine/load:
     * its CPUs and how busy they are, its memory free, its disks' room, its GPU), the coding agents signed in there, how
     * many models answer there, and its clones of this chat's project, found by `folder`'s git remote — none said where it
     * has none. `model`, with the provider and effort wanted, asks each whether it can run it (`choiceOf`); `machine` asks
     * that one alone, and lists its models where none is wanted, those of `provider` where one is named.
     * @param {{ folder?: string | null, machine?: string, model?: string, provider?: string, effort?: string }} [o]  `folder`: this chat's
     * @returns {Promise<string>}
     */
    async machinesText({ folder = null, machine = "", model = "", provider = "", effort = "" } = {}) {
      const all = machine ? [machineOf(machine)] : kept();
      if (!all.length) return "No machine is kept for this Filament's agents: pair one in Settings › Machines, and let its agents work there.";
      const remote = folder ? ((await remoteOf(folder).catch(() => null))?.url ?? null) : null;
      const lines = await Promise.all(
        all.map(async (m) => {
          try {
            const c = await clientOf(m);
            /** @param {string} path @param {number} [timeoutMs] @returns {Promise<any>} */
            const ask = (path, timeoutMs = ANSWER_MS) => c.get(path, { timeoutMs }).catch(() => null);
            const [me, caps, load, models, clones] = await Promise.all([ask("/remote/me"), ask("/machine/caps"), ask("/machine/load"), ask("/models", machine ? MODELS_MS : ANSWER_MS), remote ? ask(`/clones?remote=${encodeURIComponent(remote)}`) : null]);
            // Full control says so in words: a thread there runs as that machine's person's own chat.
            const grants = firstOf(me?.device?.grants && typeof me.device.grants === "object" ? Object.keys(me.device.grants).filter((k) => me.device.grants[k] === true).map((k) => (k === "full" ? "full control" : k)) : [], GRANTS_SAID);
            const sys = c.state?.system;
            const coders = firstOf(caps?.codingAgents, AGENTS_SAID);
            const agents = Array.isArray(caps?.codingAgents) ? (caps.codingAgents.length ? `coding agents signed in: ${andMore(coders, ", ")}` : "no coding agent signed in") : "";
            const rows = models ? answering(models) : null;
            const n = rows?.length ?? null;
            const work = [agents, n === null ? "its models unsaid" : `${n || "no"} model${n === 1 ? " answers" : "s answer"}`, remote ? clonesWords(Array.isArray(clones?.clones) ? clones.clones : null) : ""].filter(Boolean).join(" · ");
            const wanted = model ? await wantedWords(m, c, rows || [], { model, provider, effort }) : machine || provider ? modelsWords(rows, provider) : "";
            return [
              `- ${m.name}: answers · ${[sys?.os, sys?.arch].filter(Boolean).map((x) => fieldThere(x, 40)).join(" ") || "its system unsaid"} · grants on there: ${grants.said.length ? andMore(grants, ", ") : "none"}${takes(c, "threads") ? "" : " · takes no thread yet: update Filament there"}`,
              `  ${caps?.cpu ? capsWords(caps, readLoad(load)) : "its CPUs, memory, GPU and coding agents unsaid"}`,
              `  ${work}`,
              ...(wanted ? [`  ${wanted}`] : []),
            ].join("\n");
          } catch (/** @type {any} */ e) {
            return `- ${m.name}: ${e?.grant ? "answers · its agents' grant is off there" : `does not answer now (${e?.message || e})`}`;
          }
        }),
      );
      return [machine ? `${all[0].name}, where a thread of this chat may run:` : `Machines a thread of this chat may run on (${all.length}):`, ...lines, `Start a thread on one with machine: "<its name>", and its model, provider and effort as you would say them.`, RUN_EVERYWHERE_LINE].join("\n");
    },
    /**
     * A copy of the project this chat's folder is in sent to the machine `which` names, for a chat there to work
     * in (the remote plan's cp-send): its snapshot less what stays here (adapters/git/send.js `bundleSnapshot`), as a
     * bundle of what changed since a commit that machine's mirror of it holds — the whole tree the first time —, in
     * parts, a send cut short — the link, a restart there — taken up again from where that machine says it stands
     * (`SEND_TRIES`), one it took already answered as taken; one built on a commit that machine no longer holds goes
     * whole (`lacks`). `signal` stops it between any two parts. The first copy of a project to a machine goes only on the
     * person's yes (`ask`, the card; `sent` keeps it); a no sends nothing. A machine whose Filament takes no copy, or
     * that has no git, is refused in words. → the commit there, the folder of this chat in the project (`sub`), and what
     * stayed here. `client`: that machine's, where the caller holds one already.
     * @param {string} which
     * @param {{ folder: string, ask: (o: SendAsk) => Promise<boolean>, sent: ReturnType<typeof sendsKept>, signal?: AbortSignal | null, partBytes?: number, client?: any, prepared?: { snapshot: import("../../adapters/git/send.js").Snapshot, key: string } }} o
     * @returns {Promise<{ machine: { id: string, name: string }, project: string, repo: string, named: { repo?: string }, commit: string, head: string | null, sub: string, files: number, bytes: number, left: { path: string, why: string }[] }>}
     *   `named`: what tells its repository apart there (`repoKeyOf`), as it went with the send; empty where that machine
     *   takes none. `head`: the commit HEAD was at as the snapshot was taken (`bundleSnapshot`'s).
     */
    async sendCopy(which, { folder, ask, sent, signal = null, partBytes = PART_BYTES, client = null, prepared }) {
      const m = machineOf(which);
      const c = client ?? (await clientOf(m));
      if (!takes(c, "transfer")) throw new Error(`${m.name} takes no copy of a project yet: update Filament there, or name a folder there with cwd`);
      const found = await repoOf(folder);
      const repo = found.repo;
      if (!repo) throw new Error(`no copy of this folder is sent: ${found.error || "it is in no git repository"}`);
      const copied = copyOf?.(repo) || null;
      const project = copied || basename(repo);
      const asks = copied ? dirname(repo) : repo;
      // Beside its folder's name, for that machine to tell it from another repository of that name; one whose Filament
      // takes none yet is sent the name alone.
      const named = takes(c, "repo") ? { repo: prepared?.key ?? await repoKeyOf(repo) } : {};
      if (prepared && (prepared.snapshot.repo !== repo || !named.repo)) throw new Error("The repository changed before the copy was sent.");
      const stop = signal ?? new AbortController().signal;
      /** @param {any} e */
      const words = (e) => refusedWords(m, e);
      const stopped = () => new Error(`the copy of ${project} was not sent to ${m.name}: its send was stopped`);
      /** @param {boolean} whole  a bundle of the whole tree, whatever that machine holds */
      const once = async (whole) => {
        /** @type {string[]} */
        let haves = [];
        if (!whole && !prepared)
          try {
            const h = await c.get(`/transfers/haves?project=${encodeURIComponent(project)}${named.repo ? `&repo=${named.repo}` : ""}`, { signal: stop });
            haves = Array.isArray(h?.haves) ? h.haves.map(String) : [];
          } catch (e) {
            if (stop.aborted) throw stopped();
            throw new Error(`${m.name} did not say what it holds of ${project}: ${words(e)}`);
          }
        // The person's yes on a project's first copy to that machine, asked before its bundle is built: a no builds none.
        /** @param {{ files: number, bytes: number, untracked: string[], left: { path: string, why: string }[] }} o */
        const asked = async (o) => {
          const yes = await ask({ machine: m.name, project, ...o });
          if (!yes) throw Object.assign(new Error(`no copy of ${project} went to ${m.name}: the person said no`), { said: true });
          sent.add(m.machine.id, asks);
        };
        // Read before the snapshot and with no wait between: a send taken again whole reads it again, with its own.
        const b = prepared
          ? await bundlePrepared(prepared.snapshot, { machine: m.machine.id, project, signal })
          : await bundleSnapshot(folder, { machine: m.machine.id, project, haves, signal, ask: sent.has(m.machine.id, asks) ? null : asked, repo });
        if (!b.ok) throw new Error(`no copy of ${project} was made to send: ${b.error}`);
        try {
          const out = { machine: { id: m.machine.id, name: m.name }, project, repo, named, commit: b.commit, head: b.head, sub: b.sub, files: b.files, bytes: b.bytes, left: b.left };
          if (b.unchanged || !b.file) return out;
          const fh = await open(b.file, "r");
          try {
            /** @type {{ id: string, have: number } | null} */
            let t = null;
            let tries = 0;
            let moves = 0;
            // The furthest any try brought it: one that goes past it is no failure in a row.
            let most = 0;
            for (;;) {
              if (stop.aborted) throw stopped();
              try {
                if (!t) {
                  const opened = await c.post("/transfers", { project, ...named, bytes: b.bytes, sha256: b.sha256 }, { signal: stop });
                  // Taken there already: a commit whose answer did not come, asked again.
                  if (opened?.done?.commit) return { ...out, commit: String(opened.done.commit) };
                  t = { id: String(opened?.id), have: Number(opened?.have) || 0 };
                }
                const tr = t;
                while (tr.have < b.bytes) {
                  if (stop.aborted) throw stopped();
                  const buf = Buffer.alloc(Math.min(partBytes, b.bytes - tr.have));
                  const { bytesRead } = await fh.read(buf, 0, buf.length, tr.have);
                  const part = await c.post(`/transfers/${encodeURIComponent(tr.id)}/part`, { offset: tr.have, data: buf.subarray(0, bytesRead).toString("base64") }, { timeoutMs: 120_000, signal: stop });
                  tr.have = Number(part?.have);
                  if (tr.have > most) {
                    most = tr.have;
                    tries = 0;
                  }
                }
                const done = await c.post(`/transfers/${encodeURIComponent(tr.id)}/commit`, {}, { timeoutMs: COMMIT_MS, signal: stop });
                return { ...out, commit: String(done?.commit || b.commit) };
              } catch (/** @type {any} */ e) {
                if (stop.aborted) throw stopped();
                const status = Number(e?.status) || 0;
                // Where it stands there, said with a refusal of a part from elsewhere: taken up from there.
                if (t && status === 409 && Number.isSafeInteger(e?.body?.have) && ++moves <= SEND_TRIES * 4) {
                  t.have = e.body.have;
                  continue;
                }
                // A bundle built on a commit that machine no longer holds: the whole tree, once.
                if (status === 422 && e?.body?.lacks === true && !whole) throw Object.assign(new Error("again whole"), { whole: true });
                if (REFUSED_FOR_GOOD.includes(status) || ++tries >= SEND_TRIES) throw new Error(`the copy of ${project} did not reach ${m.name}: ${words(e)}`);
                // Cut short, slow, or gone there (a restart: 404): opened again, from what came already.
                t = null;
                await wait(1000 * tries, stop);
              }
            }
          } finally {
            await fh.close();
          }
        } finally {
          if (b.dir) await removeTree(b.dir).catch(() => {});
        }
      };
      try {
        return await once(false);
      } catch (/** @type {any} */ e) {
        if (e?.whole && !prepared) return once(true);
        throw e;
      }
    },
    /** @param {string} which @param {SourceSet} source
     * @param {{ client: any, ask: (o: SendAsk) => Promise<boolean>, sent: ReturnType<typeof sendsKept>, signal: AbortSignal | null, person: boolean }} o */
    async placeSet(which, source, { client, ask, sent, signal, person }) {
      const m = machineOf(which);
      const machine = m.machine.id;
      const project = basename(source.root);
      if (!["transfer", "copy-set", "repo", "back", person ? "person-copy" : "copy"].every((what) => takes(client, what))) {
        throw new Error(m.name + " cannot take this workspace. Check the copy grant and update Filament there.");
      }
      const confirm = async () => {
        if (signal?.aborted) throw new Error("The workspace send was stopped.");
        if (sourceSet && JSON.stringify(await sourceSet(source.root, source.id)) !== JSON.stringify(source)) throw new Error("The selected repositories changed. Make a fresh copy.");
      };
      await confirm();
      const plans = [];
      /** @param {unknown} o */
      const keyOf = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 40);
      const repo = keyOf(["workspace", source.id, source.members.map((s) => [s.id, s.prefix])]);
      for (const member of source.members) {
        const name = basename(member.repo);
        if (join(source.root, member.prefix) !== member.repo) throw new Error("The workspace layout changed.");
        const snapshot = await bundleSnapshot(member.repo, { machine, project: name, signal, prepare: true });
        if (!snapshot.ok) throw new Error(member.prefix + ": " + snapshot.error);
        if (snapshot.sub || !snapshot.head) throw new Error("A selected repository has no base at " + member.prefix);
        const key = keyOf([repo, member.id, await repoKeyOf(member.repo)]);
        plans.push({ member, snapshot, head: snapshot.head, key, name });
      }
      const group = transferSet({ request: randomUUID(), members: plans.map(({ member, name, snapshot, key }) => ({
        id: member.id, prefix: member.prefix, project: name, repo: key, commit: snapshot.commit,
      })) });
      if (!group) throw new Error("The selected repositories need distinct portable folder names.");
      const files = plans.reduce((n, p) => n + p.snapshot.files, 0);
      const bytes = plans.reduce((n, p) => n + p.snapshot.bytes, 0);
      const left = plans.flatMap(({ member, snapshot }) => snapshot.left.map((f) => ({ ...f, path: member.prefix + "/" + f.path })));
      const untracked = plans.flatMap(({ member, snapshot }) => snapshot.untracked.map((path) => member.prefix + "/" + path));
      const approval = "workspace-" + keyOf([repo, source.rootId, [...untracked].sort()]);
      const known = sent.has(machine, approval);
      if (!known || left.length) {
        const names = group.members.map((s) => s.prefix).join(", ");
        const selection = keyOf([repo, source.rootId, plans.map((p) => p.snapshot.tree), left]);
        if (!await ask({ machine: m.name, project: project + " (" + names + ")", files, bytes, untracked, left, selection })) {
          throw Object.assign(new Error("No copy went to " + m.name + ": the person said no"), { said: true });
        }
      }
      await confirm();
      const body = { project, repo, group, ...(person ? { for: "person" } : {}) };
      const opts = { timeoutMs: PLACE_MS, ...(signal ? { signal } : {}) };
      const ready = await client.post("/transfers/place", { ...body, prepare: true }, opts);
      if (ready?.ready !== group.request) throw new Error(m.name + " did not accept the workspace layout.");
      for (const plan of plans) {
        const out = await this.sendCopy(machine, { folder: plan.member.repo, prepared: plan, client, ask, sent, signal });
        if (out.commit !== plan.snapshot.commit) throw new Error("The copy of " + plan.member.prefix + " was not received as sent.");
      }
      await confirm();
      // Checkout may have finished even when its reply never reached us. Replay the same request.
      const stop = signal ?? new AbortController().signal;
      let placed;
      for (let tries = 1; ; tries++) {
        try {
          placed = await client.post("/transfers/place", body, opts);
          break;
        } catch (/** @type {any} */ e) {
          const status = Number(e?.status) || 0;
          if (stop.aborted || tries >= SEND_TRIES || (status && status < 500 && status !== 408)) throw e;
          await wait(1000 * tries, stop);
          await confirm();
        }
      }
      if (!placed?.folder || !placed.copy || placed.request !== group.request || !!placed.owned !== person) throw new Error(m.name + " did not place the whole workspace.");
      if (!known) sent.add(machine, approval);
      const set = { id: source.id, root: source.root, rootId: source.rootId, members: plans.map(({ member, snapshot, head }) => ({ ...member, head, base: snapshot.commit })) };
      const commit = workspaceVersion(set.members.map((m) => ({ id: m.id, head: m.base })));
      return { id: String(placed.copy), folder: String(placed.folder), project, commit, head: null, repo: source.root, back: true, files, bytes, left, reused: false, set };
    },
    /**
     * Where a background command on the machine `which` runs, refused in words before anything starts: a machine not
     * kept, one that does not answer, one whose agents' grant is off; then the folder — `cwd`, a path there, where that
     * machine's fence lets this Filament's agents into it (GET /clones `refused`); else the clone there of this chat's
     * repository, found by its remote, the one on this chat's branch first, then a clean one, then the first the machine
     * lists.
     * @param {string} which @param {{ cwd?: string | null, folder: string }} o  `folder`: this chat's
     * @returns {Promise<{ machine: { id: string, name: string }, cwd: string }>}
     */
    async place(which, { cwd = null, folder }) {
      const m = machineOf(which);
      const c = await clientOf(m);
      const machine = { id: m.machine.id, name: m.name };
      const here = await hereOf(folder);
      const remote = here?.remote ?? (folder ? (await remoteOf(folder).catch(() => null))?.url ?? null : null);
      const asked = String(cwd || "").trim();
      /** @type {{ path: string, head: string | null, branch: string | null, dirty: boolean | null }[]} */
      let clones = [];
      /** Why that machine's fence keeps the folder named from this Filament's agents, where it does. */
      let kept = "";
      if (remote)
        try {
          const j = await c.get(`/clones?remote=${encodeURIComponent(remote)}${asked ? `&cwd=${encodeURIComponent(asked)}` : ""}`);
          clones = j?.clones || [];
          kept = typeof j?.refused === "string" ? j.refused : "";
        } catch (e) {
          if (!asked) throw new Error(`${m.name} did not say which clones of ${remote} it keeps: ${refusedWords(m, e)}`);
        }
      // Its fence keeps that folder from this Filament's agents: said so, never read as a Filament from before's answer
      // and its clone taken (the swarm's review of 11-10).
      if (asked && kept) throw new Error(`${m.name} keeps ${wordsThere(asked, 400)} from this Filament's agents: ${wordsThere(kept, ERROR_CHARS)}`);
      if (asked) return { machine, cwd: asked };
      if (!remote) throw new Error(`this chat's folder (${folder || "none"}) has no git remote to find its clone on ${m.name} by: name a folder there with cwd`);
      if (!clones.length) throw new Error(`${m.name} keeps no clone of ${remote} in the folders of its projects and chats: name a folder there with cwd, or clone it there`);
      const rank = (/** @type {typeof clones[number]} */ x) => (here?.branch && x.branch === here.branch ? 2 : 0) + (x.dirty === false ? 1 : 0);
      const clone = clones.map((x, i) => ({ x, i })).sort((a, b) => rank(b.x) - rank(a.x) || a.i - b.i)[0].x;
      return { machine, cwd: clone.path };
    },
    /**
     * A thread's copy made there (cp-place), its place `pending`: the folder here sent (`sendCopy`, the person's yes on
     * a project's first copy to that machine) and checked out there into a copy of its own, idle one taken again, its
     * installs kept (POST /transfers/place). → the place, `cwd` this chat's folder in the copy; refused in words.
     * @param {RemotePlace} p
     * @param {{ ask: (o: SendAsk) => Promise<boolean>, sent: ReturnType<typeof sendsKept>, signal?: AbortSignal | null }} o
     * @returns {Promise<RemotePlace>}
     */
    async copyPlace(p, { ask, sent, signal = null }) {
      if (!p.pending) return p;
      const m = machineOf(p.machine.id);
      // One client for the send and the checkout: the send's last call answered through it a moment before.
      const c = await clientOf(m);
      if (p.pending.set) {
        const copy = await this.placeSet(p.machine.id, p.pending.set, { client: c, ask, sent, signal, person: false });
        return { ...p, cwd: copy.folder, pending: null, copy };
      }
      const out = await this.sendCopy(p.machine.id, { folder: p.pending.from, ask, sent, signal, client: c });
      /** @type {any} */
      let placed;
      try {
        placed = await c.post("/transfers/place", { project: out.project, ...out.named, commit: out.commit }, { timeoutMs: PLACE_MS, ...(signal ? { signal } : {}) });
      } catch (e) {
        if (signal?.aborted) throw new Error(`the copy of ${out.project} on ${m.name} was not made: its start was stopped`);
        throw new Error(`${m.name} did not check the copy of ${out.project} out: ${refusedWords(m, e)}`);
      }
      const folder = String(placed?.folder || "");
      if (!folder || !placed?.copy) throw new Error(`${m.name} named no folder for the copy of ${out.project}`);
      // Its folder as that machine names one: its own separator.
      const sep = folder.includes("\\") ? "\\" : "/";
      const cwd = out.sub ? `${folder.replace(/[\\/]+$/, "")}${sep}${out.sub.split("/").join(sep)}` : folder;
      const keeps = Number(placed.keeps);
      const copy = { id: String(placed.copy), folder, project: out.project, commit: out.commit, head: out.head, repo: out.repo, back: takes(c, "back"), files: out.files, left: out.left, reused: placed.reused === true, ...(Number.isFinite(keeps) && keeps > 0 ? { keeps } : {}) };
      return { ...p, cwd, pending: null, copy };
    },
    /**
     * Run on (the remote desk's s2b): a copy of the project `folder` is in sent to the machine `which` names (`sendCopy`,
     * `ask` and `sent` as there) and placed there for the person's own chat (POST /transfers/place `for: "person"`, its
     * `takes` saying `person-copy`), which this Filament's app starts in it as its full device there. Refused in words: a
     * machine that does not answer, lets this Filament send no copy there (Agents and Run on both off), or takes none for
     * a chat of the person's. → where it went: the commit, the copy, and this folder in it (`cwd`).
     * @param {string} which
     * @param {{ folder: string, ask: (o: SendAsk) => Promise<boolean>, sent: ReturnType<typeof sendsKept>, signal?: AbortSignal | null }} o
     * @returns {Promise<{ machine: { id: string, name: string }, project: string, repo: string, commit: string, sub: string, files: number, bytes: number, left: { path: string, why: string }[], copy: { id: string, folder: string }, cwd: string, reused: boolean, set?: SentSet }>}
     */
    async placeForPerson(which, { folder, ask, sent, signal = null }) {
      const m = machineOf(which);
      /** @type {any} */
      let c;
      try {
        c = await clientOf(m);
      } catch (/** @type {any} */ e) {
        if (e?.grant) throw new Error(noRunOnWords(m.name));
        throw e;
      }
      if (!takes(c, "person-copy")) throw new Error(`${m.name} runs no chat of yours in a copy yet: update Filament there`);
      const set = await sourceSet?.(folder);
      if (set) {
        const out = await this.placeSet(which, set, { client: c, ask, sent, signal, person: true });
        return { ...out, machine: { id: m.machine.id, name: m.name }, copy: { id: out.id, folder: out.folder }, cwd: out.folder, sub: "" };
      }
      const out = await this.sendCopy(m.machine.id, { folder, ask, sent, signal, client: c });
      /** @type {any} */
      let placed;
      try {
        placed = await c.post("/transfers/place", { project: out.project, ...out.named, commit: out.commit, for: "person" }, { timeoutMs: PLACE_MS, ...(signal ? { signal } : {}) });
      } catch (e) {
        if (signal?.aborted) throw new Error(`the copy of ${out.project} on ${m.name} was not made: it was stopped`);
        throw new Error(`${m.name} did not check the copy of ${out.project} out: ${refusedWords(m, e)}`);
      }
      const at = String(placed?.folder || "");
      if (!at || !placed?.copy || placed.owned !== true) throw new Error(`${m.name} named no copy of ${out.project} for your chat`);
      // Its folder as that machine names one: its own separator.
      const sep = at.includes("\\") ? "\\" : "/";
      const cwd = out.sub ? `${at.replace(/[\\/]+$/, "")}${sep}${out.sub.split("/").join(sep)}` : at;
      return { machine: out.machine, project: out.project, repo: out.repo, commit: out.commit, sub: out.sub, files: out.files, bytes: out.bytes, left: out.left, copy: { id: String(placed.copy), folder: at }, cwd, reused: placed.reused === true };
    },
    /**
     * Where a chat of the person's may run (Run on, the remote desk's s2c): this folder in git (`here`: its remote, HEAD,
     * branch, whether it is dirty), and each machine kept for this Filament's agents, asked in parallel (`ANSWER_MS`
     * each) — whether it answers, whether it takes a chat of the person's in a copy (`personCopy`), what it has to work
     * with now (its CPUs and how busy they are, its memory free, its disk's room: machines/facts.js), the models that answer there, and its
     * clones of this folder's repository, found by its remote. What a machine lets this Filament's agents read alone
     * there (Run on's grant alone reads none of the three) is null. Never throws: one that does not answer says why.
     * @param {{ folder?: string | null }} [o]
     * @returns {Promise<{ here: { remote: string | null, head: string | null, branch: string | null, dirty: boolean | null, sub: string } | null, machines: RunOnPlace[] }>}
     */
    async placesFor({ folder = null } = {}) {
      const set = folder ? await sourceSet?.(folder) : null;
      const h = folder && !set ? await hereOf(folder).catch(() => null) : null;
      const remote = h?.remote ?? (folder && !set ? ((await remoteOf(folder).catch(() => null))?.url ?? null) : null);
      // This folder within its repository, as a clone there is entered: by git's names, with forward slashes.
      const top = h ? ((await repoOf(/** @type {string} */ (folder)).catch(() => null))?.repo ?? null) : null;
      const rel = top && folder ? relative(top, folder) : "";
      const sub = rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel.split(sep).join("/") : "";
      const machines = await Promise.all(
        kept().map(async (m) => {
          const base = { id: m.machine.id, name: m.name, maker: null, ...NO_FACTS, clones: null };
          try {
            const c = await clientOf(m);
            /** @param {string} path @returns {Promise<any>} */
            const ask = (path) => c.get(path, { timeoutMs: ANSWER_MS }).catch(() => null);
            const [me, facts, clones] = await Promise.all([ask("/remote/me"), factsOf(ask), remote ? ask(`/clones?remote=${encodeURIComponent(remote)}`) : null]);
            return /** @type {RunOnPlace} */ ({
              ...base,
              ...facts,
              answers: true,
              words: null,
              personCopy: takes(c, "person-copy") && (!set || ["copy-set", "transfer", "repo", "back"].every((s) => takes(c, s))),
              // The full device there that made this Filament's agents' device: a copy placed for the person is its
              // chat's alone (services/copies.js `ownedAt`), so the window that starts the chat must be it.
              maker: typeof me?.device?.of === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(me.device.of) ? me.device.of : null,
              clones: Array.isArray(clones?.clones)
                ? clones.clones.slice(0, 20).map((/** @type {any} */ x) => ({ path: addressWords(x?.path), head: /^[0-9a-f]{40,64}$/.test(String(x?.head)) ? String(x.head) : null, branch: x?.branch ? addressWords(x.branch) : null, dirty: typeof x?.dirty === "boolean" ? x.dirty : null }))
                : null,
            });
          } catch (/** @type {any} */ e) {
            return /** @type {RunOnPlace} */ ({ ...base, answers: false, words: e?.grant ? noRunOnWords(m.name) : wordsThere(e?.message || e, ERROR_CHARS), personCopy: false });
          }
        }),
      );
      return { here: set ? { remote: null, head: null, branch: null, dirty: null, sub: "" } : h ? { remote: h.remote, head: h.head, branch: h.branch, dirty: h.dirty, sub } : remote ? { remote, head: null, branch: null, dirty: null, sub: "" } : null, machines };
    },
    /**
     * @param {string} which
     * @param {{copy: string, chat: string, set: SentSet, owner?: string, previous?: import("../worktree-sets.js").WorkerSet, signal?: AbortSignal | null}} o
     */
    async takeSet(which, { copy, chat, set, owner = copy, previous, signal }) {
      const confirm = async () => {
        if (!sourceSet) return;
        const saved = await sourceSet(set.root, set.id);
        if (!saved || saved.id !== set.id || saved.root !== set.root || saved.rootId !== set.rootId || saved.members.length !== set.members.length ||
            saved.members.some((m, i) => m.id !== set.members[i].id || m.repo !== set.members[i].repo || m.prefix !== set.members[i].prefix))
          throw backFailed("refused", "The selected repositories changed. Nothing was applied.");
      };
      const read = async () => {
        await confirm();
        const members = [];
        const left = [];
        let leftMore = 0;
        /** @type {number | undefined} */
        let generation;
        for (const m of set.members) {
          const prev = previous?.members.find((x) => x.id === m.id && x.repo === m.repo);
          const result = await this.takeBack(which, { copy, chat, member: m.id, generation, repo: m.repo, base: m.base, signal, haves: prev ? [prev.head, prev.base] : [] });
          generation = result.generation;
          members.push({ ...m, dest: m.repo, base: prev?.base ?? m.base, head: result.commit });
          leftMore += result.leftMore ?? 0;
          left.push(...result.left.map((f) => ({ ...f, path: m.prefix + "/" + f.path })));
        }
        await confirm();
        const result = { id: set.id, root: set.root, remote: { owner, rootId: set.rootId }, members };
        return { set: result, commit: workspaceVersion(members), unchanged: members.every((m) => m.head === m.base), ...keptLeft(left, leftMore) };
      };
      const stop = signal ?? new AbortController().signal;
      for (let tries = 1; ; tries++) {
        try {
          return await read();
        } catch (/** @type {any} */ e) {
          // A new turn invalidates every member already read. Never mix two generations.
          if (!e?.changed || stop.aborted || tries >= SEND_TRIES) throw e;
          await wait(1000 * tries, stop);
        }
      }
    },
    /**
     * What a chat changed in its copy on the machine `which` names, brought into this repository (cp-back): captured
     * there on the commit sent (`base`, POST /transfers/back) without what this repository holds of it (`haves`: those
     * it still holds alone are named, and a capture that builds on one it lost since is asked for again whole), read in
     * parts — a part cut short read again, a capture gone there (a restart: 404) asked for again, `SEND_TRIES` at most —,
     * its sha-256 checked, then taken in checked (adapters/git/send.js `importBack`). While a turn of its chat still runs
     * in the copy that machine captures nothing (409 `runs`): asked again, then cut short. `signal` stops it between any
     * two parts. → the capture's commit (`base` where nothing changed there) and what stayed there; refused in words, its
     * `kind` a `BackFailure`.
     * @param {string} which
     * @param {{ copy: string, chat: string, repo: string, base: string, member?: string, generation?: number, haves?: readonly string[], signal?: AbortSignal | null }} o
     * @returns {Promise<{ commit: string, generation?: number, unchanged: boolean, left: { path: string, why: string }[], leftMore?: number }>}
     */
    async takeBack(which, { copy, chat, repo, base, member, generation, haves = [], signal = null }) {
      /** @type {import("../../services/machines/remotes.js").Machine} */
      let m;
      try {
        m = machineOf(which);
      } catch (/** @type {any} */ e) {
        // Unpaired here, or its agents' device gone: asking again brings nothing.
        throw backFailed("refused", `what changed in its copy did not come back: ${e?.message || e}`);
      }
      /** @type {any} */
      let c;
      try {
        c = await clientOf(m);
      } catch (/** @type {any} */ e) {
        throw backFailed("cut", `what changed in its copy on ${m.name} did not come back: ${refusedWords(m, e)}`);
      }
      if (!takes(c, "back")) throw backFailed("refused", `${m.name} sends no change back yet: update Filament there`);
      const stop = signal ?? new AbortController().signal;
      const stopped = () => backFailed("cut", `what changed in its copy on ${m.name} was not brought here: ${stop.reason?.name === "TimeoutError" ? "it took longer than it may" : "it was stopped"}`);
      /** One that still runs there when the asks run out says so (`runs`): a wait for its turn's end mends it. @param {any} e */
      const lost = (e) => {
        const status = Number(e?.status) || 0;
        if (member && status === 409 && e?.body?.changed === true)
          return Object.assign(backFailed("cut", refusedWords(m, e)), { changed: true });
        const failed = backFailed(status === 404 || status === 410 ? "gone" : REFUSED_FOR_GOOD.includes(status) || forGood(e) ? "refused" : "cut", `what changed in its copy on ${m.name} did not come back: ${refusedWords(m, e)}`);
        return status === 409 && e?.body?.runs === true ? Object.assign(failed, { runs: true }) : failed;
      };
      // A 409 that no wait mends: a copy of the person's whose chat there is another, or none yet (services/transfers.js
      // `back`); one while a turn still runs there (`runs`) is asked again.
      const forGood = (/** @type {any} */ e) => Number(e?.status) === 409 && e?.body?.runs !== true;
      const here = async (/** @type {string} */ sha) => (await git(["cat-file", "-e", `${sha}^{commit}`], { cwd: repo })).code === 0;
      // Beside the copy sent, only a commit this repository still holds is named: that machine leaves out of its bundle
      // what a named one carries, and one git pruned here since would leave the bundle built on nothing (the review of
      // 11-11).
      /** @type {string[]} */
      let held = [];
      for (const h of [base, ...haves]) if (/^[0-9a-f]{40}$/.test(h) && !held.includes(h) && (h === base || (await here(h)))) held.push(h);
      let tries = 0;
      for (;;) {
        if (stop.aborted) throw stopped();
        /** @type {any} */
        let cap;
        try {
          cap = await c.post("/transfers/back", { copy, chat, haves: held, ...(member ? { member, generation } : {}) }, { timeoutMs: COMMIT_MS, signal: stop });
        } catch (/** @type {any} */ e) {
          if (stop.aborted) throw stopped();
          const status = Number(e?.status) || 0;
          // A 503 is that machine's store busy a moment (or no capture there, which its `takes` rules out): asked again.
          if (REFUSED_FOR_GOOD.includes(status) || forGood(e) || status === 404 || status === 410 || ++tries >= SEND_TRIES) throw lost(e);
          await wait(1000 * tries, stop);
          continue;
        }
        const commit = String(cap?.commit || "");
        if (member && (cap?.base !== base || !Number.isSafeInteger(cap.generation) || (generation !== undefined && generation !== cap.generation) ||
            (cap.unchanged && commit !== base))) throw backFailed("refused", "The workspace reply belongs to another copy or turn.");
        const turn = member ? { generation: Number(cap.generation) } : {};
        if (!/^[0-9a-f]{40}$/.test(commit)) throw backFailed("refused", `${m.name} named no capture of its copy`);
        const stayed = keptLeft(cap?.left, cap?.leftMore);
        stayed.left = stayed.left.map(l => ({ path: addressWords(l.path), why: fieldThere(l.why, 200) }));
        if (cap.unchanged === true) return { ...turn, commit: base, unchanged: true, ...stayed };
        // Held here already, said there: one of the commits this side named, else asked again without it where this
        // repository no longer has it.
        if (!cap.id) {
          if (cap.had === true && held.includes(commit) && (await here(commit))) return { ...turn, commit, unchanged: false, ...stayed };
          if (held.length > 1 && ++tries < SEND_TRIES) {
            held = [base];
            continue;
          }
          throw backFailed("refused", `${m.name} sent no capture of its copy to read`);
        }
        const bytes = Number(cap.bytes);
        const sha256 = String(cap.sha256 || "").toLowerCase();
        if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[0-9a-f]{64}$/.test(sha256)) throw backFailed("refused", `${m.name} said no size or sha-256 for the capture of its copy`);
        if (bytes > BACK_MAX_BYTES) throw backFailed("refused", `what changed in its copy on ${m.name} weighs ${(bytes / 1024 ** 3).toFixed(1)} GB as a bundle, past the ${BACK_MAX_BYTES / 1024 ** 3} GB one may bring here: it stays in that copy`);
        // One a crash leaves is swept by a later send, by its name (send.js `sweepLeft`).
        const dir = await mkdtemp(join(tmpdir(), BACK_PREFIX));
        try {
          const file = join(dir, "back.bundle");
          const fh = await open(file, "w");
          let have = 0;
          let fails = 0;
          let gone = false;
          try {
            while (have < bytes) {
              if (stop.aborted) throw stopped();
              try {
                const part = await c.get(`/transfers/back/${encodeURIComponent(String(cap.id))}?offset=${have}`, { timeoutMs: 120_000, signal: stop });
                const buf = Buffer.from(String(part?.data || ""), "base64");
                if (Number(part?.offset) !== have || !buf.length || have + buf.length > bytes) throw new Error(`${m.name} sent a part of the capture from elsewhere`);
                await fh.write(buf, 0, buf.length, have);
                have += buf.length;
                fails = 0;
              } catch (/** @type {any} */ e) {
                if (stop.aborted) throw stopped();
                if (member && Number(e?.status) === 409) throw lost(e);
                // Gone there (a restart, or kept past its while): asked for again.
                if (Number(e?.status) === 404) {
                  gone = true;
                  break;
                }
                if (++fails >= SEND_TRIES) throw lost(e);
                await wait(1000 * fails, stop);
              }
            }
          } finally {
            await fh.close();
          }
          if (gone) {
            if (++tries >= SEND_TRIES) throw backFailed("cut", `what changed in its copy on ${m.name} did not come back: its capture there went before it was read`);
            continue;
          }
          if ((await digestOf(file)).sha256 !== sha256) throw backFailed("refused", `what came back from its copy on ${m.name} is not what it said it sent: its sha-256 differs`);
          const took = await importBack(repo, file, { base });
          // Built on a commit this repository lost since it was named: asked for again on the copy sent alone, whole.
          if (!took.ok && took.lacks && held.length > 1 && ++tries < SEND_TRIES) {
            held = [base];
            continue;
          }
          if (!took.ok) throw backFailed(took.again ? "cut" : "refused", `what came back from its copy on ${m.name} was not taken here: ${took.error}`);
          if (member && took.commit !== commit) throw backFailed("refused", "The returned repository changed.");
          return { ...turn, commit: took.commit, unchanged: false, ...stayed };
        } finally {
          await removeTree(dir).catch(() => {});
        }
      }
    },
    /**
     * What a thread in a copy of several repositories is told first, ahead of its brief: where it runs — the machine, its
     * system and shell, the folder —, which folders are its repositories, and that what it changes in them comes back.
     * @param {RemotePlace} p @param {SentSet} set  `p`'s copy's
     */
    workspaceWords(p, set) {
      const sys = p.system || {};
      const shell = sys.shell?.name ? `; your commands run in ${sys.shell.name}` : "";
      const facts = [sys.os, sys.arch].filter(Boolean).join(", ");
      const runs = `Where you run: on ${p.machine.name}${facts ? ` (${facts}${sys.release ? `, release ${sys.release}` : ""})` : ""}${shell}, in ${p.cwd}`;
      const paths = set.members.map((m) => JSON.stringify(m.prefix)).join(", ");
      return [runs, "This workspace holds separate Git repositories in " + paths + ". Each starts at the snapshot sent by the lead. Run Git inside each repository. Changes inside those folders come back for review together. Files outside them stay here.",
        "Ignored files, secret files, submodules and files over 100 MB stay on their original machine. Never push from these copies."].join("\n");
    },
    /**
     * Where a thread of a chat here would start on the machine `which` names (the remote threads plan's D1, D6), read
     * before anything is made there: the machine, the models that answer there now (GET /models), and the mode a chat
     * of this Filament's agents runs in there for each mode it is set to (GET /remote/me `modes`, as that machine's
     * grants stand), whether it takes a start's key (`starts`, `threadChat`) and what the lead's agents run on
     * (`leadAgents`, app/lead-agents.js), and how deep a thread stands (`depth`), and which of its models one named as a
     * person says it runs as (`choose`, `choiceOf`). Refused in words: a machine not kept for
     * this Filament's agents, one that does not answer or whose agents' grant is off there, one whose Filament takes no
     * thread yet.
     * @param {string} which
     * @returns {Promise<{ machine: { id: string, name: string }, models: string[], modes: Record<string, string> | null, starts: boolean, leadAgents?: boolean, depth?: boolean, meta?: boolean, orchestrators?: string[] | null, custom?: boolean, agents?: string[] | null,
     *   choose?: (want: Parameters<typeof choiceOf>[2]) => Promise<ChoiceThere | null> }>}
     */
    async threadAt(which) {
      const m = machineOf(which);
      const c = await clientOf(m);
      if (!takes(c, "threads")) throw new Error(`${m.name} takes no thread yet: update Filament on ${m.name}`);
      /** @type {any[]} */
      let got;
      try {
        got = await Promise.all([c.get("/remote/me", { timeoutMs: ANSWER_MS }), c.get("/models", { timeoutMs: MODELS_MS })]);
      } catch (e) {
        throw new Error(`${m.name} did not say how a thread would run there: ${refusedWords(m, e)}`);
      }
      const [me, j] = got;
      const models = answering(j)
        .map((x) => String(x.id ?? ""))
        .filter((n) => MODEL_NAME.test(n) && unnoticed(n) === n);
      const modes = me?.modes && typeof me.modes === "object" ? Object.fromEntries(Object.entries(me.modes).filter(([k, v]) => typeof v === "string").map(([k, v]) => [k, fieldThere(v, 40)])) : null;
      // The cards a thread runs as there, by tag: its orchestrators, and its worker cards run as a Custom agent (`custom`).
      const tags = (/** @type {unknown} */ list) => (Array.isArray(list) ? list.filter((/** @type {unknown} */ x) => typeof x === "string" && /^[a-z][a-z0-9-]{1,23}$/.test(x)) : null);
      return { machine: { id: m.machine.id, name: m.name }, models, modes, starts: takes(c, "thread-starts"), leadAgents: takes(c, "lead-agents"), depth: takes(c, "thread-depth"), meta: takes(c, "meta"), orchestrators: tags(me?.orchestrators), custom: takes(c, "custom"), agents: tags(me?.agents), choose: (want) => choiceOf(m, c, want) };
    },
    /**
     * Where a thread on the machine `which` names works when it names no folder there: a copy of its own of the project
     * the lead's `folder` is in (cp-place), `pending` until `copyPlace` sends it, never
     * the person's clone there. Refused in words: a machine whose Filament takes no copy, a folder in no git repository.
     * @param {string} which @param {string} folder
     * @returns {Promise<RemotePlace>}
     */
    async copyFor(which, folder) {
      const m = machineOf(which);
      const c = await clientOf(m);
      const set = await sourceSet?.(folder);
      if (set) return { machine: { id: m.machine.id, name: m.name }, system: c.state?.system ?? null, cwd: "", pending: { from: folder, set } };
      if (!takes(c, "transfer") || !takes(c, "copy")) throw new Error(`${m.name} takes no copy of a project yet: update Filament on ${m.name}, or name a folder there`);
      if (!(await hereOf(folder))) throw new Error(`this chat's folder (${folder || "none"}) is in no git repository, so no copy of it goes to ${m.name}: name a folder there`);
      return { machine: { id: m.machine.id, name: m.name }, system: c.state?.system ?? null, cwd: "", pending: { from: folder } };
    },
    /**
     * A thread's chat started on the machine `which` names (POST /sessions with `lead`: the chat here whose agent
     * starts it, its title, whether its first finished reply comes back, what this chat keeps it to, and this Filament's
     * id), carrying `start`, the start's key, where that machine takes one (`thread-starts`). → its id there; refused in
     * that machine's words, `keyed` where the start was asked with its key: what it made there is archived by it
     * (`threadStartArchive`).
     * @param {string} which
     * @param {{ cwd: string, title: string, model: string, settings: Record<string, any>, lead: { chat: string, title: string, notify: boolean, depth?: number, keeps?: Record<string, any>, machine?: string, agents?: import("../lead-agents.js").SentAgents }, start?: string }} o
     * @returns {Promise<string>}
     */
    async threadChat(which, { cwd, title, model, settings, lead, start = "" }) {
      const m = machineOf(which);
      const c = await clientOf(m);
      const keyed = !!start && takes(c, "thread-starts");
      /** @type {any} */
      let made;
      try {
        made = await c.post("/sessions", { cwd, title, model, ...(Object.keys(settings).length ? { settings } : {}), lead: keyed ? { ...lead, start } : lead });
      } catch (e) {
        throw Object.assign(new Error(`${m.name} did not start the thread's chat: ${refusedWords(m, e)}`), { keyed });
      }
      const id = String(made?.id || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw Object.assign(new Error(`${m.name} named no chat it started for the thread`), { keyed });
      return id;
    },
    /**
     * A thread's brief posted as the first turn of its chat on the machine `which` names (`by: "thread"`), answered as
     * that machine's head says whether it took it: its turn goes on there whoever hears it, a chat's turn there being no
     * request's. → null where it took it, else why not in its words, with the status it answered (0 for none).
     * @param {string} which @param {string} chat @param {unknown[]} content
     * @returns {Promise<{ status: number, why: string } | null>}
     */
    async threadBrief(which, chat, content) {
      const m = machineOf(which);
      try {
        const c = await clientOf(m);
        await c.begin(`/sessions/${encodeURIComponent(chat)}/turns`, { content, stream: true, by: "thread" }, { timeoutMs: BRIEF_HEAD_MS });
        return null;
      } catch (/** @type {any} */ e) {
        return { status: Number(e?.status) || 0, why: refusedWords(m, e) };
      }
    },
    /**
     * What a thread's agents run on at its lead and how deep it stands, said whole to the machine `which` names as either moved here (POST
     * /sessions/:id/lead-agents). → false where that machine's Filament takes none yet; refused as `threadMail` is.
     * @param {string} which @param {string} chat @param {{ agents: import("../lead-agents.js").SentAgents, depth: number | null }} o @returns {Promise<boolean>}
     */
    async threadAgents(which, chat, { agents, depth }) {
      const m = threadMachine(which);
      const c = await clientOf(m);
      if (!takes(c, "lead-agents")) return false;
      try {
        await c.post(`/sessions/${encodeURIComponent(chat)}/lead-agents`, { agents, ...(depth && takes(c, "thread-depth") ? { depth } : {}) }, { timeoutMs: ANSWER_MS * 3 });
        return true;
      } catch (/** @type {any} */ e) {
        throw threadRefusal(m, e, "what the thread's agents run on");
      }
    },
    /**
     * A thread's chat on the machine `which` names archived there, or brought back (POST /sessions/:id/archive, its own
     * thread chats alone): what it says, else why not in words, `gone` where that machine will never answer for the
     * thread again (`threadRefusal`). @param {string} which @param {string} chat @param {boolean} archived
     * @returns {Promise<{ ok: true, body: any } | { ok: false, why: string, gone: boolean }>}
     */
    async threadArchive(which, chat, archived) {
      /** @type {import("../../services/machines/remotes.js").Machine} */
      let m;
      try {
        m = threadMachine(which);
      } catch (/** @type {any} */ e) {
        return { ok: false, why: wordsThere(e?.message || e, ERROR_CHARS), gone: true };
      }
      try {
        const c = await clientOf(m);
        return { ok: true, body: await c.post(`/sessions/${encodeURIComponent(chat)}/archive`, { archived }, { timeoutMs: ANSWER_MS * 3 }) };
      } catch (/** @type {any} */ e) {
        const r = threadRefusal(m, e, archived ? "this Filament's archive of the thread" : "this Filament's bring back of the thread");
        return { ok: false, why: wordsThere(r.message, ERROR_CHARS), gone: r.gone };
      }
    },
    /**
     * What a thread's start with the key `start` made on the machine `which` names, archived there (POST
     * /thread-starts/:key/archive): its answer was never heard here. What it says (`chat`: the chat archived, null where
     * the start made none), else why not in words, `gone` where that machine will never answer for the thread again
     * (`threadRefusal`), or takes a start's key no more. @param {string} which @param {string} start
     * @returns {Promise<{ ok: true, body: any } | { ok: false, why: string, gone: boolean }>}
     */
    async threadStartArchive(which, start) {
      /** @type {import("../../services/machines/remotes.js").Machine} */
      let m;
      try {
        m = threadMachine(which);
      } catch (/** @type {any} */ e) {
        return { ok: false, why: wordsThere(e?.message || e, ERROR_CHARS), gone: true };
      }
      try {
        const c = await clientOf(m);
        if (!takes(c, "thread-starts")) return { ok: false, why: `${m.name} takes a start's key no more, so it cannot be asked what one made there`, gone: true };
        return { ok: true, body: await c.post(`/thread-starts/${encodeURIComponent(start)}/archive`, {}, { timeoutMs: ANSWER_MS * 3 }) };
      } catch (/** @type {any} */ e) {
        const r = threadRefusal(m, e, "this Filament's archive of what the thread's start made");
        return { ok: false, why: wordsThere(r.message, ERROR_CHARS), gone: r.gone };
      }
    },
    /**
     * A thread's letters on the machine `which` names past `after` — those it took leave the outbox there — and the
     * thread's state there (GET /sessions/:id/letters): waiting up to `wait` seconds for a letter, or for its state to
     * move from the one seen (`seen`, its `key`). → that machine's answer as it sent it, for the follower here to read
     * (app/remote-threads.js). Refused with `gone` where that machine will never answer for the thread again: the
     * device revoked or its pairing run out there, the machine kept here for this Filament's agents no more, the chat
     * none of this Filament's there (`threadRefusal`); else in words, as a machine that does not answer, or whose agents'
     * grant is off there (`grant`), is.
     * @param {string} which @param {string} chat
     * @param {{ after: number, wait: number, seen?: string | null, seenLast?: number | null, signal?: AbortSignal | null }} o
     * @returns {Promise<any>}
     */
    async threadMail(which, chat, { after, wait: secs, seen = null, seenLast = null, signal = null }) {
      const m = threadMachine(which);
      const c = await clientOf(m);
      const q = new URLSearchParams({ after: String(after), wait: String(secs), ...(seen ? { seen } : {}) });
      if (seenLast != null) q.set("seenLast", String(seenLast));
      try {
        return await c.get(`/sessions/${encodeURIComponent(chat)}/letters?${q}`, { timeoutMs: secs * 1000 + ANSWER_MS * 3, ...(signal ? { signal } : {}) });
      } catch (/** @type {any} */ e) {
        throw threadRefusal(m, e, "this Filament's read of the thread's letters");
      }
    },
    /**
     * A letter of the lead's to its thread on the machine `which` names, or the person's word in the lead (`{ heard:
     * true }`), sent there (POST /sessions/:id/letters): that machine takes a letter of an id once, so one sent again
     * goes once. Refused as `threadMail` is, and with `letter` where that machine refused the letter itself — a field it
     * lacks, a reply to no letter that waits for one there —, the thread standing all the same.
     * @param {string} which @param {string} chat @param {Record<string, unknown>} body
     * @returns {Promise<any>}
     */
    async threadLetter(which, chat, body) {
      const m = threadMachine(which);
      const c = await clientOf(m);
      try {
        return await c.post(`/sessions/${encodeURIComponent(chat)}/letters`, body, { timeoutMs: ANSWER_MS * 3 });
      } catch (/** @type {any} */ e) {
        throw threadRefusal(m, e, body.heard ? "the person's word for the thread" : "a letter to the thread");
      }
    },
  };
}

/** @typedef {ReturnType<typeof createRemoteAgents>} RemoteAgents */
