// @ts-check
// What Teams left behind when they became orchestrators (agent cards with `meta: true`), read as orchestrators: the
// team keys an old session, flow or file names and the orchestrator that does that work now; the settings a chat no
// longer has (`RETIRED_KNOBS`), which a stored layer keeps unread and the settings hash keeps counting at their last
// defaults, so no chat reads as changed for their going; and how a team's saved fields and a team-led chat's layer map
// onto an orchestrator card and `model.meta` (app/teams-moved.js runs it once at start). Pure.

/** The team keys an old session, flow box or file may name, shipped and folded, by the orchestrator doing their work. */
export const LEGACY_TEAM_TO_META = Object.freeze(/** @type {Readonly<Record<string, string>>} */ ({
  builders: "orchestrator",
  "10x-engineer": "orchestrator",
  methodical: "orchestrator",
  architect: "orchestrator",
  "one-shot": "orchestrator",
  bughunters: "bughunter",
  "bug-hunter": "bughunter",
  verifier: "bughunter",
}));

/** The lead cards the shipped teams ran under, by the shipped team they led. */
export const LEGACY_LEADS = Object.freeze(/** @type {Readonly<Record<string, string>>} */ ({ builders: "buildlead", bughunters: "huntlead" }));

/**
 * The lead cards Filament shipped, those of the teams it folded too (core/folded-teams.js), by the orchestrator whose
 * words do their work now: a team one of them led takes that orchestrator's words.
 */
export const LEGACY_LEAD_TO_META = Object.freeze(/** @type {Readonly<Record<string, string>>} */ ({
  buildlead: "orchestrator",
  tenx: "orchestrator",
  methodical: "orchestrator",
  architect: "orchestrator",
  oneshot: "orchestrator",
  huntlead: "bughunter",
  verifylead: "bughunter",
}));

/**
 * A key, a tag or a team's name as an old file or a person wrote it, read as a team's key was made: a leading `@` and
 * capitals aside, each run of other characters one dash ("Bug Hunter" is `bug-hunter`). @param {unknown} v
 */
export const plainKey = (v) =>
  String(v ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * A legacy team key mapped to the orchestrator doing its work: the one this data folder's teams moved onto first
 * (app/teams-moved.js, `moved`: a team of yours, or a shipped one you changed, is an orchestrator of its own), else the
 * shipped one that does that work; any other word passes through.
 * @param {string} word @param {Readonly<Record<string, string>> | null} [moved]
 */
export const legacyTeamAgent = (word, moved = null) =>
  moved && Object.hasOwn(moved, word) ? moved[word] : Object.hasOwn(LEGACY_TEAM_TO_META, word) ? LEGACY_TEAM_TO_META[word] : word;

/**
 * A flow's box an older Filament kept as a team's, as a flow's file keeps it now: an orchestrator's box, its agent the
 * one doing that team's work (`legacyTeamAgent`). Until the move of the cards is done (`moved` null,
 * app/teams-moved.js `movedTeams`), it runs as the shipped one that does that work and keeps the team's key
 * (`team`), which the first read after the move maps onto the orchestrator that team became — so a fallback is never
 * what the file keeps for good, and a team whose key is a worker's tag never runs as that worker (core/flow.js reads a
 * box that keeps `team` as an orchestrator's alone). A box a team ran (`run.team`) maps the same way, so an edit or
 * a keep of a flow that started under Teams reads its card as any box's. Changes `b` in place; another box is left as
 * it is.
 * @param {any} b @param {Readonly<Record<string, string>> | null} moved
 */
export function boxFromTeam(b, moved) {
  if (!b || typeof b !== "object") return;
  if (b.kind === "team") {
    b.kind = "agent";
    b.meta = true;
    b.team = String(b.agent ?? "").trim().toLowerCase();
  }
  if (b.kind !== "agent" || typeof b.team !== "string") return;
  b.agent = legacyTeamAgent(b.team, moved);
  if (moved) delete b.team;
}

/**
 * The chat settings Teams and their read-along had, each at its last default. A stored layer keeps them unread
 * (services/session-settings.js `readLayer` skips a path no knob names, and a write keeps the rest of a layer as it is);
 * `settingsHash` counts each at that default, so every chat's hash stands as it stood before they went.
 */
export const RETIRED_KNOBS = Object.freeze(/** @type {Readonly<Record<string, unknown>>} */ ({
  "engine.mode": "model",
  "engine.team": null,
  "engine.teamWorkers": null,
  "engine.teamEffort": null,
  "engine.supervise": true,
  "engine.agentTeams.notifyWhenDone": null,
  "engine.agentTeams.verifyFirst": null,
  "engine.lookSeconds": 300,
  "subagents.byTeam": null,
  "subagents.teams": Object.freeze(["bughunters"]),
}));

/** The loop's tool switches (`loop.tools`) whose tool is gone: an older Filament's chat, or its thread's keeps, may name one off. */
export const RETIRED_TOOLS = Object.freeze(["team"]);

/**
 * Why a team's own chat of an older Filament runs no turn, nor any work of its own (sessions/service.js, the sub-agent
 * routes): it is kept to read.
 */
export const PAST_TEAM_WORDS = "this chat was a team's own, and Teams became orchestrators: it is kept to read and runs no turn. Write in the chat it worked for, where an orchestrator can lead (the model picker's Orchestrators tab)";

/** Why a retired setting is refused when written, in words. */
export const RETIRED_WORDS = "Teams became orchestrators: `model.meta` names the one a chat runs as (Library › Agents)";

/** The retired setting a path is, or is part of (`subagents.byTeam.builders.workers`), or null. @param {string} path */
export const retiredOf = (path) => Object.keys(RETIRED_KNOBS).find((r) => path === r || path.startsWith(`${r}.`)) ?? null;

/** @typedef {{ model: string, effort?: string }} PoolRow */

/** @param {unknown} v @returns {Record<string, any>} */
const objOf = (v) => (v && typeof v === "object" && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {});
/** @param {unknown} v @returns {string} */
const strOf = (v) => (typeof v === "string" ? v.trim() : "");

/**
 * The worker rows a team-led chat kept, as a chat's own list: what a Brief picked for it (`engine.teamWorkers` at
 * `engine.teamEffort`), else its own rows for that team's workers (`subagents.byTeam[key].workers`), each at the
 * Brief's effort where it picked one. None where it kept neither. An effort picked with no model and no rows to take
 * it names no model, and the chat's list has no row for "how hard, on whatever model": it is `dropped`, never a row of
 * the chat's own model, which would put every worker on it.
 * @param {Record<string, any>} layer  the chat's stored layer, nested @param {string} key
 * @returns {{ rows: PoolRow[] | null, dropped: boolean }}
 */
function poolOf(layer, key) {
  const engine = objOf(layer.engine);
  const model = strOf(engine.teamWorkers);
  const effort = strOf(engine.teamEffort);
  if (model) return { rows: [{ model, ...(effort ? { effort } : {}) }], dropped: false };
  const rows = objOf(objOf(objOf(layer.subagents).byTeam)[key]).workers;
  const out = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && typeof r === "object" && typeof r.model === "string")
    .map((r) => {
      const e = effort || (typeof r.effort === "string" ? r.effort : "");
      return { model: String(r.model), ...(e ? { effort: e } : {}) };
    });
  return out.length ? { rows: out, dropped: false } : { rows: null, dropped: !!effort };
}

/**
 * Where a chat a team led moves: `model.meta` the orchestrator doing that team's work, and its workers' rows as the
 * chat's own list where it holds none. Only a chat a team really led: a team's own chat (`kind` "team") always; another
 * only while Teams were on (`teamsOn`), since with them off its own agent answered and its setting slept. Null where
 * nothing moves: no team led it, or it runs as an orchestrator already (so a second run changes nothing). `dropped`:
 * its workers' effort, picked with no model, had no row to go on (`poolOf`).
 * @param {unknown} stored  the chat's stored layer, nested
 * @param {{ kind?: string | null, teamsOn: boolean, tagOf: (key: string) => string | null }} o  `tagOf`: the
 *   orchestrator a team key moved to, or null for a team that did not move
 * @returns {{ patch: { model: { meta: string }, subagents?: { pool: PoolRow[] } }, dropped?: true } | { lost: string } | null}
 */
export function chatMove(stored, { kind = null, teamsOn, tagOf }) {
  const layer = objOf(stored);
  if (strOf(objOf(layer.model).meta)) return null;
  const engine = objOf(layer.engine);
  const led = kind === "team" || (teamsOn && engine.mode === "team");
  const key = plainKey(engine.team);
  if (!led || !key) return null;
  const meta = tagOf(key);
  if (!meta) return { lost: key };
  const own = Array.isArray(objOf(layer.subagents).pool);
  const { rows, dropped } = own ? { rows: null, dropped: false } : poolOf(layer, key);
  return { patch: { model: { meta }, ...(rows ? { subagents: { pool: rows } } : {}) }, ...(dropped ? { dropped: /** @type {const} */ (true) } : {}) };
}

/**
 * @typedef {{ name?: unknown, lead?: unknown, members?: unknown, models?: unknown, efforts?: unknown, leadModels?: unknown,
 *   leadModel?: unknown, leadEfforts?: unknown, readOnly?: unknown, check?: unknown }} RawTeam  a team as teams.json kept it
 * @typedef {{ goodFor: string, thinks: string, toolsOff?: readonly string[], mayRun?: readonly string[],
 *   models?: readonly string[], efforts?: Readonly<Record<string, string>> }} LeadCard  a lead's card as the team ran it
 */

/** What a card holds at most: its name, its "good for", how it thinks, its models (services/agent-cards.js `CARD_LIMITS`). */
const LIMITS = Object.freeze({ name: 40, goodFor: 160, thinks: 4000, models: 6 });
/** What heads a custom lead's own words under the orchestrator's: they were how that team's lead ran it. */
const LEAD_HEAD = "How this team's lead ran it, in its own words:";

/** @param {unknown} v @returns {string[]} */
const namesOf = (v) => (Array.isArray(v) ? [...new Set(v.map(strOf).filter(Boolean))] : []);
/** The efforts kept for the models named. @param {unknown} v @param {readonly string[]} models @returns {Record<string, string>} */
const effortsFor = (v, models) => Object.fromEntries(Object.entries(objOf(v)).filter(([m, e]) => models.includes(m) && typeof e === "string" && e));

/**
 * The orchestrator card a saved team becomes, as a card store's `create` takes it, and what of the team it cannot hold,
 * in words. Its words: an orchestrator's (`base`, the shipped Orchestrator's or Bug Hunter's, where its lead was a card
 * of yours) with its lead's after them, which a lead Filament shipped did not need (`base` null: `lead` is that
 * orchestrator's already); the team's lead models its backing list, else its lead card's own; its workers' models its
 * workers' list; its members the workers it may ask, each seat's model as that card's row; read-only, a card that
 * changes no file. A seat's own name and line, and a check, have no field: they go into how it thinks while there is
 * room.
 * @param {RawTeam} team
 * @param {{ tag: string, lead: LeadCard | null, base?: { goodFor: string, thinks: string } | null, isWorker: (tag: string) => boolean,
 *   tagIn?: (v: unknown) => string }} o  `isWorker`: whether a card by that tag can be one (it exists, and is no
 *   orchestrator); `tagIn`: a member's tag as the card store reads it (a plugin's `<plugin>:<name>` kept whole)
 * @returns {{ input: Record<string, any>, lost: string[] }}
 */
export function cardFromTeam(team, { tag, lead, base = null, isWorker, tagIn = plainKey }) {
  /** @type {string[]} */
  const lost = [];
  const name = strOf(team.name).slice(0, LIMITS.name) || tag;
  const readOnly = team.readOnly === true;
  const named = namesOf(Array.isArray(team.leadModels) ? team.leadModels : team.leadModel ? [team.leadModel] : []).slice(0, LIMITS.models);
  // A team that named no models for its lead ran it on its lead card's own.
  const leadModels = named.length ? named : namesOf(lead?.models).slice(0, LIMITS.models);
  const leadEfforts = named.length ? team.leadEfforts : lead?.efforts;
  const workerModels = namesOf(team.models).slice(0, LIMITS.models);
  /** @type {Record<string, PoolRow[]>} */
  const byCard = {};
  /** @type {string[]} */
  const ask = [];
  /** @type {string[]} */
  const seats = [];
  for (const m of Array.isArray(team.members) ? team.members : []) {
    const t = tagIn(objOf(m).tag);
    const seat = strOf(objOf(m).name);
    if (!t || !isWorker(t)) {
      lost.push(`its worker ${seat || `@${t}`}: no agent \`@${t}\` can work for an orchestrator`);
      continue;
    }
    if (!ask.includes(t)) ask.push(t);
    const model = strOf(objOf(m).model);
    const effort = strOf(objOf(m).effort);
    // A seat's effort with no model names no model: a row of the chat's own would put that worker on it.
    if (model && !byCard[t]) byCard[t] = [{ model, ...(effort ? { effort } : {}) }];
    else if (model) lost.push(`${seat || `@${t}`}'s own model: one orchestrator runs every @${t} on one list`);
    else if (effort) lost.push(`${seat || `@${t}`}'s effort: a worker's row names a model, and it named none`);
    const line = strOf(objOf(m).line);
    if (line) seats.push(`- ${seat ? `${seat} (@${t})` : `@${t}`}: ${line}`);
  }
  const check = strOf(team.check);
  const words = [strOf(base?.thinks), base && strOf(lead?.thinks) ? `${LEAD_HEAD}\n${strOf(lead?.thinks)}` : base ? "" : strOf(lead?.thinks)].filter(Boolean).join("\n\n");
  const more = [...(seats.length ? [`How each worker is briefed:\n${seats.join("\n")}`] : []), ...(check ? [`Every worker that edits runs this check before it reports: \`${check}\`. Pass it as the agent tool's \`check\`.`] : [])];
  let thinks = [words, ...more].filter(Boolean).join("\n\n");
  if (thinks.length > LIMITS.thinks) {
    thinks = words.slice(0, LIMITS.thinks);
    if (more.length) lost.push("its workers' lines and its check: they do not fit beside its lead's words");
    if (words.length > LIMITS.thinks) lost.push(`its lead's words past ${LIMITS.thinks} characters`);
  }
  if (check) lost.push("its check's leave to run without asking: give the command in the agent tool's check");
  const input = {
    tag,
    name,
    meta: true,
    goodFor: (strOf(lead?.goodFor) || strOf(base?.goodFor) || `Leads ${name}`).slice(0, LIMITS.goodFor),
    thinks,
    may: readOnly ? "read" : "edit",
    models: leadModels,
    efforts: effortsFor(leadEfforts, leadModels),
    ...(lead?.toolsOff?.length ? { toolsOff: [...lead.toolsOff] } : {}),
    ...(!readOnly && lead?.mayRun?.length ? { mayRun: [...lead.mayRun] } : {}),
    workers: { models: workerModels, efforts: effortsFor(team.efforts, workerModels), byCard, ask: ask.length ? ask : null, parallelize: true },
  };
  return { input, lost };
}
