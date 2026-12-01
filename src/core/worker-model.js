// @ts-check
// Where a team's worker takes its model, in one order for the lead's lines and the Start's rows (GitHub issue #4: the
// Start said a team's workers ran on the chat's model, where their seats named models of their own). A model its lead
// names at its launch comes before all of it; where the lead names none, the first of these that names one:
// - its seat's: the model the team names for that member (services/teams.js, a member's `model`);
// - its crew's list, one for every worker of the team: the Brief's pick for it (`engine.teamWorkers`), else this
//   chat's own rows for the team's workers (`subagents.byTeam`), else the team's own models, its default
//   (app/agent/subagents.js `teamRows`) — a worker with no seat of its own takes the first of it with room, never its
//   card's;
// - this chat's own rows for its card (`subagents.byCard`);
// - its card's models;
// - this chat's list (`subagents.pool`), whose row that names no model is its lead's.
// app/agent/subagents.js reads it for the lead's lines (`modelsOf`) and the Start's rows (`seatsOf`); its launch keeps
// the same order, which test/worker-model.test.js holds it to. Pure.

/** @typedef {"seat" | "crew" | "chat-card" | "card" | "list"} WorkerFrom */

/**
 * Where one worker takes its model where its lead names none at its launch, and the models it takes the first of that
 * can run: its seat's one, this chat's rows for its card, its card's — none for its crew's list and this chat's, whose
 * seats its caller reads.
 * @param {{ seat?: string | null, crew?: boolean, chatCard?: readonly string[] | null, card?: readonly string[] | null }} o
 *   `seat`: the model the team names for it; `crew`: its crew's list holds a row; `chatCard`: this chat's rows for its
 *   card, by model; `card`: its card's models
 * @returns {{ from: WorkerFrom, models: string[] }}
 */
export function workerModel({ seat = null, crew = false, chatCard = null, card = null }) {
  if (seat) return { from: "seat", models: [seat] };
  if (crew) return { from: "crew", models: [] };
  if (chatCard?.length) return { from: "chat-card", models: [...chatCard] };
  if (card?.length) return { from: "card", models: [...card] };
  return { from: "list", models: [] };
}
