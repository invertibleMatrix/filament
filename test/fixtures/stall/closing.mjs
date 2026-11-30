// A test file whose teardown ends a program it started without waiting for its end (test/test-stall.test.js): its
// process ends by itself a moment later, once that program has, which is no stall.
import { after, test } from "node:test";
import { spawn } from "node:child_process";

/** @type {import("node:child_process").ChildProcess | null} */
let program = null;

test("a program that runs on, started", async () => {
  program = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  await new Promise((r) => program?.once("spawn", () => r(undefined)));
});

after(() => void program?.kill());
