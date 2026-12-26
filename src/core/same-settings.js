// @ts-check
// Which settings are the same on all of a person's own machines (Settings › Machines, "The same on your machines"; the
// owner's word of 12-25: "Settings, skills, saved agents: yes. Folders, ports and limits stay each machine's own").
// How Filament and its agents behave goes. What a machine is stays there: its folders, ports, programs, keys and
// sign-ins, the models its accounts offer, what it stores and for how long, how much may run at once — and what agents
// may do there without asking, so no machine ever loosens another. test/same-sync.test.js holds every setting to
// one of the two sides.

/** Fields of the configuration, by their paths; one that ends in a dot names all beneath it. */
export const SAME_FIELDS = Object.freeze([
  "agentLoop.systemPrompt",
  "agentLoop.resultCapChars",
  "agentLoop.quietSteps",
  "agentLoop.treeSnapshots",
  "agentLoop.subagents.lineMost",
  "agentLoop.subagents.cache",
  "agentLoop.subagents.workspace",
  "alerts.failover",
  "alerts.degraded",
  "memory.autopilot.",
  "memory.aboutUser.",
  "memory.curator.enabled",
  "memory.curator.usesModel",
  "memory.curator.everyHours",
  "memory.commands.",
  "ui.view",
  "ui.developerMode",
  "ui.desk.overload",
  "ui.star.asked",
  "ui.community.card",
  "experimental.nameChats",
  "experimental.cardPrompt",
  "experimental.askHandoff",
  "experimental.askCompaction",
  "experimental.freshAfterCold",
  "experimental.idleCompaction",
  "experimental.cursorSdk",
  "sessions.resumeAfterRestart",
  "sessions.idleWakeMinutes",
  "sessions.commitTrailer",
  "codingAgents.autoUpdate",
  "rules.thinking.",
  "rules.effort.",
  "rules.autofit.",
  "rules.trim.",
  "rules.translate.",
  "rules.speed.",
  "rules.params.",
  "rules.cache.",
  "rules.tools.",
]);

/** What every new chat takes (`sessions.defaults`), by the names of its settings. `skills.on` goes a skill at a time. */
export const SAME_KNOBS = Object.freeze([
  "model.effort",
  "model.codexSpeed",
  "model.fast",
  "model.flex",
  "model.cacheTtl",
  "model.defaultCacheTtl",
  "model.window",
  "model.maxTokens",
  "model.thinking.budget",
  "model.thinking.keepInHistory",
  "loop.steerFork",
  "loop.treeSnapshots",
  "loop.resultCapChars",
  "loop.verify.readBackBeforeDone",
  "subagents.envelopes",
  "subagents.stopWithTurn",
  "subagents.worktree",
  "subagents.workspace",
  "context.carry",
  "context.results",
  "context.compaction.thresholdPercent",
  "context.compaction.most",
  "context.compaction.mode",
  "context.compaction.method",
  "context.compaction.instantTokens",
  "context.compaction.agent",
  "context.compaction.resumeQuestion",
  "context.compaction.changeQuestion",
  "context.compaction.writer",
  "context.view.stubChars",
  "context.view.foldImages",
  "memory.briefing",
  "memory.turnBlock",
  "memory.tools",
  "memory.turnTokens",
  "memory.minScore",
  "instructions.load",
  "instructions.session",
  "fork.transcript",
  "fork.results",
  "fork.worktree",
  "fork.settings",
]);
/** The skills on in every chat: each its own, so two machines' lists add up. */
export const SKILLS_KNOB = "skills.on";

/** Whether a field of the configuration is one of these. @param {string} path */
export const sameField = (path) => SAME_FIELDS.some((p) => (p.endsWith(".") ? path.startsWith(p) : p === path));
