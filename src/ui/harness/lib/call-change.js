// @ts-check
// What one write or edit changed, read from its answers and said in words: git's snapshot of its round, or the call's own
// record. The desktop's edit cards (lib/diff-render.js) and the phone's ask by these and draw it, each its own way. Pure.

/**
 * A change as a card shows it: its lines added and removed, null where the numbers would not be the call's own; its
 * patch, "" where there is none to draw; the words under it, or in its place; and whether it is kept — a read that may
 * say more later is asked again.
 * @typedef {{ counts: [number, number] | null, patch: string, words: string[], kept: boolean }} ChangeSaid
 */
/** A call that is asked for its own change: its chat, its turn's number and its id; in an agent's thread, `agent`, the
 *  agent, and `n` its exchange. @typedef {{ chain: string, n: number, id: string, agent?: string }} CallAt */

/** Where a run's snapshots say what they hold of a file: of one round, or of all. @param {string} runId @param {string} path @param {number | null} [round] */
export const snapshotPath = (runId, path, round = null) =>
  `/api/runs/${encodeURIComponent(runId)}/changes?patch=1&path=${encodeURIComponent(path)}${round ? `&round=${round}` : ""}`;
/** Whether an answer for one round holds that round: one that took no snapshot is asked for whole. @param {any} j @param {number} round */
export const holdsRound = (j, round) => (j?.rounds || []).some((/** @type {any} */ x) => x.round === round);
/** Where a call says what it changed itself. @param {CallAt} call */
export const callChangePath = (call) =>
  call.agent
    ? `/api/sessions/${encodeURIComponent(call.chain)}/subagents/${encodeURIComponent(call.agent)}/calls/${encodeURIComponent(call.id)}/change`
    : `/api/sessions/${encodeURIComponent(call.chain)}/turns/${call.n}/calls/${encodeURIComponent(call.id)}/change`;

/**
 * A file's change from its run's snapshots (`/api/runs/:id/changes`): its counts (null when they would not be its own
 * round's), its patch, and whether it is kept — what the call's own round says will not change; a read that held no
 * entry for that round (its snapshot not landed yet, or the call's round unknown) is asked again. No patch and no words
 * where the snapshot holds nothing of the file.
 * @param {any} j @param {string} path @param {number | null} round @returns {ChangeSaid}
 */
export function snapshotSaid(j, path, round) {
  if (!j) return { counts: null, patch: "", words: [], kept: false };
  const all = j.rounds || [];
  // The card names the file as its call did — relative to the folder, or absolute, Windows' way too; the answer as git
  // does in its place.
  const slashed = (/** @type {string} */ s) => String(s || "").replace(/\\/g, "/");
  const named = slashed(path);
  const same = (/** @type {any} */ f) => {
    const p = slashed(f.path);
    return p === named || p.endsWith("/" + named) || named.endsWith("/" + p);
  };
  const own = round ? all.filter((/** @type {any} */ x) => x.round === round) : [];
  const kept = own.length > 0;
  const file = (own.length ? own : all).flatMap((/** @type {any} */ x) => x.files || []).find(same);
  if (!file) return { counts: null, patch: "", words: [], kept };
  // The chip's +N −M are this call's own change: its round's entry — or, the call's round unknown, the one round that
  // touched the file. Never another round's numbers under the chip's "this round" (the UI/UX review, 2026-09-30);
  // the diff below may still fall back to the file's nearest patch.
  const mine = own.length > 0 || (!round && all.filter((/** @type {any} */ x) => (x.files || []).some(same)).length === 1);
  /** @type {[number, number] | null} */
  const counts = !file.binary && mine ? [Number(file.added) || 0, Number(file.removed) || 0] : null;
  if (file.binary) return { counts, patch: "", words: ["Binary file — no inline preview."], kept };
  if (!file.patch) return { counts, patch: "", words: ["No patch recorded for this file."], kept };
  return { counts, patch: String(file.patch), words: file.truncated ? ["Patch clipped by the backend."] : [], kept };
}

/** What a card says where its call's change cannot be drawn, by the server's `why` (HarnessV4_Four_Plan FO-D6). */
const NO_CALL_CHANGE = Object.freeze({
  later: "Not in the turn's record yet: it shows once the turn has written it.",
  absent: "This call is not in the turn's record: a helper's call is kept with the helper.",
  none: "This call's record holds no change: its agent named the file alone.",
});
/** The same, for a call in an agent's thread: its conversation is its record. */
const NO_AGENT_CALL_CHANGE = Object.freeze({
  later: "Not in its record yet: it shows once its run has written it.",
  absent: "This call is not in its record: its conversation is kept no more (a restart, or a thread let go).",
  none: NO_CALL_CHANGE.none,
});

/**
 * A change as its call made it (HarnessV4_Four_Plan E22), for a file git's snapshot holds nothing of: an edit's
 * replaced text and its replacement, a write's text with what the file held before not kept (FO-D5, no counts). Where
 * nothing can be drawn it says why (FO-D6). Kept, but for a call the running turn has not written yet, and a read that
 * failed. @param {{ ok: boolean, status: number, json: any }} answer @param {boolean} [agent]  the call is an agent's
 * @returns {ChangeSaid}
 */
export function callChangeSaid({ ok, status, json }, agent = false) {
  const j = json || {};
  if (!ok) {
    const why = /** @type {keyof typeof NO_CALL_CHANGE} */ (String(j.why || ""));
    const words = (agent ? NO_AGENT_CALL_CHANGE : NO_CALL_CHANGE)[why];
    if (status === 404 && words) return { counts: null, patch: "", words: [words], kept: why !== "later" };
    return { counts: null, patch: "", words: [`The change could not be read${j.error ? `: ${j.error}` : ""}.`], kept: false };
  }
  /** @type {[number, number] | null} */
  const counts = j.wrote ? null : [Number(j.added) || 0, Number(j.removed) || 0];
  if (!j.patch) return { counts, patch: "", words: [j.wrote ? "The call wrote an empty file." : "The call changed nothing."], kept: true };
  const words = [
    j.omitted > 0 ? `${Number(j.omitted).toLocaleString()} more line${j.omitted === 1 ? "" : "s"} not shown.` : "",
    j.wrote ? "The text the call wrote: what the file held before is not kept." : "",
    j.every ? "Each place the text stood was replaced." : "",
  ].filter(Boolean);
  return { counts, patch: String(j.patch), words, kept: true };
}
