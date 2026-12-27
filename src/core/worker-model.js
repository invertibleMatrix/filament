// @ts-check
// Where a worker takes its model, in one order for launches, previews, and seats (GitHub issue #4). A model named
// explicitly at launch comes before all of it; where the launch names none, the first of these that names one:
// - this chat's per-card override (`chatCard`: `subagents.byCard[tag]`);
// - this chat's own worker list (`chatPool`: `subagents.pool` explicitly set at the session layer);
// - for a thread, the same two of the nearest chat above it that holds one (`leadCard`, `leadPool`: app/lead-lists.js);
// - active orchestrator's per-card override (`metaCard`: `meta.workers.byCard[tag]`);
// - active orchestrator's default worker list (`metaWorkers`: `meta.workers.models`);
// - the worker card's own models (`card`);
// - project/global `subagents.pool`, falling back to the chat's live backing model (`list`).
// An agent someone made with models of its own (`own`: a saved one, a pack's, a plugin's) is that agent on those models:
// the lists for all workers name none for it, and only the rows set for that very agent come before its card's (the
// owner's of 12-27: @neon, saved on Gemini, ran on Opus, the model the chat's list gave its workers).
// app/agent/subagents.js reads it for launches (`workerListFor`), failure retries (`freshWords`) and `selfModel`, which test/orchestrator-runtime.test.js holds it to. Pure.

/** @typedef {"chat-card" | "chat-pool" | "lead-card" | "lead-pool" | "meta-card" | "meta-workers" | "card" | "list"} WorkerFrom */

/**
 * Where one worker takes its model when its launch names none, in priority order:
 * 1. This chat's per-card override (`chatCard`: `subagents.byCard[tag]`)
 * 2. This chat's own worker list (`chatPool`: `subagents.pool` explicitly set at session layer)
 * 3. For a thread, the per-card override of the chats above it (`leadCard`)
 * 4. For a thread, the worker list of the chats above it (`leadPool`)
 * 5. Active Orchestrator's per-card override (`metaCard`: `meta.workers.byCard[tag]`)
 * 6. Active Orchestrator's default worker list (`metaWorkers`: `meta.workers.models`)
 * 7. Worker card's own models (`card`)
 * 8. Project/global `subagents.pool` / chat's live backing model (`list`)
 * With `own`, 2, 4 and 6 are passed: those lists are for workers whose card says no model of its own.
 * @param {{ own?: boolean, chatCard?: readonly string[] | null, chatPool?: readonly string[] | null, leadCard?: readonly string[] | null, leadPool?: readonly string[] | null, metaCard?: readonly string[] | null, metaWorkers?: readonly string[] | null, card?: readonly string[] | null }} o
 * @returns {{ from: WorkerFrom, models: string[] }}
 */
export function workerModel({ chatCard = null, chatPool = null, leadCard = null, leadPool = null, metaCard = null, metaWorkers = null, card = null, own = false }) {
  const list = own && !!card?.length ? null : { chatPool, leadPool, metaWorkers };
  if (chatCard?.length) return { from: "chat-card", models: [...chatCard] };
  if (list?.chatPool?.length) return { from: "chat-pool", models: [...list.chatPool] };
  if (leadCard?.length) return { from: "lead-card", models: [...leadCard] };
  if (list?.leadPool?.length) return { from: "lead-pool", models: [...list.leadPool] };
  if (metaCard?.length) return { from: "meta-card", models: [...metaCard] };
  if (list?.metaWorkers?.length) return { from: "meta-workers", models: [...list.metaWorkers] };
  if (card?.length) return { from: "card", models: [...card] };
  return { from: "list", models: [] };
}
