// @ts-check
import { createHash } from "node:crypto";
import { flatten, harnessGlobalLayer } from "./session-settings.js";

/** @param {any} a @param {string} project */
export function scopeStamp(a, project) {
  const space = a.spaceOf(project);
  const p = a.getProject(project);
  return [project, p?.cwd, p?.first_seen, p?.settings_json, space, space && space !== project ? a.getProject(space)?.settings_json : null];
}

/** @param {unknown} value */
export const stamp = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Order the pair from where the chat is now to where it would go. After moving this is the reverse pair.
 * @param {any} a @param {any} cfg @param {any} chain @param {any} here @param {any} there */
export function moveStamp(a, cfg, chain, here, there, undo = false) {
  // Opening the chat marks it read. The page logs the move's own toast. Both survive without expiring Undo. What a
  // queued move waits for is no change of the chat.
  const { pageSaid, unread, unreadStays, pendingProjectMove, projectMoveOff, ...meta } = chain.meta;
  const settings = flatten(chain.settings);
  delete settings["display.unread"];
  delete settings["display.unreadStays"];
  if (undo) {
    delete meta.learnedThrough;
    delete meta.learnedAt;
    delete meta.lastLearn;
    return [
      stamp([chain.id, chain.key, chain.project_id, chain.model, chain.turns, chain.last_at, chain.state_json, meta,
        chain.title, chain.briefing, a.rewoundOf(chain.id), a.blocksFor(chain.id)]),
      stamp([settings, harnessGlobalLayer(cfg), scopeStamp(a, here.id), scopeStamp(a, there.id)]),
      stamp([here, there].map((p) => [p.cwd, p.resolvedCwd, p.identity])),
      stamp([a.undoItems(chain.id, here.id, false), a.undoItems(chain.id, there.id, true)]),
    ].join(".");
  }
  return stamp([
    chain.id, chain.key, chain.project_id, chain.model, chain.turns, chain.last_at, chain.state_json, meta, settings,
    chain.title, chain.briefing, a.rewoundOf(chain.id), a.blocksFor(chain.id), harnessGlobalLayer(cfg),
    ...[here, there].map((place) => [
      place.cwd, place.resolvedCwd, place.identity, scopeStamp(a, place.id), a.moveItems(chain.id, place.id),
    ]),
  ]);
}

/** Check the archive and settings without probing folders on a chat list read. Folder identity and
 * live activity are checked again at preview and apply. Old, single-part receipts need the folders.
 * @param {import("./memory/archive.js").Archive} a @param {any} cfg @param {string} id */
export function currentUndo(a, cfg, id) {
  const move = a.projectMove(id);
  if (!move || a.moveConflict(move.items, move.previous)) return null;
  if (!move.stamp.includes(".")) return move.receipt;
  const chain = a.getChain(id);
  const threads = a.threadsOf(id);
  if (!chain || a.projectArchived(move.previous) || threads.from || threads.started.length) return null;
  const before = move.stamp.split(".");
  const now = moveStamp(a, cfg, chain, { id: chain.project_id }, { id: move.previous }, true).split(".");
  return now.every((value, i) => i === 2 || value === before[i]) ? move.receipt : null;
}
