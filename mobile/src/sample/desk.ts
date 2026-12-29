// The chats of the approved design on three made-up machines, as each one's feed would say them
// (src/ui/harness/lib/feed-rows.js), and as many more as asked for.
import type { Machine } from "../../modules/filament-transport";
import type { Row } from "../store/disk";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MODELS = {
  anthropic: "claude-opus-5-6",
  openai: "gpt-6.3-astra",
  google: "gemini-3.5-pro",
  xai: "grok-4.6",
  deepseek: "deepseek-v4.1-pro",
};
const NAMES = { pc: "Main PC", mac: "MacBook Pro", srv: "build-1 server" };
type At = keyof typeof NAMES;
/** `now`: its row in Now, its group and what it says there. `of`: the chat it is a thread of. `ask`: what it waits on; `end`: its last words, or why it failed. */
type Given = {
  t: string; p: string; m: keyof typeof MODELS; w: At; ago: number;
  of?: string; now?: ["needs" | "works" | "done", string, ("asks" | "error")?]; pinned?: boolean; failed?: boolean; unread?: boolean; branch?: string; ahead?: number;
  ask?: Row; end?: string;
};
const ALLOW = [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }];

const CHATS: Record<string, Given> = {
  touch: { t: "Touch controls on phones", p: "orbit-drift", m: "anthropic", w: "pc", ago: 0, now: ["needs", "Asks to run a command", "asks"],
    ask: { id: "touch-1", kind: "permission", from: "chat", tool: "bash", question: "May it run this command?", command: "npx playwright test touch.spec.js", options: ALLOW, words: true } },
  mob: { t: "Filament mobile apps", p: "filament", m: "anthropic", w: "mac", ago: 0, now: ["works", "step 4"] },
  night: { t: "Nightly builds for both stores", p: "filament", m: "anthropic", w: "srv", ago: 4 * MIN, of: "mob", now: ["needs", "asks which channel", "asks"],
    ask: { id: "night-1", kind: "question", from: "chat", tool: "ask", question: "Which channel should the nightly go to?", words: true, options: [
      { id: "1", label: "Internal testers (Recommended)", description: "Up to 100 people you name. No store review." },
      { id: "2", label: "Closed track", description: "Store review once, then a link for anyone you invite." },
    ] } },
  and: { t: "Android app", p: "filament", m: "anthropic", w: "mac", ago: MIN, of: "mob", now: ["works", "step 31"] },
  ios: { t: "iOS app", p: "filament", m: "anthropic", w: "mac", ago: 2 * MIN, of: "mob", now: ["works", "step 18"] },
  sync: { t: "Shared sync core", p: "filament", m: "openai", w: "pc", ago: 3 * MIN, of: "mob", now: ["works", "testing"], branch: "feat/sync-core", ahead: 2 },
  bake: { t: "Bake the arena lighting", p: "orbit-drift", m: "openai", w: "pc", ago: 8 * MIN, now: ["works", "step 12"] },
  store: { t: "Store page and screenshots", p: "filament", m: "anthropic", w: "mac", ago: 12 * MIN, unread: true, now: ["done", "finished"],
    end: "Eight screenshots, **two feature graphics** and the copy are ready. I kept every line under the store's limit." },
  crab: { t: "Make the crab boss bigger", p: "crab-game", m: "deepseek", w: "srv", ago: HOUR, failed: true, unread: true, now: ["needs", "The last run failed", "error"],
    end: "DeepSeek stopped answering after 40 s. Its work up to then is kept." },
  arena: { t: "Arena level", p: "orbit-drift", m: "anthropic", w: "mac", ago: 2 * HOUR, pinned: true },
  props: { t: "Props and collisions", p: "orbit-drift", m: "anthropic", w: "mac", ago: 3 * HOUR, of: "arena" },
  sky: { t: "Sky and fog", p: "orbit-drift", m: "openai", w: "pc", ago: 4 * HOUR, of: "arena" },
  launch: { t: "Mobile launch plan", p: "filament", m: "anthropic", w: "pc", ago: 2 * HOUR },
  press: { t: "Press kit", p: "filament", m: "google", w: "pc", ago: 3 * HOUR, of: "launch" },
  price: { t: "Pricing page copy", p: "filament", m: "anthropic", w: "pc", ago: 3 * HOUR, of: "launch", branch: "site/pricing", ahead: 2 },
  frames: { t: "Phone frames", p: "filament", m: "google", w: "mac", ago: 4 * HOUR, of: "press" },
  cache: { t: "Cache drops entries I still use", p: "filament", m: "openai", w: "pc", ago: 5 * HOUR },
  rel: { t: "Release 0.9.99", p: "filament", m: "xai", w: "pc", ago: DAY },
  warden: { t: "Warden boss balance", p: "orbit-drift", m: "deepseek", w: "pc", ago: 6 * HOUR, branch: "balance/warden", ahead: 4 },
  ship: { t: "Ship upgrade screen", p: "orbit-drift", m: "google", w: "mac", ago: DAY },
  tide: { t: "Tide puzzle rooms", p: "crab-game", m: "anthropic", w: "pc", ago: 3 * DAY },
};
const WORDS = ["Fix the login page", "Write the release notes", "Why is the build slow", "Tidy the settings", "Draw the new icons", "Read last week's crash reports and say which of them is the same bug", "Move the tests", "Cache"];

export const MACHINES: readonly Machine[] = (Object.keys(NAMES) as At[]).map((id) => ({ id, device: "phone", scope: "full", name: NAMES[id], origins: [`https://${id}.tail51c2.ts.net`], locked: false }));

/** Every row of each machine's feed. */
export function sampleRows(now = Date.now(), many = 500): Record<string, Row[]> {
  const chats: Record<string, Given> = { ...CHATS };
  const makers = Object.keys(MODELS) as (keyof typeof MODELS)[];
  for (let i = 0; i < many; i++)
    chats[`x${i}`] = {
      t: `${WORDS[i % WORDS.length]} ${i + 1}`, p: "five-hundred", m: makers[(i * 3) % makers.length]!, w: (["pc", "mac", "srv"] as const)[(i * 7) % 3]!, ago: DAY + (i + 1) * 37 * MIN,
      ...(i % 6 === 5 ? { branch: `feat/part-${i}`, ahead: (i % 5) + 1 } : null),
    };
  const rows: Record<string, Row[]> = { pc: [], mac: [], srv: [] };
  for (const [chain, { t: title, p: project, m, w, ago, of, now: row, failed, unread = false, pinned = false, branch, ahead, ask, end }] of Object.entries(chats)) {
    const lead = of ? chats[of]! : null;
    const ranOn = { model: MODELS[m] };
    const place = branch ? { where: { text: branch, title: "" }, apart: { text: `↑${ahead}`, title: `${ahead} commits not on main` } } : {};
    const said = { title, project, projectId: project, cwd: `/w/${project}`, remoteKey: `github.com/you/${project}`, when: now - ago, kind: "interactive", ranOn };
    const near = !lead || lead.w === w;
    rows[w]!.push({
      ...said, ...place, id: `chat:${chain}`, chain, unread, pinned, threadOf: near ? of ?? null : null, from: near ? "" : NAMES[lead.w],
      ...(near ? {} : { leadThere: { machine: lead.w, chat: of } }), ...(failed ? { last: { fact: "failed", failed: true, at: now - ago } } : {}),
    });
    if (ask) rows[w]!.push({ id: `ask:${ask.id}`, chain, ask: { ...ask, at: now - ago } });
    if (end) rows[w]!.push({ id: `end:${chain}`, chain, turn: 3, at: now - ago, text: failed ? "" : end, ...(failed ? { failed: true, why: end } : {}) });
    // A lead's machine keeps a row of its own for a thread that runs on another.
    if (!near) rows[lead.w]!.push({ ...said, id: `chat:${chain}-there`, chain: `${chain}-there`, unread: false, pinned: false, threadOf: of, from: "", runsOn: { machine: { id: w, name: NAMES[w] }, chat: chain, state: row?.[0] === "needs" ? "asks" : row ? "works" : "rests" } });
    if (!row) continue;
    const [group, fact, tone = ""] = row;
    rows[w]!.push({ ...place, id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group, title, project, fact, tone, tile: group === "needs" ? "needs" : "model", model: MODELS[m], at: now - ago, under: [], ranOn });
  }
  for (const [i, name] of ["filament", "orbit-drift", "crab-game", ...(many ? ["five-hundred"] : [])].entries())
    for (const id of Object.keys(rows)) rows[id]!.push({ id: `project:${name}`, project: name, name, cwd: `/w/${name}`, seen: now - (i + 20) * DAY, remoteKey: `github.com/you/${name}` });
  rows.pc!.push({ id: "project:launch-week", project: "launch-week", name: "Launch week", seen: now - DAY, remoteKey: null });
  return rows;
}

/** Two chats more that are done, with their last words, for a page that is tried. */
export const sampleDone = (now = Date.now()): Record<string, Row[]> => {
  const done = (chain: keyof typeof CHATS, ago: number, text: string): Row[] => {
    const { t: title, p: project, m } = CHATS[chain]!;
    return [
      { id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "done", title, project, fact: "finished", tone: "", tile: "model", at: now - ago, under: [], ranOn: { model: MODELS[m] } },
      { id: `end:${chain}`, chain, turn: 2, at: now - ago, text },
    ];
  };
  return {
    mac: done("props", 3 * HOUR, "Crates no longer catch the ship's wing. I split the rock colliders into convex pieces."),
    pc: done("press", 3 * HOUR, "The press kit is one page, with a zip of logos and six captions."),
  };
};
/** What such a chat's last turn changed, and how many things it made. */
export const sampleOutcome: Readonly<Record<string, { added?: number; removed?: number; made?: number }>> = { props: { added: 96, removed: 31 }, store: { made: 10 }, press: { made: 2 } };

/** The samples at work: a machine's rows that took a step more since they were last told. */
export function stepped(rows: readonly Row[]): Row[] {
  return rows.flatMap((row) => {
    const step = row.group === "works" && Number(/^step (\d+)$/.exec(String(row.fact))?.[1]);
    return step ? [{ ...row, fact: `step ${step + 1}` }] : [];
  });
}

const some = (n: number) => Array.from({ length: n }, () => ({}));
/** What a machine answers of what is no row of its feed: its Spaces, and the lists its Library's pages show. */
export const sampleLists = (machine: string): Record<string, unknown> =>
  machine === "pc"
    ? {
        "/api/spaces": { own: [{ project: "launch-week", name: "Launch week" }] },
        "/api/agents": { shipped: some(4), saved: some(2) },
        "/api/skills?place=all": { skills: some(19) },
        "/api/memory/claims/scopes": { scopes: [{ claims: 180 }, { claims: 34 }] },
        "/api/plugins/installed": { plugins: some(1) },
        "/api/mcp-servers?scope=all": { servers: some(2) },
        "/api/mcp-servers/where": { held: [] },
        "/api/artifacts": { artifacts: some(47) },
      }
    : { "/api/spaces": { own: [] } };
