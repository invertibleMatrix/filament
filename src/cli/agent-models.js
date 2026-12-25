// @ts-check
// `filament agents models <id>`: which of its agent's models a coding agent's account shows in the pickers, read and
// changed as the account's list in Settings › Coding agents does (ui/harness/lib/account-models.js): each model by every
// name the account has it under, against the version read, so a change another window made since is refused with what
// changed. A name is taken as the agent spells it (opus), in its words (Opus 5.6) or as chats say it (claude-code/opus):
// of a model with an id per level, the one the list names is the model, and any other is that id alone.
import { CliError, EXIT } from "./client.js";
import { accountFlag, accountLabel, accountOf, accountWord, named } from "./flows.js";
import { listOf, table } from "./library.js";

export const AGENT_MODELS_USAGE = "agents models <id> [--account <name>] [show <model>,… | show all | hide <model>,… | hide all | copy <another account>]";

const low = (/** @type {unknown} */ s) => String(s ?? "").toLowerCase();

/**
 * @typedef {{ name: string, note: string, own: { name: string, id: string }[], names: string[], ids: string[], shown: boolean, partly: boolean, fresh: boolean }} Model
 *   `names`: every name the account has the model under, `own` its own ids among them; `ids`: these as chats ask for them;
 *   `partly`: one of them is out; `fresh`: it came since the list was last changed
 */

/** Whether one of the ids a model has is out. @param {Model["own"]} own @param {{ has: (name: string) => boolean }} out */
const partlyOut = (own, out) => own.length > 1 && own.some((x) => out.has(low(x.name)));

/**
 * An account's models, each once, whether the pickers show it or not.
 * @param {any} client @param {any} view  the account, as GET /upstreams answers it @param {any} info  what GET /models says of its list
 * @returns {Promise<Model[]>}
 */
async function modelsOf(client, view, info) {
  /** @type {any} */
  const { families = [] } = await client.post("/models/caps", { upstream: { id: view.id }, families: true });
  const out = new Set((view.hiddenModels || []).map(low));
  const fresh = new Set((view.newModels || []).map(low));
  /** @type {[string, string][]} */
  const same = Object.entries(info.sameAs || {});
  const chat = families.filter((/** @type {any} */ f) => f.kind !== "other");
  const alias = new Set(same.filter(([, row]) => chat.some((/** @type {any} */ f) => f.members.some((/** @type {any} */ x) => low(x.name) === low(row)))).map(([name]) => low(name)));
  return chat.filter((/** @type {any} */ f) => !f.members.every((/** @type {any} */ x) => alias.has(low(x.name)))).map((/** @type {any} */ f) => {
    // A name only a route spells is always offered: nothing here takes it out.
    const own = f.members.filter((/** @type {any} */ x) => x.source !== "route").map((/** @type {any} */ x) => ({ name: String(x.name), id: String(x.id) }));
    const names = [...own.map((/** @type {Model["own"][number]} */ x) => x.name), ...same.filter(([, row]) => own.some((/** @type {Model["own"][number]} */ x) => low(x.name) === low(row))).map(([name]) => name)];
    const shown = !names.length || names.some((n) => !out.has(low(n)));
    return { name: String(f.label || f.name), note: String(f.note || ""), own, names, partly: shown && partlyOut(own, out), ids: f.members.map((/** @type {any} */ x) => x.id), shown, fresh: !shown && names.every((n) => fresh.has(low(n))) };
  });
}

/**
 * The command. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r @param {string} id  the agent @param {string[]} words  after it
 */
export async function runAgentModels(client, r, id, words) {
  const [act = "", ...rest] = words;
  if (act && !["show", "hide", "copy"].includes(act)) throw new CliError(`filament ${AGENT_MODELS_USAGE}`, EXIT.usage);
  if (act && !rest.length) throw new CliError(act === "copy" ? "copy takes another account of the agent: filament agents lists them" : `${act} takes a model, several with commas, or all`, EXIT.usage);
  const row = await accountOf(client, id, { account: accountFlag(r.flags), term: r.term });
  const list = await client.get("/upstreams");
  const viewOf = (/** @type {string} */ upstream) => (list.upstreams || []).find((/** @type {any} */ u) => u.id === upstream);
  const view = viewOf(row.upstream);
  if (!view) throw new CliError(`${row.name} has no list of models here`, EXIT.failed);
  const infos = (await client.get("/models")).upstreams || {};
  const models = await modelsOf(client, view, infos[view.id] || {});
  const typed = `${id}${accountFlag(r.flags) ? ` --account ${accountWord(row)}` : ""}`;
  const answer = (/** @type {Model[]} */ all, /** @type {string[]} */ lines) => ({ lines, json: { upstream: view.id, shown: all.filter((m) => m.shown).length, total: all.length, models: all.map((m) => ({ name: m.name, ...(m.note ? { note: m.note } : {}), names: m.names, ids: m.ids, shown: m.shown, ...(m.partly ? { partly: true } : {}), ...(m.fresh ? { new: true } : {}) })) } });
  if (!models.length) {
    const why = row.off === true ? `${row.name} is off: Settings › Coding agents turns it on, then it lists its models.` : `${row.name} has listed no model yet: filament agents check ${typed} asks it.`;
    if (act) throw new CliError(`${why} Nothing was changed.`, EXIT.failed);
    return answer([], [why]);
  }
  const count = (/** @type {Model[]} */ all) => `The pickers show ${all.filter((m) => m.shown).length} of ${all.length} model${all.length === 1 ? "" : "s"} of ${row.name}`;
  if (!act) return answer(models, [table([["SHOWN", "MODEL", "NAME", ""], ...models.map((m) => [m.partly ? "in part" : m.shown ? "yes" : m.fresh ? "no, new" : "no", m.name, m.names[0] || m.ids[0], m.note])]), "", `${count(models)}.${models.some((m) => m.fresh) ? ` New: it came since the list was last changed; filament agents models ${typed} show <model> adds it.` : ""}`]);

  const out = new Map((view.hiddenModels || []).map((/** @type {string} */ n) => [low(n), n]));
  const put = (/** @type {string} */ n, /** @type {boolean} */ isOut) => void (isOut ? out.set(low(n), out.get(low(n)) || n) : out.delete(low(n)));
  /** @type {Record<string, any>} */
  const more = {};
  if (act === "copy") {
    const from = await accountOf(client, row.agent || id, { account: rest.join(" "), term: r.term });
    const there = viewOf(from.upstream);
    if (!there || from.upstream === view.id) throw new CliError(`copy takes another account of the agent than ${accountLabel(row)}`, EXIT.usage);
    const info = infos[there.id] || {};
    const has = new Set([...(info.listed || []), ...(info.keyed || []), ...(there.models || [])].map(low));
    if (!has.size) throw new CliError(`${from.name} has listed no model yet, so there is nothing to copy: filament agents check ${row.agent || id} --account ${accountWord(from)} asks it`, EXIT.failed);
    const outThere = new Set((there.hiddenModels || []).map(low));
    for (const m of models) {
      const known = m.names.filter((n) => has.has(low(n)));
      // A model the other account does not have stays as it is here.
      if (known.length) for (const n of m.names) put(n, has.has(low(n)) ? outThere.has(low(n)) : known.every((x) => outThere.has(low(x))));
    }
    const here = new Set([...models.flatMap((m) => m.names), ...(view.models || [])].map(low));
    const typedThere = (there.models || []).filter((/** @type {string} */ n) => !here.has(low(n)));
    if (typedThere.length) more.models = [...(view.models || []), ...typedThere];
    for (const n of typedThere) put(n, outThere.has(low(n)));
  } else {
    const wanted = rest.join(" ");
    /** @type {{ model: Model, names: string[] }[]} */
    const picked = low(wanted) === "all" ? models.map((model) => ({ model, names: model.names })) : listOf(wanted).flatMap((word) => {
      const whole = models.filter((m) => named(word, m.name, m.names[0] ?? "", m.ids[0]));
      if (whole.length) return whole.map((model) => ({ model, names: model.names }));
      // An id of one of its levels, or another name of it.
      const parts = models.flatMap((model) => {
        const one = model.own.length > 1 && model.own.find((x) => named(word, x.name, x.id));
        return one ? [{ model, names: [one.name] }] : named(word, ...model.names, ...model.ids) ? [{ model, names: model.names }] : [];
      });
      if (!parts.length) throw new CliError(`${row.name} lists no model "${word}": filament agents models ${typed} lists them. Nothing was changed.`, EXIT.usage);
      return parts;
    });
    const fixed = picked.filter((p) => !p.model.names.length);
    if (act === "hide" && fixed.length && picked.length === fixed.length) throw new CliError(`${fixed.map((p) => p.model.name).join(", ")}: a route names it, so the pickers always offer it`, EXIT.usage);
    for (const p of picked) for (const n of p.names) put(n, act === "hide");
  }
  // With none left out, whole or in part, the list follows its agent again, the models to come with it.
  const left = models.some((m) => m.names.length && (m.names.every((n) => out.has(low(n))) || partlyOut(m.own, out))) || (more.models || []).some((/** @type {string} */ n) => out.has(low(n)));
  /** @type {any} */
  const done = await client.patch(`/upstreams/${encodeURIComponent(view.id)}`, { hiddenModels: left ? [...out.values()] : [], ...more, base: list.version ?? null });
  const now = await modelsOf(client, done.upstream || view, infos[view.id] || {});
  return answer(now, [`${count(now)}: ${now.filter((m) => m.shown).map((m) => (m.partly ? `${m.name} (in part)` : m.name)).join(", ") || "none"}.${left ? "" : " Its new ones show as they come."}`]);
}
