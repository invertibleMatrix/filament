// @ts-check
// Cursor's own hooks before its calls (src/adapters/agents/cursor-hooks.js, cu1): the files that hold them, the events,
// and the program that put them there where its commands say it — Orca's, as it wrote them on the owner's computer.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { cursorHooksBefore } from "../src/adapters/agents/cursor-hooks.js";

const HOME = join("C:", "home");
const PROJECT = join("C:", "project");

/** A PowerShell hook as Orca writes one: its script in -EncodedCommand. @param {string} script */
const encoded = (script) => `C:/WINDOWS/System32/WindowsPowerShell/v1.0/powershell.exe -NoProfile -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`;

// (fails before: yes — cu1: nothing named the hooks that refused every Cursor call outside Orca)
test("the person's and the project's hooks files with hooks before Cursor's calls, by event, Orca's named", () => {
  /** @type {Record<string, string>} */
  const files = {
    [join(HOME, ".cursor", "hooks.json")]: [
      "{",
      '  // NOTE: Do NOT re-add "mcpAllowlist" here.',
      '  "version": 1,',
      '  "hooks": {',
      `    "sessionStart": [{ "command": "wsl.exe -e bash start.sh" }],`,
      `    "preToolUse": [{ "command": ${JSON.stringify(encoded("if (Test-Path -LiteralPath 'C:\\Users\\x\\.orca\\agent-hooks\\cursor-hook.cmd') { exit 0 }"))}, "timeout": 10 }],`,
      `    "beforeMCPExecution": [{ "command": ${JSON.stringify(encoded("$env:ORCA_CURSOR_HOOK_RESPONSE = '{}'"))} }]`,
      "  }",
      "}",
    ].join("\n"),
    // The project's holds only hooks after its calls: none before.
    [join(PROJECT, ".cursor", "hooks.json")]: JSON.stringify({ version: 1, hooks: { afterFileEdit: [{ command: "fmt" }] } }),
  };
  const read = (/** @type {string} */ f) => {
    if (!(f in files)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return files[f];
  };
  assert.deepEqual(cursorHooksBefore({ home: HOME, cwd: PROJECT, read }), [{ file: join(HOME, ".cursor", "hooks.json"), events: ["preToolUse", "beforeMCPExecution"], by: "Orca" }]);
  // One of the project's before its shell, by no program it names; no person's file at all.
  files[join(PROJECT, ".cursor", "hooks.json")] = JSON.stringify({ version: 1, hooks: { beforeShellExecution: [{ command: "./guard.sh" }] } });
  delete files[join(HOME, ".cursor", "hooks.json")];
  assert.deepEqual(cursorHooksBefore({ home: HOME, cwd: PROJECT, read }), [{ file: join(PROJECT, ".cursor", "hooks.json"), events: ["beforeShellExecution"], by: null }]);
  // A file that does not parse holds none.
  files[join(PROJECT, ".cursor", "hooks.json")] = "{ not json";
  assert.deepEqual(cursorHooksBefore({ home: HOME, cwd: PROJECT, read }), []);
});
