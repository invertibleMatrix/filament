import type { Request } from "../../modules/filament-transport";
import { compaction } from "../../src/connection/turns/compact";

function setup() {
  const state = { model: "model", busy: false, hash: "v1", room: true, asks: [] as string[], owner: true, live: true, lost: false };
  const posts: Request[] = [];
  const stop = new AbortController();
  const target = {
    device: { machineId: "mac", handle: "one" }, version: 1,
    grant: { tab: "phone", status: "mine", chainId: "chat" },
    editor: { signal: stop.signal, verify: async (press: boolean) => press && state.owner,
      writer: { owns: () => state.live, canSend: () => true, verify: async () => {} } },
    native: {
      cancel: jest.fn(),
      request: async (_h: string, _id: string, req: Request) => {
        const ok = (body: object) => ({ status: 200, body: JSON.stringify({ chainId: "chat", ...body }) });
        if (req.method === "writerPost") {
          posts.push(req);
          if (state.lost) throw new Error("closed");
          return ok({ ok: true, compaction: { id: 5 }, undone: { id: 4 } });
        }
        if (req.path.endsWith("/compose?dry=1&compaction=1")) return ok({
          turns: 4, compaction: { native: true, now: 1024, window: 4096, methods: { fold: { possible: state.room } },
            writers: { session: { model: state.model, possible: true }, side: { possible: false } }, agent: { own: "fork" } },
          compactions: [{ id: 4, undoable: true, fromTurn: 1, toTurn: 3 }],
        });
        if (req.path.includes("/transcript")) return ok({ turns: [{ turnId: 4 }], live: state.busy || null, paused: null });
        if (req.path.endsWith("/settings")) return ok({ hash: state.hash });
        if (req.path.endsWith("/asks")) return ok({ asks: state.asks });
        throw new Error("Unexpected request");
      },
    },
  } as unknown as Parameters<typeof compaction>[0];
  return { state, posts, service: compaction(target, stop.signal) };
}

it.each([
  [0, "compact", { method: "fold", way: "ours" }],
  [1, "compact", { method: "summary", once: { writer: "session" }, way: "ours" }],
  [2, "compact", { way: "own" }],
  [3, "compactions/4/undo", {}],
] as const)("binds compaction choice %i to the reviewed method and exact chat", async (index, suffix, body) => {
  const h = setup();
  const seen = await h.service.load();
  expect(seen.choices).toHaveLength(4);
  const result = await h.service.apply(seen, seen.choices[index]);
  expect(result).toBe("done");
  await h.service.apply(seen, seen.choices[index]);
  expect(h.posts).toEqual([{ method: "writerPost", tab: "phone", path: "/api/sessions/chat/" + suffix, body: JSON.stringify(body) }]);
});

it.each([{ busy: true }, { owner: false }, { asks: ["decision"] }, { room: false }, { hash: "v2" },
  { model: "other" }, { live: false }])("requires a fresh review after %j", async (change) => {
  const h = setup();
  const seen = await h.service.load();
  Object.assign(h.state, change);
  expect(await h.service.apply(seen, seen.choices[0])).not.toBe("done");
  expect(h.posts).toHaveLength(0);
});

it("does not replay a summary with a missing response", async () => {
  const h = setup();
  const seen = await h.service.load();
  h.state.lost = true;
  expect(await h.service.apply(seen, seen.choices[1])).toBe("unknown");
  await h.service.apply(seen, seen.choices[1]);
  expect(h.posts).toHaveLength(1);
});
