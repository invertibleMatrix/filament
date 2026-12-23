// @ts-check
// A chat that came from another machine, taken up on this one (Continue on another machine): as a start takes up the
// chats that were here (server.js `openMemory`), what this one is owed is given back to it — what waits untold for its
// agent, its come-back and its idle check-in armed at their times, a driving goal's round, a first reply it owes —,
// and its task graph and workflows are settled as a restart settles them: what no agent works on any more says so, and a
// card that would have answered itself waits for the person. None of it wakes the chat: it rests until a turn begins
// in it here, or in one that came with it (sessions/service.js `notByItself`), and that turn carries what came.
import { restoreOwed } from "./owed-wakes.js";

/** Why a come-back is late whose time came while its chat was on its way. */
const ON_ITS_WAY = "this chat was on its way to another machine";

/**
 * → `arrived(chainId)`, told of a chat as it is settled here (chat-package.js), and again where its settling is asked
 * again: what it is owed is taken up once (`arrived.due`), and no turn begins in it before. Each part is taken up by
 * itself; one that fails is logged, and the next start takes it up.
 * @param {{ archive: () => import("../../services/memory/archive.js").Archive, memory: { chatArrived: (chainId: string) => void }, forgetAgents: (chainId: string) => void,
 *   kept: (chainId: string) => import("./owed-wakes.js").KeptOwed[], graphs: { reconcile: (only: string) => unknown }, flows: () => { reconcile: (only: string) => unknown },
 *   threads: () => { reconcile: (only: string) => unknown } | null,
 *   keepComeBack: (chainId: string, c: import("./owed-wakes.js").KeptComeBack, why: string) => "armed" | "due" | null,
 *   give: Omit<Parameters<typeof restoreOwed>[1], "keepComeBack">, log?: (level: string, msg: string) => void }} o
 *   `forgetAgents`: has each coding agent let go of a session it kept of the chat from before, which missed what ran
 *   elsewhere; `kept`: what a chat's meta says it is owed; `give`: what gives each part back
 */
export function createChatArrival({ archive, memory, forgetAgents, kept, graphs, flows, threads, keepComeBack, give, log = () => {} }) {
  return (/** @type {string} */ chainId) => {
    /** @param {string} what @param {() => unknown} take */
    const part = (what, take) => {
      try {
        take();
      } catch (/** @type {any} */ e) {
        log("warn", `sessions: ${chainId} came from another machine, and ${what} could not be taken up (${e?.message || e}): the next start takes it up`);
      }
    };
    part("its memories", () => memory.chatArrived(chainId));
    const came = () => archive().metaOf(chainId, ["arrived"])?.arrived;
    if (!came()?.due) return;
    part("its agents' own sessions", () => forgetAgents(chainId));
    part("what it is owed", () => restoreOwed(kept(chainId), { ...give, keepComeBack: (id, c) => keepComeBack(id, c, ON_ITS_WAY), log }));
    part("its task graph", () => graphs.reconcile(chainId));
    part("its workflows", () => flows().reconcile(chainId));
    part("the reply it owes", () => threads()?.reconcile(chainId));
    // Whole here: a turn may begin in it from now on (service.js `turn`).
    archive().mergeMeta(chainId, { arrived: { ...came(), due: undefined } });
  };
}
