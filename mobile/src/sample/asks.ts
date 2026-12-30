// Something of every kind that a chat can wait for, for a page that is tried: `?asks=all` in the browser.
import type { Row } from "../store/disk";

const MIN = 60_000;
const ALLOW = [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }];
const PATCH = `--- a/src/stick.js
+++ b/src/stick.js
@@ -12,7 +12,12 @@ export class Stick {
   constructor(el) {
     this.el = el;
-    this.x = this.y = 0;
+    this.at = null;
+    this.reach = 56;
+    el.addEventListener("pointerdown", (e) => this.take(e));
   }
 
+  /** It appears where the thumb lands, and follows no other finger. */
+  take(e) {
+    if (this.at) return;
+    this.at = { id: e.pointerId, x: e.clientX, y: e.clientY };
+  }
 
   read() {`;
const PLAN = `## What changes

The stick is drawn where the thumb lands. **Nothing** of the keyboard's way of steering moves.

1. \`src/stick.js\` takes the first finger on the left half and lets go of it when it lifts.
2. \`src/fire.js\` fires while the right half is held, and dashes on a double tap.
3. The belt level is played at 360 × 640.

## What stays

- The gamepad, and its dead zone of 0.12.
- The pause button's place.

\`\`\`js
stick.take(finger); // only the first
\`\`\``;

/** What waits in one chat, with the cards that hold no turn up. */
export function sampleAsks(chain: string, now = Date.now()): Row[] {
  const asks: object[] = [
    { id: "a1", kind: "permission", tool: "edit", question: "May it change this file?", options: ALLOW, words: true, judged: { reason: "The chat asks before it changes files", changes: [{ file: "src/stick.js", patch: PATCH, added: 9, removed: 1, created: false, deleted: false, every: false, omitted: 0 }], offer: { tool: "edit", shape: "*.js", itemId: 41 } } },
    { id: "a2", kind: "permission", tool: "edit", question: "May it change these files?", options: ALLOW, words: true, judged: { reason: "The chat asks before it changes files", changes: ["src/fire.js", "src/hud/pause-button.js", "test/touch.spec.js", "docs/controls.md"].map((file, i) => ({ file, patch: PATCH, added: 9 + i, removed: i, created: i === 2, deleted: false, every: false, omitted: 0 })), changesLeft: 2 } },
    { id: "a3", kind: "permission", tool: "bash", question: "May it run this command?", options: ALLOW, words: true, command: Array.from({ length: 18 }, (_, i) => `npx playwright test touch.spec.js --project=phone-${i + 1} --retries=2 &&`).join("\n") + "\necho all of them ran", judged: { reason: "It writes outside the folder" } },
    { id: "run.a4", kind: "question", from: "coding-agent", tool: "ask", question: "Before I build the controls", options: [], words: false, form: { kind: "question", agent: "Claude Code", title: "Before I build the controls", questions: [
      { id: "q1", header: "Stick", prompt: "Where should the stick stand?", required: true, words: "text", choices: [{ id: "f", label: "Where the thumb lands (Recommended)", description: "It floats, and is gone when the thumb lifts.", preview: "+------------------+\n|                  |\n|   ( o )     [ ]  |\n+------------------+" }, { id: "x", label: "Fixed, bottom left", description: "Always in the same place.", preview: "+------------------+\n|                  |\n|( o )        [ ]  |\n+------------------+" }] },
      { id: "q2", header: "Buttons", prompt: "Which buttons does a phone need?", several: true, words: "text", choices: [{ id: "d", label: "Dash" }, { id: "p", label: "Pause" }, { id: "m", label: "Map", description: "Only where there is one." }] },
      { id: "q3", header: "Reach", prompt: "How far may the thumb go, in points?", words: "integer", choices: [] },
    ] } },
    { id: "run.a5", kind: "plan", from: "coding-agent", tool: "plan", question: "Go on with this plan?", options: [], words: false, readOnly: true, form: { kind: "plan", agent: "Claude Code", plan: { name: "Touch controls that feel native", overview: "A stick that floats, hold to fire, and a double tap to dash.", text: PLAN, todos: [{ text: "Map how input is read", status: "completed" }, { text: "Floating stick", status: "in_progress" }, { text: "Hold to fire, double tap to dash", status: "pending" }] }, questions: [{ id: "permission", prompt: "How shall it go on?", choices: [{ id: "auto", label: "Yes, and edit without asking", kind: "allow_always" }, { id: "ask", label: "Yes, and ask before each edit", kind: "allow_once" }, { id: "no", label: "No, keep planning", kind: "reject_once", hears: true }] }] } },
    { id: "run.a6", kind: "link", from: "coding-agent", tool: "link", question: "Sign in to the store", options: [], words: false, form: { kind: "link", agent: "Codex", title: "Sign in to the store to send the build", detail: "It waits until you are back.", link: { url: "https://play.google.com/console/signin?continue=http%3A%2F%2Flocalhost%3A4181%2Fback&client=orbit-drift" }, questions: [] } },
    { id: "run.a7", kind: "secret", from: "coding-agent", tool: "secret", question: "A secret", options: [], words: false, form: { kind: "secret", agent: "Codex", secret: { label: "The store's upload key", host: "androidpublisher.googleapis.com", why: "The build goes to the internal testers.", note: "It is kept with this project's variables.", replaces: true }, questions: [] } },
    { id: "a8", kind: "question", tool: "ask", question: "What shall the level be called?", options: [], words: true, loopOnly: true },
    { id: "a9", kind: "vote", tool: "vote", question: "Which of the three icons?", options: [], words: false },
  ];
  const cards: object[] = [
    { id: "h1", held: { id: "h1", chainId: chain, at: now, until: now + 58_000, turn: 3, onTimeout: "accept", why: "", state: "waiting", by: null, answeredAt: null, started: [], failed: [], launches: [{ n: 1, description: "Build the floating stick", kind: "builder", model: "claude-sonnet-5-6", where: "copy", declines: "" }, { n: 2, description: "Check it at 360 px", kind: "reviewer", model: "gpt-6.3-astra", where: "copy", declines: "" }] } },
    { id: `side.${chain}.${now}`, side: { ids: ["stick", "fire"], at: now, turn: 3, until: now + 45_000, onTimeout: "decline", why: "two of them write the same folder", model: "claude-opus-5-6", tasks: [{ id: "stick", name: "Floating stick", writes: ["src/stick.js", "src/input.js"] }, { id: "fire", name: "Hold to fire", writes: [] }] } },
    { id: "w1", worker: { id: "w1", kind: "builder", description: "Port the collision code to the worker", account: "you@work", upstream: "codex", model: "codex/gpt-6.3-astra", state: "waiting" } },
  ];
  return [
    ...asks.map((ask: any, i) => ({ id: `ask:${ask.id}`, chain, ask: { from: "chat", at: now - (20 - i) * MIN, ...ask } })),
    ...cards.map(({ id, ...card }: any, i) => ({ id: `card:${id}`, chain, card: { at: now - 1000 + i, ...card } })),
  ];
}

/** A chat's last turn as one that its agent's plan stopped. */
export function stopped(said: any) {
  const last = said.turns.at(-1);
  const freeAt = Date.now() + 2 * 60 * MIN;
  const facts = { ...last?.facts, model: "gpt-6.3-astra", upstream: "codex", error: "You've hit your usage limit.", limit: { windows: [{ id: "5h", label: "5-hour", resetsAt: freeAt }], freeAt, reached: null, account: { kind: "account", label: "Pro", email: "you@example.com" }, upstream: "codex" } };
  return { ...said, turns: [...said.turns.slice(0, -1), { ...last, facts }] };
}

/** What a machine says to a call about one of these; undefined for any other. `gone`: the row that goes with it. */
export function sampleAnswer(rows: readonly Row[], method: string, path: string, body: any): { said: unknown; gone?: string } | undefined {
  const [, api, what, chain, of, id, more] = path.split("?")[0]!.split("/").map(decodeURIComponent);
  if (api !== "api") return;
  if (what === "runs" && more === "secret") return String(body?.value).startsWith("no") ? { said: { kept: false, said: "Google did not take it: it is a key of another project." } } : { said: { kept: true, said: "Kept with this project's variables" }, gone: `ask:${chain}.${id}` };
  if (what !== "sessions") return;
  const card = (kind: string) => rows.find((row) => row.chain === chain && row.card?.[kind]);
  if (of === "asks" && !id) return { said: { asks: rows.filter((row) => row.chain === chain && row.ask).map((row) => row.ask) } };
  if (of === "asks") return { said: {}, gone: `ask:${id}` };
  if (of === "rules") return { said: { ok: true } };
  if (of === "held-launches") {
    const held = card("held")?.card.held;
    return method === "GET" ? { said: { holds: held ? [{ ...held, left: held.until - Date.now() }] : [] } } : { said: { ok: true, hold: { ...held, state: "accepted" } }, gone: `card:${id}` };
  }
  if (of === "worker-choices" && method === "POST") return { said: { ok: true, choice: { account: "Codex", model: body?.model } }, gone: `card:${id}` };
  if (of === "graph" && id === "side-run" && method === "GET") return { said: { running: 1, turn: true, repo: true, worktree: true, checkoutMs: null, now: Date.now() } };
  if (of === "graph") return { said: { ok: true, started: body?.tasks?.map((task: any) => task.id), later: false, refused: [] }, gone: card("side")?.id };
}
