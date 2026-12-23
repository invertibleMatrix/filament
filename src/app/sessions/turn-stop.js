// @ts-check
// A chat's running turn stopped as the page's Stop stops it (http/admin/sessions.js `stopChat`, BUG-06): the run at
// work under the turn takes the stop steer, and the loop ends the turn stopped, in its words, its work archived. A turn
// with none under it yet, still composing, is cancelled by its caller. One door for the page's Stop, its Stop of a
// chat's run, a flow's stop of a box's chat (the sessions service's `cancelTurn`) and Traffic's cancel row on a chat
// turn's request, each followed by the same after-stop (`afterStop`).

/**
 * @typedef {{ runningIn?: (chainId: string) => any[], getRun?: (id: string) => any,
 *   steer?: (id: string, o: any) => { ok: boolean }, force?: (id: string, o: any) => { ok: boolean } }} Runs
 * @typedef {{ memory?: { markLastStop?: (chainId: string, by: string) => unknown } | null,
 *   sessions?: { holdGoal?: (chainId: string, kind: "stopped") => unknown, idleStop?: (chainId: string) => unknown } | null,
 *   comeBack?: (chainId: string) => unknown, wakes?: { stop?: (chainId: string) => unknown } | null,
 *   waitsMoved?: (chainId: string) => unknown, endAgents?: (chainId: string, from: string) => unknown }} AfterStopParts
 */

/**
 * What follows every deliberate stop of a chat's turn, whoever's act: the person's, the agent's that drives its flow, or
 * Filament's own (FO-D50). Filament starts no turn of its own there until a newer one begins, and a driving goal halts
 * until `/goal go`. The come-back its agent set, Filament's check-in on its running commands and its try again at a
 * woken turn that failed are dropped, its sub-agents at work end with it where the chat says so (`endAgents`,
 * `subagents.stopWithTurn`), and what it waits on of its threads is said again. `from`: whose stop it was, as its steer
 * says it (`stopRuns`).
 * @param {string} chainId @param {string} from @param {AfterStopParts} parts
 */
export function afterStop(chainId, from, { memory, sessions, comeBack, wakes, endAgents, waitsMoved }) {
  memory?.markLastStop?.(chainId, from);
  sessions?.holdGoal?.(chainId, "stopped");
  comeBack?.(chainId);
  sessions?.idleStop?.(chainId);
  wakes?.stop?.(chainId);
  endAgents?.(chainId, from);
  waitsMoved?.(chainId);
}

/**
 * The chat whose own turn a run is: a chat Filament runs, never a sub-agent's run, nor a client's chat, whose stop of a
 * run Filament runs for its request ends that run alone. "" where none.
 * @param {string} runId @param {{ runs?: Runs | null, archive?: { chainHead?: (id: string) => any } | null }} parts
 */
export const ownTurnChat = (runId, { runs, archive }) => {
  const meta = runs?.getRun?.(runId)?.meta;
  const chat = meta?.chain && !meta.subagent ? String(meta.chain) : "";
  return chat && archive?.chainHead?.(chat)?.native ? chat : "";
};

/**
 * The runs of a chat's turn the harness holds: the one its request names, else the session's running turns that are
 * the harness's own requests (`api: "session"`), never an outside client's run in the session.
 * @param {string} chainId @param {string | null | undefined} requestId
 * @param {{ runs?: Runs | null, usage?: { byId?: Map<string, any> } | null }} parts
 * @returns {string[]}
 */
export const heldRuns = (chainId, requestId, { runs, usage }) =>
  requestId ? [requestId] : (runs?.runningIn?.(chainId) || []).filter((m) => usage?.byId?.get(m.id)?.api === "session").map((m) => m.id);

/**
 * Each run stopped as the page's Stop stops it: the stop steer, or a Force stop. `loops`: only the agent loop's turn
 * takes it, a coding agent's turn being cancelled as its own. → the runs that took it.
 * @param {string[]} ids @param {Runs | null | undefined} runs
 * @param {{ force?: boolean, from?: string, loops?: boolean }} [o]
 */
export const stopRuns = (ids, runs, { force = false, from = "harness", loops = false } = {}) =>
  ids.filter((id) => (!loops || runs?.getRun?.(id)?.kind === "agent-turn") && (force ? runs?.force?.(id, { from }) : runs?.steer?.(id, { kind: "stop", text: "", from }))?.ok === true);
