// @ts-check
// `filament pack`: a team of agents as a folder another Filament starts with (app/provision.js). Saving and checking one
// work from the data folder alone, whether Filament runs or not; which one it starts with is a setting of the one that
// runs (`server.pack`), so the press it asks for is asked for there (services/session-settings.js `configAsksLess`).
import { mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { listOf, switchOf } from "./library.js";
import { takeLock } from "./listening.js";
import { machineOf } from "./remotes.js";
import { MCP_KNOB } from "../services/mcp-servers.js";
import { lockWords } from "../core/pack.js";

export const PACK_USAGE = "pack [save <folder> | check <folder> | use <folder> | use none]";
const SHIPPED_DIR = fileURLToPath(new URL("../skills", import.meta.url));

/** The folder typed. @param {string | undefined} typed @param {string} verb */
const folderOf = (typed, verb) => {
  if (!typed) throw new CliError(`usage: filament pack ${verb} <folder>`, EXIT.usage);
  return resolve(typed);
};

/** What `--lock` says: on, off, or `agent`. @param {string} v @returns {boolean | "agent"} */
const lockOf = (v) => (String(v || "").trim().toLowerCase() === "agent" ? "agent" : switchOf(v, "--lock", "on, off or agent"));

/** A pack read from its folder, with what the start that loads it would say. @param {string} dir */
async function readAt(dir) {
  const [{ readPack }, { cardRunsProblem }] = await Promise.all([import("../app/provision.js"), import("../app/agent/grants.js")]);
  return readPack(dir, { runsProblem: cardRunsProblem, shippedDir: SHIPPED_DIR, whole: true });
}

/** @param {string} label @param {readonly string[]} list */
const row = (label, list) => (list.length ? [`  ${label.padEnd(12)}${list.join(", ")}`] : []);

/** What a save writes, asked for by its flags. @param {string} dir @param {Record<string, string | true>} flags */
async function save(dir, flags) {
  const [{ savePack }, { createAgentCardStore }, { createSkillStore }, { loadConfig }, { cardRunsProblem }] = await Promise.all([
    import("../app/provision.js"),
    import("../services/agent-cards.js"),
    import("../app/skill-store.js"),
    import("../config.js"),
    import("../app/agent/grants.js"),
  ]);
  const names = (/** @type {string} */ flag) => (flags[flag] === undefined ? [] : listOf(flagValue(flags, flag)));
  return (/** @type {string} */ dataDir) =>
    savePack(dir, {
      cards: createAgentCardStore({ dataDir, runsProblem: cardRunsProblem }),
      skills: createSkillStore({ dataDir, shippedDir: SHIPPED_DIR }),
      config: loadConfig(dataDir).config,
      agent: flags.agent === undefined ? null : flagValue(flags, "agent"),
      agents: names("agents"),
      name: flags.name === undefined ? null : flagValue(flags, "name"),
      lock: flags.lock === undefined ? null : lockOf(flagValue(flags, "lock")),
      settings: names("settings"),
      connectors: names("connectors"),
      runsProblem: cardRunsProblem,
      shippedDir: SHIPPED_DIR,
    });
}

/**
 * Run `filament pack …`. → its answer in lines and as JSON, and the exit code where it is not 0.
 * @param {{ words: string[], flags: Record<string, string | true>, dataDir: string, ready: () => Promise<{ client: any }> }} r
 *   `ready`: the Filament that runs, for the two forms that need it
 * @returns {Promise<{ lines: string[], json: any, code?: number }>}
 */
export async function runPack({ words, flags, dataDir, ready }) {
  const [verb, ...rest] = words;
  if (verb && !["save", "check", "use"].includes(verb)) throw new CliError(`usage: filament ${PACK_USAGE}`, EXIT.usage);
  if (verb && machineOf(flags)) throw new CliError(`a pack's folder is on the machine Filament runs on: run filament pack ${verb} there`, EXIT.usage);

  if (verb === "save") {
    const dir = folderOf(rest[0], "save");
    const write = await save(dir, flags);
    let done;
    /** @type {Awaited<ReturnType<typeof takeLock>> | null} */
    let lock = null;
    try {
      mkdirSync(dirname(dir), { recursive: true });
      lock = await takeLock(`${dir}.saving.lock`);
      if (!lock.ok) throw new Error(`another save of the pack in ${dir} is at work (process ${lock.pid}): try again once it is done`);
      if (lock.unlocked) throw new Error(`a save keeps others out by a file beside the folder, and none can be made in ${dirname(dir)}: allow writing there`);
      done = write(dataDir);
    } catch (/** @type {any} */ e) {
      throw new CliError(e?.message || String(e), e?.status === 400 ? EXIT.usage : EXIT.failed);
    } finally {
      if (lock?.ok) lock.release();
    }
    return {
      json: done,
      lines: [
        `The pack ${done.name} is saved in ${done.dir}.`,
        ...row("Opens with", done.agent ? [`@${done.agent}${lockWords(done)}`] : []),
        ...row("Agents", done.agents.map((t) => `@${t}`)),
        ...row("Skills", done.skills),
        ...row("Connectors", done.connectors),
        ...row("Settings", done.settings),
        ...done.asks.map((a) => `  Set apart    ${a}`),
        ...done.notes.map((n) => `  Note         ${n}`),
        `Try it: filament start --pack "${done.dir}" --data-dir <an empty folder>`,
      ],
    };
  }

  if (verb === "check") {
    const dir = folderOf(rest[0], "check");
    const { pack, problems, notes } = await readAt(dir);
    if (!pack) return { code: EXIT.failed, json: { ok: false, dir, problems, notes }, lines: [`The pack in ${dir} cannot be used:`, ...problems.map((p) => `  ${p}`)] };
    const { waitWords } = await import("../app/provision.js");
    const own = pack.cards.list().filter((c) => !c.shipped || pack.shipped.includes(c.tag)).map((c) => c.tag);
    const connectors = (pack.settings[MCP_KNOB] ?? []).map((/** @type {any} */ e) => e.name);
    const waits = pack.waits.map(waitWords);
    return {
      json: { ok: true, dir, name: pack.name, agent: pack.agent, lock: pack.lock, composer: pack.composer, agents: own, skills: pack.skills.names, connectors, settings: Object.keys(pack.settings), experimental: pack.experimental, waits, notes },
      lines: [
        `The pack ${pack.name} can be used.`,
        ...row("Opens with", pack.agent ? [`@${pack.agent}${lockWords(pack)}`] : []),
        ...row("Box hides", pack.composer?.hides ?? []),
        ...row("Agents", own.map((t) => `@${t}`)),
        ...row("Skills", pack.skills.names),
        ...row("Connectors", connectors),
        ...row("Settings", [...Object.keys(pack.settings).filter((k) => k !== MCP_KNOB), ...Object.keys(pack.experimental).map((k) => `experimental.${k}`)]),
        ...[...waits, ...notes].map((n) => `  Note         ${n}`),
      ],
    };
  }

  const { client } = await ready();
  if (verb === "use") {
    const none = rest[0] === "none";
    const dir = none ? "" : folderOf(rest[0], "use");
    if (!none) {
      if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new CliError(`there is no folder ${dir}`, EXIT.failed);
      const { problems } = await readAt(dir);
      if (problems.length) throw new CliError(`the pack in ${dir} cannot be used: ${problems.join("; ")}`, EXIT.failed);
    }
    await client.patch("/config/fields", { set: { "server.pack": dir } });
    return { json: { pack: dir || null }, lines: [none ? "Filament starts without a pack from its next start: filament restart." : `Filament starts with the pack in ${dir} from its next start: filament restart.`] };
  }
  const now = client.state?.pack || null;
  const kept = String(client.state?.config?.server?.pack || "");
  return {
    json: { running: now, startsWith: kept || null },
    lines: [
      now ? `Filament runs with the pack ${now.name}${now.agent ? `: chats open with @${now.agent}${lockWords(now)}` : ""}.` : "Filament runs without a pack.",
      ...(kept ? [`It starts with the one in ${kept}.`] : []),
    ],
  };
}
