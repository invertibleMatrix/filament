// The chats of the approved design, and five hundred more, for a build that is shown without a computer.
import { createStore } from "../store/store";
import type { Chat, Desk, View } from "../chats/types";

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
type Given = Partial<Omit<Chat, "key" | "on">> & { t: string; p: string; m: keyof typeof MODELS; w: string; ago: number };

const CHATS: Record<string, Given> = {
  touch: { t: "Touch controls on phones", p: "orbit-drift", m: "anthropic", w: "pc", ago: 0, badge: "needs", fact: "Asks to run a command" },
  mob: { t: "Filament mobile apps", p: "filament", m: "anthropic", w: "mac", ago: 0, running: true, threads: ["night", "and", "ios", "sync"], fact: "3 threads at work" },
  night: { t: "Nightly builds for both stores", p: "filament", m: "anthropic", w: "srv", ago: 4 * MIN, lead: "mob", badge: "needs", fact: "asks which channel" },
  and: { t: "Android app", p: "filament", m: "anthropic", w: "mac", ago: MIN, lead: "mob", running: true, fact: "step 31" },
  ios: { t: "iOS app", p: "filament", m: "anthropic", w: "mac", ago: 2 * MIN, lead: "mob", running: true, fact: "step 18" },
  sync: { t: "Shared sync core", p: "filament", m: "openai", w: "pc", ago: 3 * MIN, lead: "mob", running: true, fact: "testing", branch: "feat/sync-core", ahead: 2 },
  bake: { t: "Bake the arena lighting", p: "orbit-drift", m: "openai", w: "pc", ago: 8 * MIN, running: true, fact: "step 12" },
  store: { t: "Store page and screenshots", p: "filament", m: "anthropic", w: "mac", ago: 12 * MIN, badge: "unread", fact: "Finished since you looked" },
  crab: { t: "Make the crab boss bigger", p: "crab-game", m: "deepseek", w: "srv", ago: HOUR, badge: "err", fact: "The last run failed" },
  arena: { t: "Arena level", p: "orbit-drift", m: "anthropic", w: "mac", ago: 2 * HOUR, threads: ["props"], finished: 2 },
  props: { t: "Props and collisions", p: "orbit-drift", m: "anthropic", w: "mac", ago: 21 * MIN, lead: "arena", running: true },
  launch: { t: "Mobile launch plan", p: "filament", m: "anthropic", w: "pc", ago: 2 * HOUR, threads: ["press", "price"], finished: 3 },
  press: { t: "Press kit", p: "filament", m: "google", w: "pc", ago: 3 * HOUR, lead: "launch" },
  price: { t: "Pricing page copy", p: "filament", m: "anthropic", w: "pc", ago: 3 * HOUR, lead: "launch", branch: "site/pricing", ahead: 2 },
  cache: { t: "Cache drops entries I still use", p: "filament", m: "openai", w: "pc", ago: 5 * HOUR },
  rel: { t: "Release 0.9.99", p: "filament", m: "xai", w: "pc", ago: DAY },
  warden: { t: "Warden boss balance", p: "orbit-drift", m: "deepseek", w: "pc", ago: 6 * HOUR, branch: "balance/warden", ahead: 4 },
  ship: { t: "Ship upgrade screen", p: "orbit-drift", m: "google", w: "mac", ago: DAY },
  tide: { t: "Tide puzzle rooms", p: "crab-game", m: "anthropic", w: "pc", ago: 3 * DAY },
};
const WORDS = ["Fix the login page", "Write the release notes", "Why is the build slow", "Tidy the settings", "Draw the new icons", "Read last week's crash reports and say which of them is the same bug", "Move the tests", "Cache"];
const MANY = 500;

export function sampleDesk(now = Date.now(), many = MANY): Desk {
  const chats: Record<string, Chat> = {};
  const add = (key: string, { t, p, m, w, ago, ...rest }: Given) => (chats[key] = { ...rest, key, title: t, project: p, machine: w, on: { model: MODELS[m] }, at: now - ago });
  for (const [key, chat] of Object.entries(CHATS)) add(key, chat);
  const makers = Object.keys(MODELS) as (keyof typeof MODELS)[];
  const rest = Array.from({ length: many }, (_, i) => {
    add(`x${i}`, {
      t: `${WORDS[i % WORDS.length]} ${i + 1}`, p: "five-hundred", m: makers[(i * 3) % makers.length], w: ["pc", "mac", "srv"][(i * 7) % 3], ago: (i + 1) * 37 * MIN,
      running: i % 9 === 4, badge: i % 11 === 3 ? "unread" : undefined, ...(i % 6 === 5 ? { branch: `feat/part-${i}`, ahead: (i % 5) + 1 } : null),
    });
    return `x${i}`;
  });
  return {
    chats,
    machines: {
      pc: { id: "pc", name: "Main PC", icon: "monitor", tone: "blue" },
      mac: { id: "mac", name: "MacBook Pro", icon: "laptop", tone: "purple" },
      srv: { id: "srv", name: "build-1", icon: "server", tone: "teal" },
    },
    now: [
      { chat: "touch", group: "needs", under: [] },
      { chat: "mob", group: "needs", under: ["night", "and", "ios", "sync"] },
      { chat: "crab", group: "needs", under: [] },
      { chat: "bake", group: "works", under: [] },
      { chat: "store", group: "done", under: [] },
    ],
    pinned: ["arena"],
    projects: [
      { id: "filament", name: "filament", tone: "indigo", chats: 14, rows: ["launch", "cache", "rel"] },
      { id: "orbit-drift", name: "orbit-drift", tone: "pink", chats: 9, rows: ["warden", "ship"] },
      { id: "crab-game", name: "crab-game", tone: "yellow", chats: 2, rows: ["tide"] },
      { id: "five-hundred", name: "five-hundred", tone: "teal", chats: many, rows: rest },
    ],
    spaces: [{ id: "launch", name: "Launch week" }],
    library: [
      { id: "agents", name: "Agents", icon: "atSign", n: 6 },
      { id: "skills", name: "Skills", icon: "wandSparkles", n: 19 },
      { id: "memory", name: "Memory", icon: "brain", n: 214 },
      { id: "plugins", name: "Plugins & Connectors", icon: "puzzle", n: 3 },
      { id: "artifacts", name: "Artifacts", icon: "shapes", n: 47 },
    ],
    limits: [34, 62, 91],
  };
}
export const sampleView = (): View => ({ machine: "", chat: "", nowOpen: true, open: ["arena", "launch"], projects: ["filament", "orbit-drift"] });

/** The samples at work: steps go up while they are looked at. @returns what stops them. */
export function live(desk: ReturnType<typeof createStore<Desk>>, every = 1300) {
  const timer = setInterval(() => desk.set(({ chats }) => {
    const next = { ...chats };
    for (const key of ["and", "ios", "bake"]) {
      const step = Number(/\d+/.exec(chats[key]?.fact ?? "")?.[0]);
      if (step) next[key] = { ...chats[key], fact: `step ${step + 1}`, at: Date.now() };
    }
    return { chats: next };
  }), every);
  return () => clearInterval(timer);
}
