// A made-up turn that runs, told as a machine tells it to whoever follows (src/http/admin/run-socket.js): its steps, and
// its words as they are written. It begins as its chat is first opened, and ends about a minute later.
import { eventsOf, turnsOf, type Said } from "./said";

const WORD_MS = 55;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
type Block = { type: "text" | "thinking"; text: string };

export function sampleRun(chain: string, title: string, onEnd: () => void) {
  const n = turnsOf(chain, title).length + 1;
  const startedAt = Date.now();
  const log: Record<string, unknown>[] = [];
  const blocks: Block[] = [];
  let open = false;
  let over = false;
  const ears = new Map<string, (data: object) => void>();
  const tell = (data: object) => { for (const ear of [...ears.values()]) ear(data); };
  async function writes(type: Block["type"], text: string) {
    for (const [i, word] of text.split(/(?<=\s)/).entries()) {
      if (i) blocks.at(-1)!.text += word;
      else blocks.push({ type, text: word });
      open = true;
      tell({ type: "words", piece: { block: blocks.length - 1, type, text: word } });
      await wait(WORD_MS);
    }
  }
  void (async () => {
    for (const event of eventsOf(n, RUNNING)) {
      if (event.type === "tool-end") await wait(Math.min(6000, 400 + Number(event.ms) / 3));
      const now = { ...event, n: log.length + 1, ts: Date.now() };
      log.push(now);
      tell(now);
      if (event.type !== "round-start") continue;
      const step = RUNNING.steps![Number(event.round) - 1] ?? { says: RUNNING.answer };
      if (step.thinks) await writes("thinking", step.thinks);
      if (step.says) await writes("text", step.says);
      open = false;
      tell({ type: "words", end: true });
    }
    over = true;
    onEnd();
    tell({ type: "ended", status: "done" });
    ears.clear();
  })();
  return {
    id: `${chain}.${n}`, n, startedAt, said: RUNNING, log, over: () => over,
    follow(key: string, since: number, ear: (data: object) => void) {
      ear({ type: "hello", run: { events: log.length } });
      ear({ type: "words", blocks: blocks.map((block) => ({ ...block })), open });
      for (const event of log) if (Number(event.n) > since) ear(event);
      if (over) ear({ type: "ended", status: "done" });
      else ears.set(key, ear);
    },
    leave: (key: string) => void ears.delete(key),
  };
}
export type SampleRun = ReturnType<typeof sampleRun>;

const RUNNING: Said = {
  ask: "The pause button sits under my right thumb. Move it, and play the belt on a small phone to see.",
  steps: [
    { thinks: "The button is drawn with the rest of the HUD.\nIf the HUD knows how wide the screen is, it can keep the button out of the reach of either thumb.", says: "I look at how the HUD places it.", calls: [{ name: "Read", kind: "read", title: "Read", subject: "src/hud.ts", preview: "212 lines", ms: 900 }, { name: "Grep", kind: "search", title: "Search", subject: "pauseButton", preview: "src/hud.ts:88: const pauseButton = place(right, 0.62);\nsrc/hud.ts:140: pauseButton.hide();", ms: 1200 }] },
    { says: "It stands at 62 % of the height on the right, where the thumb that shoots rests. I put it at the top, in the middle.", calls: [{ name: "Edit", kind: "edit", title: "Edit", subject: "src/hud.ts", ms: 700 }, { name: "Bash", kind: "shell", title: "Bash", subject: "npx vitest run hud", said: "Run the HUD's tests", args: { command: "npx vitest run hud" }, preview: " Test Files  1 passed (1)\n      Tests  9 passed (9)", ms: 9000 }] },
    { thinks: "Nine pass, but none of them has a notch.", calls: [{ name: "Bash", kind: "shell", title: "Bash", subject: "npx playwright test belt.spec.ts --project=phone", said: "Play the belt at 360 px", args: { command: "npx playwright test belt.spec.ts --project=phone" }, preview: "  1 failed\n    [phone] belt.spec.ts:18 the pause button can be reached", ms: 16_000, exit: 1 }] },
    { says: "On a phone with a notch it now sits half under the camera. The safe area goes into its place too.", calls: [{ name: "Edit", kind: "edit", title: "Edit", subject: "src/hud.ts", ms: 700 }, { name: "Bash", kind: "shell", title: "Bash", subject: "npx playwright test belt.spec.ts --project=phone", said: "Play it again", args: { command: "npx playwright test belt.spec.ts --project=phone" }, preview: "  6 passed (19.8s)", ms: 15_000 }] },
  ],
  answer: "The pause button is at the **top, in the middle**, clear of both thumbs and of the camera.\n\n- It keeps 12 px from the safe area, whichever way the phone is turned.\n- It is 48 px high, as large as it was.\n- All six runs of the belt at 360 px pass, the one that taps it with the thumb that shoots among them.\n\n```js\nconst pauseButton = place(middle, safe.top + 12);\n```\n\nThe other buttons stand where they stood. If you would rather have it on the left, it is one word in `src/hud.ts`.",
  took: 60_000, cost: 0.31, changed: [["src/hud.ts", "modified", 9, 3]],
};
