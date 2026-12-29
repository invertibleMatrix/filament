// What stands behind an open chat in the build with samples: the design's models, levels and words.
import type { Talk } from "../chat/talk";
import type { Chat } from "../chats/types";
import type { Choice, Level, Setup, Source } from "../composer/types";

const CROWN = null;
const on = (model: string) => ({ model });
export const SOURCES: readonly Source[] = [
  { id: "orchestrators", name: "Orchestrators", icon: "crown", choices: [
    { id: "lead", name: "Filament Lead", detail: "Plans, then hands pieces out", on: CROWN },
    { id: "roo", name: "Roo", detail: "Games, from idea to playable", on: CROWN },
  ] },
  { id: "custom", name: "Custom", icon: "bot", choices: [
    { id: "product", name: "Product", detail: "Weighs a design as its user", on: on("claude-opus-5-6") },
    { id: "research", name: "Deep Online Research", detail: "Reads the web and reports", on: on("gpt-6.3-astra") },
  ] },
  { id: "claude", name: "Claude Code", sub: "week 42%", on: on("claude-opus-5-6"), choices: [
    { id: "claude-opus-5-6", name: "Claude Opus 5.6", detail: "200K–1M context · 5 levels", on: on("claude-opus-5-6") },
    { id: "claude-fable-5-2", name: "Claude Fable 5.2", detail: "1M context · 5 levels", on: on("claude-fable-5-2") },
    { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", detail: "200K–1M context · 4 levels", on: on("claude-sonnet-5-6") },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", detail: "200K context", on: on("claude-haiku-5-5") },
  ] },
  { id: "codex", name: "Codex", sub: "week 88%", on: on("gpt-6.3-astra"), choices: [
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", detail: "Coding agent · 4 levels", on: on("gpt-6.3-astra") },
    { id: "gpt-6-terra", name: "GPT-6 Terra", detail: "Coding agent · 2 levels", on: on("gpt-6-terra") },
  ] },
  { id: "grok", name: "Grok Build", sub: "ready", on: on("grok-4.6"), choices: [{ id: "grok-4.6", name: "Grok 4.6", detail: "Coding agent · 3 levels", on: on("grok-4.6") }] },
  { id: "openrouter", name: "OpenRouter", icon: "waypoints", sub: "$18.20 left", choices: [
    { id: "deepseek-v4.1-pro", name: "DeepSeek V4", detail: "128K context · $0.27 in", on: on("deepseek-v4.1-pro") },
    { id: "glm-5.3", name: "GLM-5.3", detail: "200K context · $0.60 in", on: on("glm-5.3") },
    { id: "kimi-k3", name: "Kimi K3", detail: "256K context · $0.55 in", on: on("kimi-k3") },
    { id: "qwen-4-max", name: "Qwen 4 Max", detail: "1M context · $0.80 in", on: on("qwen-4-max") },
    { id: "gemini-3.5-pro", name: "Gemini 3.5 Pro", detail: "1M context · $1.10 in", on: on("gemini-3.5-pro") },
  ] },
];
const LEVELS: readonly Level[] = [
  { id: "", label: "Auto", about: "The model decides how hard to think. Its own default is High." },
  { id: "low", label: "Low", about: "Quick answers. Good for small edits and questions." },
  { id: "medium", label: "Medium", about: "Thinks before harder steps." },
  { id: "high", label: "High", about: "Thinks through most steps. Good for real work." },
  { id: "max", label: "Max", about: "Thinks as long as it needs. Slow, and it spends the plan faster." },
];

/** What a chat runs on once `choice` is picked: what it was set to stays as far as the new one has it. */
export function setupOn(choice: Choice, was?: Setup): Setup {
  const source = SOURCES.find((s) => s.choices.some((c) => c.id === choice.id));
  const claude = source?.id === "claude";
  const levels = source?.id === "openrouter" || choice.id === "claude-haiku-5-5" ? [] : LEVELS;
  const windows = claude && choice.id !== "claude-haiku-5-5" && choice.id !== "claude-fable-5-2" ? [200_000, 1_000_000] : undefined;
  return {
    on: choice.on, model: choice.id, name: choice.name, short: choice.name.replace(/^(Claude|Deep Online) /, ""),
    levels, level: levels.length ? was?.level || "high" : "",
    fast: claude ? was?.fast ?? false : undefined,
    windows, window: windows ? was?.window ?? 200_000 : undefined,
    mode: was?.mode ?? "ask",
    paid: source?.sub?.startsWith("week") ? `${source.name} · ${source.sub} used` : source?.name,
  };
}

const ASKED = "The belt level is unplayable on a phone. Add touch controls, and have someone check it on a small screen.";
const ANSWERS = [
  "I'll read how the ship is steered now, then put a stick on the left and a fire button on the right.",
  "The game reads the keyboard in one place, so touch can feed the same two numbers. The stick appears where the thumb lands and follows it, so a small hand and a large one both reach it.",
  "Two things to know. The pause button sat under the right thumb, so I moved it to the top. And on a phone held upright the belt was cut off at both sides: the camera now pulls back until it fits.",
  "The builder is on the stick and the fire button. I am writing the tests: a drag, a tap while dragging, and a second finger that comes and goes.",
];

export function sampleTalk(chat: Pick<Chat, "on" | "running" | "badge" | "where">): Talk {
  const model = SOURCES.flatMap((s) => s.choices).find((c) => c.on?.model === chat.on.model && c.id === chat.on.model) ?? SOURCES[2].choices[0];
  const said = Array.from({ length: 4 }, (_, turn) => [
    { id: `${turn}q`, mine: true, words: turn ? `${["And the small phones?", "What about the boss?", "Try it with two fingers."][turn - 1]}` : ASKED },
    ...ANSWERS.map((words, i) => ({ id: `${turn}a${i}`, words })),
  ]).flat();
  return {
    said, draft: "", sources: SOURCES, setup: setupOn(model), fallback: "If it runs out: Codex, then OpenRouter",
    facts: { running: chat.running || chat.badge === "needs" ? 2 : 0, live: chat.running || chat.badge === "needs", used: 31, branch: chat.where || "main", added: 212, cache: "96.7%", cost: "$4.24" },
  };
}
