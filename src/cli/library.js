// @ts-check
// `filament library agents` and `filament library teams` (x81b): the saved agents and the teams of Library › Agents and
// teams, read and changed through the routes its pages write with (`/agents`, `/teams`, `/subagents/ask`,
// `/subagents/teams`), so what the person's press weighs there is weighed here too (http/admin/press.js, teams.js): a
// card that runs commands unasked, a team's check, a team your agent may start made to change files, and one more
// agent or team your agent may use by itself are refused from a shell while the desktop app runs.
import { CliError, EXIT } from "./client.js";
import { askYes, readAll } from "./ask.js";
import { flagValue } from "./flows.js";

export const AGENTS_USAGE = "library agents [list | show <tag> | add <tag> | edit <tag> | remove <tag> | use <tag> on|off]";
export const TEAMS_USAGE = "library teams [list | show <key> | add <name> | edit <key> | remove <key> | use <key> on|off]";

/**
 * A list typed on the command line: JSON (`["npm test", "npm run lint"]`), or names with commas between them.
 * @param {string} v @returns {string[]}
 */
export const listOf = (v) => {
  const t = String(v || "").trim();
  if (t.startsWith("[")) {
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      throw new CliError(`not a JSON list: ${t.slice(0, 60)}`, EXIT.usage);
    }
    if (!Array.isArray(j) || j.some((x) => typeof x !== "string")) throw new CliError("a list is strings: [\"a\", \"b\"]", EXIT.usage);
    return j.map((x) => x.trim()).filter(Boolean);
  }
  return t.split(",").map((x) => x.trim()).filter(Boolean);
};

/** On or off, typed. @param {string} v @param {string} what */
export const switchOf = (v, what) => {
  const w = String(v || "").trim().toLowerCase();
  if (["on", "yes", "true"].includes(w)) return true;
  if (["off", "no", "false"].includes(w)) return false;
  throw new CliError(`${what} takes on or off`, EXIT.usage);
};

/**
 * The fields `--json-stdin` hands in, as the route takes them, under the flags typed. @param {any} r
 * @returns {Promise<Record<string, any>>}
 */
export async function bodyIn(r) {
  if (r.flags["json-stdin"] !== true) return {};
  const text = (await readAll(r.term.input)).trim();
  let j;
  try {
    j = JSON.parse(text || "{}");
  } catch {
    throw new CliError("--json-stdin reads a JSON object from stdin: it was not JSON", EXIT.usage);
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new CliError("--json-stdin reads a JSON object from stdin", EXIT.usage);
  return j;
}

/** A removal asks first, at a terminal; elsewhere only with --yes. @param {any} r @param {string} question */
export async function sure(r, question) {
  if (r.flags.yes === true) return true;
  if (!r.term.tty) throw new CliError(`${question.replace(/\?$/, "")} asks first: add --yes`, EXIT.needsPerson);
  return askYes(r.term, question, { fallback: false });
}

/** The fields a shipped card or team is put back on, typed after --put-back. @param {any} r @param {readonly string[]} known */
const putBack = (r, known) => {
  const fields = listOf(flagValue(r.flags, "put-back"));
  const bad = fields.filter((f) => !known.includes(f));
  if (bad.length) throw new CliError(`--put-back takes ${known.join(", ")}: not ${bad.join(", ")}`, EXIT.usage);
  return Object.fromEntries(fields.map((f) => [f, null]));
};

/** The first word that is no flag's, or a usage error. @param {string | undefined} w @param {string} usage */
export const need = (w, usage) => {
  if (!w) throw new CliError(`usage: filament ${usage}`, EXIT.usage);
  return w;
};

/** Rows of words in columns. @param {string[][]} rows */
export const table = (rows) => {
  const w = rows[0]?.map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? "").length))) || [];
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c ?? "") : String(c ?? "").padEnd(w[i]))).join("  ").trimEnd()).join("\n");
};

/** A tag as typed: `@qa` and `qa` alike. @param {string} t */
const tagOf = (t) => String(t || "").trim().replace(/^@/, "").toLowerCase();

/** A card's models, or what it runs on with none. @param {any} c */
const modelsWords = (c) => (Array.isArray(c?.models) && c.models.length ? c.models.join(", ") : "the chat's own");

/**
 * The card fields the flags give: --name, --good-for, --thinks, --may, --models, --sees, --may-run, --tools-off (each
 * of the last two `none` for none).
 * `sees` keeps what the card sees of the running turn and the changes: the piped body's, else the card's.
 * @param {any} r @param {any} [card] @param {any} [piped]  what --json-stdin handed in
 */
function cardFields(r, card, piped) {
  /** @type {Record<string, any>} */
  const out = {};
  const f = (/** @type {string} */ n) => flagValue(r.flags, n);
  if (f("name")) out.name = f("name");
  if (f("good-for")) out.goodFor = f("good-for");
  if (f("thinks")) out.thinks = f("thinks");
  if (f("may")) out.may = f("may");
  if (f("models")) out.models = listOf(f("models"));
  if (f("sees")) out.sees = { ...(card?.sees || {}), ...(piped?.sees || {}), view: f("sees") };
  if (f("may-run")) out.mayRun = f("may-run").trim() === "none" ? [] : f("may-run").trim().startsWith("[") ? listOf(f("may-run")) : [f("may-run").trim()];
  if (f("tools-off")) out.toolsOff = f("tools-off").trim() === "none" ? [] : listOf(f("tools-off"));
  return out;
}

/** What a card says, line by line. @param {any} c @param {any} all  GET /agents's answer */
function cardLines(c, all) {
  const whose = c.shipped ? "ships with Filament" : c.plugin ? `from the plugin ${c.plugin}` : "yours";
  const use = (all.always || []).includes(c.tag) ? "always" : (all.ask || []).includes(c.tag) ? "yes" : "no";
  const problem = all.problems?.[c.tag];
  return [
    `@${c.tag} — ${c.name} (${whose})`,
    `  good for: ${c.goodFor || ""}`,
    `  may: ${c.may}`,
    `  models: ${modelsWords(c)}${problem ? ` — cannot run an agent now: ${problem}` : ""}`,
    `  sees: ${c.sees?.view || "none"}${c.sees?.running ? ", the turn running now" : ""}${c.sees?.changes ? `, the code changes (${c.sees.changes})` : ""}`,
    `  runs without asking: ${(c.mayRun || []).length ? c.mayRun.join(" · ") : "nothing"}`,
    `  goes without: ${(c.toolsOff || []).length ? c.toolsOff.join(", ") : "nothing"}`,
    `  your agent may use it: ${use}`,
    ...(c.thinks ? ["  how it thinks:", ...String(c.thinks).split("\n").map((l) => `    ${l}`)] : []),
  ];
}

/** The card a tag names, of every kind, or a usage error naming the list. @param {any} all @param {string} tag */
function cardIn(all, tag) {
  const c = [...(all.saved || []), ...(all.shipped || []), ...(all.plugins || [])].find((x) => String(x.tag).toLowerCase() === tag);
  if (!c) throw new CliError(`no agent @${tag}: filament library agents lists them`, EXIT.usage);
  return c;
}

/**
 * `filament library agents …`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r  the command's run, its words after `agents`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runAgents(client, r) {
  const [sub = "list", arg, ...rest] = r.words;
  /** @type {any} */
  const all = await client.get("/agents");
  if (sub === "list") {
    const cards = [...(all.saved || []), ...(all.shipped || []), ...(all.plugins || [])];
    const use = (/** @type {any} */ c) => ((all.always || []).includes(c.tag) ? "always" : (all.ask || []).includes(c.tag) ? "may use" : "");
    const rows = cards.map((c) => [`@${c.tag}`, c.name, c.may, modelsWords(c), c.shipped ? "Filament" : c.plugin ? `plugin ${c.plugin}` : "yours", use(c)]);
    const held = (all.held || []).map((/** @type {any} */ h) => `  @${h.tag}: ${h.why || "cannot be used now"}`);
    return {
      lines: [table([["TAG", "NAME", "MAY", "MODELS", "WHOSE", "YOUR AGENT"], ...rows]), ...(held.length ? ["Kept but not usable now:", ...held] : [])],
      json: { agents: cards, held: all.held || [], ask: all.ask || [], always: all.always || [] },
    };
  }
  if (sub === "show") {
    const c = cardIn(all, tagOf(need(arg, "library agents show <tag>")));
    return { lines: cardLines(c, all), json: c };
  }
  if (sub === "add") {
    const tag = tagOf(need(arg, "library agents add <tag> --name <name> --good-for <words>"));
    const from = tagOf(flagValue(r.flags, "from"));
    const piped = await bodyIn(r);
    const body = { ...piped, tag, ...(from ? { from } : {}), ...cardFields(r, from ? cardIn(all, from) : null, piped) };
    /** @type {any} */
    const done = await client.post("/agents", body);
    return { lines: [`Saved @${done.agent.tag} — ${done.agent.name}${done.agent.from ? `, a copy of @${done.agent.from}` : ""}.`, ...problemLines(done, done.agent.tag), `Your agent uses it only once you say so: filament library agents use ${done.agent.tag} on.`], json: done.agent };
  }
  if (sub === "edit") {
    const tag = tagOf(need(arg, "library agents edit <tag> [--name …] [--models a,b] …"));
    const card = cardIn(all, tag);
    const piped = await bodyIn(r);
    const body = { ...piped, ...cardFields(r, card, piped), ...putBack(r, ["name", "goodFor", "thinks", "may", "models", "sees", "mayRun", "toolsOff"]), ...(r.flags.reset === true ? { reset: true } : {}) };
    if (!Object.keys(body).length) throw new CliError("say what changes: --name, --good-for, --thinks, --may, --models, --sees, --may-run, --tools-off, --put-back <fields> or --reset (a shipped agent), or --json-stdin", EXIT.usage);
    /** @type {any} */
    const done = await client.put(`/agents/${encodeURIComponent(tag)}`, body);
    return { lines: [`@${done.agent.tag} changed: ${Object.keys(body).join(", ")}.`, ...problemLines(done, done.agent.tag)], json: done.agent };
  }
  if (sub === "remove") {
    const tag = tagOf(need(arg, "library agents remove <tag>"));
    const card = cardIn(all, tag);
    if (card.shipped) throw new CliError(`@${tag} ships with Filament and stays: filament library agents edit ${tag} --reset puts it back as it ships`, EXIT.usage);
    if (!(await sure(r, `Remove @${tag}?`))) return { lines: ["Nothing removed."], json: { removed: null } };
    /** @type {any} */
    const done = await client.del(`/agents/${encodeURIComponent(tag)}`);
    return { lines: [`Removed @${done.removed}.`], json: { removed: done.removed } };
  }
  if (sub === "use") {
    const tag = tagOf(need(arg, "library agents use <tag> on|off"));
    const on = switchOf(need(rest[0], "library agents use <tag> on|off"), "use");
    cardIn(all, tag);
    if ((all.always || []).includes(tag)) return { lines: [`Your agent can always use @${tag}.`], json: { tag, use: true } };
    // The tags whose card exists, as the page writes them: one left by an agent that is gone is no agent to name.
    const cards = new Set([...(all.saved || []), ...(all.shipped || []), ...(all.plugins || [])].map((c) => String(c.tag).toLowerCase()));
    const now = (all.ask || []).map(String).filter((/** @type {string} */ t) => cards.has(t.toLowerCase()));
    const tags = on ? [...new Set([...now, tag])] : now.filter((/** @type {string} */ t) => t !== tag);
    await client.put("/subagents/ask", { tags });
    return { lines: [on ? `Your agent may use @${tag} by itself in every chat that has not chosen its own.` : `Your agent no longer uses @${tag} by itself.`], json: { tag, use: on } };
  }
  throw new CliError(`no library agents command "${sub}" — filament help library`, EXIT.usage);
}

/** Why a card's models cannot run an agent now, where they cannot. @param {any} done @param {string} tag */
const problemLines = (done, tag) => (done?.problems?.[tag] ? [`Its models cannot run an agent now: ${done.problems[tag]}`] : []);

/** A team's models, or the chat's own. @param {string[] | undefined} m */
const teamModels = (m) => (Array.isArray(m) && m.length ? m.join(", ") : "the chat's own");

/** What a team says, line by line. @param {any} t @param {string[]} starts */
function teamLines(t, starts) {
  return [
    `${t.name} (\`${t.key}\`, ${t.shipped ? "ships with Filament" : "yours"})${t.line ? ` — ${t.line}` : ""}`,
    `  lead: @${t.lead?.tag} (${t.lead?.name || ""}), runs on ${teamModels(t.leadModels)}`,
    `  workers: ${(t.members || []).map((/** @type {any} */ m) => `@${m.card || m.tag}${m.card ? ` as ${m.name}` : ""}${m.own?.model ? ` on ${m.own.model}` : ""}`).join(", ") || "none"}`,
    `  workers run on: ${teamModels(t.models)}`,
    `  read-only: ${t.readOnly ? "yes" : "no"}`,
    `  check: ${t.check || "none"}`,
    `  your agent may use it: ${starts.includes(t.key) ? "yes" : "no"}`,
  ];
}

/** The team a key or name names, or a usage error naming the list. @param {any} all @param {string} key */
function teamIn(all, key) {
  const k = key.trim().toLowerCase();
  const t = [...(all.saved || []), ...(all.shipped || [])].find((x) => x.key === k || String(x.name).toLowerCase() === k);
  if (!t) throw new CliError(`no team ${key}: filament library teams lists them`, EXIT.usage);
  return t;
}

/**
 * A seat as a team keeps it, from the seat GET /teams shows: its card's tag (`card` where the seat has a name of its
 * own, whose id is that name), that name, its line, and the model and effort of its own (`own`), never its card's.
 * @param {any} m
 */
const seatOf = (m) => ({
  tag: String(m.card || m.tag),
  ...(m.card ? { name: String(m.name) } : {}),
  line: String(m.line || ""),
  ...(m.own?.model ? { model: m.own.model } : {}),
  ...(m.own?.effort ? { effort: m.own.effort } : {}),
});

/**
 * The team fields the flags give: --name, --lead, --members, --models, --lead-models, --read-only. A seat --members
 * names again keeps its own name, line, model and effort (the piped body's seats, else the team's); one new is the
 * card's alone.
 * @param {any} r @param {any[]} [seats]  the seats as they stand
 */
function teamFields(r, seats = []) {
  /** @type {Record<string, any>} */
  const out = {};
  const f = (/** @type {string} */ n) => flagValue(r.flags, n);
  if (f("name")) out.name = f("name");
  if (f("lead")) out.lead = tagOf(f("lead"));
  if (f("members")) {
    const left = [...seats];
    out.members = listOf(f("members")).map((t) => {
      const tag = tagOf(t);
      const at = left.findIndex((m) => String(m?.tag || "").toLowerCase() === tag);
      return at >= 0 ? left.splice(at, 1)[0] : { tag };
    });
  }
  if (f("models")) out.models = listOf(f("models"));
  if (f("lead-models")) out.leadModels = listOf(f("lead-models"));
  if (f("read-only")) out.readOnly = switchOf(f("read-only"), "--read-only");
  return out;
}

/**
 * `filament library teams …`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r  the command's run, its words after `teams`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runTeams(client, r) {
  const [sub = "list", ...rest] = r.words;
  /** @type {any} */
  const all = await client.get("/teams");
  /** The config's list of the teams your agent may start (what `use` writes). @type {string[]} */
  const listed = (all.agentTeams || []).map(String);
  // Your defaults' own list, where they keep one, which a new chat takes over the config's (`subagents.teams`).
  /** @type {any} */
  const defaults = await client.get("/defaults/settings").catch(() => null);
  const ownList = defaults?.sources?.["subagents.teams"] === "yours" && Array.isArray(defaults?.flat?.["subagents.teams"]) ? defaults.flat["subagents.teams"].map(String) : null;
  const keyOf = (/** @type {string} */ n) => [...(all.saved || []), ...(all.shipped || [])].find((x) => x.key === n.toLowerCase() || String(x.name).toLowerCase() === n.toLowerCase())?.key ?? n;
  const starts = [...new Set([...listed, ...(ownList || []).map(keyOf)])];
  const ownWords = ownList ? [`Your defaults keep a list of their own (subagents.teams: ${ownList.join(", ") || "none"}), which new chats take over this one: filament set subagents.teams <names> --defaults changes it.`] : [];
  if (sub === "list") {
    const teams = [...(all.saved || []), ...(all.shipped || [])];
    const rows = teams.map((t) => [t.key, t.name, `@${t.lead?.tag}`, (t.members || []).map((/** @type {any} */ m) => `@${m.tag}`).join(", "), t.readOnly ? "yes" : "no", t.shipped ? "Filament" : "yours", starts.includes(t.key) ? "may use" : ""]);
    return { lines: [table([["KEY", "NAME", "LEAD", "WORKERS", "READ-ONLY", "WHOSE", "YOUR AGENT"], ...rows])], json: { teams, held: all.held || [], agentTeams: listed, ...(ownList ? { defaultsList: ownList } : {}) } };
  }
  if (sub === "show") {
    const t = teamIn(all, need(rest.join(" "), "library teams show <key>"));
    return { lines: teamLines(t, starts), json: t };
  }
  if (sub === "add") {
    const from = flagValue(r.flags, "from");
    const name = rest.join(" ").trim();
    if (!name && !from) throw new CliError("usage: filament library teams add <name> --lead <tag> --members <tag,tag…> (or --from <key> to Duplicate one)", EXIT.usage);
    const piped = await bodyIn(r);
    const source = from ? teamIn(all, from) : null;
    const body = { ...piped, ...teamFields(r, piped.members || (source?.members || []).map(seatOf)), ...(name ? { name } : {}), ...(source ? { from: source.key } : {}) };
    /** @type {any} */
    const done = await client.post("/teams", body);
    return { lines: [`Saved the team ${done.team.name} (\`${done.team.key}\`)${done.team.from ? `, a Duplicate of \`${done.team.from}\`` : ""}.`, `Put it in charge of a chat with /team ${done.team.key}; your agent uses it by itself only once you say so: filament library teams use ${done.team.key} on.`], json: done.team };
  }
  if (sub === "edit") {
    const t = teamIn(all, need(rest[0], "library teams edit <key> [--name …] [--members a,b] …"));
    const piped = await bodyIn(r);
    const body = { ...piped, ...teamFields(r, piped.members || (t.members || []).map(seatOf)), ...putBack(r, ["name", "lead", "members"]), ...(r.flags.reset === true ? { reset: true } : {}) };
    if (!Object.keys(body).length) throw new CliError("say what changes: --name, --lead, --members, --models, --lead-models, --read-only, --put-back <fields> or --reset (a shipped team), or --json-stdin", EXIT.usage);
    /** @type {any} */
    const done = await client.put(`/teams/${encodeURIComponent(t.key)}`, body);
    return { lines: [`${done.team.name} (\`${done.team.key}\`) changed: ${Object.keys(body).join(", ")}.`], json: done.team };
  }
  if (sub === "remove") {
    const t = teamIn(all, need(rest[0], "library teams remove <key>"));
    if (t.shipped) throw new CliError(`${t.name} ships with Filament and stays: filament library teams edit ${t.key} --reset puts it back as it ships`, EXIT.usage);
    if (!(await sure(r, `Remove the team ${t.name}?`))) return { lines: ["Nothing removed."], json: { removed: null } };
    /** @type {any} */
    const done = await client.del(`/teams/${encodeURIComponent(t.key)}`);
    return { lines: [`Removed the team \`${done.removed}\`.`], json: { removed: done.removed } };
  }
  if (sub === "use") {
    const t = teamIn(all, need(rest[0], "library teams use <key> on|off"));
    const on = switchOf(need(rest[1], "library teams use <key> on|off"), "use");
    const teams = on ? [...new Set([...listed, t.key])] : listed.filter((k) => k !== t.key);
    await client.put("/subagents/teams", { teams });
    return { lines: [on ? `Your agent may start ${t.name} by itself in every chat that has not chosen its own.` : `Your agent no longer starts ${t.name} by itself.`, ...ownWords], json: { key: t.key, use: on, ...(ownList ? { defaultsList: ownList } : {}) } };
  }
  throw new CliError(`no library teams command "${sub}" — filament help library`, EXIT.usage);
}
