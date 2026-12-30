// What goes on for the open chat, as the desktop's status reads it (lib/status-words.js): its turn, a compaction, its
// plan, its agents and their commands, and what comes later. Pure.
import { yourAsk } from "../../../src/ui/harness/lib/agent-words.js";
import { turnNow } from "../../../src/ui/harness/lib/overview.js";
import { planOf } from "../../../src/ui/harness/lib/plan-state.js";
import { capsuleWords, openCounts, stillOpenRows, type StatusModel } from "../../../src/ui/harness/lib/status-words.js";
import type { Beside } from "./beside";
import type { Figures } from "./figures";
import type { Read } from "./reading";

export function runsOf({ turns, rest, live }: Pick<Read, "turns" | "rest" | "live">, { agents, commands, goal }: Beside, { agent, who }: Pick<Figures, "agent" | "who">, cwd: string): StatusModel {
  const turn = live && turns.findLast((one) => one.status === "streaming");
  const chat = { live: turn ? { turn, startedAt: live.startedAt } : null, turns };
  const rows: any[] = agents?.subagents ?? [];
  return {
    ...planOf(chat, null), turn: turnNow(chat), goal, cwd,
    compacting: rest.compacting ?? null, coder: agent ? { name: who, sentAt: live?.sentAt ?? null } : null,
    subagents: rows, subagentsQueued: Number(agents?.queued) || 0, agentTasks: rest.agentTasks?.length ? { who, tasks: rest.agentTasks } : null,
    commands: [...(commands ?? rest.commands ?? [])], nameOf: (id) => String(rows.find((row) => String(row.id) === id)?.description ?? ""),
    comeBack: rest.comeBack ?? null, idleWake: rest.idleWake ?? null, wakeAgain: rest.wakeAgain ?? null,
  };
}

const running = ({ subagents = [] }: StatusModel) => subagents.filter((row) => row.status === "running");
/** How many work for it beside its turn. */
export const besideTurn = (model: StatusModel) => running(model).length + (model.agentTasks?.tasks.length ?? 0) + (model.commands?.length ?? 0);
export function capsuleOf(model: StatusModel, now: number) {
  const at = running(model);
  return capsuleWords({
    turn: model.turn ?? null, compacting: model.compacting ?? null, working: at.length, asking: at.filter((row) => yourAsk(row.progress)).length,
    tasks: model.agentTasks?.tasks.length ?? 0, commands: model.commands?.length ?? 0, comeBack: model.comeBack, idleWake: model.idleWake, wakeAgain: model.wakeAgain,
    open: openCounts(stillOpenRows(model.subagents ?? [])), now,
  });
}
