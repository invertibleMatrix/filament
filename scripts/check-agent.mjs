#!/usr/bin/env node
// @ts-check
// Filament's offline check of a coding agent's program (src/adapters/agents/vet/check.js), the one an update passes
// before Filament moves to it, run on a program here: in a throwaway room, its model a stand-in on this machine, so
// nothing of the person's is read or spent.
//   node scripts/check-agent.mjs claude-code                       the adapter npm installed for the whole computer
//   node scripts/check-agent.mjs codex --command <file> --version <v>
//   node scripts/check-agent.mjs antigravity-acp --command <agy> --version <v>
import { KNOWN_AGENTS } from "../src/core/catalogues.js";
import { packageVersion } from "../src/adapters/agents/agent-process.js";
import { CHECKED, STEP_WORDS, checkProgram } from "../src/adapters/agents/vet/check.js";

const [id, ...rest] = process.argv.slice(2);
/** @param {string} name */
const opt = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const agent = KNOWN_AGENTS.find((a) => a.id === id);
if (!agent || !Object.hasOwn(CHECKED, id)) {
  console.error(`usage: node scripts/check-agent.mjs <${Object.keys(CHECKED).join(" | ")}> [--command <file>] [--version <v>]`);
  process.exit(2);
}
const command = opt("--command") || agent.command;
const version = opt("--version") || ("npm" in agent.install ? packageVersion(command, agent.install.npm) : null);
if (!version) {
  console.error(`say which version ${command} is (--version)`);
  process.exit(2);
}
const r = await checkProgram({ id, command, args: agent.args, version, log: (level, msg) => level !== "debug" && console.error(`${level}: ${msg}`) });
console.log(r.ok ? `${id} ${r.version}: passed in ${(r.ms / 1000).toFixed(1)} s` : `${id} ${version}: did not ${STEP_WORDS[r.step]} (${r.step}): ${r.why} — ${(r.ms / 1000).toFixed(1)} s`);
process.exit(r.ok ? 0 : 1);
