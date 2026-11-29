// @ts-check
// A message Filament relays into an agent's turn while it works, in the words its model reads: under whose it is — the
// developer's, a team's lead's, the main agent's, Filament's own — with how many, to acknowledge before acting on them.
// One text for Filament's own loop, which carries them with a round's results (agent/loop.js), its workers' and leads'
// turns (app/agent-worker.js `workerNote`, app/agent-lead.js), and a coding agent with no way into its running turn,
// whose tail of Filament's next tool answer carries the developer's (app/acp-turn.js `deliver`) — so the parity judge
// reads the developer's words there as theirs (core/parity/harness.js `readingOf`).

export const STEERING_HEAD = "Message from the developer, relayed by Filament";
/** A team's worker hears its lead's messages apart from the developer's, in their own block (HarnessV3-AtHome P2). */
export const LEAD_HEAD = "Message from your team's lead, relayed by Filament";
/**
 * The same for a sub-agent, from the session's agent that launched it: a graph task's planner (HarnessV3-TaskGraph-v2
 * TG2-D20), and the letters of the agent that launched any other (letters.js, the owner's of 11-04).
 */
export const AGENT_HEAD = "Message from the main agent, relayed by Filament";
/**
 * The head of Filament's own block of words to a worker (`FILAMENT`, looks.js) — a stuck one sent to its lead
 * (HarnessV3-TaskGraph-v2 TG2-D59), why a call of a coding agent's was refused: neither the developer's nor its lead's.
 */
export const FILAMENT_HEAD = "Word from Filament, which runs this session and answers your permission requests";

/**
 * The messages relayed under `head`, a line each, as one block: how many came, and that the agent acknowledges what it
 * heard in its next reply before acting on it. @param {string} head @param {readonly string[]} lines
 */
export const relayedWords = (head, lines) =>
  `${head} (${lines.length} message${lines.length === 1 ? "" : "s"}). Acknowledge what you heard in your next reply before acting on it:\n${lines.map((l) => `- ${l}`).join("\n")}`;
