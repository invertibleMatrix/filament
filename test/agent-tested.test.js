// @ts-check
// The coding agents' programs a Filament release was tested with (adapters/agents/tested.js): the build's own set reads,
// a set reads whole or not at all, and it takes nothing it can't vouch for — a package from anywhere but npm's registry,
// a tarball without a SHA-512 integrity, a folder that leaves node_modules, a field npm's `ci` doesn't read, a download
// outside Google's bucket; how a tested program installs on each system; and its hash, the same whatever the order.
import "./helpers/clean-env.js";
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { CHECKED } from "../src/adapters/agents/vet/check.js";
import { TESTED_ASSET } from "../src/core/catalogues.js";
import { ownTested, readTested, testedHash, testedInstallable } from "../src/adapters/agents/tested.js";

const CLAUDE_PKG = "@agentclientprotocol/claude-agent-acp";
const SHA = (/** @type {string} */ c) => `sha512-${c.repeat(86)}==`;
const HEX = "ab".repeat(64);
const BUCKET = "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.23-1/";

/** A tested set as scripts/pin-agents.mjs writes it: Claude's adapter with a dependency and an alias, Antigravity on two systems. @returns {any} */
function goodSet() {
  return {
    agents: {
      "claude-code": {
        version: "0.114.0",
        at: "2026-12-03",
        npm: {
          package: CLAUDE_PKG,
          lock: {
            [`node_modules/${CLAUDE_PKG}`]: {
              version: "0.114.0",
              resolved: `https://registry.npmjs.org/${CLAUDE_PKG}/-/claude-agent-acp-0.114.0.tgz`,
              integrity: SHA("A"),
              dependencies: { zod: "4.6.7", "sdk-win": "npm:@anthropic-ai/sdk@0.93.1", JSONStream: "^1.3.5 || 2.x", any: "", tagged: "latest" },
              bin: { "claude-agent-acp": "dist/index.js" },
              engines: { node: ">=22" },
            },
            "node_modules/zod": { version: "4.6.7", resolved: "https://registry.npmjs.org/zod/-/zod-4.6.7.tgz", integrity: SHA("B") },
            "node_modules/any": { version: "2.0.0", resolved: "https://registry.npmjs.org/any/-/any-2.0.0.tgz", integrity: SHA("G") },
            "node_modules/tagged": { version: "1.0.0", resolved: "https://registry.npmjs.org/tagged/-/tagged-1.0.0.tgz", integrity: SHA("H") },
            "node_modules/JSONStream": { version: "1.3.5", resolved: "https://registry.npmjs.org/JSONStream/-/JSONStream-1.3.5.tgz", integrity: SHA("F") },
            "node_modules/sdk-win": { name: "@anthropic-ai/sdk", version: "0.93.1", resolved: "https://registry.npmjs.org/@anthropic-ai/sdk/-/sdk-0.93.1.tgz", integrity: SHA("C"), optional: true, os: ["win32"], cpu: ["x64"] },
            "node_modules/zod/node_modules/zod": { version: "3.25.76", resolved: "https://registry.npmjs.org/zod/-/zod-3.25.76.tgz", integrity: SHA("D"), peer: true },
          },
        },
      },
      "antigravity-acp": {
        version: "1.5.23",
        at: "2026-12-03",
        feed: {
          windows_amd64: { url: `${BUCKET}windows-x64/cli_windows_x64.exe`, sha512: HEX },
          linux_amd64: { url: `${BUCKET}linux-x64/cli_linux_x64.tar.gz`, sha512: HEX },
        },
      },
    },
  };
}

describe("the release's tested programs", () => {
  test("the build's own set reads, and names only agents Filament checks offline", () => {
    // (fails before: yes — there was no set: an update of Filament brought none of its agents' programs)
    const own = ownTested();
    for (const id of Object.keys(own.agents)) assert.ok(Object.hasOwn(CHECKED, id), id);
    assert.equal(TESTED_ASSET, "tested-agents.json");
  });

  test("a good set reads whole: each agent's version, day, and tree or downloads", () => {
    // (fails before: yes — no reader of a set)
    const set = readTested(goodSet());
    const c = set.agents["claude-code"];
    assert.equal(c.version, "0.114.0");
    assert.equal(c.npm?.package, CLAUDE_PKG);
    assert.equal(Object.keys(c.npm?.lock || {}).length, 7);
    assert.equal(c.npm?.lock["node_modules/sdk-win"].name, "@anthropic-ai/sdk");
    // (fails before: yes — the review of tv-lock: an old package's capitals, which npm's registry still serves, refused the set)
    assert.equal(c.npm?.lock["node_modules/JSONStream"].version, "1.3.5");
    const a = set.agents["antigravity-acp"];
    assert.deepEqual(Object.keys(a.feed || {}), ["windows_amd64", "linux_amd64"]);
    assert.equal(a.npm, null);
  });

  test("how a tested program installs here: npm's package with its tree; Antigravity's download for this system, none for one it names none", () => {
    // (fails before: yes — an update installed npm's package by its version alone, its dependencies resolved anew)
    const set = readTested(goodSet());
    const claude = testedInstallable(set.agents["claude-code"], { platform: "linux", arch: "x64" });
    assert.deepEqual(claude?.npx, { name: CLAUDE_PKG, version: "0.114.0", args: [], env: {} });
    assert.equal(claude?.lock, set.agents["claude-code"].npm?.lock);
    const agyWin = testedInstallable(set.agents["antigravity-acp"], { platform: "win32", arch: "x64" });
    assert.equal(agyWin?.binary?.["windows-x86_64"]?.archive, `${BUCKET}windows-x64/cli_windows_x64.exe`);
    assert.equal(agyWin?.binary?.["windows-x86_64"]?.sha512, HEX);
    assert.equal(agyWin?.binary?.["windows-x86_64"]?.cmd, "agy.exe");
    assert.equal(testedInstallable(set.agents["antigravity-acp"], { platform: "darwin", arch: "arm64" }), null);
  });

  test("a set is refused whole, in words that name the agent, at anything it can't vouch for", () => {
    // (fails before: yes — each check below seen failing with its check taken out: a tarball from another host, one
    // without a SHA-512, a folder outside node_modules were all taken)
    /** @param {(s: any) => void} change @param {RegExp} said */
    const refused = (change, said) => {
      const s = goodSet();
      change(s);
      assert.throws(() => readTested(s), said);
    };
    const lock = (/** @type {any} */ s) => s.agents["claude-code"].npm.lock;
    refused((s) => (lock(s)["node_modules/zod"].resolved = "https://evil.example/zod/-/zod-4.6.7.tgz"), /claude-code: node_modules\/zod doesn't come from npm's registry/);
    refused((s) => (lock(s)["node_modules/zod"].resolved = "https://registry.npmjs.org/zod/-/zod-9.9.9.tgz"), /doesn't come from npm's registry as zod 4\.6\.7/);
    refused((s) => (lock(s)["node_modules/sdk-win"].resolved = "https://registry.npmjs.org/sdk-win/-/sdk-win-0.93.1.tgz"), /doesn't come from npm's registry as @anthropic-ai\/sdk/);
    refused((s) => (lock(s)["node_modules/zod"].integrity = "sha1-abc"), /node_modules\/zod has no SHA-512 integrity/);
    refused((s) => delete lock(s)["node_modules/zod"].integrity, /no SHA-512 integrity/);
    refused((s) => (lock(s)["node_modules/../evil"] = lock(s)["node_modules/zod"]), /isn't a folder of node_modules/);
    refused((s) => (lock(s)["lib/zod"] = lock(s)["node_modules/zod"]), /isn't a folder of node_modules/);
    refused((s) => (lock(s)["node_modules/zod"].license = "MIT"), /"license", which a tested tree doesn't hold/);
    refused((s) => (lock(s)["node_modules/zod"].os = ["win32; rm"]), /os isn't a list of systems/);
    // (fails before: yes — the review of tv-lock: a dependency asked for by an address, a git repository or a folder
    // was taken, which npm's `ci` would fetch from outside its registry where the tree didn't hold what it asks for)
    for (const spec of ["https://evil.example/e.tgz", "git+https://github.com/x/y.git", "file:../../..", "x/y", "github:x/y", "npm:@x/y@https://evil.example/y.tgz", "npm:../y"])
      refused((s) => (lock(s)["node_modules/zod"].dependencies = { evil: spec }), /node_modules\/zod's dependencies asks for something other than npm's registry's packages/);
    refused((s) => (lock(s)["node_modules/zod"].peerDependencies = { evil: "link:../x" }), /peerDependencies asks for something other/);
    refused((s) => (lock(s)["node_modules/zod"].optionalDependencies = { "../evil": "1.0.0" }), /optionalDependencies asks for something other/);
    // (fails before: yes — the same review: a download of another release in Google's bucket stood for this version)
    refused((s) => (s.agents["antigravity-acp"].feed.linux_amd64.url = `${BUCKET.replace("1.5.23-1", "1.5.15-1")}linux-x64/cli_linux_x64.tar.gz`), /its download for linux_amd64 isn't 1\.5\.23's/);
    refused((s) => delete lock(s)[`node_modules/${CLAUDE_PKG}`], /its tree doesn't hold @agentclientprotocol\/claude-agent-acp 0\.114\.0/);
    refused((s) => (s.agents["claude-code"].version = "0.113.0"), /its tree doesn't hold .* 0\.113\.0/);
    refused((s) => (s.agents["claude-code"].version = "0.114.0-preview.1"), /claude-code: its version isn't a release/);
    refused((s) => delete s.agents["claude-code"].at, /claude-code: it names no day it was checked/);
    refused((s) => (s.agents["claude-code"].npm.package = "claude-agent-acp-fork"), /its package isn't @agentclientprotocol\/claude-agent-acp/);
    refused((s) => (s.agents["cursor-agent"] = s.agents["claude-code"]), /cursor-agent: Filament doesn't keep cursor-agent's program itself/);
    refused((s) => (s.agents["antigravity-acp"].feed.windows_amd64.url = "https://example.com/agy.exe"), /antigravity-acp: its download for windows_amd64: its download isn't in Google's bucket/);
    refused((s) => (s.agents["antigravity-acp"].feed.linux_amd64.sha512 = "abc"), /its download for linux_amd64: its checksum isn't a SHA-512/);
    refused((s) => (s.agents["antigravity-acp"].feed = {}), /antigravity-acp: it names no download/);
    refused((s) => (s.agents["antigravity-acp"].npm = s.agents["claude-code"].npm), /it installs from Google's feed, not with npm/);
    refused((s) => (s.agents = []), /it lists no agents/);
  });

  test("a tree that leaves out a package one of its packages needs is refused; one Node finds from it, or a peer marked optional, is not", () => {
    // (fails before: yes — the review of tv-script: a tree npm left a system's optional program out of read whole, and
    // the people on that system would have installed Codex with no program to run)
    /** @param {(s: any) => void} change */
    const read = (change) => {
      const s = goodSet();
      change(s);
      return () => readTested(s);
    };
    const lock = (/** @type {any} */ s) => s.agents["claude-code"].npm.lock;
    const top = `node_modules/${CLAUDE_PKG}`;
    assert.throws(read((s) => delete lock(s)["node_modules/zod"]), new RegExp(`claude-code: ${top} needs zod, which its tree doesn't hold`));
    assert.throws(read((s) => (lock(s)[top].optionalDependencies = { "sdk-linux": "npm:@anthropic-ai/sdk@0.93.1" })), /needs sdk-linux, which its tree doesn't hold/);
    assert.throws(read((s) => (lock(s)["node_modules/zod/node_modules/zod"].peerDependencies = { ghost: "1.x" })), /node_modules\/zod\/node_modules\/zod needs ghost/);
    // A peer marked optional may be missing; one at the top is found from a nested package, as Node finds it.
    read((s) => {
      lock(s)["node_modules/zod/node_modules/zod"].peerDependencies = { ghost: "1.x", JSONStream: "*" };
      lock(s)["node_modules/zod/node_modules/zod"].peerDependenciesMeta = { ghost: { optional: true } };
    })();
    // A package nested under one is found from that one alone.
    const nested = (/** @type {any} */ s) => (lock(s)["node_modules/JSONStream/node_modules/inner"] = { version: "1.0.0", resolved: "https://registry.npmjs.org/inner/-/inner-1.0.0.tgz", integrity: SHA("I") });
    read((s) => {
      nested(s);
      lock(s)["node_modules/JSONStream"].dependencies = { inner: "1.0.0" };
    })();
    assert.throws(
      read((s) => {
        nested(s);
        lock(s)["node_modules/zod"].dependencies = { inner: "1.0.0" };
      }),
      /node_modules\/zod needs inner, which its tree doesn't hold/,
    );
  });

  test("a tested program's hash: the same whatever order it was written in, another where anything it installs differs", () => {
    // (fails before: yes — nothing told a program installed for the next Filament from that Filament's own)
    const a = readTested(goodSet()).agents["claude-code"];
    const s = goodSet();
    const l = s.agents["claude-code"].npm.lock;
    s.agents["claude-code"].npm.lock = Object.fromEntries(Object.entries(l).reverse());
    assert.equal(testedHash(readTested(s).agents["claude-code"]), testedHash(a));
    /** @type {any} */ (l)["node_modules/zod"].integrity = SHA("E");
    s.agents["claude-code"].npm.lock = l;
    assert.notEqual(testedHash(readTested(s).agents["claude-code"]), testedHash(a));
  });
});
