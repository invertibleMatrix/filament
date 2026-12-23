// @ts-check
// The loop's system prompt, assembled in one place (HarnessV3-NewTask NT-D6): the loop's prompt — its sections and the
// session's Environment (HarnessV3-SystemPrompt) — then the instruction files and the session's text, the skills
// catalogue and the plugins on (a line each), and after them the request's own system text (memory's briefing and the
// goal) as a block of its own (`systemSent`) — a skill the newest message calls as $<name> or /<name> rides that message (turn.js), never this prompt. The loop sends it; the New Task
// board weighs it before the session exists — one function, so the figure the board shows is the one the loop's first
// request carries.
import { parallelSetting } from "../../services/memory/prompt-settings.js";
import { PROMPT, systemPromptFor, wordsFor } from "./prompt.js";
import { instructionsBlock } from "./instructions.js";
import { environmentText } from "./environment.js";
import { SKILL_TOOL_NAME, loadSkills, skillsSections } from "./skills.js";
import { cardSkillsText } from "./card-skills.js";
import { isEffortMark } from "../../core/effort-marks.js";

/**
 * The system prompt a loop turn sends, and the parts it is made of. `doc` null (a fork, which runs on the main agent's
 * furniture as it was sent, or a request riding no document) reads no instruction file and no skill. A sub-agent
 * (`host`) never carries the operator's overlay. `environment` is the session's frozen capture (null
 * leaves the section out); `model` and `window` are the turn's, named in it. `graph`: the session's task graph is on
 * (HarnessV3-TaskGraph), and the prompt has its section; a sub-agent doing one of its tasks (its host's `task`) — or
 * reviewing one's change — is told how its report ends it. `withoutMcp` is the same text without the sentence naming
 * the MCP servers — what they add to the prompt, for `/autofit` (HarnessV3-Tools TL-D22).
 * @param {{ cfg: any, doc: any, root: string, readerModel?: string, off?: readonly string[],
 *   web?: { fetch?: boolean, search?: boolean } | null, mcp?: readonly { name: string, tools?: number, door?: boolean, note?: string }[],
 *   host?: { readOnly?: boolean, asks?: boolean,
 *     task?: { id: string, review: boolean } | null, card?: { name: string, thinks: string, asked?: boolean } | null, skills?: import("./card-skills.js").CardSkills | null } | null,
 *   requestSystem?: string,
 *   environment?: import("./environment.js").EnvironmentFacts | null, model?: string, window?: number, graph?: boolean,
 *   asks?: boolean, launches?: string, noTools?: boolean, added?: readonly string[], browser?: boolean, persona?: string, skillSet?: { skills: import("./skills.js").Skill[], problems: string[], plugins?: import("./skills.js").PluginSet[], library?: import("./skills.js").LibrarySkill[] } | null, hooksSaid?: string, instructionsKept?: import("./instructions.js").InstructionsBlock["read"] | null, metaParallel?: boolean | "one" }} a  `asks`: the session names
 *   saved agents its agent may ask (HarnessV4_Tasks E15 step 3); `launches`: who its agent tool launches now (tools.js
 *   `launchesNow`), a section of the main agent's prompt, kept as `launches` for the held prefix's note (warm-prefix.js);
 *   `persona`: the words of the card the chat runs as, where they are its system prompt (`experimental.cardPrompt`);
 *   `noTools`: the model takes no tools (HarnessV4_Tasks E4), and the
 *   prompt says so where it would name them; `added`: the folders added to the working folder for reading, as they
 *   passed (`addedFoldersOf`, HarnessV4_Overnight_Plan OV-D22); `browser`: the session offers the browser tool
 *   (HarnessV4_Browser_Plan BR2); `hooksSaid`: what a plugin's session-start hooks said, kept for the chat (hooks.js
 *   `hookContext`); `instructionsKept`: the instruction files as the chat's prompt was written with them, told as they
 *   were until its next compaction (instructions.js `read`)
 */
export function loopSystem({ cfg, doc, root, readerModel = "", off = [], web = null, mcp = [], host = null, requestSystem = "", environment = null, model = "", window = 0, graph = false, asks = false, launches = "", noTools = false, added = [], browser = false, skillSet: given = null, hooksSaid = "", instructionsKept = null, metaParallel = false, persona = "" }) {
  // Who the agent tool launches, where the main agent has the tool: the prompt's section and the held prefix's field alike.
  const launchesSaid = !host && !noTools && !off.includes("agent") ? String(launches || "").trim() : "";
  // The skills the turn read once for its skill tool (HarnessV4_SpacesPlugins_Plan B4), else read here.
  const skillSet = given || (doc ? loadSkills(doc) : { skills: [], problems: [], plugins: [], library: [] });
  // What a plugin's hooks said at the chat's start rides with them, as Claude keeps a SessionStart hook's context.
  const startSaid = hooksSaid ? [`# Said by the plugins' hooks at this chat's start
${hooksSaid}`] : [];
  const instr = doc ? instructionsBlock(doc, root, { extra: [...skillsSections(skillSet.skills, { tool: !noTools, plugins: skillSet.plugins }), ...startSaid], kept: instructionsKept }) : null;
  const lead = host ? "" : String(persona || "").trim();
  // The operator's overlay (agentLoop.systemPrompt) replaces the loop's role and report text.
  const overlay = host ? "" : String(cfg?.agentLoop?.systemPrompt || "").trim();
  // Parallelize tasks, Settings › Experimental's for every chat (the owner's of 11-09), or the chat's own where it has
  // one (`subagents.parallelize`, its card's Always accept in this chat, the owner's of 11-16): the main agent's prompt
  // says it once. A warm chat hears a change on the new message until the prompt is rewritten.
  const own = doc?.subagents?.parallelize ?? null;
  const parallel = parallelSetting(own, cfg, metaParallel);
  // Filament's co-author line on a commit, Settings › Agent loop's for every chat and on unless switched off (version
  // 108). A warm chat hears a change on the new message.
  const trailer = cfg?.sessions?.commitTrailer !== false;
  const env = environment ? environmentText(environment, { model, window }) : "";
  // A sub-agent's card's skills, read where it was launched (subagents.js `hostOf`): an On demand one is named to load
  // where the turn offers the skill tool, as turn.js offers it, and given whole where it does not.
  const skillTool = !noTools && !off.includes(SKILL_TOOL_NAME) && skillSet.skills.length + (skillSet.library?.length || 0) > 0;
  const cardSkills = host?.card ? cardSkillsText(host.skills, { name: host.card.name, tool: skillTool }) : "";
  /** @param {readonly { name: string, tools?: number, door?: boolean, note?: string }[]} servers */
  const promptOf = (servers) => systemPromptFor({ root, delegateRead: !!readerModel, toolsOff: off, web, mcp: servers, overlay, subagent: !!host, attended: !!host?.asks, readOnly: !!host?.readOnly, card: host?.card || null, cardSkills, task: host?.task ? (host.task.review ? "review" : "work") : null, environment: env, graph, asks, launches: launchesSaid, noTools, added, browser, parallel, persona: lead, trailer });
  /** @param {string} p */
  const standingOf = (p) => [p, instr?.text || ""].filter((x) => x && String(x).trim()).join("\n\n");
  const prompt = promptOf(mcp);
  const standing = standingOf(prompt);
  // Kept as the chat's held prefix keeps it (warm-prefix.js), the separator from the standing prompt at its end.
  const request = requestSystem?.trim() ? requestSystem + (standing ? "\n\n" : "") : "";
  const text = systemText(systemSent(request, standing));
  const withoutMcp = mcp.length ? systemText(systemSent(request, standingOf(promptOf([])))) : text;
  // What the held prefix's note says of it: the list, and where the session names saved agents, the prompt's two lines on
  // asking one (`askFirst`, `agentAsk`), which stand only then — as a coding agent's block says them (`launchesWords`).
  const launchesNote = launchesSaid && asks ? [launchesSaid, !lead && PROMPT.askFirst, wordsFor(lead).agentAsk].filter(Boolean).join("\n") : launchesSaid;
  return { skillSet, instr, overlay, persona: lead, parallel, window, trailer, launches: launchesNote, prompt, environment: env, request, standing, text, withoutMcp };
}

/**
 * How the loop lays its system out, kept on the chat's held prefix (warm-prefix.js): 1 had memory's part first, in one
 * text with the standing prompt; 2 sends the standing prompt first and memory's part after it (R2/X13); 3 sends memory's
 * briefing at the head of the conversation instead (`laidOut`, the owner's of 12-20).
 */
export const SYSTEM_LAYOUT = 3;

const BRIEFING = /\n*<filament-memory kind="briefing">[\s\S]*?<\/filament-memory>/; // memory/brain.js `memoryBlock`

/**
 * What a loop turn sends in the layout its held prefix goes out in: its system (`systemSent`), and from layout 3 what
 * rides the head of its conversation (`withHead`) — memory's briefing, taken out of memory's part, so the system and the
 * tools stay the bytes the provider cached whatever memory holds, and a briefing renewed at a compaction goes with the
 * summary there. The goal stays in the system. `head` "" where nothing rides there.
 * @param {string} request  memory's part as `loopSystem` keeps it @param {string} standing @param {number} [layout]
 * @returns {{ system: string | { type: "text", text: string }[], head: string }}
 */
export function laidOut(request, standing, layout = SYSTEM_LAYOUT) {
  const found = layout >= 3 ? BRIEFING.exec(request) : null;
  if (!found) return { system: systemSent(request, standing), head: "" };
  const rest = request.replace(BRIEFING, "").replace(/^\n+/, "");
  return { system: systemSent(rest.trim() ? rest : "", standing), head: found[0].replace(/^\n+/, "") };
}

/**
 * The conversation with `head` closing its first message, ahead of an effort mark, as every request of the chat puts it:
 * one standing there already is taken out first, so a turn's start lines said on that message stay before it. A new
 * array and a new first message: the loop's own conversation keeps none of it.
 * @param {any[]} messages @param {string} head
 */
export function withHead(messages, head) {
  const first = messages?.[0];
  if (!head || first?.role !== "user") return messages;
  const blocks = (typeof first.content === "string" ? [{ type: "text", text: first.content }] : Array.isArray(first.content) ? first.content : [])
    .filter((/** @type {any} */ b) => !(b?.type === "text" && b.text === head));
  let at = blocks.length;
  while (at > 0 && isEffortMark(blocks[at - 1])) at--;
  return [{ ...first, content: [...blocks.slice(0, at), { type: "text", text: head }, ...blocks.slice(at)] }, ...messages.slice(1)];
}

/**
 * The system a loop turn sends: the standing prompt, then memory's part as a block of its own, opening with the
 * separator, so a briefing renewed at a compaction leaves the tools and the standing prompt in the provider's cache
 * (core/shaping.js marks the last block that is not memory's) and a wire that joins the blocks still parts them. With
 * no memory part, the standing prompt alone, as one text.
 * @param {string} request  memory's part as `loopSystem` keeps it @param {string} standing
 * @returns {string | { type: "text", text: string }[]}
 */
export function systemSent(request, standing) {
  const memory = standing && request.endsWith("\n\n") ? request.slice(0, -2) : request;
  if (!memory.trim()) return standing;
  if (!standing) return memory;
  return [{ type: "text", text: standing }, { type: "text", text: "\n\n" + memory }];
}

/** A system's words, blocks joined as a wire that takes one text joins them. @param {unknown} system */
export const systemText = (system) => Array.isArray(system) ? system.map((b) => b?.text || "").join("") : String(system ?? "");
