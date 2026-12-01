// A test file that leaves two timers running (test/test-stall.test.js): its test passes, and they hold its process
// past its tests; its stall names where each was made.
import { test } from "node:test";
import { setTimeout as later } from "node:timers";

test("two timers left running", () => {
  setInterval(() => {}, 60_000);
  later(() => {}, 120_000);
});
