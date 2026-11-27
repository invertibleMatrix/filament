// @ts-check
// An agent's recorded traits (src/core/parity/traits.js): versions in number order, the record for a version is the
// newest kept at or below it, and a trait no probe recorded reads as the fallback. The kept records themselves name
// their agent and version as their file does.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trait, versionOrder } from "../src/core/parity/traits.js";
import { TRAITS_DIR, recordsOf, traitsOf } from "./parity/records.js";

test("versions compare as numbers", () => {
  assert.ok(versionOrder("0.93.0", "0.110.0") < 0);
  assert.ok(versionOrder("1.5.15", "1.5.2") > 0);
  assert.equal(versionOrder("1.5", "1.5.0"), 0);
});

test("an agent's traits at a version: the newest record at or below it, the newest with none named", () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-traits-"));
  try {
    /** @param {string} version @param {boolean} words */
    const keep = (version, words) =>
      writeFileSync(join(dir, `probe-agent@${version}.json`), JSON.stringify({ agent: "probe-agent", version, model: "m", probedAt: "2026-11-26", traits: { "refusal.metaReachesModel": { value: words, probe: "refusal" } } }));
    keep("0.93.0", false);
    keep("0.110.0", true);
    writeFileSync(join(dir, "other@1.0.0.json"), JSON.stringify({ agent: "other", version: "1.0.0", model: "m", probedAt: "x", traits: {} }));
    assert.deepEqual(recordsOf("probe-agent", dir).map((r) => r.version), ["0.93.0", "0.110.0"]);
    assert.equal(traitsOf("probe-agent", undefined, dir)?.version, "0.110.0");
    assert.equal(traitsOf("probe-agent", "0.100.0", dir)?.version, "0.93.0");
    assert.equal(traitsOf("probe-agent", "0.50.0", dir), null);
    assert.equal(trait(traitsOf("probe-agent", "0.93.0", dir), "refusal.metaReachesModel"), false);
    assert.equal(trait(traitsOf("probe-agent", "0.93.0", dir), "hooks.http", "unprobed"), "unprobed");
    assert.equal(trait(null, "anything", 1), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every kept record names its agent and version as its file does, and each trait its probe", () => {
  for (const f of readdirSync(TRAITS_DIR).filter((n) => n.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(TRAITS_DIR, f), "utf8"));
    assert.equal(f, `${r.agent}@${r.version}.json`, f);
    assert.ok(r.model && r.probedAt, `${f}: model and date`);
    for (const [name, t] of Object.entries(r.traits)) assert.ok(/** @type {any} */ (t).probe, `${f}: ${name} names its probe`);
  }
});
