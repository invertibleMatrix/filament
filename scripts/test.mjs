#!/usr/bin/env node
// `npm test`: Node's test runner over every test file, each in a process of its own, eight at a time. `npm test --
// test/a.test.js test/b.test.js` runs those files alone, named from the project's folder, as a change's covering tests
// run; an option passes on to `node --test` after them, its value after `=` (`--test-name-pattern=…`, and
// `--test-timeout=…` over the one below).
//
// No file holds the run. A file whose process still runs a minute after its tests ended is held by something it left
// open: what holds it is named, the file fails and its process ends (test/helpers/stall.js). A test or hook that never
// ends fails at TEST_TIMEOUT_MS (`--test-timeout`), five times the longest a test takes under the run's load.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** How long one test, or one hook, may run before it fails. */
const TEST_TIMEOUT_MS = 5 * 60_000;

const asked = process.argv.slice(2);
// Options go ahead of the files: `node --test` takes whatever follows its first file for another file.
const options = asked.filter((a) => a.startsWith("-"));
const named = asked.filter((a) => !a.startsWith("-"));
const files = named.length ? named : ["test/*.test.js"];
const args = ["--test", "--test-concurrency=8", `--test-timeout=${TEST_TIMEOUT_MS}`, "--import", pathToFileURL(join(ROOT, "test", "helpers", "stall.js")).href, ...options, ...files];
// No Filament a test starts looks for its agents' updates on npm or Google's feed (app/agent-updates.js), whatever its
// settings: a test that is about them hands in its own.
const run = spawn(process.execPath, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, FILAMENT_AGENT_UPDATES: "0" } });
run.on("error", (e) => {
  process.stderr.write(`test: node --test could not start: ${e.message}\n`);
  process.exit(1);
});
run.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
