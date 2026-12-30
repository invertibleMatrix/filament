// @ts-check
// One recorded answer of GET /models, folded by the server's own rules, with what the desktop's picker and tuning card
// offer over it: mobile/src/sample/models.json. The phone's app draws the same answer and compares with the same list
// (mobile/test/composer/book.test.tsx), and its made-up machines serve it. UPDATE_RATCHETS=1 records both anew.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

import { buildFamilies } from "../src/core/model-families.js";
import { wireDiscoveredCaps } from "../src/core/routing.js";
import { defaultsOf, RULES } from "../src/core/schema.js";
import { createEffortControl } from "../src/ui/harness/composer/effort.js";
import { createModelSelect } from "../src/ui/harness/composer/model.js";
import { machinesOf } from "../src/ui/harness/lib/model-picks.js";
import { familyName, locate } from "../src/ui/harness/lib/families.js";
import { splitEffortLane, tuningSet } from "../src/ui/harness/lib/tuning.js";
import { stubDocument } from "./helpers/dom-stub.js";

const FILE = new URL("../mobile/src/sample/models.json", import.meta.url);

/** The coding agents, two providers' keys, a gateway and another machine, each with models that differ in what can be set. */
const UPSTREAMS = [
  { id: "claude", name: "Claude Code", type: "acp", acp: { command: "claude-agent-acp" } },
  { id: "codex", name: "Codex", type: "codex", acp: { command: "codex" } },
  { id: "grok", name: "Grok Build", type: "acp", acp: { command: "grok" } },
  { id: "anthropic", name: "Anthropic", type: "anthropic", baseUrl: "https://api.anthropic.com" },
  { id: "openai", name: "OpenAI", type: "openai-compatible", baseUrl: "https://api.openai.com/v1" },
  { id: "openrouter", name: "OpenRouter", type: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "mac", name: "MacBook Pro", type: "filament", baseUrl: "https://192.168.1.31:20343" },
];
/** The coding agents' logins as GET /agent-accounts has them, with nothing said of a plan. */
const ACCOUNTS = [["claude", "claude-code", "Claude Code", "acp"], ["codex", "codex", "Codex", "codex"], ["grok", "grok-build", "Grok Build", "acp"]]
  .map(([upstream, agent, agentName, type]) => ({ upstream, agent, agentName, type, name: agentName, label: "Default", here: true, says: true }));
/** What each lists, with its window; a coding agent's with its own words for it. @type {Record<string, [string, number, object?][]>} */
const LISTED = {
  claude: [
    ["claude-opus-5-6", 200_000, { label: "Opus 5.6", note: "Best for everyday, complex tasks" }], ["claude-opus-5-6[1m]", 1_000_000, { label: "Opus 5.6 (1M)" }],
    ["claude-fable-5-2", 1_000_000, { label: "Fable 5.2", note: "Longest work, highest usage" }], ["claude-sonnet-5-6", 200_000, { label: "Sonnet 5.6" }], ["claude-haiku-5-5", 200_000, { label: "Haiku 5.5", note: "Fastest for quick answers" }],
  ],
  codex: [["gpt-6.3-astra", 400_000, { label: "GPT-6.3-Astra", note: "Strong model for everyday coding" }], ["gpt-6-terra", 400_000, { label: "GPT-6-Terra" }]],
  grok: [["grok-4.6", 256_000]],
  anthropic: [["claude-opus-5-6", 200_000], ["claude-sonnet-5-6", 200_000], ["claude-haiku-5-5", 200_000]],
  openai: [["gpt-6.3-astra", 400_000], ["gpt-6-terra", 400_000], ["text-embedding-4", 8_000]],
  openrouter: [
    ["deepseek/deepseek-v4.1-pro", 128_000], ["z-ai/glm-5.3", 200_000], ["moonshotai/kimi-k3", 256_000], ["moonshotai/kimi-k3-fast", 256_000], ["qwen/qwen-4-max", 1_000_000], ["google/gemini-3.5-pro", 1_000_000],
    ["openai/gpt-6.3-astra-low", 400_000], ["openai/gpt-6.3-astra-high", 400_000],
  ],
  mac: [["codex/gpt-6-nano", 200_000]],
};
const AGENTS = ["claude", "codex", "grok"];
/** What a row of theirs says that no listing does: levels, and speeds dearer and cheaper than the standard one. @type {Record<string, any>} */
const SAID = {
  anthropic: { "claude-opus-5-6": { fast: true, fastMultiplier: 2 } },
  openai: { "gpt-6.3-astra": { input: 2, output: 16, efforts: ["low", "medium", "high"], effortDefault: "medium", fast: true, fastMultiplier: 2, fastParams: { service_tier: "priority" }, flex: true, flexMultiplier: 0.5, flexParams: { service_tier: "flex" } } },
  openrouter: { "deepseek/deepseek-v4.1-pro": { input: 0.27, output: 1.1 }, "z-ai/glm-5.3": { input: 0.6, output: 2.2 }, "google/gemini-3.5-pro": { input: 1.25, output: 10, efforts: ["low", "high"] } },
};
/** @type {Record<string, import("../src/core/routing.js").DiscoveredCaps>} */
const CODEX = { "gpt-6.3-astra": { efforts: ["low", "medium", "high", "xhigh"], codexSpeed: { supported: true, fast: true, default: "standard" } }, "gpt-6-terra": { efforts: ["low", "medium"], codexSpeed: { supported: true, fast: false, default: null } } };

/** As GET /models answers over them. */
function answer() {
  const cfg = {
    rules: defaultsOf(RULES), upstreams: UPSTREAMS.map((up) => ({ enabled: true, ...up, pricing: SAID[up.id] })),
    routes: UPSTREAMS.map(({ id }) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true })),
  };
  wireDiscoveredCaps((id) => (id === "codex" ? CODEX : null));
  const models = Object.entries(LISTED).flatMap(([upstream, rows]) => rows.map(([name, context_window, words]) => (
    { id: `${upstream}/${name}`, upstream, upstreamModel: name, source: "discovered", context_window, ...(AGENTS.includes(upstream) ? { codingAgent: true } : {}), ...words })));
  // As the page has it: what is undefined is not there.
  return JSON.parse(JSON.stringify({ models, families: buildFamilies(cfg, models), upstreams: Object.fromEntries(UPSTREAMS.map(({ id }) => [id, {}])) }));
}

const doc = stubDocument();
after(() => { doc.restore?.(); wireDiscoveredCaps(() => null); });
const text = (/** @type {any} */ el) => (el ? el.textContent.trim() : "");
const texts = (/** @type {any} */ el, /** @type {string} */ sel) => el.querySelectorAll(sel).map(text);

/** What the picker says of each model, source by source. @param {any} said */
function offered({ models, families, upstreams }) {
  const body = /** @type {any} */ (doc.document.body);
  body.replaceChildren();
  const picker = /** @type {any} */ (createModelSelect({ onPick: () => {} }));
  const names = new Map(UPSTREAMS.map(({ id, name }) => [id, name]));
  picker.setModels(models.map((/** @type {any} */ one) => ({ ...one, upstreamName: names.get(one.upstream) })));
  picker.setFamilies(families);
  picker.setAccounts(ACCOUNTS);
  picker.setMachines(machinesOf(UPSTREAMS, upstreams));
  picker.el.onclick({ stopPropagation() {} });
  const press = (/** @type {string} */ key) => body.querySelectorAll(".mp-source").find((/** @type {any} */ one) => one.getAttribute("data-key") === key)?.click();
  const keys = () => body.querySelectorAll(".mp-source").filter((/** @type {any} */ one) => one.getAttribute("role") === "tab").map((/** @type {any} */ one) => one.getAttribute("data-key"));
  // The providers stand under one line of theirs, folded while another source is chosen.
  const folds = body.querySelectorAll(".mp-source").find((/** @type {any} */ one) => one.getAttribute("aria-expanded")).getAttribute("data-key");
  press(folds);
  return keys().map((/** @type {string} */ key) => {
    if (!keys().includes(key)) press(folds);
    press(key);
    const chosen = body.querySelectorAll(".mp-source").find((/** @type {any} */ one) => one.getAttribute("aria-selected") === "true");
    return { key, name: text(chosen.querySelector(".mp-source-name")), rows: body.querySelectorAll(".mp-row").map((/** @type {any} */ row) => [text(row.querySelector(".mp-row-name")), ...texts(row, ".mp-fact")]) };
  });
}

/** What the tuning card offers for each, with nothing set. @param {any} said */
function tuned({ models, families }) {
  return Object.fromEntries(families.filter((/** @type {any} */ f) => f.kind !== "other").map((/** @type {any} */ f) => {
    const body = /** @type {any} */ (doc.document.body);
    body.replaceChildren();
    const name = f.members[0].id;
    const at = /** @type {any} */ (locate(families, name));
    const card = createEffortControl();
    card.setFamily(at.family, tuningSet(at, { name }, splitEffortLane(name, (id) => models.some((/** @type {any} */ one) => one.id === id), families)));
    card.open();
    const part = (/** @type {string} */ key) => body.querySelector(`[data-key='${key}']`);
    const seg = (/** @type {any} */ el) => el && { options: texts(el, ".inst-seg-btn"), says: texts(el, ".tp-caption") };
    const [effort, thinking] = [part("effort"), part("thinking")];
    return [f.id, {
      name: familyName(at.family),
      ...(effort ? { effort: { now: text(effort.querySelector(".tp-section-value")), levels: [...texts(effort, ".tp-auto .tp-level-name"), ...texts(effort, ".tp-levels .tp-level-name")], says: text(effort.querySelector(".tp-caption")) } } : {}),
      ...(thinking ? { thinking: texts(thinking, ".inst-row-label, .inst-row-sub") } : {}),
      ...(part("codexSpeed") || part("speed") ? { speed: seg(part("codexSpeed") || part("speed")) } : {}),
      ...(part("window") ? { window: seg(part("window")) } : {}),
    }];
  }));
}

test("the recorded model list is what the server answers, and what the desktop offers over it is what it says", () => {
  const said = answer();
  const made = { answer: said, upstreams: UPSTREAMS.map(({ id, name, type }) => ({ id, name, type, enabled: true })), accounts: ACCOUNTS, offered: offered(said), tuned: tuned(said) };
  if (process.env.UPDATE_RATCHETS === "1") writeFileSync(FILE, `${JSON.stringify(made, null, 1)}\n`);
  assert.deepEqual(JSON.parse(readFileSync(FILE, "utf8")), made);
  assert.ok(made.offered.length > 4 && made.offered.every(({ rows }) => rows.length), "every source offers something");
});
