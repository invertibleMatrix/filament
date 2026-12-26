// @ts-check
// `filament keys show|set` and `filament routes` (x81e): one provider's fields, and each model's backups, read and
// changed through the routes Settings › Providers writes with (PATCH /upstreams/:id, PUT /model-routes), each weighed as
// a save of the whole configuration is (http/admin/config.js `pressNeeded`): a provider's address moved while its key is
// kept is the person's press while the desktop app runs. A key comes typed as stars or piped in, and a header's value on
// stdin: never as a word a process list shows; none is said back, nor a key's masked part off the person's terminal.
import { CliError, EXIT } from "./client.js";
import { askSecret, readAll } from "./ask.js";
import { named } from "./flows.js";
import { bodyIn, listOf, need, table } from "./library.js";

export const KEYS_SET_USAGE = "keys set <id> <field> <value> | keys set <id> key | keys set <id> headers --json-stdin";
export const ROUTES_USAGE = "routes [list | show <model> | try <model> | backups <model> <provider>=<model there> … | backups <model> --none]";

const enc = encodeURIComponent;

/** The fields `keys set` takes with a value, as the route names them, each with what it takes. */
const FIELDS = Object.freeze({
  name: "words",
  enabled: "on or off",
  baseUrl: "an address that starts with http:// or https://",
  type: "openai-compatible, anthropic-compatible, openai or anthropic",
  billing: "metered, plan, or default (the catalogue's word)",
  authStyle: "auto, bearer, x-api-key or both",
  wireApi: "auto, chat-completions or responses",
  modelsPath: 'a path, or "" for the provider\'s own',
  discoverModels: "on or off",
  hiddenModels: "model names, with commas or as a JSON list; none for none",
  models: "model names, with commas or as a JSON list; none for none",
  prefix: "a prefix: its models are named <prefix>/<model>",
});
const SWITCHES = new Set(["enabled", "discoverModels"]);
const LISTS = new Set(["hiddenModels", "models"]);
/** The fields whose words the route takes in small letters alone. */
const LOWER = new Set(["type", "billing", "authStyle", "wireApi"]);

/** A field as typed, any case, to the route's name; null where it is none. @param {string} w */
const fieldOf = (w) => Object.keys(FIELDS).find((k) => k.toLowerCase() === String(w || "").toLowerCase()) || null;

/** A switch's word as true or false. @param {string} field @param {string} w */
const switchOf = (field, w) => {
  const t = w.trim().toLowerCase();
  if (["on", "true", "yes"].includes(t)) return true;
  if (["off", "false", "no"].includes(t)) return false;
  throw new CliError(`${field} is on or off`, EXIT.usage);
};

/** The value a field is typed with, in the shape the route takes. @param {string} field @param {string[]} words */
function valueOf(field, words) {
  const w = words.join(" ");
  if (SWITCHES.has(field)) return switchOf(field, w);
  if (LISTS.has(field)) return ["none", ""].includes(w.trim().toLowerCase()) ? [] : listOf(w);
  if (field === "billing" && w.trim().toLowerCase() === "default") return null;
  if (LOWER.has(field)) return w.trim().toLowerCase();
  return w;
}

/**
 * The provider a word names: by its id, else the one provider whose id, prefix or name it is; a usage error names them
 * where none is, and where two are, each by its id.
 * @param {any} list @param {string} word
 */
function providerIn(list, word) {
  /** @type {any[]} */
  const ups = list.upstreams || [];
  const exact = ups.find((x) => x.id === word);
  if (exact) return exact;
  const hits = ups.filter((x) => named(word, x.id, x.prefix, x.name));
  if (hits.length > 1) throw new CliError(`"${word}" names ${hits.length} providers: ${hits.map((x) => x.id).join(", ")} — name one by its id`, EXIT.usage);
  if (!hits.length) throw new CliError(`no provider "${word}": filament keys lists them (${ups.map((x) => x.id).join(", ") || "none yet"})`, EXIT.usage);
  return hits[0];
}

/** A key's standing in a few words: its masked part only at a terminal. @param {any} u @param {boolean} shown */
const keyWords = (u, shown) =>
  u.provider?.keyless ? "none needed" : u.key?.stored ? `set${shown && u.key.masked ? ` (${u.key.masked})` : ""}${u.key.unreadable ? ", but this machine cannot open it: set it again" : ""}${u.key.from ? `, copied from ${u.key.from}` : ""}` : "none";

/** What a provider says, line by line, its key and its headers' values never shown. @param {any} u @param {boolean} shown */
function providerLines(u, shown) {
  const names = (/** @type {string[]} */ l) => (l.length ? l.join(", ") : "none");
  return [
    `${u.name} (${u.id}, ${u.agent ? "a coding agent" : u.machine ? "another machine's models" : u.type}, ${u.enabled ? "on" : "off"})`,
    ...(u.baseUrl ? [`  address: ${u.baseUrl}`] : []),
    `  key: ${keyWords(u, shown)}`,
    ...(u.prefix ? [`  prefix: ${u.prefix} (its models are ${u.prefix}/<model>)`] : []),
    `  billing: ${u.billing || `the catalogue's${u.provider?.plan?.billing ? ` (${u.provider.plan.billing})` : ""}`}`,
    ...(u.agent || u.machine ? [] : [`  auth: ${u.authStyle}; wire API: ${u.wireApi}; models path: ${u.modelsPath || "the provider's own"}`]),
    `  asks for its models: ${u.discoverModels ? "yes" : "no"}`,
    `  hidden from the pickers: ${names(u.hiddenModels || [])}`,
    ...(u.newModels?.length ? [`  of those, new since you chose which to show: ${names(u.newModels)}`] : []),
    `  models typed: ${names(u.models || [])}`,
    ...(Object.keys(u.headers || {}).length ? [`  headers: ${Object.keys(u.headers).join(", ")} (values kept, not shown)`] : []),
    ...((u.routes || []).length ? [`  routes that name it: ${u.routes.map((/** @type {any} */ r) => `${r.match} (${r.as}${r.enabled ? "" : ", off"})`).join(", ")}`] : []),
    ...(u.ruleOverrides ? [`  rule overrides: ${u.ruleOverrides} (Settings › All settings, as text)`] : []),
    `  last test: ${u.test ? `${u.test.ok ? "answered" : "failed"}${u.test.words ? `: ${u.test.words}` : ""}` : "none yet (filament keys test " + u.id + ")"}`,
  ];
}

/** A map's names, each value "(kept)". @param {unknown} m */
const kept = (m) => (m && typeof m === "object" && !Array.isArray(m) ? Object.fromEntries(Object.keys(m).map((k) => [k, "(kept)"])) : m);

/**
 * A provider as --json says it: its headers' values never, nor those of the headers its rules set, and its key's masked
 * part only at the person's terminal, as `filament keys` says it (commands.js `keyOf`). @param {any} u @param {boolean} shown
 */
const withoutValues = (u, shown) => {
  if (!u || typeof u !== "object") return u;
  const { masked, ...key } = u.key || {};
  const set = u.rules?.headers?.set;
  return {
    ...u,
    ...(u.key ? { key: shown && masked ? { ...key, masked } : key } : {}),
    ...(u.headers && Object.keys(u.headers).length ? { headers: kept(u.headers) } : {}),
    ...(set && typeof set === "object" && Object.keys(set).length ? { rules: { ...u.rules, headers: { ...u.rules.headers, set: kept(set) } } } : {}),
  };
};

/**
 * `filament keys show <id>`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r @param {string} word
 */
export async function runKeyShow(client, r, word) {
  const u = providerIn(await client.get("/upstreams"), need(word, "keys show <id>"));
  const shown = !!r.term.output.isTTY;
  return { lines: providerLines(u, shown), json: withoutValues(u, shown) };
}

/**
 * `filament keys set <id> <field> <value>`: one field of a provider's through PATCH /upstreams/:id, against the version
 * read (`base`), so a change another window made to it since is refused with what changed. `key`: typed as stars, or
 * piped in with --key-stdin. `headers`: a map on stdin (--json-stdin), merged by name over the kept ones, null taking one
 * out. --json-stdin alone hands in the route's own fields (a model's row: `pricingRow`).
 * @param {any} client @param {any} r @param {string[]} words  after `set`
 */
export async function runKeySet(client, r, words) {
  const [word, typed, ...rest] = words;
  /** @type {any} */
  const list = await client.get("/upstreams");
  const u = providerIn(list, need(word, KEYS_SET_USAGE));
  const fieldList = `${Object.keys(FIELDS).join(", ")}, key, headers`;
  /** @type {Record<string, any>} */
  let patch;
  if (!typed) {
    if (r.flags["json-stdin"] !== true) throw new CliError(`say what changes: filament keys set ${u.id} <field> <value>, one of ${fieldList}`, EXIT.usage);
    patch = await bodyIn(r);
    if (!Object.keys(patch).length) throw new CliError("stdin held no field to change", EXIT.usage);
  } else if (typed.toLowerCase() === "key" || typed.toLowerCase() === "apikey") {
    if (rest.length) throw new CliError(`a key is never typed on the command line, which every program here can read: pipe it in (… | filament keys set ${u.id} key --key-stdin), or leave it out at a terminal, where it shows as stars. Nothing was changed.`, EXIT.usage);
    let key = "";
    if (r.flags["key-stdin"] === true) {
      if (r.term.input.isTTY) throw new CliError(`--key-stdin reads a key piped in (… | filament keys set ${u.id} key --key-stdin): at a terminal, leave it out and type the key`, EXIT.usage);
      key = (await readAll(r.term.input)).trim();
    } else {
      if (!r.term.tty) throw new CliError(`a key is typed at a terminal, or piped in: … | filament keys set ${u.id} key --key-stdin`, EXIT.needsPerson);
      key = (await askSecret(r.term, `Paste ${u.name}'s new key (it shows as stars):`)).trim();
    }
    if (!key) throw new CliError("no key given: nothing was changed", EXIT.usage);
    patch = { apiKey: key };
  } else if (typed.toLowerCase() === "headers") {
    if (rest.length || r.flags["json-stdin"] !== true) throw new CliError(`a header may hold a key, which a command line shows to every program here: hand them in on stdin, … | filament keys set ${u.id} headers --json-stdin, as {"Name": "value"} (null takes one out)`, EXIT.usage);
    patch = { headers: await bodyIn(r) };
  } else {
    const field = fieldOf(typed);
    if (!field) throw new CliError(`${u.name} has no field "${typed}" set here: ${fieldList}`, EXIT.usage);
    if (!rest.length) throw new CliError(`${field} takes ${FIELDS[/** @type {keyof typeof FIELDS} */ (field)]}`, EXIT.usage);
    patch = { [field]: valueOf(field, rest) };
  }
  // Headers by name over the kept ones, in any case as a request sends them (a name typed in other letters is the kept
  // one, under its kept spelling), their hidden values the placeholders the route puts back; null takes one out.
  if (patch.headers && typeof patch.headers === "object" && !Array.isArray(patch.headers)) {
    /** @type {Record<string, any>} */
    const merged = { ...(u.headers || {}) };
    for (const [k, v] of Object.entries(patch.headers)) {
      const at = Object.keys(merged).find((x) => x.toLowerCase() === k.toLowerCase()) ?? k;
      if (v === null) delete merged[at];
      else merged[at] = v;
    }
    patch.headers = merged;
  }
  /** @type {any} */
  const done = await client.patch(`/upstreams/${enc(u.id)}`, { ...patch, base: list.version ?? null });
  const now = done.upstream || {};
  const said = Object.keys(patch).map((k) =>
    k === "apiKey" ? "its key"
    : k === "headers" ? `headers (${Object.keys(now.headers || {}).join(", ") || "none"})`
    : k === "prefix" ? `prefix ${now.prefix}`
    : LISTS.has(k) ? `${k}: ${(now[k] || []).join(", ") || "none"}`
    : Object.hasOwn(FIELDS, k) ? `${k}: ${JSON.stringify(now[k] ?? null)}`
    : k);
  return {
    lines: [`${now.name || u.name} changed: ${said.join("; ")}.`, ...(patch.apiKey || patch.baseUrl ? [`filament keys test ${u.id} asks the provider whether it answers.`] : [])],
    json: withoutValues(now, !!r.term.output.isTTY),
  };
}

// ── Routes: each model's backups ──────────────────────────────────────────────────────────────────────────────────

/** A backup, or where a model goes first, in a few words. @param {any} b */
const goesTo = (b) => `${b.name} as ${b.sent}`;

/** The model a word names in the view: by its picker name, its lead's, or one of its family's. @param {any} view @param {string} word */
const modelIn = (view, word) =>
  (view.models || []).find((/** @type {any} */ m) => m.id === word || m.lead === word) ||
  (view.models || []).find((/** @type {any} */ m) => named(word, m.id, m.lead) || (m.members || []).some((/** @type {any} */ x) => named(word, x.id))) ||
  null;

/** A model's backups said in a line. @param {any} m */
const backupsWords = (m) => (m.backups.length ? m.backups.map(goesTo).join(", then ") : "none");

/** Whether a word names a variant of the family its lead's backups do not cover. @param {any} m @param {string} word */
const aloneIn = (m, word) => (m.alone || []).some((/** @type {string} */ id) => named(word, id));

/**
 * `filament routes …`: where each model goes first and its backups in order, as Settings › Providers' model pages say
 * them, and a model's backups set through the one write those pages make (PUT /model-routes). The routes set
 * by hand are listed; they are changed in Settings › All settings, as text, and a provider's prefix moves with `keys set <id> prefix`.
 * @param {any} client @param {any} r  the command's run, its words after `routes`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runRoutes(client, r) {
  const [sub = "list", name, ...rest] = r.words;
  /** @type {any} */
  const view = await client.get("/model-routes");
  if (sub === "list") {
    /** @type {any[]} */
    const backed = (view.models || []).filter((/** @type {any} */ m) => m.backups.length);
    /** @type {any[]} */
    const byHand = view.routes || [];
    return {
      lines: [
        `Failover: ${view.failover ? "on: a request a provider fails goes to the model's next backup" : "off (filament settings set rules.resilience.failover true turns it on)"}`,
        ...(backed.length ? ["Models with backups:", table([["MODEL", "GOES FIRST TO", "THEN"], ...backed.map((m) => [m.lead, goesTo({ ...m.upstream, sent: m.sent }), backupsWords(m)])])] : ["No model has backups: filament routes backups <model> <provider>=<model there> gives one some."]),
        ...(byHand.length ? ["Routes set by hand (changed in Settings › All settings, as text):", table([["MATCH", "TO", "ON"], ...byHand.map((x) => [x.match, x.words || x.upstream, x.enabled ? "on" : "off"])])] : []),
      ],
      json: view,
    };
  }
  const word = need(name, ROUTES_USAGE);
  const m = modelIn(view, word);
  if (sub === "show") {
    if (!m) throw new CliError(`no model "${word}" in the pickers: filament models lists them`, EXIT.usage);
    if (aloneIn(m, word))
      return {
        lines: [`${word} (a variant of ${m.lead}, whose backups do not cover it)`, `  its backups are its own, which this list does not say: filament routes backups ${word} <provider>=<model there> sets them`],
        json: { id: word, lead: m.lead, alone: true },
      };
    return {
      lines: [
        `${m.lead}${m.label ? ` (${m.label})` : ""}`,
        `  goes first to: ${goesTo({ ...m.upstream, sent: m.sent })}${m.upstream.enabled ? "" : " (switched off)"}`,
        `  backups: ${backupsWords(m)}`,
        ...(m.route ? [`  route: ${m.route.match}${m.route.exact ? " (its own)" : ""}`] : []),
        ...(m.can ? [] : [`  its backups are not set here: ${m.why}`]),
      ],
      json: m,
    };
  }
  if (sub === "backups") {
    const none = r.flags.none === true;
    if (none === !!rest.length) throw new CliError(`say its backups in order, each a provider and the model's name there (filament routes backups ${word} openrouter=anthropic/claude-sonnet-5-5), or --none for none`, EXIT.usage);
    /** @type {any[]} */
    const providers = view.providers || [];
    const rows = rest.map((w) => {
      const at = w.indexOf("=");
      if (at < 1 || at === w.length - 1) throw new CliError(`a backup is <provider>=<model there>: not ${w}`, EXIT.usage);
      const who = w.slice(0, at);
      const p = providerIn({ upstreams: providers }, who);
      return { upstream: p.id, upstreamModel: w.slice(at + 1) };
    });
    // A variant its lead's backups do not cover (`alone`) keeps its own: the route that catches it takes them.
    const own = !m || aloneIn(m, word);
    const target = own ? word : m.lead;
    /** @type {any} */
    const done = await client.put("/model-routes", { name: target, backups: rows, base: view.version ?? null });
    const nameOf = (/** @type {string} */ id) => providers.find((x) => x.id === id)?.name || id;
    const given = rows.length ? rows.map((x) => `${nameOf(x.upstream)} as ${x.upstreamModel}`).join(", then ") : "none";
    const now = own ? null : modelIn(done, target);
    return { lines: [now ? `${now.lead}'s backups: ${backupsWords(now)}.` : `${target}'s backups: ${given}.`], json: now || done };
  }
  throw new CliError(`no routes command "${sub}" — filament help routes`, EXIT.usage);
}
