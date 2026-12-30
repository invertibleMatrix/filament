// @ts-check
// A sub-agent that waits for an answer about its Codex account: where its thread can go, the models it may run on
// instead, and what is next on the way that is chosen — for the page's card (conversation/worker-choice.js) and the
// phone's app. Pure: whoever draws it asks its machine and says what came of it.
import { accountName, accountState, offered } from "../../lib/accounts.js";
import { pickable, prettyModel, priceLine } from "./families.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./families.js").Family} Family */
/** `private`: a folder of Codex's own; `share`: its own, in its app's list; `other`: another model. @typedef {"private" | "share" | "other"} WorkerWay */
/** @typedef {{ kind: string, account: string, upstream: string, model: string, state: string }} HeldWorker */
/** A model it could run on, and where its thread would go there. @typedef {{ id: string, upstream: string, history: string | null, price: string }} WorkerModel */
/** What its machine says of that before it starts. @typedef {{ model: string, account: string, upstream: string, history: string | null, version: string, chatChanged?: boolean }} WorkerPreview */
/**
 * What is next: it can start on `on`, once its machine said how that stands; someone signs in to `upstream` first; the
 * account's sub-agents are let show in its app first; or nothing can be done now, as `note` says.
 * @typedef {{ does: "start", on: WorkerModel } | { does: "sign-in", upstream: string, label: string, note: string } | { does: "share", row: AgentRow, label: string } | { does: null, label: string, note: string }} WorkerNext
 */

/** @type {readonly WorkerWay[]} */
export const WORKER_WAYS = Object.freeze(/** @type {const} */ (["private", "share", "other"]));
/** @param {{ kind: string }} worker */
export const workerRole = ({ kind }) => kind.charAt(0).toUpperCase() + kind.slice(1);
/** @param {{ account: string }} worker */
export const workerAccount = ({ account }) => (account === "Codex" ? "Codex" : "Codex · " + account);
export const WORKER_REMEMBER = "Use this answer for every sub-agent on ";
/** Asked before an account's sub-agents show in its app. @param {AgentRow} row */
export const shareWorkersAsk = (row) => ({
  title: "Show sub-agents in the Codex app?",
  description: `Sub-agents of every chat on ${accountName(row)} then start with no question, and their threads show in the Codex app's list. You can stop this later in Settings › Coding agents; threads already there stay.`,
  confirmLabel: "Show sub-agents",
});

/** The models it may run on instead: of an account whose threads go nowhere unasked. @param {HeldWorker} worker @param {AgentRow[]} rows @param {Family[]} families @returns {WorkerModel[]} */
function modelsFor(worker, rows, families) {
  const accounts = new Map(rows.map((r) => [r.upstream, r]));
  return pickable(families).flatMap((f) => {
    const row = accounts.get(f.upstream);
    if (f.noTools || f.onMachine || row?.off || row?.workerHistory === "blocked") return [];
    if (f.codingAgent && (!row || !offered(rows, f.upstream))) return [];
    if (row?.type === "codex" && (!row.workerHistory || accountState(row) !== "in")) return [];
    return f.members.map(({ id }) => ({ id, history: row?.workerHistory ?? null, upstream: f.upstream, price: priceLine(f) }));
  }).filter((m) => m.id !== worker.model);
}

/** What a model picker lists of those alone. @param {readonly WorkerModel[]} models @param {Family[]} families @returns {Family[]} */
export function workerFamilies(models, families) {
  const ids = new Set(models.map((m) => m.id));
  return families.map((f) => ({ ...f, members: f.members.filter((m) => ids.has(m.id)) })).filter((f) => f.members.length);
}

/**
 * @param {HeldWorker} worker @param {{ accounts: AgentRow[], families: Family[] }} book
 * @param {{ way: WorkerWay, model?: string, busy?: boolean }} chosen  `busy`: its answer is on its way
 */
export function workerWays(worker, { accounts, families }, { way, model = "", busy = false }) {
  const origin = accounts.find((r) => r.upstream === worker.upstream);
  const shared = origin?.workerHistory === "shared";
  const own = origin?.workerHistory === "separate";
  const models = way === "other" ? modelsFor(worker, accounts, families) : [];
  const pick = models.find((m) => m.id === model) || models[0] || null;
  /** @param {"shared" | "separate"} history @returns {WorkerNext} */
  const here = (history) => ({ does: "start", on: { id: worker.model, upstream: worker.upstream, history, price: "" } });
  const none = (label = "Account unavailable", note = "") => ({ does: null, label, note });
  /** @returns {WorkerNext} */
  const next = () => {
    if (worker.state !== "waiting" || busy)
      return worker.state === "paused" ? none("Paused", "Resume the turn to choose a model.") : none("Please wait…", "Checking the account…");
    if (way === "other") return pick ? { does: "start", on: pick } : none("No other model available");
    if (origin && accountState(origin) !== "in") return { does: "sign-in", upstream: origin.upstream, label: origin.signingIn ? "Resume sign-in" : "Sign in to " + accountName(origin), note: "" };
    if (way === "share") return shared ? here("shared") : origin?.workerHistory === "blocked" ? { does: "share", row: origin, label: "Review sharing…" } : none();
    if (own) return here("separate");
    return origin ? { does: "sign-in", upstream: origin.upstream, label: "Sign in…", note: "The Codex app stays signed in, with its own threads. Then start the sub-agent here." } : none();
  };
  return {
    lead: `${own ? "" : "Codex runs from its app's own folder here. "}Where should this sub-agent's thread go?`,
    ways: [
      { id: /** @type {const} */ ("private"), label: "Keep it out of the Codex app", hint: own ? "Codex has a folder of its own now" : "sign in once more: Codex gets a folder of its own, for every chat", best: true },
      { id: /** @type {const} */ ("share"), label: "Show it in the Codex app", hint: shared ? "sub-agents show in its list" : "sub-agents of every chat show in its list; asked once more", best: false },
      { id: /** @type {const} */ ("other"), label: "Use another model", hint: "for this sub-agent alone; your chat keeps its model", best: false },
    ],
    models, pick, next: next(),
  };
}

/** What its machine says of a start there, in words. It throws where that is not what was asked about any more. @param {WorkerPreview} target @param {WorkerModel} on */
export function previewWords(target, { id, upstream, history, price }) {
  if (target.model !== id || !target.version || target.upstream !== upstream || target.history !== history)
    throw new Error("The account changed. Check the profile again.");
  return [target.chatChanged ? "The chat has newer messages. Review them before starting." : "", "Runs on " + target.account, prettyModel(target.model) || target.model, target.history === "shared" ? "shown in the Codex app" : "",
    price && price !== "Coding agent" ? price : "account charges may apply"].filter(Boolean).join(" · ");
}
/** @param {{ kind: string }} worker @param {{ account: string, model: string } | null} choice  what it runs on; null for one that was cancelled */
export const workerAnswered = (worker, choice) => (choice ? workerRole(worker) + " started on " + choice.account + " · " + choice.model : workerRole(worker) + " cancelled");
