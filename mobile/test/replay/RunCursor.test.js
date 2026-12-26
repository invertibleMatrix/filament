import { history } from "../../src/connection/replay/history";
import { RunCursor } from "../../src/connection/replay/RunCursor";

it("bounds command output during 10,000 run events and invalidates open cards on a gap", () => {
  const cursor = new RunCursor("r", "chat");
  let n = 0;
  for (let round = 1; round <= 100; round++) {
    cursor.accept({ type: "tool-start", n: ++n, round, id: "call", name: "shell", card: { kind: "shell", subject: "run " + round } });
    for (let i = 0; i < 98; i++)
      cursor.accept({ type: "tool-output", n: ++n, round, id: "call", text: "a".repeat(256) });
    if (round < 100) cursor.accept({ type: "tool-end", n: ++n, round, id: "call", ok: true });
    else cursor.accept({ type: "tool-output", n: ++n, round, id: "call", text: "tail" });
  }
  expect(cursor.since).toBe(10000);
  const cards = cursor.commands(false);
  expect(cards).toHaveLength(24);
  expect(cards.every((c) => c.output.length <= 4096)).toBe(true);
  expect(cards.at(-1).output.endsWith("tail")).toBe(true);
  expect(cards.at(-1).status).toBe("running");
  cursor.gap();
  expect(cursor.commands(false).at(-1).status).toBe("unknown");
});

it("bounds recovery if a stale delta must be replaced and the whole response overflows", async () => {
  const first = await history(async () => ({ chainId: "chat", version: "a", turns: [] }), "chat");
  const paths = [];
  const next = await history(async (path) => {
    paths.push(path);
    if (path.includes("written=")) return { chainId: "chat", written: "lost", turns: [], ids: [], runs: [] };
    if (!path.endsWith("limit=40")) throw new RangeError("Transcript too large");
    return { chainId: "chat", version: "b", turns: [{ turnId: 7, final: { content: "last" } }] };
  }, "chat", first);
  expect(paths).toHaveLength(3);
  expect(next.messages[0].text).toBe("last");
  expect(next.partial).toBe(true);
});
