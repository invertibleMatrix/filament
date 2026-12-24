// @ts-check
import { CliError } from "./client.js";
import { askYes } from "./ask.js";

/** @param {any} models */
export function learningWords(models) {
  const saved = models.summarizer;
  if (models.enabled === false) return `Memory is off. Your saved learning choice is ${saved || "automatic"}.`;
  if (saved === "off") return "Learning is off. Chat history remains available.";
  if (saved && saved !== "auto") return models.now
    ? `Memory learns with ${models.now}.`
    : `Learning paused for ${saved}. ${models.whyNone || "The model is unavailable."} Your choice is saved.`;
  return models.now
    ? `Automatic learning uses eligible providers for each chat. Outside a chat, Memory uses ${models.now}.`
    : `Automatic learning has no model yet. ${models.whyNone || "Run filament memory models to see your choices."}`;
}

/** @param {any} client */
export async function learningModels(client) {
  const result = await client.get("/models?all=1&memory=1");
  return (result.models || []).flatMap((/** @type {any} */ m) => m.memory ? [{ id: m.id, ...m.memory }] : []);
}

/** @param {any} model */
export function modelWords(model) {
  const quota = model.agents.length ? ` Uses ${model.agents.join(", ")} quota and may incur charges.`
    : model.kind === "local-provider" && model.destinations.length === 1 ? " Local server." : " Provider charges may apply.";
  return `${model.id} sends chat text to ${model.destinations.join(", ")}.${quota}`;
}

/** @param {import("./flows.js").Ctx} ctx @param {string} name */
export async function setLearningModel({ client, term, out, flags }, name) {
  const body = { summarizer: name };
  if (name !== "off" && name !== "auto") {
    const { target } = await client.get(`/memory/models?preview=${encodeURIComponent(name)}`);
    if (!target?.destinations?.length || target.problem)
      throw new CliError(target?.problem || "Cannot verify this model’s destination. Check the running Filament version.");
    if ((target.agents.length || target.destinations.length > 1) && flags.yes !== true) {
      const review = { id: name, ...target };
      if (!term.tty || flags.json === true) {
        out(flags.json === true ? JSON.stringify({ needsPerson: true, ...review })
          : modelWords(review) + " Run again with --yes to approve this use.");
        return null;
      }
      out(modelWords(review));
      if (!await askYes(term, "Use this model for Memory?", { fallback: false })) return null;
    }
    body.reviewed = target;
  }
  const { models, enabled } = await client.post("/memory/models", body);
  return { ...models, enabled };
}

/**
 * What memory holds: for every project, and of the one asked for, or of each (`all`). Each claim names its project, null
 * where it holds in every one; `more`: how many a long list leaves out.
 * @param {any} client @param {{ project?: { id: string } | null, all?: boolean }} o @returns {Promise<{ claims: any[], more: number }>}
 */
export async function heldClaims(client, { project = null, all = false }) {
  /** @type {any[]} */
  const scopes = (await client.get("/memory/claims/scopes")).scopes || [];
  const asked = scopes.filter((s) => s.claims && (all || s.project === (project?.id ?? null) || s.project === null));
  const lists = await Promise.all(asked.map(async (s) => {
    const { claims = [], more = 0 } = await client.get(`/memory/claims?limit=1000${s.project ? `&project=${encodeURIComponent(s.project)}` : ""}`);
    return { more, claims: claims.map((/** @type {any} */ c) => ({ ...c, project: s.project ? { id: s.project, name: s.name, folder: s.cwd ?? null } : null })) };
  }));
  return { claims: lists.flatMap((l) => l.claims), more: lists.reduce((n, l) => n + l.more, 0) };
}

/** What memory asks the person, in any project. @param {any} client @returns {Promise<any[]>} */
export async function openQuestions(client) {
  /** @type {any[]} */
  const scopes = (await client.get("/memory/claims/scopes")).scopes || [];
  const lists = await Promise.all(scopes.filter((s) => s.claims || s.project === null).map((s) => client.get(`/memory/inbox${s.project ? `?project=${encodeURIComponent(s.project)}` : ""}`)));
  return [...new Map(lists.flatMap((l) => l.questions || []).map((/** @type {any} */ q) => [q.id, q])).values()];
}

/** A question of memory's as a line's cells: its id, what a yes does, about which words, why. @param {any} q */
export const questionCells = (q) => [q.id, q.proposal?.action || q.kind, String(q.proposal?.text || q.claims?.[0]?.text || "").replace(/\s+/g, " "), q.reason || ""];

/** One claim as a line's cells: its id, whose word it is, where it holds, its words. @param {any} c */
export const claimCells = (c) => [c.id, c.trust, c.project?.name || "every project", String(c.text).replace(/\s+/g, " ")];
