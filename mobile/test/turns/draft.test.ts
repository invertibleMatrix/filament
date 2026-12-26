import type { FilamentTransport } from "../../modules/filament-transport";
import { drafts } from "../../src/connection/turns/draft";

const device = { handle: "test", deviceId: "one", machineId: "pc" };

it("keeps an interrupted note with its chat and pairing without repeating it", () => {
  const saved = drafts({} as FilamentTransport);
  const box = saved.forChat(device, "chat");
  box.edit("note");
  const note = { kind: "note", run: "r", status: "waiting" } as const;
  expect(box.steering(note)).toBe(true);
  box.edit("edited while waiting");
  box.steering({ ...note, status: "unknown" });
  const back = saved.forChat({ ...device }, "chat");
  expect(back.steering(note)).toBe(false);
  expect(back.get()).toMatchObject({ text: "note", steering: { status: "unknown", run: "r" } });
  for (const other of [{ handle: "new" }, { deviceId: "new" }, { machineId: "new" }])
    expect(saved.forChat({ ...device, ...other }, "chat").get().text).toBe("");
  expect(saved.forChat(device, "another").get().text).toBe("");
  saved.forget(device);
  expect(saved.forChat(device, "chat").get()).toEqual({ text: "", receipt: { status: "idle" } });
});

it("restores the words only after a confirmed recall into an empty draft", () => {
  const box = drafts({} as FilamentTransport).forChat(device, "chat");
  const note = { kind: "note", status: "accepted", run: "r", note: { id: "s18-abc", text: "Try this" } } as const;
  box.steering(note);
  box.edit("Next message");
  expect(box.recall(note)).toBe(false);
  box.edit("");
  expect(box.recall(note)).toBe(true);
  expect(box.recall(note)).toBe(false);
  box.edit("Locked");
  expect(box.get().text).toBe("");
  box.steering({ ...note, kind: "recall" });
  expect(box.get().text).toBe("Try this");
  expect(box.get().steering).toBeUndefined();
});

function question() {
  const session = new AbortController();
  const state = { owns: true, offline: false };
  const control = {
    grant: { tab: "mine" }, editor: { signal: session.signal, verify: async () => true,
      writer: { owns: () => state.owns, canSend: () => true, verify: async () => {} } },
  } as unknown as Parameters<ReturnType<ReturnType<typeof drafts>["forChat"]>["ask"]>[0];
  const request = jest.fn(async () => {
    if (state.offline) throw new Error("Offline");
    return { status: 200, body: JSON.stringify({ ok: true, text: "Answer" }) };
  });
  const saved = drafts({ request } as unknown as FilamentTransport);
  const box = saved.forChat(device, "chat");
  box.edit("/btw Any issues?");
  return { box, saved, control, state, request };
}

it("asks on the side once without overwriting the next draft or crossing machines", async () => {
  const { box, saved, control, request } = question();
  await box.attach(async () => ({ name: "shot.png", type: "image/png", data: "YQ==" }));
  const seen = box.get();
  const waiting = box.ask(control, seen);
  box.edit("Next message");
  await box.ask(control, seen);
  await waiting;
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("test", expect.any(String), {
    method: "writerPost", tab: "mine", path: "/api/sessions/chat/btw",
    body: JSON.stringify({ prompt: "Any issues?", images: [{ name: "shot.png", mediaType: "image/png", data: "YQ==" }] }),
  });
  expect(box.get()).toMatchObject({ text: "Next message", side: { status: "answered", answer: "Answer" } });
  expect(saved.forChat({ ...device, machineId: "mac" }, "chat").get().side).toBeUndefined();
  box.dismissSide();
  expect(box.get().side).toBeUndefined();
});

it.each(["lost", "writer", "files"])("keeps an unsent or unconfirmed side question after %s", async (reason) => {
  const { box, control, state, request } = question();
  if (reason === "files") await box.attach(async () => ({ name: "test", type: "text/plain", data: "A" }));
  if (reason === "lost") state.offline = true;
  if (reason === "writer") state.owns = false;
  await box.ask(control, box.get());
  expect(box.get().text).toBe("/btw Any issues?");
  expect(request).toHaveBeenCalledTimes(reason === "lost" ? 1 : 0);
});

it("offers the original fork command after a lost recall without resending it", () => {
  const box = drafts({} as FilamentTransport).forChat(device, "chat");
  const note = { kind: "note", status: "accepted", run: "r", note: { id: "s18-abc", text: "/steer-fork Question", aside: true } } as const;
  box.steering(note);
  expect(box.recall(note)).toBe(true);
  const lost = { ...note, kind: "recall", status: "unknown" } as const;
  box.steering(lost);
  expect(box.get().text).toBe("");
  box.recoverRecall(lost);
  expect(box.get()).toMatchObject({ text: note.note.text, notice: expect.stringContaining("unconfirmed") });
  box.edit("Next");
  box.recoverRecall(lost);
  expect(box.get().text).toBe("Next");
});
