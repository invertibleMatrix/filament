import type { Request } from "../../modules/filament-transport";
import { rewind } from "../../src/connection/turns/rewind";

function setup() {
  const posts: Request[] = [];
  const stop = new AbortController();
  const state = { replace: false, version: "one", owner: true, held: true, busy: false, moved: false, asks: [] as object[], lose: false, response: 200 };
  const standing = { turn: 4, what: "files", files: 1, line: null };
  const plan = {
    turn: 2, hash: "a".repeat(64), conversation: { from: 2, to: 4, turns: 2 },
    files: [{ kind: "renamed", oldPath: "before.ts", path: "now.ts", place: "/work" }, { kind: "deleted", place: "/work", path: "generated.ts", via: "command" }],
    left: [{ place: "/work", path: "other", why: "shared" }], cannot: [], errors: [], outside: ["/outside"],
    blocked: "", asking: undefined as object | undefined,
  };
  const target = {
    device: { machineId: "mac", handle: "one" }, version: 1,
    grant: { tab: "phone", status: "mine", chainId: "chat" },
    editor: { signal: stop.signal, verify: async (press: boolean) => press && state.owner,
      writer: { owns: () => state.held, canSend: () => state.held, verify: async () => {} } },
    native: {
      cancel: jest.fn(),
      request: async (_h: string, _id: string, req: Request) => {
        const ok = (body: object) => ({ status: 200, body: JSON.stringify(body) });
        if (req.method === "writerPost") {
          posts.push(req);
          if (state.lose) throw new Error("closed");
          const result = req.path.endsWith("/undo") ? standing : JSON.parse(req.body);
          return { ...ok({ ok: true, ...result, errors: [], left: [] }), status: state.response };
        }
        if (req.path === "/api/sessions/chat/rewind?turn=2") return ok(plan);
        if (req.path.includes("/transcript")) return ok({
          chainId: "chat", version: state.version, live: state.busy || null, paused: null, away: state.moved,
          rewind: standing, total: 60, turns: [
            { n: 5, turnId: 14, user: { content: "Goal round" }, by: "goal" },
            { n: 6, turnId: 15, user: { content: "Thread brief" }, by: "thread" },
            { n: 1, turnId: 10, user: { content: "watch" }, watched: true },
            { n: 2, turnId: 11, deliveries: 1, user: { content: [
              { type: "text", text: "agent" }, { type: "text", text: "Mine" }, { type: "image" },
            ] } },
            { n: 3, turnId: 12, user: { content: "older" }, rewound: { line: "r" } },
            { n: 4, turnId: 13, user: { content: "command" }, command: true },
          ],
        });
        if (req.path.endsWith("/asks")) {
          if (state.replace) standing.turn++;
          return ok({ chainId: "chat", asks: state.asks });
        }
        throw new Error("Unexpected request");
      },
    },
  } as unknown as Parameters<typeof rewind>[0];
  return { state, posts, service: rewind(target, stop.signal), standing, plan, stop };
}

async function reviewed() {
  const h = setup();
  const list = await h.service.load();
  expect(list.partial).toBe(true);
  expect(list.items).toEqual([{ n: 2, id: 11, text: "Mine" }]);
  return { ...h, seen: await h.service.review(list.items[0]), undo: list.undo! };
}

it.each(["both", "conversation", "files"] as const)("reviews every file and binds %s to one preview", async (what) => {
  const h = await reviewed();
  expect(h.seen.lines.join(" ")).toMatch(/another chat.*Delete · inferred/s);
  expect(h.seen.lines.join(" ")).toContain("now.ts → before.ts");
  expect(h.seen.lines.join(" ")).toContain("shared");
  expect(h.seen.lines.join(" ")).toContain("/outside");
  expect(await h.service.apply(h.seen, what)).toBe("done");
  expect(await h.service.apply(h.seen, what)).toBe("blocked");
  expect(h.posts).toEqual([{ method: "writerPost", tab: "phone", path: "/api/sessions/chat/rewind",
    body: JSON.stringify({ turn: 2, what, hash: h.plan.hash }) }]);
});

it.each(["owner", "busy", "moved", "held", "asks", "hash", "files", "lost", "question", "blocked"])(
  "rejects a rewind after %s changes", async (reason) => {
    const h = await reviewed();
    if (reason === "hash") h.plan.hash = "f".repeat(64);
    if (reason === "files") h.plan.files[0].path = "elsewhere";
    if (reason === "owner") h.state.owner = false;
    if (reason === "held") h.state.held = false;
    if (reason === "busy") h.state.busy = true;
    if (reason === "moved") h.state.moved = true;
    if (reason === "asks") h.state.asks.push({ id: 2 });
    if (reason === "lost") h.stop.abort();
    if (reason === "question") h.plan.asking = { turn: 3 };
    if (reason === "blocked") h.plan.blocked = "busy";
    expect(await h.service.apply(h.seen, "both")).not.toBe("done");
    expect(h.posts).toEqual([]);
  });

it("binds undo to the standing rewind and refuses a replacement", async () => {
  const h = await reviewed();
  h.state.version = "another chat wrote a turn";
  expect(await h.service.apply(h.undo, "undo")).toBe("done");
  expect(h.posts[0]).toMatchObject({ path: "/api/sessions/chat/rewind/undo", body: "{}" });
  const next = await reviewed();
  next.standing.turn++;
  expect(await next.service.apply(next.undo, "undo")).toBe("changed");
  expect(next.posts).toEqual([]);
  const late = await reviewed();
  late.state.replace = true;
  expect(await late.service.apply(late.undo, "undo")).toBe("changed");
  expect(late.posts).toEqual([]);
});

it.each([409, 0])("does not retry after response %i", async (status) => {
  const h = await reviewed();
  h.state.lose = status === 0;
  h.state.response = status;
  expect(await h.service.apply(h.seen, "files")).toBe(status ? "changed" : "unknown");
  expect(await h.service.apply(h.seen, "files")).toBe("blocked");
  expect(h.posts).toHaveLength(1);
});
