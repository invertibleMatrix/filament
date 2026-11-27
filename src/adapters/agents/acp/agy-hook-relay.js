// @ts-check
// Antigravity's hooks carried to Filament: before a tool call (t-agy-own-edits), after one, before each model call and
// as its turn would end (t-agy-turn-hooks). agy 1.5.15 runs the hooks of a folder's
// `.agents/hooks.json` as commands — on Windows through `cmd /s /c`, in that `.agents` folder, with agy's own
// environment — each handed the call as JSON on its input (its `toolCall`: `id`, `name`, `args`) and reading its
// answer from its output: `{ decision: "allow" }` runs it, `{ decision: "deny", reason }` refuses it, its model reading
// "tool call denied by pre-tool hook: <reason>" as the call's result and its turn going on; an answer without a
// decision refuses it too, with no reason at all, as a hook that fails or outlives its time does (probed offline:
// scripts/parity-probe.mjs `agyHooks`). Filament gives
// a session such a folder of its own (agy-hooks.js), whose hook runs this on the program Filament runs on, as Node:
// the payload is posted to the session's hook door (http/agent-hooks.js) at the address its file holds — a file only
// its own user can read, beside the folder and never in it, its path alone on the command line —, and Filament's
// answer written back as agy reads it. Where Filament says nothing of the call (no turn of the chat runs to judge it),
// or cannot be reached, a call of agy's own file tools, which it runs without asking anyone, is refused in Filament's
// words; any other goes on, to agy's own ask where it asks — what the door says there is the chat's switch again. Node's
// own modules alone: it starts once a call, from the app's folder.
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** agy's own tools that touch files and run without asking anyone, in every mode it has: refused where Filament cannot judge them. */
export const AGY_UNASKED = Object.freeze(["write_file", "edit_file", "read_file"]);

/** agy's answer that runs the call. */
export const AGY_ALLOW = Object.freeze({ decision: "allow" });
/** agy's answer that refuses the call, its model reading `reason`. @param {string} reason */
export const agyDeny = (reason) => ({ decision: "deny", reason });

/**
 * What the door said of a call: its answer (`body`, null where there is none), or why there is none, and whether the
 * same call may fare otherwise later (`again`: not one too large to be judged).
 * @typedef {{ body: any, why: string, again?: boolean }} Said
 */

/**
 * What agy is answered where Filament's door said `said.body`. Before a call: a decision of Filament's as it is; none —
 * the door answers `{}` where no turn of the chat runs to judge it, or Filament faulted —, the call goes on unless agy
 * runs it unasked, which is refused in words that say why and what to do. Before a model call: the system messages
 * Filament's answer injects, its words alone (agy's `injectSteps`, a message of `systemMessage` each), else nothing. As
 * its turn would end: Filament's `continue` with its reason, else nothing, and the turn ends. After a call, or for an
 * event Filament gives no hook: nothing, which is all agy reads there. Where Filament said nothing, none of these
 * says anything either: only a call of its own file tools has something to lose.
 * @param {any} payload  the hook's input @param {Said} said
 */
export function answerFor(payload, { body, why, again = true }) {
  const event = String(payload?.hookEventName || "PreToolUse");
  if (event === "PreInvocation") {
    const steps = Array.isArray(body?.injectSteps) ? body.injectSteps.map((/** @type {any} */ s) => s?.systemMessage?.systemMessage).filter((/** @type {unknown} */ t) => typeof t === "string" && t) : [];
    return steps.length ? { injectSteps: steps.map((/** @type {string} */ t) => ({ systemMessage: { systemMessage: t } })) } : {};
  }
  if (event === "Stop") return body?.decision === "continue" && typeof body.reason === "string" && body.reason ? { decision: "continue", reason: body.reason } : {};
  if (event !== "PreToolUse") return {};
  if (body && typeof body === "object" && (body.decision === "allow" || body.decision === "deny")) return body.decision === "deny" ? agyDeny(String(body.reason || "")) : AGY_ALLOW;
  const tool = String(payload?.toolCall?.name || "");
  if (!AGY_UNASKED.includes(tool)) return AGY_ALLOW;
  const how = why || "it said nothing of it: no turn of this chat was running to judge it, or Filament faulted";
  const next = again ? "Try it again in a moment; if it is refused again, go on without it and say so." : "Do it in smaller parts (a file written in pieces, a text replaced a part at a time), or go on without it and say so.";
  return agyDeny(`Not run: Filament could not judge this call (${how}), and the chat's switch judges every one of your file tools before it runs. ${next}`);
}

/**
 * The payload posted to the door, its answer read as JSON. @param {URL} url @param {string} body
 * @returns {Promise<Said>}
 */
function post(url, body) {
  return new Promise((done) => {
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers: { "content-type": "application/json" } }, (res) => {
      /** @type {Buffer[]} */
      const chunks = [];
      res.on("data", (/** @type {Buffer} */ c) => chunks.push(c));
      res.on("error", (e) => done({ body: null, why: `its answer broke off: ${e.message}` }));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode === 413) return done({ body: null, why: "the call is larger than Filament's hook takes", again: false });
        if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) return done({ body: null, why: `Filament answered ${res.statusCode}` });
        try {
          done({ body: JSON.parse(text), why: "" });
        } catch {
          done({ body: null, why: "Filament's answer was not JSON" });
        }
      });
    });
    req.on("error", (e) => done({ body: null, why: `Filament could not be reached: ${e.message}` }));
    req.end(body);
  });
}

/**
 * The hook: agy's input read whole, posted to the address `addressFile` holds, the answer written to `output`.
 * @param {string} addressFile @param {NodeJS.ReadableStream} input @param {NodeJS.WritableStream} output
 */
export async function relayHook(addressFile, input, output) {
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const c of input) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  const text = Buffer.concat(chunks).toString("utf8");
  /** @type {any} */
  let payload = {};
  try {
    payload = JSON.parse(text);
  } catch {}
  /** @type {Said} */
  let said;
  try {
    if (!addressFile) throw new Error("its hook names none");
    const address = readFileSync(addressFile, "utf8").trim();
    const event = String(payload?.hookEventName || "PreToolUse");
    said = /^[A-Za-z]+$/.test(event) ? await post(new URL(`${address}/hooks/${event}`), text) : { body: null, why: "the hook named no event" };
  } catch (e) {
    said = { body: null, why: `its address could not be read: ${/** @type {Error} */ (e).message}` };
  }
  await new Promise((r) => output.write(JSON.stringify(answerFor(payload, said)), () => r(undefined)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void relayHook(process.argv[2] || "", process.stdin, process.stdout).then(() => process.exit(0));
