#!/usr/bin/env node
// @ts-check
// The table of each coding agent's tool limits that Filament ships (src/core/tool-limits-probed.js), built from the
// parity probes' records (test/fixtures/agent-traits/<agent>@<version>.json, scripts/parity-probe.mjs `limits` and
// `slow`) by src/core/tool-limits.js `toolLimitsOf`: an agent's limits are only ever what a probe of its own program
// measured. The probes' --write writes it again as they keep a record; test/tool-limits.test.js holds it to the records.
//   node scripts/tool-limits.mjs           say whether the table is the records'
//   node scripts/tool-limits.mjs --write   write it from them
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { toolLimitsOf } from "../src/core/tool-limits.js";
import { versionOrder } from "../src/core/parity/traits.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RECORDS = join(ROOT, "test", "fixtures", "agent-traits");
export const TABLE_FILE = join(ROOT, "src", "core", "tool-limits-probed.js");

/**
 * Each agent's limits from its records, oldest version first, those of a record that holds none left out.
 * @param {string} [dir] @returns {Record<string, import("../src/core/tool-limits.js").ProbedLimits[]>}
 */
export function probedTable(dir = RECORDS) {
  /** @type {Record<string, import("../src/core/tool-limits.js").ProbedLimits[]>} */
  const table = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const record = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const limits = toolLimitsOf(record);
    if (limits) (table[record.agent] ||= []).push({ version: String(record.version), limits });
  }
  for (const list of Object.values(table)) list.sort((a, b) => versionOrder(a.version, b.version));
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** The table's file, as written from `table`. @param {ReturnType<typeof probedTable>} table */
export const tableSource = (table) =>
  `// @ts-check
// Each coding agent's tool limits by the version its program was probed on (src/core/tool-limits.js), written by
// \`node scripts/tool-limits.mjs --write\` from the parity probes' records in test/fixtures/agent-traits: never by hand.

/** @type {Readonly<Record<string, readonly import("./tool-limits.js").ProbedLimits[]>>} */
export const PROBED_TOOL_LIMITS = Object.freeze(${JSON.stringify(table, null, 2)});
`;

/** Writes the table from the records; whether it changed. */
export function writeToolLimits() {
  const source = tableSource(probedTable());
  let was = "";
  try {
    was = readFileSync(TABLE_FILE, "utf8");
  } catch {}
  if (was === source) return false;
  writeFileSync(TABLE_FILE, source);
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--write")) process.stderr.write(`tool-limits: ${writeToolLimits() ? "written" : "already the records'"}: ${TABLE_FILE}\n`);
  else {
    const same = readFileSync(TABLE_FILE, "utf8") === tableSource(probedTable());
    process.stderr.write(`tool-limits: ${same ? "the table is the records'" : "the table is not the records': run node scripts/tool-limits.mjs --write"}\n`);
    process.exit(same ? 0 : 1);
  }
}
