import { adjustments, catalogue, current, hasOrder, persona, pick, settings } from "../../src/model/choices";
import { controls, type Destination } from "../../src/connection/turns/settings";
import type { Request } from "../../modules/filament-transport";

const model = { id: "base", upstream: "one", kind: "model", members: [{ id: "base" }],
  effort: { via: "setting", levels: ["low", "high", "max"], capWithoutThinking: "high" },
  thinking: { via: "setting", options: ["off", "on"] },
  speed: { via: "setting", options: ["standard", "fast", "flex"] },
  window: { via: "setting", options: [100000, 200000], standard: 100000 } };
const variant = { id: "worker", upstream: "two", kind: "variants", codingAgent: true,
  members: [{ id: "worker-low", effort: "low" }, { id: "worker-high", effort: "high" }],
  effort: { via: "name", levels: ["low", "high"] } };
const cfg = { config: { upstreams: [{ id: "one", name: "API" }, { id: "two", name: "Local" }] } };
const accounts = { agents: [{ upstream: "two", here: true, account: { signedOut: false } }] };
const agents = { shipped: [{ tag: "lead", meta: true, models: ["base"], efforts: { base: "low" } }] };
const data = { families: [model, variant, { ...model, kind: "other" }] };
const document = { hash: "original", chainId: "chat", effective: { loop: { permissions: "ask" },
  model: { name: "base", effort: "high" } }, sources: { "model.effort": "session" }, readOnlyPinned: false };
const s = settings(document, "chat");
const catalog = catalogue(data, cfg, agents, accounts);

it("uses desktop model identities, family tuning, supported axes and defaults", () => {
  expect(catalog.rows.map((r) => r.provider)).toEqual(["API", "Local"]);
  const options = adjustments(s, catalog);
  const changed = (title: string) => options.find((o) => o.title === title)?.change;
  expect(changed("Auto")).toEqual({ patch: { model: { effort: null } } });
  expect(changed("Max")).toEqual({ patch: { model: { effort: "max", thinking: { budget: 16000 } } } });
  expect(changed("Use the defaults")).toEqual({ unset: ["model.effort"] });
  expect(changed("Fast")).toEqual({ patch: { model: { fast: true } } });
  expect(changed("Flex")).toEqual({ patch: { model: { flex: true } } });
  expect(pick(s, catalog, catalog.rows[1].key, true)).toEqual({
    patch: { model: { name: "worker-high", effort: null, fallbackOrder: false } }, unset: ["model.accountRecovery"],
  });
  const other = { ...s, name: "worker-high", model: { name: "worker-high" } };
  expect(current(other, catalog).tuning?.effort).toBe("high");
  expect(adjustments(other, catalog).map((o) => o.title)).not.toContain("Auto");
});

it.each([{ here: false }, { account: { signedOut: true } }, { off: true }])("omits unavailable accounts %s", (condition) => {
  const filtered = catalogue(data, cfg, agents, { agents: [{ upstream: "two", ...condition }] });
  expect(filtered.rows.map((r) => r.model)).toEqual(["base"]);
});

it("honors pack locks and keeps orchestrator settings when leaving an agent", () => {
  const locked = catalogue(data, { ...cfg, pack: { lock: true, agent: "lead" } }, agents, accounts);
  expect(locked.cards).toEqual([]);
  expect(locked.rows.map((r) => r.model)).toEqual(["base"]);
  expect(persona(s, agents.shipped[0])).toEqual({ patch: { model: { meta: "lead" } }, unset: ["model.name", "model.effort"] });
  expect(persona({ ...s, sources: { "model.name": "orchestrator" } })).toEqual({
    patch: { model: { name: "base" } }, unset: ["model.meta"],
  });
});

function fixture() {
  const state = { hash: "original", writer: true, owner: true, approval: true, refused: false, offline: false,
    inherited: "ask", run: "", pending: {} as Record<string, unknown>, access: true, waiting: false, pinned: false };
  const posted: Request[] = [];
  const target = {
    chain: "chat", device: { handle: "phone", deviceId: "d", machineId: "mac" }, grant: { tab: "t", chainId: "chat" },
    editor: { signal: new AbortController().signal, verify: async (press: boolean) => state.owner && (!press || state.approval),
      writer: { verify: jest.fn(), owns: () => state.writer, canSend: () => state.writer } },
    native: { cancel: jest.fn(), request: async (handle: string, _id: string, req: Request) => {
      if (handle !== "phone" || req.tab !== "t") throw new Error("Wrong destination");
      if (req.method !== "GET") {
        posted.push(req);
        if (state.offline) throw new Error("Offline");
        return { status: state.refused ? 409 : 200, body: JSON.stringify({ ok: true }) };
      }
      const paths: Record<string, unknown> = {
        "/api/sessions/chat/live-state": { archived: false, live: state.run ? { requestId: state.run } : null },
        "/api/sessions/chat/settings?speed=1": { ...document, hash: state.hash, readOnlyPinned: state.pinned,
          sources: { "loop.permissions": "session" }, layers: { project: {}, global: { loop: { permissions: state.inherited } } } },
        "/api/sessions/chat/switch": { switch: state.run ? { on: { name: "base" }, pending: state.pending } : null },
        "/api/sessions/chat/asks": { chainId: "chat", asks: state.waiting ? [{}] : [] },
        "/api/models?all=1": data, "/api/agent-accounts": state.access ? accounts : { agents: [{ upstream: "two", off: true }] },
        "/api/agents": agents, "/api/state": cfg,
      };
      return { status: 200, body: JSON.stringify(paths[req.path]) };
    } },
  } as unknown as Destination;
  return { state, posted, api: controls(target), signal: new AbortController().signal };
}

const mode = { patch: { loop: { permissions: "edit" } } };
it.each([{ writer: false }, { owner: false }, { approval: false }, { waiting: true }, { hash: "updated" },
  { access: false }, { run: "new" }, { pinned: true }])("refuses a stale settings write after %s", async (change) => {
  const h = fixture();
  const seen = await h.api.load(h.signal);
  Object.assign(h.state, change);
  expect(await h.api.apply(seen, mode, h.signal, catalog)).not.toBe("saved");
  expect(h.posted).toEqual([]);
});

it.each(["saved", "blocked", "unknown"])("only posts one guarded change when %s", async (outcome) => {
  const h = fixture();
  const seen = await h.api.load(h.signal);
  h.state.refused = outcome === "blocked";
  h.state.offline = outcome === "unknown";
  const submit = () => h.api.apply(seen, mode, h.signal);
  expect(await Promise.all([submit(), submit()])).toEqual([outcome, "blocked"]);
  expect(h.posted).toEqual([{ method: "writerPatch", path: "/api/sessions/chat/settings", tab: "t", body: JSON.stringify(mode) }]);
});

it.each(["next", "step"] as const)("answers only the displayed running switch for %s", async (when) => {
  const h = fixture();
  h.state.run = "r";
  h.state.pending = { id: 1, name: "new", asks: true };
  const seen = await h.api.load(h.signal);
  h.state.pending = { ...h.state.pending, id: 2 };
  expect(await h.api.apply(seen, when, h.signal)).toBe("changed");
  h.state.pending.stays = "Cannot switch now";
  expect(await h.api.apply(await h.api.load(h.signal), "step", h.signal)).toBe("blocked");
  delete h.state.pending.stays;
  expect(await h.api.apply(await h.api.load(h.signal), when, h.signal)).toBe("saved");
  expect(h.posted).toEqual([{ method: "writerPost", path: "/api/sessions/chat/switch", tab: "t", body: JSON.stringify({ id: 2, when }) }]);
});

it("rechecks inherited access even when the effective hash has not changed", async () => {
  const h = fixture();
  const seen = await h.api.load(h.signal);
  expect(seen.settings.resetMode).toBe("Ask before changes");
  h.state.inherited = "auto";
  expect(await h.api.apply(seen, { unset: ["loop.permissions"] }, h.signal)).toBe("changed");
  expect(h.posted).toHaveLength(0);
  expect((await h.api.load(h.signal)).settings.resetMode).toBe("Full access");
});

it("can return to the account order after pinning a login", () => {
  const dataWithOrder = catalogue(data, cfg, agents, { agents: [{ upstream: "two", priority: { policy: { order: ["two"] } } }] });
  expect(hasOrder({ ...s, name: "worker-high", model: { fallbackOrder: false }, order: "" }, dataWithOrder)).toBe(true);
});

it.each(["effort", "window", "speed", "thinking"])("rejects malformed %s capability before rendering", (axis) => {
  expect(() => catalogue({ families: [{ ...model, [axis]: { via: "setting" } }] }, cfg, agents, accounts)).toThrow();
});
