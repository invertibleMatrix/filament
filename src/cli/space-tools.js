// @ts-check
// `filament space …` (x81f): the model a Space's agents run on, its effort and what an app's ask does — Settings ›
// Space's for every Space, or one Space's own (its ⋯ › Space settings…) — and the model a routine runs on, through the
// routes those pages write with, so what the person's press weighs there is weighed here too (http/admin/press.js): a
// model that names a coding agent's mode, and an app's ask that runs at once (`asks run`), are refused from a shell
// while the desktop app runs. A routine is proposed, switched on and run on its card and its sheet alone.
import { stripVTControlCharacters } from "node:util";
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { need, table } from "./library.js";
import { projectOf } from "./set.js";

export const SPACE_USAGE = "space [settings | set model|effort|asks <value> | issues | routines | routine <id> | routine <id> model <name>] [--project <folder | name | id>]";

const enc = encodeURIComponent;
const SETTINGS = ["model", "effort", "asks"];

/** A Space's settings in a few words. @param {any} s */
const settingsWords = (s) => (SETTINGS.filter((k) => s?.[k]).map((k) => `${k} ${s[k]}`).join(", ") || "none of its own");

/** What a Space's agents run on now, and whose that is. @param {any} on */
const runsOnWords = (on) =>
  on?.model ? `${on.model}${on.effort ? ` at ${on.effort} effort` : ""} (${on.from === "space" ? "this Space's own" : "Settings › Space's"})` : "no model: a routine runs on its own, and an app's ask asks for one";

/** The Space `--project` names, or a usage error saying one is needed. @param {any} client @param {any} r */
async function spaceOf(client, r) {
  // Given empty (`--project ""`, an unset variable's), it names no Space: refused, never read as every Space's.
  if ("project" in r.flags && !flagValue(r.flags, "project")) throw new CliError("--project takes the project's folder, name or id", EXIT.usage);
  const word = flagValue(r.flags, "project");
  if (!word) return null;
  const p = await projectOf(client, word);
  return { ...p, words: `the Space of ${p.name || p.id}` };
}

/** A Space's page as its route answers it, or its route's words where it has none. @param {any} client @param {{ id: string, words: string }} at */
async function pageOf(client, at) {
  try {
    return await client.get(`/space/${enc(at.id)}`);
  } catch (/** @type {any} */ e) {
    if (e?.body?.none) throw new CliError(`${at.words} has none: ${e.body.error || "it is not made yet"}`, EXIT.usage);
    throw e;
  }
}

/** A routine's row in a few words: when or what it watches, its state. @param {any} x */
const stateOf = (x) => (x.state === "on" ? (x.paused ? "paused" : "on") : x.state);

/**
 * What a routine runs on, in a few words: its model and whose it is; a watcher's turn in the chat that proposed it runs
 * on that chat's, and one that tells only the person runs nothing. @param {any} x @param {boolean} [whose]
 */
const routineOn = (x, whose = false) => {
  if (!x.runsOn) return x.trigger && x.wakes === "you" ? "nothing: it tells only you" : "the model of the chat it takes a turn in";
  const on = x.runsOn;
  const what = on.model ? `${on.model}${on.effort ? ` at ${on.effort} effort` : ""}` : "no model yet";
  if (!whose) return what;
  return `${what} (${on.from === "routine" ? "the person's choice for it" : on.from === "proposed" ? "the model its chat ran on" : on.from === "space" ? "this Space's" : on.from === "default" ? "every Space's, from Settings › Space" : "none chosen"})`;
};

/** An effort flag, checked: a level, or none. @param {any} r */
const effortFlag = (r) => {
  if ("effort" in r.flags && !flagValue(r.flags, "effort")) throw new CliError("--effort takes a level: low, medium, high, xhigh or max", EXIT.usage);
  return flagValue(r.flags, "effort");
};

/**
 * `filament space …`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r  the command's run, its words after `space`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runSpace(client, r) {
  const [sub = "settings", ...rest] = r.words;
  if (!["settings", "set", "issues", "routines", "routine"].includes(sub)) throw new CliError(`no space command "${sub}" — filament help space`, EXIT.usage);
  if (sub === "issues" && rest.length) throw new CliError("usage: filament space issues --project <folder | name | id>", EXIT.usage);
  const at = await spaceOf(client, r);
  if (sub === "settings") {
    if (!at) {
      /** @type {any} */
      const all = await client.get("/spaces/settings");
      return {
        lines: [
          `Every Space (Settings › Space): ${settingsWords(all.settings)}${all.problem ? ` — ${all.settings.model} cannot run now: ${all.problem}` : ""}`,
          ...((all.spaces || []).length ? ["Spaces with settings of their own:", table([["PROJECT", "NAME", "SETTINGS"], ...all.spaces.map((/** @type {any} */ s) => [s.project, s.name, settingsWords(s.settings)])])] : []),
          "filament space set model <name> changes every Space's; with --project <folder>, one Space's own.",
        ],
        json: all,
      };
    }
    const page = await pageOf(client, at);
    return {
      lines: [`${at.words}: ${settingsWords(page.settings)}`, `  its agents run on: ${runsOnWords(page.runsOn)}${page.runsOn?.problem ? ` — it cannot run now: ${page.runsOn.problem}` : ""}`, `  an app's ask: ${page.runsOn?.asks || "ask"}`],
      json: { settings: page.settings, runsOn: page.runsOn },
    };
  }
  if (sub === "set") {
    const [key, ...words] = rest;
    if (!SETTINGS.includes(key)) throw new CliError(`say what changes: model, effort or asks — usage: filament ${SPACE_USAGE}`, EXIT.usage);
    const unset = r.flags.unset === true;
    if (unset === !!words.length) throw new CliError(`give ${key} a value (${key === "effort" ? "low, medium, high, xhigh or max" : key === "asks" ? "ask, run or chat" : "a model's name, as filament models names it"}), or --unset to take it away`, EXIT.usage);
    const value = unset ? null : words.join(" ").trim();
    // A model's effort goes with it, in one write: a model set alone takes the effort the one before had away.
    const effort = effortFlag(r);
    if (effort && (key !== "model" || unset)) throw new CliError("--effort goes with a model set: filament space set model <name> --effort <level>, or space set effort <level>", EXIT.usage);
    const body = { [key]: value, ...(effort ? { effort } : {}) };
    /** @type {any} */
    const done = at ? await client.patch(`/space/${enc(at.id)}/settings`, body) : await client.patch("/spaces/settings", body);
    const where = at ? at.words : "every Space";
    return {
      lines: [`${where[0].toUpperCase()}${where.slice(1)}: ${settingsWords(done.settings)}.`, ...(done.problem ? [`${done.settings.model} cannot run now: ${done.problem}. It is kept; a plan used up comes back.`] : [])],
      json: done,
    };
  }
  if (!at) throw new CliError(`name the Space: filament space ${sub} --project <folder | name | id>`, EXIT.usage);
  const page = await pageOf(client, at);
  if (sub === "issues") {
    const pulled = page.pulled;
    if (!pulled) throw new CliError("This Filament did not report pulled issues.", EXIT.usage);
    const cell = (/** @type {string} */ value) => stripVTControlCharacters(value).replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
    const rows = [["SOURCE", "ISSUE", "STATUS", "COLUMN", "NOTES", "TITLE"]];
    for (const c of pulled.tasks) {
      const notes = [c.sent && `sent ${cell(c.sent)}`, c.moved && "here only", c.stale && "last read failed"].filter(Boolean).join(", ");
      rows.push([cell(c.title), cell(c.keyWords), cell(c.state || "") || "Status unavailable", cell(c.column), notes, cell(c.task)]);
    }
    const lines = rows.length > 1 ? [table(rows)] : [];
    for (const c of pulled.counts) {
      if (c.reading || c.error) lines.push(`${cell(c.title)} — ${c.reading ? "reading" : "last read failed"}`);
      if (c.more) lines.push(`${cell(c.title)} — ${c.more} more off the board`);
    }
    return { lines: lines.length ? lines : ["No pulled issues on this board."], json: pulled };
  }
  /** @type {any[]} */
  const routines = (page.runs?.routines || []).filter((/** @type {any} */ x) => x.state !== "removed");
  if (sub === "routines") {
    return {
      lines: routines.length
        ? [`Routines and watchers of ${at.words}:`, table([["ID", "TITLE", "STATE", "WHEN", "RUNS ON"], ...routines.map((x) => [x.id, x.title, stateOf(x), x.words?.when || x.when || "", routineOn(x)])])]
        : [`${at.words} has no routine: its agent proposes one (the space tool's routine action), and the person switches it on.`],
      json: routines,
    };
  }
  if (sub === "routine") {
    const [id, what, ...words] = rest;
    need(id, "space routine <id> --project <folder>");
    const x = routines.find((y) => y.id === id);
    if (!x) throw new CliError(`${at.words} has no routine ${id}: filament space routines --project ${at.id} lists them`, EXIT.usage);
    if (!what)
      return {
        lines: [
          `${x.title} (${x.id}, ${stateOf(x)})`,
          `  when: ${x.words?.when || x.when || ""}`,
          // Its last run as its row says it: done, failed, or a problem it reported, which needs the person.
          ...(x.words?.last ? [`  ${x.words.last}`] : []),
          `  runs on: ${routineOn(x, true)}`,
        ],
        json: x,
      };
    if (what !== "model") throw new CliError(`usage: filament space routine <id> model <name> [--effort <level>] --project <folder> ("" or --unset: its Space's model)`, EXIT.usage);
    const unset = r.flags.unset === true;
    if (unset === !!words.length) throw new CliError(`give it a model's name (filament models names them), or --unset for its Space's model`, EXIT.usage);
    const model = unset ? "" : words.join(" ").trim();
    const effort = effortFlag(r);
    if (effort && !model) throw new CliError("--effort goes with a model of its own: its Space's model runs at the Space's effort", EXIT.usage);
    /** @type {any} */
    const done = await client.post(`/space/${enc(at.id)}/routines/${enc(x.id)}/model`, { model, ...(effort ? { effort } : {}) });
    const now = (done.space?.runs?.routines || []).find((/** @type {any} */ y) => y.id === x.id);
    return { lines: [`${x.title} runs on ${now ? routineOn(now, true) : "what its sheet says"}.`], json: now || done };
  }
  throw new CliError(`no space command "${sub}" — filament help space`, EXIT.usage);
}
