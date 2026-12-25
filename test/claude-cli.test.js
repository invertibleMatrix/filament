// @ts-check
// Claude Code's own CLI, kept by Filament beside its adapter (adapters/agents/claude-cli.js; the owner's of 12-22: Claude
// Code 2.1.354 knew Opus 5.6 and its effort levels, and the newest adapter shipped 2.1.353). A build's tested set pins
// the newest CLI where it is newer than the adapter's own — npm's tarball of the Agent SDK's package for each system,
// with its SHA-512 — which Filament installs in a folder of its own and names to each start of the adapter by
// CLAUDE_CODE_EXECUTABLE, unless the account names one, and never where the adapter's own is as new or unknown.
// (fails before: yes — every test: there was no such CLI, and the adapter ran the one it came with)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_SHIPPED, CLI_SYSTEMS, CLI_VAR, SDK_PACKAGE, adapterCli, cliRelease, cliSystem, cliTarball, createClaudeCli, readCli, sha512Hex, treeSdk } from "../src/adapters/agents/claude-cli.js";
import { readTested, testedHash } from "../src/adapters/agents/tested.js";
import { SHIPPED_SYSTEMS } from "../scripts/pin-agents.mjs";
import { removeTreeSync } from "../src/files/remove-tree.js";

const ADAPTER = "@agentclientprotocol/claude-agent-acp";
const HEX = "ab".repeat(64);
/** A tested CLI as a set holds it. @param {string} [sdk] @param {readonly string[]} [systems] */
const cliAt = (sdk = "0.3.354", systems = CLI_SYSTEMS) => ({ version: "2.1.354", sdk, programs: Object.fromEntries(systems.map((s) => [s, { url: cliTarball(s, sdk), sha512: HEX }])) });
/** An npm tarball's address as a tested tree names it. @param {string} pkg @param {string} v */
const tarball = (pkg, v) => `https://registry.npmjs.org/${pkg}/-/${pkg.split("/").pop()}-${v}.tgz`;
const SHA = (/** @type {string} */ c) => `sha512-${c.repeat(86)}==`;
/** The adapter's tree, its SDK beside it at `sdk`. @param {string} [sdk] */
const lockAt = (sdk = "0.3.353") => ({
  [`node_modules/${ADAPTER}`]: { version: "0.119.0", resolved: tarball(ADAPTER, "0.119.0"), integrity: SHA("A"), dependencies: { [SDK_PACKAGE]: sdk } },
  [`node_modules/${SDK_PACKAGE}`]: { version: sdk, resolved: tarball(SDK_PACKAGE, sdk), integrity: SHA("B") },
});
/** Claude Code's entry in a set. @param {any} [cli] */
const claudeEntry = (cli) => ({ version: "0.119.0", at: "2026-12-22", npm: { package: ADAPTER, lock: lockAt() }, ...(cli === undefined ? {} : { cli }) });

let root = "";
before(() => {
  root = mkdtempSync(join(tmpdir(), "filament-claude-cli-"));
});
after(() => removeTreeSync(root));
let n = 0;

describe("the CLI a tested set pins", () => {
  test("taken as npm's tarball of the SDK's package for each system, at a release newer than the tree's, with a SHA-512", () => {
    assert.deepEqual(readCli(cliAt(), "0.3.353"), cliAt());
    assert.deepEqual(Object.keys(readCli(cliAt("0.3.354", CLI_SHIPPED), "0.3.353").programs), [...CLI_SHIPPED], "the systems Filament's builds run on are enough");
  });

  test("anything it can't vouch for is refused in words", () => {
    const bad = (/** @type {any} */ raw, /** @type {string | null} */ sdk, /** @type {RegExp} */ said) => assert.throws(() => readCli(raw, sdk), said);
    bad(cliAt("0.3.353"), "0.3.353", /no newer than the 0\.3\.353 its tree holds/);
    bad(cliAt(), null, /its tree holds no @anthropic-ai\/claude-agent-sdk/);
    bad({ ...cliAt(), extra: 1 }, "0.3.353", /has "extra"/);
    bad({ ...cliAt(), version: "2.1" }, "0.3.353", /version isn't a release/);
    const other = cliAt();
    other.programs["win32-x64"].url = "https://example.com/claude.tgz";
    bad(other, "0.3.353", /win32-x64 isn't npm's tarball of @anthropic-ai\/claude-agent-sdk-win32-x64 0\.3\.354/);
    const behind = cliAt();
    behind.programs["win32-x64"].url = cliTarball("win32-x64", "0.3.353");
    bad(behind, "0.3.353", /isn't npm's tarball/);
    const bare = cliAt();
    bare.programs["linux-x64"].sha512 = "";
    bad(bare, "0.3.353", /linux-x64 has no SHA-512/);
    bad(cliAt("0.3.354", ["win32-x64"]), "0.3.353", /names no download for darwin-arm64, linux-arm64, linux-x64/);
    bad({ ...cliAt(), programs: { ...cliAt().programs, "beos-x64": { url: "x", sha512: HEX } } }, "0.3.353", /"beos-x64" isn't a system/);
  });

  test("a set reads it on Claude Code's entry alone, and it moves no hash of the adapter's", () => {
    const withCli = readTested({ agents: { "claude-code": claudeEntry(cliAt()) } }).agents["claude-code"];
    const without = readTested({ agents: { "claude-code": claudeEntry() } }).agents["claude-code"];
    assert.deepEqual([withCli.cli?.version, without.cli], ["2.1.354", null]);
    assert.equal(testedHash(withCli), testedHash(without), "a program of its own: the adapter's tree is the same tree");
    assert.throws(() => readTested({ agents: { "claude-code": claudeEntry({ ...cliAt("0.3.353") }) } }), /claude-code: its CLI comes in @anthropic-ai\/claude-agent-sdk 0\.3\.353, no newer/);
    const codex = "@openai/codex";
    assert.throws(
      () => readTested({ agents: { codex: { version: "0.177.1", at: "2026-12-22", npm: { package: codex, lock: { [`node_modules/${codex}`]: { version: "0.177.1", resolved: tarball(codex, "0.177.1"), integrity: SHA("C") } } }, cli: cliAt() } } }),
      /codex: it runs no Claude Code CLI of Filament's/,
    );
  });

  test("the systems a pin needs are the ones Filament's builds run on, as the SDK names them", () => {
    const sdkName = { windows_amd64: "win32-x64", darwin_arm64: "darwin-arm64", linux_amd64: "linux-x64", linux_arm64: "linux-arm64" };
    assert.deepEqual([...CLI_SHIPPED].sort(), SHIPPED_SYSTEMS.map((s) => sdkName[/** @type {keyof typeof sdkName} */ (s)]).sort());
  });

  test("an SDK release's CLI, as npm's documents give it: its version, each system's tarball, its integrity in hex", async () => {
    const integrity = `sha512-${Buffer.alloc(64, 7).toString("base64")}`;
    /** @type {string[]} */
    const asked = [];
    const read = async (/** @type {string} */ pkg, /** @type {string} */ v) => {
      asked.push(`${pkg}@${v}`);
      if (pkg === SDK_PACKAGE) return { claudeCodeVersion: "2.1.354", optionalDependencies: { [`${SDK_PACKAGE}-win32-x64`]: v, [`${SDK_PACKAGE}-linux-x64`]: v } };
      return { dist: { tarball: cliTarball(pkg.slice(SDK_PACKAGE.length + 1), v), integrity } };
    };
    const c = await cliRelease(read, "0.3.354");
    assert.deepEqual(c, { version: "2.1.354", sdk: "0.3.354", programs: { "linux-x64": { url: cliTarball("linux-x64", "0.3.354"), sha512: "07".repeat(64) }, "win32-x64": { url: cliTarball("win32-x64", "0.3.354"), sha512: "07".repeat(64) } } });
    assert.deepEqual(asked, [`${SDK_PACKAGE}@0.3.354`, `${SDK_PACKAGE}-linux-x64@0.3.354`, `${SDK_PACKAGE}-win32-x64@0.3.354`]);
    await assert.rejects(cliRelease(async () => ({}), "0.3.354"), /names no Claude Code release it carries/);
    assert.equal(sha512Hex("sha1-abc"), null);
  });

  test("this computer as the SDK names it; the SDK release a tree holds, nested under the adapter first", () => {
    assert.deepEqual([cliSystem("win32", "x64"), cliSystem("darwin", "arm64"), cliSystem("linux", "x64", false), cliSystem("linux", "arm64", true), cliSystem("freebsd", "x64")], ["win32-x64", "darwin-arm64", "linux-x64", "linux-arm64-musl", null]);
    assert.equal(treeSdk(lockAt("0.3.353"), ADAPTER), "0.3.353");
    assert.equal(treeSdk({ ...lockAt("0.3.341"), [`node_modules/${ADAPTER}/node_modules/${SDK_PACKAGE}`]: { version: "0.3.353" } }, ADAPTER), "0.3.353");
    assert.equal(treeSdk({}, ADAPTER), null);
  });
});

/**
 * An install of the adapter as Filament makes one, its SDK carrying `cli` (nested under the adapter where `nested`).
 * @param {string} cli @param {boolean} [nested] @returns {string}  its command
 */
function adapterAt(cli, nested = false) {
  const folder = join(root, `adapter-${n++}`);
  const sdk = nested ? join(folder, "node_modules", ADAPTER, "node_modules", SDK_PACKAGE) : join(folder, "node_modules", SDK_PACKAGE);
  mkdirSync(sdk, { recursive: true });
  writeFileSync(join(sdk, "package.json"), JSON.stringify({ name: SDK_PACKAGE, version: "0.3.0", claudeCodeVersion: cli }));
  return join(folder, "node_modules", ".bin", "claude-agent-acp.cmd");
}

describe("Filament's CLI, installed and named to the adapter", () => {
  /**
   * The CLI as the server keeps it, over a download that writes the command where it unpacks (`fails`: one that
   * throws), its downloads and installs counted.
   * @param {{ cli?: any, fails?: () => boolean, clock?: { t: number } }} [o]
   */
  const kept = ({ cli = cliAt(), fails = () => false, clock = { t: 0 } } = {}) => {
    const dir = join(root, `cli-${n++}`);
    /** @type {string[]} */
    const downloads = [];
    /** @type {string[]} */
    const installed = [];
    const own = createClaudeCli({
      dir,
      cli: () => (cli ? readCli(cli, "0.3.353") : null),
      adapter: ADAPTER,
      download: async (p) => {
        downloads.push(p.program.archive);
        await new Promise((r) => setTimeout(r, 10));
        if (fails()) throw new Error("its checksum isn't the one npm's registry gives");
        const file = join(p.folder, "program", ...p.program.cmd.split("/"));
        mkdirSync(join(file, ".."), { recursive: true });
        writeFileSync(file, "MZ");
      },
      log: () => {},
      onInstalled: (v) => installed.push(v),
      platform: "win32",
      arch: "x64",
      now: () => clock.t,
    });
    return { own, dir, downloads, installed, clock };
  };

  test("installed once for this computer, at a start or two at once; named to an adapter whose own CLI is older", async () => {
    const k = kept();
    assert.equal(k.own.installed(), null);
    await Promise.all([k.own.ready(), k.own.ready(), k.own.ensure()]);
    assert.deepEqual(k.downloads, [cliTarball("win32-x64", "0.3.354")], "one download, this computer's");
    assert.deepEqual(k.installed, ["2.1.354"], "its install told: Claude Code's lists are asked again");
    const at = k.own.installed();
    assert.equal(at?.command, join(k.dir, "2.1.354", "program", "package", "claude.exe"));
    assert.deepEqual(k.own.envFor(adapterAt("2.1.353"), {}), { [CLI_VAR]: at?.command });
    assert.deepEqual(k.own.envFor(adapterAt("2.1.353", true), {}), { [CLI_VAR]: at?.command }, "an SDK nested under the adapter");
    await k.own.ready();
    assert.equal(k.downloads.length, 1, "installed: nothing more");
    assert.deepEqual(k.own.view(), { version: "2.1.354", installed: true, installing: false, failed: null, folder: join(k.dir, "2.1.354", "program", "package") });
  });

  test("never where the adapter's own is as new, or not known, or the account names one of its own", async () => {
    const k = kept();
    await k.own.ensure();
    assert.deepEqual(k.own.envFor(adapterAt("2.1.354"), {}), {}, "the same CLI");
    assert.deepEqual(k.own.envFor(adapterAt("2.1.360"), {}), {}, "a newer one the adapter came with");
    assert.deepEqual(k.own.envFor("claude-agent-acp", {}), {}, "the person's own install on the PATH: its CLI isn't known");
    assert.deepEqual(k.own.envFor(adapterAt("2.1.353"), { [CLI_VAR]: "D:/my/claude.exe" }), {}, "the account's own is kept");
    assert.equal(adapterCli(join(root, "nowhere", "node_modules", ".bin", "x.cmd"), ADAPTER), null);
  });

  test("a download that fails leaves the adapter on its own CLI, tried again later; the folders of other versions go", async () => {
    let failing = true;
    const k = kept({ fails: () => failing });
    await k.own.ensure();
    assert.equal(k.own.installed(), null);
    assert.match(String(k.own.view()?.failed), /checksum/);
    assert.deepEqual(k.own.envFor(adapterAt("2.1.353"), {}), {});
    assert.equal(existsSync(join(k.dir, "2.1.354")), false, "nothing half made stays");
    failing = false;
    await k.own.ensure();
    assert.equal(k.downloads.length, 1, "not again at once");
    k.clock.t += 10 * 60_000;
    mkdirSync(join(k.dir, "2.1.300", "program"), { recursive: true });
    await k.own.ensure();
    assert.equal(k.downloads.length, 2, "again once its while is past");
    assert.ok(k.own.installed());
    assert.equal(existsSync(join(k.dir, "2.1.300")), false, "an earlier version's folder goes");
  });

  // (fails before: yes — a program cut short as it unpacked, by a computer that went down, was taken as installed for good)
  test("a download cut short as it unpacks is no install: the next start downloads it again", async () => {
    const k = kept();
    const half = join(k.dir, "2.1.354", "program", "package", "claude.exe");
    mkdirSync(join(half, ".."), { recursive: true });
    writeFileSync(half, "M");
    assert.deepEqual([k.own.installed(), k.own.view()?.installed, k.own.envFor(adapterAt("2.1.353"), {})], [null, false, {}]);
    await k.own.ready();
    assert.equal(k.downloads.length, 1);
    assert.equal(readFileSync(String(k.own.installed()?.command), "utf8"), "MZ");
  });

  test("a set that pins none: nothing installed, nothing named", async () => {
    const k = kept({ cli: null });
    await k.own.ready();
    assert.deepEqual([k.downloads, k.own.view(), k.own.envFor(adapterAt("2.1.353"), {})], [[], null, {}]);
  });

  test("while Filament keeps no agent's program by itself (its updates' switch), nothing is installed; one installed runs", async () => {
    let on = false;
    const dir = join(root, `cli-${n++}`);
    /** @type {string[]} */
    const downloads = [];
    const own = createClaudeCli({
      dir,
      cli: () => readCli(cliAt(), "0.3.353"),
      adapter: ADAPTER,
      download: async (p) => {
        downloads.push(p.program.archive);
        const file = join(p.folder, "program", ...p.program.cmd.split("/"));
        mkdirSync(join(file, ".."), { recursive: true });
        writeFileSync(file, "MZ");
      },
      enabled: () => on,
      log: () => {},
      platform: "win32",
      arch: "x64",
    });
    await own.ready();
    assert.deepEqual([downloads, own.installed()], [[], null]);
    on = true;
    await own.ready();
    on = false;
    assert.ok(own.envFor(adapterAt("2.1.353"), {})[CLI_VAR], "installed before the switch went off: it runs");
  });
});

describe("the CLI in words", () => {
  test("the card's menu and `filament agents` say the same", async () => {
    const { cliWords: page } = await import("../src/ui/harness/lib/coding-agents.js");
    const { cliWords: cli } = await import("../src/cli/commands.js");
    const base = { version: "2.1.354", installed: true, installing: false, failed: null, runs: true, adapter: "2.1.353" };
    const cases = /** @type {[any, string | null][]} */ ([
      [base, "Claude Code 2.1.354 · Filament's, newer than the adapter's 2.1.353"],
      [{ ...base, installed: false, installing: true, runs: false }, "Installing Claude Code 2.1.354, newer than the adapter's 2.1.353…"],
      [{ ...base, installed: false, failed: "its checksum isn't the one npm's registry gives", runs: false }, "Claude Code 2.1.354 couldn't be installed (its checksum isn't the one npm's registry gives): it runs the adapter's 2.1.353"],
      [{ ...base, runs: false, adapter: "2.1.360" }, "Claude Code 2.1.360 · the adapter's own"],
      [{ ...base, runs: false, adapter: null }, null],
    ]);
    for (const [c, said] of cases) assert.deepEqual([page(c), cli(c)], [said, said], JSON.stringify(c));
  });
});
