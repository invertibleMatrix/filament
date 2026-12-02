// @ts-check
// HarnessV3-ACP AC3-6: Antigravity's plan quota, which agy says nothing of over ACP, as agy's own `agy usage --json`
// reports it (adapters/agents/agy-usage.js): its groups as windows of model groups (core/agent-limits.js
// `agyQuotaWindows`), a bucket never touched without a reset; the report run by a stand-in program — its answer,
// nobody signed in, an agy that has no such command, one that gives no answer —, from a hard link of a program
// Filament installed, made again once agy's updater replaced it; a group's window spent stopping its models alone
// (`bounds`: the store, a failure's cause, a turn's record); and the whole path through the app against the fake agy —
// Check now, the account's plan's tier, an added account and an agy before 1.5.22 not read, and the windows after a turn.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { accountRecord, agyEveryModel, agyIdentity, agyQuotaWindows, bounds, meteredApart } from "../src/core/agent-limits.js";
import { USAGE_ARGS, readAgyUsage, usageLink } from "../src/adapters/agents/agy-usage.js";
import { createInstalls } from "../src/adapters/agents/installs.js";
import { createAgentAccounts } from "../src/services/agent-accounts.js";
import { agentCause } from "../src/adapters/agents/acp/failures.js";
import { planLimit } from "../src/core/turn-facts.js";
import { checkWords, notYetWords } from "../src/ui/lib/accounts.js";
import { startApp, copyFakeAcp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const FAKE_ACP = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");
const WEEK_MINS = 7 * 24 * 60;
const WIN = process.platform === "win32";

/** agy 1.5.22's report, as it printed it signed in (12-03, abridged): Gemini's group used, Claude and GPT's never touched. */
const REPORT = {
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t39%\t2026-12-08T21:31:27Z\n",
  duration_seconds: 0,
  num_turns: 0,
  usage: { input_tokens: 0 },
  command: {
    name: "usage",
    data: {
      description: "Within each group, models share a weekly limit and a 5-hour limit.",
      groups: [
        {
          name: "Gemini Models",
          description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen",
          buckets: [
            { id: "gemini-weekly", name: "Weekly Limit Remaining", description: "You have used some of your weekly limit, it will fully refresh in 6 days.", window: "weekly", remaining_fraction: 0.38620972633361816, reset_time: "2026-12-08T21:31:27Z" },
            { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "2026-12-03T02:29:56Z" },
          ],
        },
        {
          name: "Claude and GPT models",
          description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
          buckets: [
            { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
            { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          ],
        },
      ],
    },
  },
};
/** @type {import("../src/core/agent-limits.js").PlanWindow} */
const GEMINI = { id: "gemini-weekly", kind: "weekly", label: "Weekly · Gemini", usedPercent: 61.4, resetsAt: Date.parse("2026-12-08T21:31:27Z"), windowMins: WEEK_MINS, status: null, models: ["gemini-*"] };
/** @type {import("../src/core/agent-limits.js").PlanWindow} */
const GEMINI_5H = { id: "gemini-5h", kind: "session", label: "5-hour · Gemini", usedPercent: 0, resetsAt: Date.parse("2026-12-03T02:29:56Z"), windowMins: 300, status: null, models: ["gemini-*"] };
/** @type {import("../src/core/agent-limits.js").PlanWindow} */
const CLAUDE_GPT = { id: "3p-weekly", kind: "weekly", label: "Weekly · Claude and GPT", usedPercent: 0, resetsAt: null, windowMins: WEEK_MINS, status: null, models: ["claude-*", "gpt-*"] };
/** @type {import("../src/core/agent-limits.js").PlanWindow} */
const CLAUDE_GPT_5H = { id: "3p-5h", kind: "session", label: "5-hour · Claude and GPT", usedPercent: 0, resetsAt: null, windowMins: 300, status: null, models: ["claude-*", "gpt-*"] };
/** The report with every bucket spent, each resetting a day on. */
const SPENT = JSON.parse(JSON.stringify(REPORT).replace(/"remaining_fraction":[\d.]+/g, '"remaining_fraction":0').replace(/"reset_time":"[^"]+"/g, '"reset_time":"2026-12-09T00:00:00Z"'));
const SIGNED_OUT = "Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.";
const ADDED = "Antigravity reports its plan's quota only for this computer's main Google sign-in, so an account added beside it shows none.";

describe("Antigravity's plan as agy reports it (core/agent-limits.js)", () => {
  // (fails before: yes — the windows were read from Google's own answers, `bucketId` and `remainingFraction`: agy's
  // report gave none)
  test("its groups' buckets as windows: each bounds the models its group names, by the bucket's id, length and share", () => {
    assert.deepEqual(agyQuotaWindows(REPORT.command.data), [GEMINI, GEMINI_5H, CLAUDE_GPT, CLAUDE_GPT_5H]);
  });

  // (fails before: yes — a reset of the epoch's start read as one in 1970: the window read as reset long ago)
  test("a bucket never touched, its reset the epoch's start, has no reset known", () => {
    const [w] = agyQuotaWindows({ groups: [{ name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] }] });
    assert.equal(w.resetsAt, null);
    assert.equal(agyQuotaWindows({ groups: [{ name: "Gemini Models", buckets: [{ id: "g", window: "weekly", remaining_fraction: 1, reset_time: "not a time" }] }] })[0].resetsAt, null);
  });

  test("a spent bucket is refused; one without an id or a share is none; a group that names no family bounds every model; nothing from nothing", () => {
    const data = { groups: [{ name: "Models", buckets: [{ id: "all-5h", window: "5h", remaining_fraction: 0, reset_time: "2026-12-03T05:00:00Z" }, { window: "weekly", remaining_fraction: 1 }, { id: "nothing", window: "weekly" }, { id: "odd", window: "daily", remaining_fraction: 0.5 }] }] };
    assert.deepEqual(agyQuotaWindows(data), [
      { id: "all-5h", kind: "session", label: "5-hour · Models", usedPercent: 100, resetsAt: Date.parse("2026-12-03T05:00:00Z"), windowMins: 300, status: "rejected" },
      { id: "odd", kind: "other", label: "Quota · Models", usedPercent: 50, resetsAt: null, windowMins: null, status: null },
    ]);
    assert.deepEqual(agyQuotaWindows(null), []);
    assert.deepEqual(agyQuotaWindows({ groups: "x" }), []);
  });

  test("a window bounds its models alone, by id or the start of it, whatever agent prefix the route gives; one that names none bounds every model", () => {
    assert.equal(bounds(CLAUDE_GPT, "claude-sonnet-4-6"), true);
    assert.equal(bounds(CLAUDE_GPT, "antigravity/GPT-OSS-120B-medium"), true);
    assert.equal(bounds(CLAUDE_GPT, "gemini-3.8-flash-high"), false);
    assert.equal(bounds({ models: ["gemini-3.8-flash-high"] }, "gemini-3.8-flash-high"), true);
    assert.equal(bounds({ models: ["gemini-3.8-flash-high"] }, "gemini-3.8-flash-low"), false);
    assert.equal(bounds(/** @type {any} */ ({ id: "five_hour" }), "anything"), true);
    assert.equal(bounds(CLAUDE_GPT, null), true, "a turn whose model isn't known: every window may be its");
    assert.equal(meteredApart({ windows: [CLAUDE_GPT, GEMINI] }, "gemini-3.8-flash-high"), true);
    assert.equal(meteredApart({ windows: [CLAUDE_GPT] }, "gemini-3.8-flash-high"), false, "no group bounds it");
    assert.equal(meteredApart(/** @type {any} */ ({ windows: [{ id: "five_hour" }] }), "claude-opus-4-6"), false, "a plan of one allowance");
    assert.equal(meteredApart({ windows: [GEMINI] }, null), false);
  });

  // (fails before: yes — the identity was the sign-in's own, its email and its way in read from agy's kept token)
  test("who it is: a Google account on the tier agy named, and nothing its report doesn't say", () => {
    assert.deepEqual(agyIdentity({ tier: " Antigravity Starter Quota " }), { kind: "account", label: "Google account", plan: "Antigravity Starter Quota", email: null, organization: null, detail: null, billing: "plan" });
    assert.deepEqual(agyIdentity({ tier: "" }), { kind: "account", label: "Google account", plan: null, email: null, organization: null, detail: null, billing: "plan" });
  });
});

describe("agy's own report, run (adapters/agents/agy-usage.js)", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agy-usage-"));
  /** Filament's install of agy, as installs.js lays it out: `<id>/<version>/program/<its name>`. */
  const agent = join(root, "installed", "antigravity-acp");
  const folder = join(agent, "1.5.22");
  const PROGRAM = join(folder, "program", WIN ? "agy.cmd" : "agy");
  const LINK = join(folder, "usage", WIN ? "agy.cmd" : "agy");
  const reportFile = join(root, "report.json");
  const argvFile = join(root, "argv.jsonl");
  /**
   * The stand-in for agy: it notes what it was run with, plays agy's updater where asked (the program it ran from moved
   * aside, the newer one written in its place), and says what `STAND_IN_SAYS` names — the report, nobody signed in, no
   * such command, no JSON, or nothing at all.
   */
  const STAND_IN = `import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
const env = process.env;
appendFileSync(${JSON.stringify(argvFile)}, JSON.stringify({ argv: process.argv.slice(2), off: env.AGY_CLI_DISABLE_AUTO_UPDATE ?? null, pid: process.pid, by: "vetted" }) + "\\n");
if (env.STAND_IN_UPDATE) {
  renameSync(env.STAND_IN_UPDATE, join(dirname(env.STAND_IN_UPDATE), "." + basename(env.STAND_IN_UPDATE) + ".old.1a2b.tmp"));
  writeFileSync(env.STAND_IN_UPDATE, readFileSync(env.STAND_IN_NEWER));
}
const says = env.STAND_IN_SAYS || "report";
if (says === "report") process.stdout.write(readFileSync(${JSON.stringify(reportFile)}, "utf8"), () => process.exit(0));
else if (says === "signed-out") process.stderr.write(${JSON.stringify(`${SIGNED_OUT}\n`)}, () => process.exit(1));
else if (says === "unknown") process.stderr.write('Error: unknown command "usage" for "agy"\\nRun \\'agy --help\\' for usage.\\n', () => process.exit(1));
else if (says === "garbled") process.stdout.write("Gemini Models 39%", () => process.exit(0));
else setInterval(() => {}, 60_000);
`;
  /** The newer agy the stand-in updater writes: a report with every group spent, by which a run of it shows. */
  const NEWER = `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(argvFile)}, JSON.stringify({ argv: process.argv.slice(2), by: "newer" }) + "\\n");
process.stdout.write(${JSON.stringify(JSON.stringify(SPENT))}, () => process.exit(0));
`;
  /**
   * A program at `file` that runs `script` with this Node: npm's kind of shim on Windows, which names its script from
   * its own folder (two up, so a link of it in `usage/` runs the same one), a shell script elsewhere.
   * @param {string} file @param {string} script
   */
  const wrapper = (file, script) => (WIN ? `@"%~dp0\\node.exe" "%dp0%\\..\\..\\${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${join(dirname(file), "..", "..", script)}" "$@"\n`);
  const newerFile = join(root, WIN ? "newer.cmd" : "newer");
  /** What the stand-in was run with, a line a run. @returns {any[]} */
  const runs = () => (existsSync(argvFile) ? readFileSync(argvFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** @param {string} f */
  const sameFile = (f, g = PROGRAM) => {
    const [a, b] = [statSync(f, { bigint: true }), statSync(g, { bigint: true })];
    return a.dev === b.dev && a.ino === b.ino;
  };

  before(() => {
    mkdirSync(dirname(PROGRAM), { recursive: true });
    writeFileSync(join(agent, "stand-in.mjs"), STAND_IN);
    writeFileSync(join(agent, "newer.mjs"), NEWER);
    writeFileSync(PROGRAM, wrapper(PROGRAM, "stand-in.mjs"));
    writeFileSync(newerFile, wrapper(LINK, "newer.mjs"));
    if (!WIN) for (const f of [PROGRAM, newerFile]) chmodSync(f, 0o755);
    writeFileSync(reportFile, JSON.stringify(REPORT));
  });
  after(() => removeDirs(root));

  // (fails before: yes — there was no such reader: Filament read agy's Google sign-in and asked Google's private
  // service with it)
  test("the report's windows, run as `usage --json` with the account's variables and nothing of its sign-in", async () => {
    const read = await readAgyUsage({ command: PROGRAM, env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1", STAND_IN_SAYS: "report" } });
    assert.deepEqual(read, { signedIn: true, windows: [GEMINI, GEMINI_5H, CLAUDE_GPT, CLAUDE_GPT_5H] });
    assert.deepEqual(USAGE_ARGS, ["usage", "--json"]);
    const ran = runs().at(-1);
    assert.deepEqual([ran.argv, ran.off], [["usage", "--json"], "1"]);
  });

  // (fails before: yes — nobody signed in was told by no kept sign-in, never by agy's own words)
  test("nobody signed in: agy's exit 1 in its sign-in words", async () => {
    assert.deepEqual(await readAgyUsage({ command: PROGRAM, env: { STAND_IN_SAYS: "signed-out" } }), { signedIn: false });
  });

  // (fails before: yes — an agy with no `usage` was never run)
  test("an agy with no such command, or an answer that isn't the report, fails in a short reason", async () => {
    await assert.rejects(readAgyUsage({ command: PROGRAM, env: { STAND_IN_SAYS: "unknown" } }), /^Error: agy usage failed \(exit code 1\): Error: unknown command "usage" for "agy"$/);
    await assert.rejects(readAgyUsage({ command: PROGRAM, env: { STAND_IN_SAYS: "garbled" } }), /^Error: agy usage's answer wasn't JSON$/);
    await assert.rejects(readAgyUsage({ command: join(root, "nowhere", "agy.exe") }), /^Error: agy couldn't start \(ENOENT\)$/);
  });

  // (fails before: yes — no report was run, so none was bounded)
  test("one that gives no answer is ended with its time, and one stopped with its stop; neither runs on", async () => {
    const before = runs().length;
    const late = readAgyUsage({ command: PROGRAM, env: { STAND_IN_SAYS: "hang" }, waitMs: 3000 });
    await until(() => runs().length > before || null, "the stand-in running");
    await assert.rejects(late, /^Error: agy usage gave no answer in 3 s$/);
    assert.throws(() => process.kill(runs().at(-1).pid, 0), /ESRCH/, "its process ended before the read failed");
    const stop = new AbortController();
    const stopped = readAgyUsage({ command: PROGRAM, env: { STAND_IN_SAYS: "hang" }, signal: stop.signal });
    await until(() => runs().length > before + 1 || null, "the stand-in running");
    stop.abort();
    await assert.rejects(stopped, (e) => /** @type {any} */ (e).name === "AbortError");
    assert.throws(() => process.kill(runs().at(-1).pid, 0), /ESRCH/);
  });

  // (fails before: yes — the owner's of 12-03: run outside ACP, agy's updater replaces the program it ran from, and the
  // report ran nowhere but from Filament's vetted program)
  test("a program Filament installed runs from a link of its own, made again once agy's updater replaced it; the vetted program is never touched", async () => {
    const vetted = readFileSync(PROGRAM, "utf8");
    const first = await readAgyUsage({ command: PROGRAM, installed: { program: PROGRAM, folder }, env: { STAND_IN_UPDATE: LINK, STAND_IN_NEWER: newerFile } });
    assert.deepEqual(first, { signedIn: true, windows: [GEMINI, GEMINI_5H, CLAUDE_GPT, CLAUDE_GPT_5H] }, "run from the link, the vetted program");
    assert.notEqual(readFileSync(LINK, "utf8"), vetted, "the updater wrote the newer program over the link");
    assert.equal(sameFile(LINK), false);
    assert.equal(readFileSync(PROGRAM, "utf8"), vetted, "the vetted program as it was");
    assert.ok(readdirSync(dirname(LINK)).some((n) => /\.old\..*\.tmp$/.test(n)), "the link moved aside");
    const second = await readAgyUsage({ command: PROGRAM, installed: { program: PROGRAM, folder }, env: {} });
    assert.deepEqual(second, first, "the vetted program again, never the newer one");
    assert.equal(runs().at(-1).by, "vetted");
    assert.equal(sameFile(LINK), true, "the link made again");
    assert.deepEqual(readdirSync(dirname(LINK)), [WIN ? "agy.cmd" : "agy"], "what the updater left is gone");
  });

  // (fails before: yes — there was no link to make)
  test("a copy where the volume refuses a link, kept while it is the copy made, made again once replaced", async () => {
    const copyFolder = join(agent, "1.5.23");
    const refused = async () => {
      throw Object.assign(new Error("not on this volume"), { code: "EXDEV" });
    };
    const at = await usageLink(PROGRAM, copyFolder, { link: refused });
    assert.equal(readFileSync(at, "utf8"), readFileSync(PROGRAM, "utf8"));
    assert.equal(sameFile(at), false, "a copy, not a link");
    const made = statSync(at, { bigint: true });
    assert.equal(await usageLink(PROGRAM, copyFolder, { link: refused }), at);
    assert.equal(statSync(at, { bigint: true }).ino, made.ino, "the copy made is kept");
    writeFileSync(at, "the updater's newer program");
    await usageLink(PROGRAM, copyFolder, { link: refused });
    assert.equal(readFileSync(at, "utf8"), readFileSync(PROGRAM, "utf8"), "made again");
  });

  // (fails before: yes — there was nothing to find)
  test("the program Filament downloaded that a command names, with its version's folder; any other command is none", () => {
    const installs = createInstalls({ dir: join(root, "installed") });
    installs.putReceipt("antigravity-acp", { id: "antigravity-acp", version: "1.5.22", way: "binary", package: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22/agy.exe", command: PROGRAM, args: ["acp"], env: {}, at: 1 });
    assert.deepEqual(installs.downloaded(PROGRAM), { program: PROGRAM, folder });
    if (WIN) assert.deepEqual(installs.downloaded(PROGRAM.toUpperCase()), { program: PROGRAM, folder }, "in any case on Windows");
    assert.equal(installs.downloaded("agy"), null, "the person's own, on the PATH");
    assert.equal(installs.downloaded(join(root, "elsewhere", "agy.exe")), null);
  });
});

describe("a group's window spent stops its models alone", () => {
  const T0 = Date.UTC(2026, 11, 3, 12, 0, 0);
  const R = T0 + 3 * 24 * 3_600_000;
  const spentGroup = { ...CLAUDE_GPT, usedPercent: 100, status: /** @type {const} */ ("rejected"), resetsAt: R };
  const id = agyIdentity({ tier: "Antigravity Starter Quota" });
  const SOURCE = "agy usage";

  test("the store: shown spent, and the account not — free of no reset, its other models still with room", () => {
    const s = createAgentAccounts({ now: () => T0, log: () => {} });
    s.report("agy", { source: SOURCE, identity: id, windows: [spentGroup, { ...GEMINI, resetsAt: R }] });
    const v = /** @type {any} */ (s.view("agy"));
    assert.deepEqual(v.windows.map((/** @type {any} */ w) => [w.id, w.state]), [["3p-weekly", "spent"], ["gemini-weekly", "ok"]]);
    assert.deepEqual([v.spent, v.freeAt], [false, null]);
    s.report("cl", { source: "x", identity: id, windows: [{ ...spentGroup, models: undefined }] });
    assert.equal(/** @type {any} */ (s.view("cl")).spent, true, "a window of every model spends the account");
  });

  // (fails before: yes — the review of x105: an Antigravity account whose every group was spent read as having room, so
  // Filament could pick it and its turn fail)
  test("every group spent, where they bound every model agy runs between them: the account has no room, free again as the first resets; a family unread leaves it room", () => {
    assert.equal(agyEveryModel([CLAUDE_GPT, GEMINI]), true);
    assert.equal(agyEveryModel([CLAUDE_GPT]), false, "Gemini's family unread");
    assert.equal(agyEveryModel([{ ...CLAUDE_GPT, models: ["claude-*"] }, GEMINI]), false, "GPT's family unread");
    const s = createAgentAccounts({ now: () => T0, log: () => {} });
    const geminiSpent = { ...GEMINI, usedPercent: 100, status: /** @type {const} */ ("rejected"), resetsAt: T0 + 3_600_000 };
    s.report("agy", { source: SOURCE, identity: id, windows: [spentGroup, geminiSpent], whole: true, everyModel: true });
    assert.deepEqual([/** @type {any} */ (s.view("agy")).spent, /** @type {any} */ (s.view("agy")).freeAt], [true, T0 + 3_600_000], "free as Gemini's group resets, before Claude's");
    s.report("agy", { source: SOURCE, windows: [spentGroup, { ...GEMINI, resetsAt: R }], whole: true, everyModel: true });
    assert.deepEqual([/** @type {any} */ (s.view("agy")).spent, /** @type {any} */ (s.view("agy")).freeAt], [false, null], "one group with room");
    const other = { ...id, kind: /** @type {const} */ ("api-key"), label: "Gemini API key" };
    s.report("agy", { source: "agy", identity: other, windows: [spentGroup, geminiSpent] });
    assert.equal(/** @type {any} */ (s.view("agy")).spent, false, "another account's reading says nothing of whether its groups bound every model");
    s.report("part", { source: SOURCE, identity: id, windows: [spentGroup], whole: true, everyModel: false });
    assert.equal(/** @type {any} */ (s.view("part")).spent, false, "a family unread may have room still");
  });

  test("a whole reading is the plan's whole set: a window it no longer names — Gemini's as Google's answers had it — is gone from the store; any other reading keeps it", () => {
    const s = createAgentAccounts({ now: () => T0, log: () => {} });
    s.report("agy", { source: SOURCE, identity: id, windows: [CLAUDE_GPT, { ...GEMINI, id: "gemini-models" }], whole: true });
    s.report("agy", { source: SOURCE, windows: [CLAUDE_GPT, GEMINI], whole: true });
    assert.deepEqual(/** @type {any} */ (s.view("agy")).windows.map((/** @type {any} */ w) => w.id), ["3p-weekly", "gemini-weekly"]);
    s.report("agy", { source: "x", windows: [CLAUDE_GPT] });
    assert.deepEqual(/** @type {any} */ (s.view("agy")).windows.map((/** @type {any} */ w) => w.id), ["3p-weekly", "gemini-weekly"]);
  });

  test("a failure: an out until the group resets for its models; agy's own word on when, for the others; a rate where it said none", () => {
    const account = { spent: false, freeAt: null, windows: [{ state: "spent", models: spentGroup.models, resetsAt: R }] };
    const quota = Object.assign(new Error("Internal error"), { code: -32603, data: { details: "RESOURCE_EXHAUSTED (code 429): Individual quota reached. Resets in 2h10m40s." } });
    assert.deepEqual(agentCause(quota, account, "claude-sonnet-4-6"), { kind: "out", resets: R });
    const before = Date.now();
    const c = /** @type {any} */ (agentCause(quota, account, "gemini-3.8-flash-high"));
    assert.equal(c.kind, "out");
    assert.ok(c.resets >= before + 7_840_000 && c.resets <= Date.now() + 7_840_000, "in 2 h 10 min 40 s, as agy said");
    assert.deepEqual(agentCause(new Error("Rate limited"), account, "gemini-3.8-flash-high"), { kind: "rate", resets: null });
  });

  test("a turn's record: its plan stopped it where the spent window bounds its model", () => {
    const rec = (/** @type {string} */ model) => ({ id: "r1", ts: new Date(T0).toISOString(), totalMs: 1000, status: "error", upstream: "agy", upstreamModel: model, failure: { kind: "limit" }, acp: { account: accountRecord(id, [spentGroup, GEMINI], T0) } });
    assert.deepEqual(planLimit(rec("claude-opus-4-6"))?.windows, [{ id: "3p-weekly", label: "Weekly · Claude and GPT", resetsAt: R }]);
    assert.equal(planLimit(rec("gemini-3.8-flash-high")), null, "Gemini's turn: no plan's end");
  });

  // (fails before: yes — they said the quota was read from Google with Antigravity's own sign-in, an added account's too)
  test("the words Check now and an account with no window yet say for Antigravity: agy's own report, the main sign-in's alone", () => {
    const row = /** @type {any} */ ({ type: "acp", agent: "antigravity-acp", home: null });
    assert.equal(checkWords(row), "Ask Antigravity how much of its plan is left now: it reports it for this computer's main Google sign-in");
    assert.equal(notYetWords(row), "Antigravity reports its plan's quota after its turns: Check now reads it.");
    assert.equal(notYetWords({ ...row, home: "/work" }), ADDED);
  });
});

describe("Antigravity's plan through the app (the fake agy, its own report)", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agy-usage-app-"));
  const projDir = join(root, "project");
  const work = join(root, "work-account");
  const usageFile = join(root, "usage.json");
  /** What each upstream's program was run with, a line a start (FAKE_ACP_ARGV). */
  const argvOf = { agy: join(root, "agy.argv"), agywork: join(root, "agywork.argv"), agyold: join(root, "agyold.argv") };
  /** @type {any} */
  let shim;
  /** How many reports an upstream's program ran. @param {keyof typeof argvOf} id */
  const reports = (id) => (existsSync(argvOf[id]) ? readFileSync(argvOf[id], "utf8").split("\n").filter((l) => l === JSON.stringify(USAGE_ARGS)).length : 0);
  /**
   * A report with its resets ahead of the clock, as a live one's are (a window past its reset reads as reset), but a
   * bucket's never touched, which stays the epoch's start. @param {any} report
   */
  const ahead = (report) => JSON.stringify(report).replace(/"reset_time":"(?!1970)[^"]+"/g, () => `"reset_time":"${new Date(Date.now() + 6 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z")}"`);
  /** The fake as a program the catalogue knows by its name (`agy`): beside a shim of npm's kind on Windows. @param {string} name */
  const programNamed = (name) => {
    const dir = join(root, name);
    mkdirSync(dir);
    if (WIN) {
      copyFakeAcp(dir);
      writeFileSync(join(dir, `${name}.cmd`), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
      return join(dir, `${name}.cmd`);
    }
    writeFileSync(join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_ACP}" "$@"\n`);
    chmodSync(join(dir, name), 0o755);
    return join(dir, name);
  };
  before(async () => {
    mkdirSync(projDir);
    mkdirSync(work);
    writeFileSync(usageFile, ahead(REPORT));
    const agy = programNamed("agy");
    /** @param {keyof typeof argvOf} id @param {Record<string, any>} [env] @param {Record<string, any>} [more] */
    const acp = (id, env = {}, more = {}) => ({ command: agy, args: [], env: { FAKE_ACP_AGY: "1", FAKE_ACP_AGY_STEER: "1", FAKE_ACP_AGY_USAGE: usageFile, FAKE_ACP_ARGV: argvOf[id], ...env }, cwdDefault: projDir, permissions: "allow-all", hints: false, ...more });
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "agy", name: "Antigravity", type: "acp", acp: acp("agy", { FAKE_ACP_AGY_VERSION: "1.5.22" }) },
          { id: "agywork", name: "Antigravity (Work)", type: "acp", acp: acp("agywork", { FAKE_ACP_AGY_VERSION: "1.5.22" }, { home: work, account: "Work" }) },
          { id: "agyold", name: "Antigravity (1.5.15)", type: "acp", acp: acp("agyold") },
        ];
        cfg.routes = ["agy", "agywork", "agyold"].map((u) => ({ match: `${u}/*`, upstream: u, upstreamModel: "{1}", enabled: true }));
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(root);
  });
  /** Check now on one upstream: the route's answer. @param {string} id @returns {Promise<any>} */
  const check = async (id) => (await shim.api(`/api/agent-accounts/${id}/check`, { method: "POST" })).json();
  /** An upstream's health as the Usage page reads it. @param {string} id @returns {Promise<any>} */
  const healthOf = async (id) => (await (await shim.api("/api/usage/upstreams?hours=1")).json()).health[id];
  /** @param {string} id @returns {Promise<any>} */
  const row = async (id) => (await (await shim.api("/api/agent-accounts")).json()).agents.find((/** @type {any} */ r) => r.upstream === id);

  // (fails before: yes — nobody signed in was a sign-in Filament found none of, read from agy's keyring)
  test("nobody signed in with Google, as agy says: said, and no account claimed", async () => {
    writeFileSync(usageFile, "signed-out");
    try {
      const r = await check("agy");
      assert.deepEqual(r.checked, { read: false, said: "Antigravity says nobody is signed in with Google on this computer, so there's no plan's quota to read: a Gemini API key or Agent Platform is billed by use." });
      assert.equal(r.agent.account?.identity ?? null, null);
      assert.equal(reports("agy"), 1);
    } finally {
      writeFileSync(usageFile, ahead(REPORT));
    }
  });

  // (fails before: yes — the plan's windows came from Google's private service, asked with agy's own sign-in)
  test("Check now reads the plan's windows from agy's own report, a bucket never touched without a reset; the same again says so", async () => {
    const r = await check("agy");
    assert.deepEqual(r.checked, { read: true, said: null });
    assert.deepEqual(r.agent.account.windows.map((/** @type {any} */ w) => [w.id, w.label, w.usedPercent, w.state, w.models, w.resetsAt === null]), [
      ["gemini-weekly", "Weekly · Gemini", 61.4, "ok", ["gemini-*"], false],
      ["gemini-5h", "5-hour · Gemini", 0, "ok", ["gemini-*"], false],
      ["3p-weekly", "Weekly · Claude and GPT", 0, "ok", ["claude-*", "gpt-*"], true],
      ["3p-5h", "5-hour · Claude and GPT", 0, "ok", ["claude-*", "gpt-*"], true],
    ]);
    assert.deepEqual([r.agent.account.identity.label, r.agent.account.identity.email], ["Google account", null]);
    assert.equal(reports("agy"), 2);
    assert.deepEqual((await check("agy")).checked, { read: true, said: "Checked just now: Antigravity's plan is as it was." });
  });

  // (fails before: yes — an added account's sign-in was read from the token file in its folder)
  test("an added account gets no reading: its card says agy reports the main Google sign-in's alone", async () => {
    const r = await check("agywork");
    assert.deepEqual(r.checked, { read: false, said: ADDED });
    assert.equal(r.agent.account.noWindows, ADDED);
    assert.equal(reports("agywork"), 0, "agy was never asked");
  });

  // (fails before: yes — every agy 1.5 was read, through Google; an agy before 1.5.22 has no report of its own)
  test("an agy before 1.5.22 is not asked: its card says Update brings it", async () => {
    const r = await check("agyold");
    const older = "Antigravity 1.5.22 or later reports its plan's quota: Update on its card brings it.";
    assert.deepEqual(r.checked, { read: false, said: older });
    assert.equal(r.agent.account.noWindows, older);
    assert.equal(reports("agyold"), 0);
  });

  test("a session it opens names the plan's tier, and a turn's end reads the plan again once it is due", async () => {
    const bridge = shim.app.acp;
    const [every, retry] = [bridge.usageEveryMs, bridge.usageRetryMs];
    bridge.usageEveryMs = 0;
    bridge.usageRetryMs = 0;
    try {
      const was = reports("agy");
      const res = await shim.post("/v1/messages", { model: "agy/gemini-3.8-flash-high", max_tokens: 100, system: `Working directory: ${projDir}`, messages: [{ role: "user", content: "say hello" }] }, { "x-session-id": "agy-usage-1" });
      assert.equal(res.status, 200, await res.text());
      const plan = await until(async () => (await row("agy"))?.account?.identity?.plan || null, "the plan's tier");
      assert.equal(plan, "Google AI Plus", "as the fake agy names it");
      await until(async () => reports("agy") > was || null, "the plan read again");
      assert.equal((await row("agy")).account.identity.email, null, "nothing agy didn't say");
      assert.equal((await row("agy")).account.windows.length, 4);
    } finally {
      // Read again at their usual pace: a report under way would join the next Check now.
      bridge.usageEveryMs = every;
      bridge.usageRetryMs = retry;
    }
  });

  test("an allowance used up on a model its plan meters apart holds no wall on the agent; one with no group read yet is held as agy says", async () => {
    /** @param {string} model @param {string} chat */
    const fail = async (model, chat) => {
      const res = await shim.post("/v1/messages", { model, max_tokens: 100, system: `Working directory: ${projDir}`, messages: [{ role: "user", content: "~agyquota" }] }, { "x-session-id": chat });
      await res.text();
      assert.notEqual(res.status, 200);
    };
    await fail("agy/gemini-3.8-flash-high", "agy-usage-2");
    assert.equal((await healthOf("agy"))?.wall ?? null, null, "Gemini's group is metered apart: the agent still serves the others'");
    const before = Date.now();
    await fail("agywork/gemini-3.8-flash-high", "agy-usage-3");
    const wall = (await healthOf("agywork"))?.wall;
    assert.equal(wall?.kind, "out", "no group read: the whole agent is held");
    assert.ok(wall.until >= before + 7_840_000 && wall.until <= Date.now() + 7_840_000, `until agy's own word: ${wall.until - before}`);
  });

  // (fails before: yes — the review of x105: every group spent read as room, in the Library's row and the command line)
  test("Check now with every group spent: the account has no room, and is free again as the first group resets", async () => {
    writeFileSync(usageFile, ahead(SPENT));
    try {
      const r = await check("agy");
      assert.equal(r.checked.read, true);
      assert.deepEqual(r.agent.account.windows.map((/** @type {any} */ w) => [w.id, w.state]), [["gemini-weekly", "spent"], ["gemini-5h", "spent"], ["3p-weekly", "spent"], ["3p-5h", "spent"]]);
      assert.equal(r.agent.account.spent, true, "no model of it has room");
      assert.equal(r.agent.account.freeAt, Math.min(...r.agent.account.windows.map((/** @type {any} */ w) => w.resetsAt)));
    } finally {
      writeFileSync(usageFile, ahead(REPORT));
    }
  });
});
