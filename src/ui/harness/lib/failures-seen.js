// @ts-check
// A failure of your own launch needs you in Now until you open its thread, on any page or a phone: Filament keeps it on
// the thread's try (`seen`; app/agent/subagents.js `see`). A retry that fails is a new try.
import { subagentRoutes } from "./subagents.js";
import { answerKey } from "./side.js";

/** The tries this page has told of: each drawing of an open thread says it again. @type {Set<string>} */
const told = new Set();

/** Its thread was opened where its Retry is: the failure is seen. @param {import("./subagents.js").SubagentRow} r */
export function markFailureSeen(r) {
  const key = answerKey(r);
  if (r.exchanges.at(-1)?.seen || told.has(key)) return;
  told.add(key);
  // One Filament did not hear is told again; one it refused is not.
  subagentRoutes(r.chainId).see(r.id).catch((/** @type {any} */ e) => void (e?.status || told.delete(key)));
}
