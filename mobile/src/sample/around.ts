// What the made-up machines answer the pages round the chats: the plans of their coding agents, their Library, what new
// chats start with, and a search that finds words said in a chat.
import type { Row } from "../store/disk";
import { createBook, flatten, nested } from "./book";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const now = Date.now();

const window = (id: string, label: string, usedPercent: number, resets: number, windowMins: number, more = {}) =>
  ({ id, kind: id, label, usedPercent, resetsAt: now + resets, windowMins, status: null, at: now, source: "sample", state: "ok", pace: null, ...more });
const account = (upstream: string, agent: string, agentName: string, type: string, email: string | null, plan: string, windows: readonly object[], more = {}) => ({
  upstream, name: agentName, type, agent, agentName, here: true, says: true, login: null, label: "Default", added: false, home: null, style: "folder", oneAccount: null, ways: [], signsOut: true, signingIn: null, lastSignIn: null, ...(email ? { priority: { payment: { billing: "plan", until: null, review: null, reason: "" }, policy: null, askHandoff: false } } : {}),
  account: {
    identity: email ? { kind: "account", label: plan, plan, email, organization: null, detail: null, billing: "plan" } : { kind: "none", label: "", plan: null, email: null, organization: null, detail: null, billing: null }, signedOut: !email, identityAt: now, identitySource: "sample",
    windows, fullest: (windows[0] as { id?: string } | undefined)?.id ?? null, spent: false, freeAt: null, extra: null, credits: null, resetCredits: null, reached: null, noWindows: null, at: now, ...more,
  },
});
const CLAUDE = account("claude", "claude-code", "Claude Code", "acp", "you@example.com", "Max 20x", [
  window("5h", "5-hour", 62, 2.2 * HOUR, 300, { pace: now + 1.6 * HOUR, state: "warning" }), window("week", "Weekly", 41, 3.4 * DAY, 10_080), window("week-opus", "Weekly · Opus", 58, 3.4 * DAY, 10_080),
]);
const CODEX = account("codex", "codex", "Codex", "codex", "you@example.com", "Pro", [window("5h", "5-hour", 18, 3.7 * HOUR, 300), window("week", "Weekly", 27, 5 * DAY, 10_080)], { resetCredits: { available: 1, nextExpiresAt: now + 20 * DAY } });
const GROK = account("grok", "grok-build", "Grok Build", "acp", null, "", []);
/** A plan that is spent, with a credit that frees it, and two others with room. */
export const SPENT = [
  { ...CODEX, account: { ...CODEX.account, spent: true, freeAt: now + 2 * HOUR, windows: [window("5h", "5-hour", 100, 2 * HOUR, 300, { state: "spent" })] } },
  { ...account("codex-work", "codex", "Codex", "codex", "you@work.example", "Business", [window("5h", "5-hour", 12, 4 * HOUR, 300)]), name: "Codex · Work", label: "Work", added: true }, CLAUDE,
];
const AGENTS: Readonly<Record<string, readonly object[]>> = { pc: [CLAUDE, CODEX, GROK], mac: [CLAUDE], srv: [CODEX] };
/** The machines whose Codex may show its sub-agents in its app's list, as the person said. */
const shares = new Set<string>();
const agentsOf = (machine: string) => (AGENTS[machine] ?? []).map((one: any) => (one.upstream === "codex" ? { ...one, workerHistory: shares.has(machine) ? "shared" : "blocked" } : one));

const LOADS: Readonly<Record<string, object>> = {
  pc: { cpu: { count: 32, busyPercent: 34 }, memory: { totalBytes: 64 * GB, availableBytes: 26 * GB }, disks: [{ drive: "H:", of: ["projects"], freeBytes: 410 * GB, totalBytes: 1860 * GB }] },
  mac: { cpu: { count: 14, busyPercent: 71 }, memory: { totalBytes: 48 * GB, availableBytes: 11 * GB, pressure: "normal" }, disks: [{ drive: "", of: ["system", "projects"], freeBytes: 188 * GB, totalBytes: 994 * GB }] },
  srv: { cpu: { count: 8, busyPercent: 96 }, memory: { totalBytes: 16 * GB, availableBytes: 1.2 * GB }, disks: [{ drive: "", of: ["system", "projects"], freeBytes: 9 * GB, totalBytes: 240 * GB }] },
};
export const sampleLoad = (machine: string): Row => ({ id: "load", ...LOADS[machine] });
export const samplePlatform: Readonly<Record<string, string>> = { pc: "win32", mac: "darwin", srv: "linux" };

const SKILLS = "release-notes store-listing haptics-check frame-timing level-lighting boss-balance changelog press-kit icon-set bug-triage".split(" ");
const PAGES = [["Launch week", "dashboard", "What ships on which day"], ["Boss balance", "table", "Hits, damage and time to kill"], ["Store screenshots", "photo", "Eight sizes, light and dark"], ["Crash groups", "bug", "Last week's reports by cause"], ["Tide rooms", "map", "Every room and what opens it"]];
const LISTS: Readonly<Record<string, unknown>> = {
  "/api/agents": {
    shipped: [
      { tag: "orchestrator", name: "Orchestrator", meta: true, shipped: true, goodFor: "Leads a long piece of work and hands its parts out" }, { tag: "builder", name: "Builder", shipped: true, goodFor: "Makes a change in its own copy" },
      { tag: "reviewer", name: "Reviewer", shipped: true, goodFor: "Reads a change and says what is wrong with it" }, { tag: "enduser", name: "End user", shipped: true, goodFor: "Tries it as somebody who never saw it" },
    ],
    saved: [{ tag: "level-design", name: "Level designer", goodFor: "Rooms, pacing and where the eye goes" }, { tag: "store-copy", name: "Store copy", goodFor: "Words for the store, under its limits" }],
  },
  "/api/skills?place=all": { skills: [...SKILLS.map((name, i) => ({ name, description: "How we do it here, step by step", kind: i % 3 ? "made" : "git" })), ...Array.from({ length: 9 }, (_, i) => ({ name: `guide-${i + 1}`, description: "Comes with Filament", kind: "shipped" }))] },
  "/api/memory/claims/scopes": { scopes: [{ project: null, name: "Everywhere", claims: 34 }, { project: "filament", name: "filament", claims: 112 }, { project: "orbit-drift", name: "orbit-drift", claims: 51 }, { project: "crab-game", name: "crab-game", claims: 17 }] },
  "/api/plugins/installed": { plugins: [{ id: "design@market", name: "design", title: "Design review", description: "Reads a screen against your own rules" }] },
  "/api/mcp-servers?scope=all": { servers: [{ name: "github", on: true }, { name: "linear", on: false }] },
  "/api/mcp-servers/where": { places: [], held: [] },
  "/api/artifacts": { artifacts: Array.from({ length: 47 }, (_, i) => { const [title, icon, description] = PAGES[i % PAGES.length]!; return { name: `page-${i}`, title: i < PAGES.length ? title : `${title} ${i}`, icon, description, updatedAt: now - (i + 1) * 5 * HOUR }; }) },
};
const REST: Readonly<Record<string, unknown>> = {
  "/api/memory/models": { enabled: true, models: { summarizer: "auto", now: "claude-haiku-5-5" } },
  "/api/remote/devices": { devices: [{ id: "phone", name: "Galaxy S22 Ultra", scope: "full", kind: "app", lastSeenAt: now }, { id: "laptop", name: "Laptop's browser", scope: "view", kind: "browser", lastSeenAt: now - 2 * DAY }] },
};

/** What a machine starts new chats with; a change of it stands while the app runs. */
const flat: Record<string, Record<string, unknown>> = {};
const settings = (machine: string) => (flat[machine] ??= {
  "loop.permissions": "edit", "loop.learnedPermissions.enabled": true, "loop.cardWait": 10, "loop.rules": [{ tool: "bash", pattern: "npm test", verdict: "allow" }, { tool: "bash", pattern: "rm *", verdict: "deny" }],
  "instructions.session": "Say what you checked, and what you did not.", "instructions.load": true, "plugins.web.fetch": true, "plugins.web.search": false, "plugins.browser": true, "context.compaction.mode": "auto",
});

const sampleBook = createBook();
const CURVE = `<svg viewBox="0 0 360 240" width="100%"><path d="M30 20V210H345" fill="none" stroke="var(--line-strong)"/><path d="M30 205C120 200 150 60 340 40" fill="none" stroke="var(--accent)" stroke-width="3"/><path d="M30 205C160 190 220 130 340 110" fill="none" stroke="var(--orange)" stroke-width="3"/><g fill="var(--text-muted)" font-size="12"><text x="300" y="30">Before</text><text x="306" y="100">Now</text><text x="160" y="230">Wave</text></g></svg>`;
/** What it answers of these; undefined for what is none of them. */
export function sampleAround(machine: string, method: string, path: string, body: any, rows: readonly Row[]): unknown {
  const said = sampleBook(method, path, body, rows);
  if (said) return said;
  const [, artifact] = /^\/api\/artifacts\/([^/?]+)$/.exec(path) ?? [];
  if (artifact) {
    const one = (LISTS["/api/artifacts"] as { artifacts: { name: string }[] }).artifacts.find(({ name }) => name === artifact) ?? { name: artifact, title: "Touch test report", icon: "check", description: "Every tap, and how long it took", updatedAt: now };
    return { type: "page", ...one, versions: [1, 2, 3].map((v) => ({ v, at: now - (4 - v) * DAY, model: "claude-opus-5-6", chain: "touch" })), chats: { touch: { title: "Touch controls", gone: false } } };
  }
  if (/\/visuals\/[^/]+$/.test(path)) return { title: "stick_dead_zone", code: CURVE };
  if (path === "/api/agent-accounts") return { agents: agentsOf(machine) };
  if (path.startsWith("/api/agent-accounts/")) {
    if (method === "PATCH" && body.shareWorkerHistory) shares.add(machine);
    return { agent: agentsOf(machine).find((one: any) => `${path}/`.includes(`/${one.upstream}/`)) };
  }
  if (method === "GET" && path.includes("/worker-choices/")) {
    const model = new URL(path, "https://c").searchParams.get("model")!;
    const at = agentsOf(machine).find(({ upstream }: any) => model.startsWith(`${upstream}/`));
    return { target: { model, upstream: model.split("/")[0], account: at?.label ?? "OpenRouter", history: at?.workerHistory ?? null, version: "1" } };
  }
  if (path === "/api/defaults/settings") {
    if (method === "PATCH") flat[machine] = { ...settings(machine), ...Object.fromEntries(flatten(body.patch ?? {})), ...Object.fromEntries((body.unset ?? []).map((path: string) => [path, undefined])) };
    const now = settings(machine);
    return { flat: now, layer: { loop: { rules: now["loop.rules"] } }, ...nested(now) };
  }
  if (path.startsWith("/api/memory/sessions?") && path.includes("&q=")) {
    const words = decodeURIComponent(path.slice(path.indexOf("&q=") + 3));
    // The two newest said it, whatever it is.
    const chats = rows.filter((row) => row.id.startsWith("chat:") && row.projectId !== "five-hundred" && !row.runsOn && !String(row.title).toLowerCase().includes(words));
    return { sessions: chats.slice(0, 2).map((row) => ({ id: row.chain, title: row.title, kind: "interactive", project: row.projectId, projectName: row.project, lastAt: row.when, ranOn: row.ranOn, matches: [{ snippet: `…so we said the [${words}] comes last, once the numbers hold…` }] })) };
  }
  return REST[path] ?? (machine === "pc" ? LISTS[path] : undefined);
}
