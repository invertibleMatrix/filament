// @ts-check
// Library › Accounts & limits (ui-limits, the owner's design of 11-30): every coding agent account's plan at once — a card
// per account whose plan shows a window (its bars with the even pace's tick, its resets, the line that matters most),
// the plans that report none, the agents turned off, what spends each account now (Now's rows), the resets ahead; an
// empty page that offers the sign-ins; stale accounts checked quietly as it opens (the owner's of 12-01), Check all.
// Settings › Coding agents keeps its meters and the same acts (lib/account-acts.js), and links to the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardName, evenPace, footOf, renderAccounts, resetLine, resetsAhead, spendersOf, spendWords, STALE_MS } from "../src/ui/harness/library/accounts.js";
import { limitsGlance } from "../src/ui/lib/accounts.js";
import { nowRows } from "../src/ui/harness/lib/now.js";
import { LIBRARY_PAGES, parseRoute, routeFor } from "../src/ui/harness/lib/router.js";
import { fakeH, textOf, buttonsOf } from "./helpers/fake-dom.js";
import { every, one, settle } from "./helpers/agents-page.js";

const T = Date.UTC(2026, 11, 1, 12, 0);
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;

/** @param {any} [o] */
const win = (o = {}) => ({ id: "five", kind: "session", label: "5-hour", usedPercent: 40, resetsAt: T + 2 * H, windowMins: 300, status: null, at: T - MIN, source: "usage", state: "ok", pace: null, ...o });
/** @param {any} [o] */
const acct = (o = {}) => ({
  identity: { kind: "account", label: "Claude Max", plan: "max", email: "ada@example.com", organization: null, detail: null, billing: "plan" },
  signedOut: false, identityAt: T, identitySource: "auth", windows: [], fullest: null, spent: false, extraCovers: false, freeAt: null,
  extra: null, credits: null, resetCredits: null, reached: null, noWindows: null, at: T - MIN, ...o,
});
/** @param {any} [o] */
const row = (o = {}) => ({
  upstream: "claude-code", name: "Claude Code", type: "acp", agent: "claude-code", agentName: "Claude Code", here: true, says: true,
  login: null, account: null, label: "Default", added: false, home: null, style: "folder", oneAccount: null,
  ways: [{ id: "web", name: "On the web", description: "" }], signsOut: true, signingIn: null, lastSignIn: null, ...o,
});

/** Claude's Default four-fifths into its weekly Opus window; its Work spent; Codex with a reset credit; Cursor that reports no windows; Grok not heard from; Qoder turned off. */
const rows = () => [
  row({
    account: acct({
      windows: [
        win({ resetsAt: T + 2 * H + 14 * MIN, usedPercent: 64 }),
        win({ id: "week", kind: "weekly", label: "Weekly", usedPercent: 38, resetsAt: T + 3 * DAY, windowMins: 7 * 24 * 60 }),
        win({ id: "opus", kind: "weekly", label: "Weekly · Opus", usedPercent: 81, resetsAt: T + 3 * DAY, windowMins: 7 * 24 * 60, state: "warning" }),
      ],
      fullest: "opus",
    }),
  }),
  row({
    upstream: "claude-code-work", label: "Work", added: true,
    account: acct({
      identity: { kind: "account", label: "Claude Team", plan: "team", email: "ada@northwind.dev", organization: "Northwind Labs", detail: null, billing: "plan" },
      windows: [win({ usedPercent: 100, resetsAt: T + 39 * MIN, state: "spent" }), win({ id: "week", kind: "weekly", label: "Weekly", usedPercent: 24, resetsAt: T + 4 * DAY, windowMins: 7 * 24 * 60 })],
      fullest: "five", spent: true, freeAt: T + 39 * MIN, at: T - STALE_MS - MIN,
    }),
  }),
  row({
    upstream: "codex", name: "Codex", type: "codex", agent: "codex", agentName: "Codex", style: null,
    account: acct({
      identity: { kind: "account", label: "ChatGPT Plus", plan: "plus", email: "ada@example.com", organization: null, detail: null, billing: "plan" },
      windows: [win({ id: "primary", usedPercent: 22, windowMins: null, resetsAt: T + 4 * H })],
      fullest: "primary", resetCredits: { available: 1, nextExpiresAt: T + 13 * DAY },
    }),
  }),
  row({
    upstream: "cursor-sdk", name: "Cursor (official SDK)", type: "cursor-sdk", agent: "cursor", agentName: "Cursor", style: "key",
    account: acct({ identity: { kind: "account", label: "Cursor Pro", plan: "pro", email: "ada@example.com", organization: null, detail: null, billing: "plan" }, noWindows: "Cursor doesn't publish its plan's limits" }),
  }),
  row({ upstream: "grok", name: "Grok Build", agent: "grok-build", agentName: "Grok Build", style: null, ways: [] }),
  row({ upstream: "qoder", name: "Qoder", agent: "qoder", agentName: "Qoder", off: true, style: null }),
];

/** Now as the left bar holds it: a chat waiting for you and one at work on Claude's Default — its reviewer with it, a worker done —, one on Codex, one on a provider's key. */
const groups = () => {
  const on = (/** @type {string} */ upstream, /** @type {string} */ model) => ({ model, agent: upstream.startsWith("claude") ? "claude-code" : "codex", upstream });
  return {
    needs: [{ key: "chat:c2", chain: "c2", thread: null, group: "needs", title: "Migrate billing", under: [], ranOn: on("claude-code", "claude-opus-5-5") }],
    works: [
      {
        key: "chat:c1", chain: "c1", thread: null, group: "works", title: "Ship remote access", ranOn: on("claude-code", "claude-opus-5-5"),
        under: [
          { key: "thread:a1", thread: "a1", name: "Reviewer · checks exec.js", at: 0, ranOn: on("claude-code", "claude-sonnet-5-5") },
          { key: "thread:a2", thread: "a2", name: "Builder · writes tests", at: 0, ranOn: on("claude-code", "claude-sonnet-5-5"), waits: true },
        ],
      },
      { key: "chat:c3", chain: "c3", thread: null, group: "works", title: "Fix SSE reconnect", ranOn: on("codex", "gpt-5.5"), under: [] },
      { key: "chat:c4", chain: "c4", thread: null, group: "works", title: "On a key", ranOn: { model: "glm-5.3", upstream: "lab" }, under: [] },
    ],
  };
};

/**
 * The page on the fake DOM. Every call of the routes, of Check now, of the sheets and of Now is recorded.
 * @param {{ rows?: any[], entries?: any[], viewOnly?: boolean, now?: () => any }} [o]
 */
function open(o = {}) {
  let list = o.rows ?? rows();
  /** @type {[() => void, number][]} */
  const ticks = [];
  /** @type {[string, string][]} */
  const calls = [];
  /** @type {[string, boolean][]} */
  const checks = [];
  /** @type {any[]} */
  const opened = [];
  /** @type {string[]} */
  const signIns = [];
  /** @type {string[]} */
  const installs = [];
  /** @type {any[]} */
  const dialogs = [];
  /** @type {any[][]} */
  const menus = [];
  const acts = fakeH("span");
  const body = fakeH("div");
  const page = renderAccounts(/** @type {any} */ (body), {
    accounts: { rows: () => list, listen: () => () => {}, check: async () => {}, keep: (r) => { list = list.map((x) => (x.upstream === r.upstream ? r : x)); } },
    agents: /** @type {any} */ ({ now: () => ({ entries: o.entries ?? [{ id: "copilot", name: "GitHub Copilot", state: "off" }, { id: "qoder", name: "Qoder", state: "connected" }] }), listen: () => () => {}, keep: () => {} }),
    signIn: (u) => void signIns.push(u),
    install: (id) => void installs.push(id),
    useResetCredit: async () => {},
    check: async (r, many) => void checks.push([r.upstream, many]),
    now: () => /** @type {any} */ ((o.now ?? groups)()),
    openNow: (r) => void opened.push(r),
    viewOnly: () => !!o.viewOnly,
    acts: /** @type {any} */ (acts),
    clock: () => T,
  }, {
    h: /** @type {any} */ (fakeH),
    api: async (path, x) => {
      calls.push([x?.method || "GET", path]);
      return {};
    },
    dialog: /** @type {any} */ ((/** @type {any} */ d) => { dialogs.push(d); return { close() {} }; }),
    menu: /** @type {any} */ ((/** @type {any[]} */ items) => void menus.push(items)),
    every: (fn, ms) => {
      ticks.push([fn, ms]);
      return () => {};
    },
  });
  return { body, acts, page, calls, checks, opened, signIns, installs, dialogs, menus, ticks };
}

/** A card by its account. @param {any} body @param {string} upstream */
const cardOf = (body, upstream) => every(body, "acl-card").find((c) => c.attrs["data-upstream"] === upstream);

// (fails before: yes — no page said every account's plan at once)
test("the pure readings: the even pace's place, a reset's words, the line under a card, what spends each account, the resets ahead", () => {
  const list = /** @type {any[]} */ (rows());
  const [def, play, codex] = list;
  // 166 of the 5-hour window's 300 minutes have gone: an even pace is at 55 %.
  assert.equal(Math.round(Number(evenPace(def.account.windows[0], T)) * 100), 55);
  assert.equal(evenPace(codex.account.windows[0], T), null, "Codex named no length: no tick");
  assert.match(resetLine(def.account, def.account.windows[0], T), /^Resets .+ · in 2 h 14 m$/);
  assert.match(resetLine(play.account, play.account.windows[0], T), /^Back .+ · in 39 min$/, "a spent window says when it is back");
  assert.match(resetLine(def.account, def.account.windows[1], T), /^Resets \w{3} /, "three days off: its day, no countdown");

  const spent = footOf(list, play, T);
  assert.equal(spent?.tone, "error");
  assert.match(String(spent?.text), /^Spent until .+\. A chat on this account can switch to Default from its account pill\.$/);
  assert.match(String(footOf(list, codex, T)?.text), /^1 reset credit, saved for when the plan is spent · it expires /);
  const paced = { ...def, account: { ...def.account, windows: def.account.windows.map((/** @type {any} */ w) => (w.id === "opus" ? { ...w, pace: T + DAY } : w)) } };
  assert.match(String(footOf(list, paced, T)?.text), /^At this pace, its weekly Opus window runs out around /);
  assert.equal(footOf(list, def, T), null, "nothing to say: no line");

  const spend = spendersOf(/** @type {any} */ (groups()), new Set(list.filter((r) => !r.off).map((r) => r.upstream)));
  assert.deepEqual(spend.get("claude-code")?.map((s) => [s.title, s.role, s.run, s.waits]), [
    ["Migrate billing", "", false, true],
    ["Ship remote access", "lead", true, false],
    ["Reviewer · checks exec.js", "agent", true, false],
  ], "a worker that finished and waits for its lead spends nothing");
  assert.deepEqual(spend.get("codex")?.map((s) => s.title), ["Fix SSE reconnect"]);
  assert.equal(spend.has("lab"), false, "a provider's key is no account");
  assert.equal(spendWords(spend.get("claude-code") || []), "2 chats and 1 agent on it now");
  assert.equal(spendWords([]), "nothing on it now");

  const ahead = resetsAhead(list, T).map((x) => [x.words, x.spent]);
  assert.deepEqual(ahead.slice(0, 3), [["Work · 5-hour", true], ["Default · 5-hour", false], ["Codex · 5-hour", false]]);
  assert.ok(ahead.some(([w]) => w === "Default · weekly, weekly Opus"), "an account's windows that reset together are said once");
  assert.equal(cardName(list, def), "Claude Code · Default");
  assert.equal(cardName(list, codex), "Codex");

  const g = limitsGlance(/** @type {any} */ (list));
  assert.equal(g.share, 1, "the fullest is the spent one");
  assert.equal(g.reads, "spent");
  assert.deepEqual(g.spent.map((s) => [s.row.upstream, s.freeAt]), [["claude-code-work", T + 39 * MIN]]);
});

// (fails before: yes — a thread's chat read "lead" where its agent worked and no role where none did: Now's rows did not
// say whose thread a chat is, the page had no role for one, and its card counted a thread as a chat)
test("Spending now marks a thread's chat a thread, its sub-agent still an agent, and the card counts threads apart", () => {
  /** @param {string} id @param {string} chain @param {string} status @param {number} ago */
  const turn = (id, chain, status, ago) => ({ id, kind: "coding-agent", status, startedAt: T - ago, endedAt: null, meta: { chain, model: "gpt-5.5", agentKey: "codex", upstream: "codex" } });
  /** @type {Record<string, any>} */
  const chats = {
    c1: { title: "Ship remote access", project: "llmshim", when: T, unread: false, threads: ["t1", "t2"] },
    t1: { title: "Owner gate on every path", project: "llmshim", when: T, unread: false, threadOf: "c1", threads: [] },
    t2: { title: "Pairing sheet UI", project: "llmshim", when: T, unread: false, threadOf: "c1", threads: [] },
    c3: { title: "Fix SSE reconnect", project: "llmshim", when: T, unread: false, threads: [] },
  };
  const g = nowRows({
    runs: [turn("r1", "t1", "running", 2 * MIN), turn("r2", "t2", "paused", 3 * MIN), turn("r3", "c3", "running", 4 * MIN)],
    folds: new Map(),
    threads: new Map([["t1", [{ id: "sa1", origin: "agent", status: "running", card: { name: "Reviewer" }, description: "checks the gate", startedAt: T - MIN, model: "gpt-5.5", agent: "codex", upstream: "codex" }]]]),
    chats: (c) => chats[c] || null, unread: new Set(), holders: new Map(), now: T,
  });
  const spend = spendersOf(g, new Set(["claude-code", "codex"]));
  assert.deepEqual(spend.get("codex")?.map((s) => [s.title, s.role, s.waits]), [
    ["Pairing sheet UI", "thread", true],
    ["Owner gate on every path", "thread", false],
    ["Reviewer · checks the gate", "agent", false],
    ["Fix SSE reconnect", "", false],
  ], "a thread's chat is a thread, at work or waiting, whatever its agents do; the sub-agent at work for it an agent");
  assert.equal(spendWords(spend.get("codex") || []), "2 threads, 1 chat and 1 agent on it now");
  assert.equal(spendWords((spend.get("codex") || []).filter((s) => s.role !== "agent" && !s.waits)), "1 thread and 1 chat on it now", "the design's words");

  const { body } = open({ now: () => g });
  assert.match(textOf(cardOf(body, "codex")), /2 threads, 1 chat and 1 agent on it now/);
  assert.match(textOf(one(body, "acl-side")), /Codex · Plus\|Pairing sheet UI\|thread · waits\|Owner gate on every path\|thread\|Reviewer · checks the gate\|agent\|Fix SSE reconnect/);
});

// (fails before: yes — a chat read "lead" only while its own sub-agents worked, so one leading threads alone had no role;
// the owner's answer of 12-02: leading threads counts, as the design draws "Ship remote access v2")
test("Spending now marks a chat whose threads work or wait a lead; a finished thread leads nothing", () => {
  /** @param {string} id @param {string} chain @param {string} status @param {number} ago */
  const turn = (id, chain, status, ago) => ({ id, kind: "coding-agent", status, startedAt: T - ago, endedAt: null, meta: { chain, model: "gpt-5.5", agentKey: "codex", upstream: "codex" } });
  /** @type {Record<string, any>} */
  const chats = {
    c1: { title: "Ship remote access", project: "llmshim", when: T, unread: false, threads: ["t1"] },
    t1: { title: "Owner gate on every path", project: "llmshim", when: T, unread: false, threadOf: "c1", threads: [] },
    c2: { title: "Fix SSE reconnect", project: "llmshim", when: T, unread: false, threads: ["t2"] },
    t2: { title: "Pairing sheet UI", project: "llmshim", when: T, unread: false, threadOf: "c2", threads: [] },
  };
  /** @param {any[]} runs */
  const rolesOf = (runs) => {
    const g = nowRows({ runs, folds: new Map(), threads: new Map(), chats: (c) => chats[c] || null, unread: new Set(), holders: new Map(), now: T });
    return Object.fromEntries((spendersOf(g, new Set(["codex"])).get("codex") || []).map((s) => [s.title, s.role]));
  };
  assert.deepEqual(rolesOf([turn("r1", "c1", "running", MIN), turn("r2", "t1", "paused", 2 * MIN), turn("r3", "c2", "running", 3 * MIN)]), {
    "Ship remote access": "lead",
    "Owner gate on every path": "thread",
    "Fix SSE reconnect": "",
  }, "its thread waits for you: it leads; the other's thread runs nothing now, so it leads nothing");
  assert.equal(rolesOf([turn("r1", "c1", "running", MIN), turn("r2", "t1", "running", 2 * MIN)])["Ship remote access"], "lead", "its thread at work");
});

// (fails before: yes — no page)
test("the page: a card per account with windows, the plans that report none, the agents off, what spends each account and the resets", async () => {
  const { body, acts, opened } = open();
  const text = textOf(body);
  // Claude's two accounts named apart; Codex alone by its agent's name.
  assert.deepEqual(every(body, "acl-card").map((c) => c.attrs["data-upstream"]), ["claude-code", "claude-code-work", "codex"]);
  const def = cardOf(body, "claude-code");
  assert.match(textOf(def), /Claude Code · Default\|Max\|a••@example\.com · 2 chats and 1 agent on it now\|Weekly Opus 81%/);
  assert.ok(def.attrs.class.includes("is-warn"), "four-fifths of a window: amber");
  assert.equal(every(def, "acl-wp").length, 3, "each window that names its length has its even pace's tick");
  assert.equal(every(def, "acl-wp")[0].attrs.style, "left:55.3%");
  const play = cardOf(body, "claude-code-work");
  assert.ok(play.attrs.class.includes("is-error"));
  assert.match(textOf(play), /Northwind Labs · nothing on it now\|5-hour spent/);
  assert.match(textOf(one(play, "acl-foot")), /Spent until .+ can switch to Default/);
  const codex = cardOf(body, "codex");
  assert.equal(every(codex, "acl-wp").length, 0, "Codex named no length");
  assert.match(textOf(codex), /Codex\|Plus\|.*1 chat on it now\|5-hour 22%/);
  // The rest, each saying why it shows no window.
  assert.match(text, /Plans that don't report limits/);
  const quiet = every(body, "acl-qr").map((q) => [q.attrs["data-upstream"], textOf(q)]);
  assert.deepEqual(quiet.map(([u]) => u), ["cursor-sdk", "grok"]);
  assert.match(quiet[0][1], /Cursor\|Pro\|a••@example\.com · Cursor doesn't publish its plan's limits\./);
  assert.match(quiet[1][1], /Grok Build\|Not heard from yet\.\|Check now/);
  assert.match(text, /Off: Qoder, GitHub Copilot\. Their programs and switches stay in \|Settings › Coding agents/);
  // Beside: who spends each account, under its name and plan; a row opens its chat.
  const side = one(body, "acl-side");
  assert.match(textOf(side), /Spending now\|Default · Max\|Migrate billing\|waits\|Ship remote access\|lead\|Reviewer · checks exec\.js\|agent\|Codex · Plus\|Fix SSE reconnect/);
  assert.doesNotMatch(textOf(side), /Builder|On a key/);
  every(side, "acl-sr").find((b) => textOf(b).startsWith("Ship remote access"))?.dispatch("click");
  assert.deepEqual(opened.map((r) => r.key), ["chat:c1"]);
  assert.match(textOf(side), /Resets\|.+\|Work · 5-hour\|/);
  assert.equal(every(side, "acl-dot").length, 1, "the spent window's reset wears the red dot");
  // The head's acts: how old the oldest reading is, Check all, Add account.
  assert.match(textOf(acts), /Checking…\|Check all\|Add account/, "the stale Work is being checked");
  await settle();
});

// (fails before: yes — the page looked at Now every 15 s: opened first, as an address loads, it said "nothing on it now"
// of an account two chats ran on until then, the screenshots of 12-01)
test("Now's rows the left bar learns of after the page opened are drawn within two seconds", async () => {
  let shown = /** @type {any} */ ({ needs: [], works: [] });
  const { body, ticks } = open({ now: () => shown });
  await settle();
  assert.match(textOf(cardOf(body, "claude-code")), /nothing on it now/);
  assert.match(textOf(one(body, "acl-side")), /Nothing is spending a plan now\./);
  assert.equal(ticks.length, 1);
  assert.ok(ticks[0][1] <= 2000, `looked at every ${ticks[0][1]} ms`);
  shown = groups();
  ticks[0][0]();
  assert.match(textOf(cardOf(body, "claude-code")), /2 chats and 1 agent on it now/);
  assert.match(textOf(one(body, "acl-side")), /Ship remote access/);
});

// (fails before: yes — nothing checked a stale account as a page opened)
test("as it opens, a stale account whose plan reports windows is checked once, quietly; never on a view-only device", async () => {
  const a = open();
  await settle();
  assert.deepEqual(a.calls, [["POST", "/agent-accounts/claude-code-work/check"]], "only Work, read more than ten minutes ago; Cursor reports no windows, Grok isn't signed in");
  a.page.paint();
  await settle();
  assert.equal(a.calls.length, 1, "once an opening");
  assert.match(textOf(a.acts), /^Checked 11 min ago\|/, "the oldest reading's age");
  const b = open({ viewOnly: true });
  await settle();
  assert.deepEqual(b.calls, []);
});

// (fails before: yes — no page)
test("Check all asks every account on that is signed in or not heard from; Add account names one beside an agent that keeps several", async () => {
  const { acts, checks, dialogs, menus } = open();
  await settle();
  buttonsOf(acts).find((b) => textOf(b).endsWith("Check all"))?.dispatch("click");
  await settle();
  assert.deepEqual(checks, [["claude-code", true], ["claude-code-work", true], ["codex", true], ["cursor-sdk", true], ["grok", true]]);
  // Claude Code keeps a login per account, Cursor a key per account; Codex and Grok keep one login on this computer.
  buttonsOf(acts).find((b) => textOf(b).endsWith("Add account"))?.dispatch("click");
  assert.deepEqual(menus[0]?.map((x) => x.label), ["Claude Code account…", "Cursor account…"]);
  menus[0][0].onClick();
  assert.equal(dialogs[0]?.title, "Add a Claude Code account");
});

// (fails before: yes — no page)
test("nobody signed in: the agents whose plans report limits, each with what signs it in", async () => {
  const signedOut = row({ account: acct({ identity: { kind: "none", label: "", plan: null, email: null, organization: null, detail: null, billing: null }, signedOut: true }) });
  const { body, acts, signIns, installs, calls } = open({
    rows: [signedOut],
    entries: [
      { id: "claude-code", name: "Claude Code", state: "connected", upstreams: ["claude-code"], primary: "claude-code" },
      { id: "codex", name: "Codex", state: "ready" },
      { id: "antigravity-acp", name: "Antigravity", state: "missing", install: {} },
    ],
  });
  assert.equal(acts.kids[0].hidden, true, "no head's acts with nothing to check");
  // (fails before: yes — `.acl-acts` and the page's buttons set their display, which outdid [hidden]: the page with
  // nobody signed in still showed Check all and Add account, the screenshot of 12-01)
  const css = readFileSync("src/ui/harness/library/library.css", "utf8");
  for (const cls of ["acl-acts", "acl-btn"]) assert.match(css, new RegExp(`\\.${cls}\\[hidden\\][^{]*\\{ display: none; \\}`), `.${cls}[hidden] is hidden`);
  const text = textOf(body);
  assert.match(text, /No coding agent is signed in/);
  assert.match(text, /Claude Code\|Claude Pro, Max or Team, or an API key\|Sign in/);
  assert.match(text, /Codex\|ChatGPT Plus, Pro or Business · Installed, not connected\|Connect/);
  assert.match(text, /Antigravity\|A Google account · Not installed\|Install…/);
  assert.match(text, /What they cost is in \|Settings › Usage stats/);
  const press = (/** @type {string} */ words) => buttonsOf(body).find((b) => textOf(b).endsWith(words))?.dispatch("click");
  press("Sign in");
  press("Connect");
  press("Install…");
  await settle();
  assert.deepEqual(signIns, ["claude-code"]);
  assert.deepEqual(installs, ["antigravity-acp"]);
  assert.deepEqual(calls, [["POST", "/coding-agents/codex/connect"]]);
});

// (fails before: yes — the Library had no such page, Settings no link to it, and its row no gauge)
test("the page is the Library's, its row in the left bar shows the fullest window, and Settings › Coding agents links to it", () => {
  assert.ok(LIBRARY_PAGES.includes("accounts"));
  assert.equal(routeFor("library", { page: "accounts" }), "#/library/accounts");
  assert.deepEqual({ kind: parseRoute("#/library/accounts").kind, page: /** @type {any} */ (parseRoute("#/library/accounts")).page }, { kind: "library", page: "accounts" });
  const bar = readFileSync("src/ui/harness/sidebar.js", "utf8");
  assert.match(bar, /\{ id: "accounts", label: "Accounts & limits", icon: "gauge"/);
  assert.match(bar, /const g = limitsGlance\(cb\.limits\?\.rows\(\) \|\| \[\]\);/);
  assert.match(readFileSync("src/ui/harness/app.js", "utf8"), /limits: accountKeeper,/);
  assert.match(readFileSync("src/ui/harness/settings/agents.js", "utf8"), /routeFor\("library", \{ page: "accounts" \}\) \}, "Library › Accounts & limits"\)/);
});
