import type { Request } from "../../modules/filament-transport";
import { transfer } from "../../src/connection/transfer";

jest.mock("expo", () => ({ uuid: { v4: () => "12345678-1234-1234-1234-123456789abc" } }));
const id = "12345678123412341234123456789abc";
const host = { id: "pc", name: "Study" };
const other = { id: "mac", name: "MacBook" };
const given = { standing: "given", to: other, at: 125 };

function setup(here = false) {
  const session = new AbortController();
  const state = {
    full: true, approve: true, controls: true, answers: true, available: true, lost: false, active: false,
    owner: here ? { ...given } : undefined, chat: "chat", destination: other, state: "asked", print: "a",
    blockers: [] as { words: string }[], folder: "/work", committed: false, removed: false, changed: false,
  };
  const writes: { path: string; data: Record<string, unknown> }[] = [];
  const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
  const source = {
    native: { cancel: jest.fn(), request: async (handle: string, _id: string, request: Request) => {
      if (handle !== "this-device" || request.tab !== "phone") throw new Error("Wrong owner");
      const row = {
        transfer: id, chat: state.chat, state: state.state, print: state.print, given: state.committed,
        ...(here ? { here: true, of: state.destination, to: host } : { to: state.destination }),
        sheet: {
          project: { files: 2, bytes: 3456 }, files: { stays: [{ kind: "ignored", path: "repo/cache" }] },
          chats: [{ id: "chat", title: "Lead" }, { id: "child" }], standing: [], worktrees: [], servers: [],
          beside: ["sub"], there: { folder: state.folder }, counts: { turns: 5, memories: 3 },
          blockers: state.blockers, notes: [{ words: "Review this" }], leaving: { summary: { by: "Agent" } },
        },
      };
      if (request.method === "POST") {
        writes.push({ path: request.path, data: JSON.parse(request.body!) });
        if (request.path.endsWith("/go")) {
          if (state.changed) {
            state.print = "new";
            return { status: 409, body: '{"changed":true}' };
          }
          state.state = "copying";
          if (state.lost) throw new Error("Lost reply");
        }
        if (request.path.endsWith("/cancel")) state.state = "cancelled";
        return ok({ ...row, state: state.state });
      }
      if (request.path === "/api/remote/me") return ok({
        who: "device", machine: host, desk: state.available ? ["move"] : [],
        device: { id: "mobile", scope: state.full ? "full" : "view", pressless: !state.approve },
      });
      if (request.path.includes("memory/sessions?")) return ok({ sessions: [{ id: "chat", away: state.owner }] });
      if (request.path === "/api/moves") return ok({ moves: state.active ? [row] : [] });
      if (request.path === "/api/moves/places") return ok({ machines: [other, host, { id: "lab", name: "Studio" }] });
      if (request.path === "/api/moves/places/mac") return ok({ ...other, answers: state.answers });
      if (request.path === "/api/moves/" + id) return state.removed ? { status: 404, body: "" } : ok(row);
      throw new Error("Unknown route");
    } },
    chat: { key: "m:pc/chat:chat", machine: { ...host, scope: "full", status: "online" },
      there: { chain: "chat" }, away: here ? given : null },
    device: { handle: "this-device", deviceId: "mobile", machineId: "pc" },
    signal: session.signal, tab: "phone", mine: here ? undefined : {
      editor: { signal: session.signal, verify: async () => state.controls,
        writer: { verify: async () => {}, owns: () => state.controls, canSend: () => true } },
      grant: { tab: "phone" },
    },
  } as unknown as Parameters<typeof transfer>[0];
  const api = transfer(source);
  async function preview() {
    const { destinations } = await api.start();
    return api.look(destinations![0]);
  }
  return { state, writes, api, session, preview };
}

it.each([false, true])("uses the host route and confirms its exact desktop preview (returning %s)", async (here) => {
  const { api, state, writes } = setup(here);
  const { destinations } = await api.start();
  expect(destinations?.map((d) => d.id)).toEqual(here ? ["mac"] : ["mac", "lab"]);
  expect(writes).toEqual([]);
  const seen = await api.look(destinations![0]);
  expect(seen.sheet?.review?.words.goes[0].sub).toContain("1 child thread");
  expect(seen.sheet?.review?.words.folders[0].name).toBe("cache");
  expect(seen.sheet?.review?.summary).toBe(true);
  expect(writes).toEqual([{ path: here ? "/api/moves/here" : "/api/moves",
    data: { chat: "chat", transfer: id, [here ? "at" : "to"]: { id: "mac" }, folder: "", branch: "", way: "", take: [], leave: [] } }]);
  expect((await api.act(seen, "go", false)).poll).toBe(true);
  expect(writes[1]).toEqual({ path: "/api/moves/" + id + "/go",
    data: { print: "a", summary: false, ...(here && { folder: "/work" }) } });
  state.state = "done";
  expect((await api.refresh()).poll).toBe(false);
});

it.each(["full", "approve", "available", "answers", "controls"] as const)("blocks an unavailable destination or grant (%s)", async (field) => {
  const { state, writes, preview } = setup();
  state[field] = false;
  await expect(preview()).rejects.toThrow();
  expect(writes).toHaveLength(0);
});

it.each(["folder", "print"] as const)("requires another review after a change to %s", async (field) => {
  const { state, writes, api, preview } = setup();
  const seen = await preview();
  state[field] = "changed";
  const update = await api.act(seen, "go");
  expect(update.fingerprint).not.toBe(seen.fingerprint);
  await expect(api.act(seen, "go")).rejects.toThrow();
  expect(writes).toHaveLength(1);
});

it.each(["controls", "chat", "destination", "approve", "owner", "closed"] as const)("will not transfer after losing %s", async (field) => {
  const { state, session, writes, preview, api } = setup(field === "owner");
  const seen = await preview();
  if (field === "closed") session.abort();
  else if (field === "owner") state.owner = undefined;
  else if (field === "chat") state.chat = "other";
  else if (field === "destination") state.destination = { id: "lab", name: "Other" };
  else state[field] = false;
  await expect(api.act(seen, "go")).rejects.toThrow();
  expect(writes).toHaveLength(1);
});

it("keeps a blocked plan readable and cancellable", async () => {
  const { state, writes, preview, api } = setup();
  state.blockers = [{ words: "Already moving" }];
  const seen = await preview();
  expect(seen.canMove).toBe(false);
  await expect(api.act(seen, "go")).rejects.toThrow();
  expect((await api.act(seen, "cancel")).state).toBe("cancelled");
  expect(writes[1].path).toBe("/api/moves/" + id + "/cancel");
});

it("does not repeat an unacknowledged confirmation", async () => {
  const { state, writes, preview, api } = setup();
  const seen = await preview();
  state.lost = true;
  await expect(api.act(seen, "go")).rejects.toThrow();
  await expect(api.act(seen, "go")).rejects.toThrow();
  expect(writes).toHaveLength(2);
});

it("reopens an ongoing transfer as progress and never cancels after handover", async () => {
  const { state, writes, api } = setup(true);
  state.active = state.committed = true;
  state.state = "given";
  const { stage } = await api.start();
  expect(stage?.poll).toBe(true);
  await expect(api.act(stage!, "cancel")).rejects.toThrow();
  expect(writes).toEqual([]);
});

it("confirms changed plans again and releases only abandoned previews", async () => {
  const { api, state, preview, writes } = setup();
  const first = await preview();
  state.changed = true;
  const update = await api.act(first, "go");
  expect(update.print).toBe("new");
  expect(writes).toHaveLength(2);
  api.dismiss();
  api.dismiss();
  expect(writes.map((w) => w.path.split("/").pop())).toEqual(["moves", "go", "cancel"]);
});

it("recovers a return that has left the host's active moves", async () => {
  const { api, state, preview, writes } = setup(true);
  const seen = await preview();
  expect((await api.act(seen, "go")).poll).toBe(true);
  state.removed = true;
  await expect(api.refresh()).rejects.toThrow();
  state.owner = undefined;
  expect((await api.refresh()).state).toBe("done");
  api.dismiss();
  expect(writes).toHaveLength(2);
});

it("lets the owner confirm after a status refresh with the same fingerprint", async () => {
  const { api, state, writes } = setup();
  state.active = true;
  state.state = "copying";
  const { stage } = await api.start();
  await api.refresh();
  await api.act(stage!, "cancel");
  expect(writes[0].path).toBe("/api/moves/" + id + "/cancel");
});

it("never cancels on close after the move may have begun", async () => {
  const { api, state, writes, preview } = setup();
  const seen = await preview();
  state.lost = true;
  await expect(api.act(seen, "go")).rejects.toThrow();
  api.dismiss();
  expect(writes).toHaveLength(2);
});
