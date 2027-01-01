import { Refused } from "../../src/acts/send";
import type { Outbox, Row } from "../../src/composer/outbox";
import { C, phone, there } from "./there";

let pc: ReturnType<typeof there>;
let box: Outbox;
const start = (o?: Parameters<typeof there>[0]) => {
  pc = there(o);
  box = pc.app();
};
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  start();
});
afterEach(() => {
  box.close();
  jest.useRealTimers();
});
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const post = async (text: string, row?: Row) => {
  void box.post(C, text, row);
  await pass();
};
const end = async (by?: "done" | "stopped" | "error") => {
  pc.end(by);
  await pass(5000);
};
const said = () => pc.turns.map((turn) => turn.said);
const waits = () => box.queue(C).items.map((m) => m.text);
const states = () => box.sending(C).map((m) => `${m.text}: ${m.state}`);
const restart = () => {
  box.close();
  box = pc.app();
};

it("begins a turn where none runs, and goes into the one that does", async () => {
  await post("One");
  expect([said(), states()]).toEqual([["One"], ["One: taken"]]);
  expect(pc.turns[0]!.headers).toMatchObject({ "x-filament-asks": "none", "x-filament-sent-at": "1800000000000" });
  await post("Two");
  expect([said(), pc.notes().map((note) => note.text), states()]).toEqual([["One"], ["Two"], ["One: taken", "Two: in"]]);
  // The chat shows the first by itself; the second is told by its run.
  box.shown(C, new Set(pc.turns[0]!.sends));
  expect(states()).toEqual(["Two: in"]);
  pc.read();
  await end();
  expect([states(), waits(), said()]).toEqual([[], [], ["One"]]);
});

it("sends ten in the order they were written, and none twice though every answer is lost", async () => {
  const ten = Array.from({ length: 10 }, (_, i) => `Message ${i}`);
  pc.has.lose = "/turns";
  for (const text of ten) void box.post(C, text);
  for (let i = 0; i < 12; i++) {
    await pass(3000);
    pc.has.lose = "/steer";
  }
  expect(said()).toEqual(["Message 0"]);
  expect(pc.notes().map((note) => note.text)).toEqual(ten.slice(1));
});

it("sends what a turn ended without reading as the next ones, ahead of what was written later", async () => {
  pc.begin("Theirs");
  await post("Later", "when-done");
  for (const text of ["A", "B"]) await post(text);
  pc.end("stopped");
  // Written as the phone has not heard of the end yet.
  void box.post(C, "C");
  await pass(5000);
  expect(said()).toEqual(["Theirs", "A"]);
  expect(waits()).toEqual(["B", "C", "Later"]);
  expect(pc.turns[1]!.headers["x-filament-via"]).toBe("row=unread-note; by=auto");
  for (let i = 0; i < 3; i++) await end();
  expect(said()).toEqual(["Theirs", "A", "B", "C", "Later"]);
  expect(pc.turns.map((turn) => turn.headers?.["x-filament-via"])).toEqual([undefined, "row=unread-note; by=auto", "row=unread-note; by=auto", "row=next-step; by=click", "row=when-done; by=click"]);
});

it("begins a turn where the one it was meant for ended at that moment", async () => {
  pc.begin("Theirs");
  pc.has.before = () => { pc.has.before = null; pc.end(); };
  await post("Mine");
  await pass(1000);
  expect([said(), states()]).toEqual([["Theirs", "Mine"], ["Mine: taken"]]);
});

it("goes again after the app was closed on the way, and is taken once", async () => {
  pc.has.lose = "/turns";
  await post("One");
  await post("Two");
  restart();
  await pass(3000);
  expect([said(), pc.notes().map((note) => note.text)]).toEqual([["One"], ["Two"]]);
  // What began a turn is in its chat by then.
  restart();
  expect(states()).toEqual(["Two: in"]);
});

it("knows the turn it began itself, whose answer was lost as the app was closed", async () => {
  pc.has.lose = "/turns";
  void box.post(C, "One");
  await pass();
  pc.away(true);
  restart();
  pc.away(false);
  await pass(3000);
  expect([said(), pc.notes(), states()]).toEqual([["One"], [], ["One: taken"]]);
});

it("waits for a machine that is away, may be taken back until then, and asks the person after an hour", async () => {
  pc.away(true);
  await post("One");
  await post("Two");
  expect(states()).toEqual(["One: waits", "Two: waits"]);
  expect(box.take(C, box.sending(C)[1]!.id)?.text).toBe("Two");
  await post("Three");
  pc.away(false);
  await pass();
  expect([said(), pc.notes().map((note) => note.text)]).toEqual([["One"], ["Three"]]);
  await end();
  await end();
  pc.away(true);
  await post("Old");
  await pass(61 * 60_000);
  pc.away(false);
  await pass();
  expect(box.sending(C).filter((m) => m.state === "stopped")).toMatchObject([{ text: "Old", why: "It did not go for over an hour" }]);
  box.again(C, box.sending(C).find((m) => m.text === "Old")!.id);
  await pass();
  expect(said().at(-1)).toBe("Old");
});

it("does not give back one whose answer was lost: it may be there", async () => {
  pc.has.lose = "/turns";
  await post("One");
  pc.away(true);
  await pass(3000);
  expect(box.sending(C)).toMatchObject([{ state: "waits", maybe: true }]);
  expect(box.take(C, box.sending(C)[0]!.id)).toBeNull();
  await pass(61 * 60_000);
  pc.away(false);
  await pass();
  expect(box.sending(C)).toMatchObject([{ state: "stopped", why: "Its answer was lost over an hour ago: it may be there" }]);
});

it("sends one of those that wait at each end, and none after a stop or a failure until the person says so", async () => {
  pc.begin("Theirs");
  for (const text of ["A", "B", "C"]) await post(text, "when-done");
  expect([said(), waits()]).toEqual([["Theirs"], ["A", "B", "C"]]);
  await end();
  expect([said(), waits()]).toEqual([["Theirs", "A"], ["B", "C"]]);
  await end("stopped");
  expect(box.queue(C)).toMatchObject({ paused: true, why: "stopped" });
  await pass(60_000);
  expect(said()).toEqual(["Theirs", "A"]);
  box.goOn(C);
  await pass();
  expect([said(), waits()]).toEqual([["Theirs", "A", "B"], ["C"]]);
  await end("error");
  expect(box.queue(C)).toMatchObject({ paused: true, why: "error" });
});

it("holds what waits while the chat waits for an answer, and after an hour in which the phone was not there", async () => {
  pc.begin("Theirs");
  await post("A", "when-done");
  pc.has.paused = { requestId: "r1" };
  await end();
  expect([said(), waits(), box.queue(C).paused]).toEqual([["Theirs"], ["A"], false]);
  pc.has.paused = null;
  box.close();
  pc.end = pc.end;
  jest.setSystemTime(Date.now() + 60_000);
  box = pc.app();
  await pass(5000);
  expect(said()).toEqual(["Theirs", "A"]);
});

it("stops the turn that runs and sends the message first, whatever waits", async () => {
  pc.begin("Theirs");
  await post("Later", "when-done");
  void box.post(C, "Now", "stop-and-send");
  await pass(50);
  expect(box.stopping(C)).toEqual({ late: false, forced: false });
  await pass(5000);
  expect([said(), waits(), box.stopping(C)]).toEqual([["Theirs", "Now"], ["Later"], undefined]);
});

it("says that a stop takes long, and ends the turn at the person's word", async () => {
  pc.begin("Theirs");
  pc.has.deaf = true;
  void box.stop(C);
  await pass(4000);
  expect(box.stopping(C)?.late).toBe(false);
  await pass(2000);
  expect(box.stopping(C)?.late).toBe(true);
  void box.stop(C, true);
  await pass(2000);
  expect([box.stopping(C), pc.turns[0]!.by]).toEqual([undefined, "stopped"]);
});

it("queues for a turn it cannot go into: an agent that takes no words, another's own, and a command that is a message of its own", async () => {
  box.close();
  start({ run: {} });
  pc.begin("Theirs");
  pc.has.window = "agent";
  await post("To an agent's own");
  pc.has.window = "harness";
  await post("/plan Ship it");
  expect([waits(), pc.notes()]).toEqual([["To an agent's own", "/plan Ship it"], []]);
  await end();
  await end();
  expect(pc.turns.at(-1)!.body).toMatchObject({ plan: true });
});

it("stops at a question, with those after it, and goes on by what the person chose", async () => {
  pc.has.refuse = { status: 409, body: { error: "It switches", switchQuestion: { to: "codex" } } };
  await post("One");
  await post("Two");
  expect(box.sending(C)).toMatchObject([{ state: "stopped", why: "It switches", asks: { switchQuestion: { to: "codex" } } }, { state: "waits" }]);
  box.again(C, box.sending(C)[0]!.id, { sendAsIs: true, carry: "recap" });
  await pass();
  expect(pc.turns[0]!.body).toMatchObject({ sendAsIs: true, carry: "recap" });
  expect(pc.notes().map((note) => note.text)).toEqual(["Two"]);
});

it("answers a second question with what the person chose there, and no more with what they chose at the first", async () => {
  pc.has.refuse = { status: 409, body: { error: "It switches", switchQuestion: { to: "codex" } } };
  box.hold(C, "One", new Refused("It switches", 409, { switchQuestion: {} }), { continues: 3 });
  pc.has.refuse = { status: 409, body: { error: "Claude is out", fallbackQuestion: { next: {}, confirm: { of: "x" } } } };
  const id = box.sending(C)[0]!.id;
  box.again(C, id, { sendAsIs: true, carry: "recap" });
  await pass();
  box.again(C, id, { fallback: { of: "x" } });
  await pass();
  const { body } = pc.turns[0]!;
  expect(body).toMatchObject({ continues: 3, fallback: { of: "x" } });
  expect([body.sendAsIs, body.carry]).toEqual([undefined, undefined]);
});

describe("the room a message needs", () => {
  const cold = { status: 409, body: { error: "Its cache has gone cold", resumeQuestion: { why: "cold" } } };
  const room = { method: "fold" as const, words: "Folding the earlier turns…" };
  const asked = async () => {
    pc.has.refuse = cold;
    await post("One");
    pc.asked.length = 0;
    return box.sending(C)[0]!.id;
  };

  it("is made first, and waited for where it is being made already", async () => {
    pc.has.room = [{ status: 409, body: { error: "a compaction is already being written for this session; wait for it" } }, { status: 409, body: { covered: true, error: "It is compacted" } }];
    box.again(C, await asked(), { room });
    await pass();
    expect(box.sending(C)).toMatchObject([{ state: "goes", room, asks: { resumeQuestion: {} } }]);
    await pass(5000);
    expect(pc.asked).toEqual(["POST /sessions/c/compact", "POST /sessions/c/compact", "POST /sessions/c/turns"]);
    expect(pc.turns[0]!.body).toMatchObject({ sendAsIs: true });
    expect(box.sending(C)).toMatchObject([{ state: "taken" }]);
  });

  it("is waited for again after the app was closed on the way", async () => {
    pc.has.room = [{ status: 409, body: { error: "a compaction is already being written for this session; wait for it" } }];
    box.again(C, await asked(), { room });
    await pass();
    restart();
    await pass(5000);
    expect(said()).toEqual(["One"]);
  });

  it("leaves the message with its question where it came to nothing, and where the person stops it", async () => {
    for (const [body, why] of [[{ error: "The model refused" }, "Room was not made: The model refused"], [{ stopped: true, error: "stopped" }, "Stopped: nothing was compacted"]] as const) {
      const id = box.sending(C)[0]?.id ?? (await asked());
      pc.has.room = [{ status: 409, body }];
      box.again(C, id, { room });
      await pass();
      expect(box.sending(C)).toMatchObject([{ state: "stopped", why, asks: { resumeQuestion: { why: "cold" } } }]);
    }
    expect(pc.turns).toEqual([]);
  });

  it("is asked for no more once the person stopped it", async () => {
    pc.has.room = [{ status: 409, body: { error: "a compaction is already being written for this session; wait for it" } }];
    box.again(C, await asked(), { room });
    await pass(1000);
    await box.stopRoom(C);
    await pass(10_000);
    expect(pc.asked).toEqual(["POST /sessions/c/compact", "POST /sessions/c/compact/stop"]);
    expect(box.sending(C)).toMatchObject([{ state: "stopped", why: "Stopped: nothing was compacted", asks: { resumeQuestion: { why: "cold" } } }]);
    expect(box.sending(C)[0]!.room).toBeUndefined();
  });
});

it("keeps one that was asked outside the box with its question, and sends it for the turn it was sent again for", async () => {
  box.hold(C, "Ask 3", new Refused("It switches", 409, { switchQuestion: { to: "codex" } }), { continues: 3, overrules: [{ agentId: "sa_1" }] });
  await pass();
  expect([pc.asked, box.sending(C)]).toMatchObject([[], [{ state: "stopped", why: "It switches", asks: { switchQuestion: {} } }]]);
  box.again(C, box.sending(C)[0]!.id, { carry: "fold" });
  await pass();
  expect(pc.turns[0]).toMatchObject({ said: "Ask 3", body: { continues: 3, overrules: [{ agentId: "sa_1" }], carry: "fold" } });
});

it("says that something waits for an answer, and sends the words as one where the person saw it", async () => {
  pc.has.refuse = { status: 409, body: { guard: "asks", error: "guard" } };
  await post("One");
  expect(box.sending(C)).toMatchObject([{ state: "stopped", why: "Something in this chat waits for your answer" }]);
  pc.row("ask:q1", true);
  box.again(C, box.sending(C)[0]!.id, { answers: "ask:q1" });
  await pass();
  expect(pc.turns[0]!.headers["x-filament-asks"]).toBeUndefined();
});

it("sends words meant for one question as an answer to no other, which came while its machine was away", async () => {
  pc.row("ask:q1", true);
  pc.away(true);
  void box.post(C, "Blue", undefined, { answers: "ask:q1" });
  await pass();
  pc.away(false);
  pc.row("ask:q2", true);
  await pass(5000);
  expect(pc.turns[0]).toMatchObject({ said: "Blue", headers: { "x-filament-asks": "none" } });
});

describe("a chat that goes on on another machine", () => {
  const M = { machine: "mac", chain: "c" };
  const there = () => [box.sending(M).map((m) => m.text), box.queue(M).items.map((m) => m.text), box.draft(M)];
  const written = () => [...pc.disk.values()].map(({ machine, kind }) => `${machine} ${kind}`).sort();
  const write = async () => {
    pc.has.refuse = { status: 409, body: { error: "It switches", switchQuestion: { to: "codex" } } };
    await post("One");
    void box.post(C, "Two", "when-done");
    box.write(C, "Three");
    await pass();
  };

  it("takes along what is written for it, and what is written there stays behind that", async () => {
    await write();
    box.write(M, "Four");
    pc.move("mac");
    await pass();
    expect(there()).toEqual([["One"], ["Two"], "Three\n\nFour"]);
    expect(written()).toEqual(["mac draft", "mac queue", "mac sending"]);
    box.again(M, box.sending(M)[0]!.id, { sendAsIs: true });
    await pass();
    await end();
    expect([said(), pc.went]).toEqual([["One", "Two"], []]);
  });

  it("takes it along as the answer to a message comes from there", async () => {
    box.write(C, "Three");
    pc.move("mac", "unheard");
    await post("One");
    expect([box.sending(M), box.draft(M)]).toMatchObject([[{ text: "One", state: "taken" }], "Three"]);
    // Who holds the chat by its old name reads the same.
    expect(box.draft(C)).toBe("Three");
  });

  it("takes it along where the machine it was on is off, and says no more", async () => {
    await write();
    pc.move("mac", "silent");
    await pass();
    expect(there()).toEqual([["One"], ["Two"], "Three"]);
  });

  it("keeps a note of which nobody can say there whether its turn read it, and sends it as another at the person's word", async () => {
    pc.begin("Theirs");
    await post("One");
    pc.has.lose = "/steer";
    void box.post(C, "Two");
    await pass();
    pc.end("stopped");
    pc.move("mac");
    await pass(5000);
    expect(box.sending(M)).toMatchObject([{ text: "One", state: "stopped", why: expect.stringContaining("nobody can say") }, { text: "Two" }]);
    box.again(M, box.sending(M)[0]!.id);
    await pass(5000);
    expect(said()).toEqual(["Theirs", "One"]);
  });

  it("lets nothing written later go ahead of such a note", async () => {
    pc.begin("Theirs");
    await post("One");
    pc.end();
    pc.move("mac", "unheard");
    await post("Two");
    await pass(5000);
    expect(states()).toEqual(["One: stopped", "Two: waits"]);
    box.take(C, box.sending(C)[0]!.id);
    await pass(5000);
    expect(said()).toEqual(["Theirs", "Two"]);
  });

  it("goes as it is there, where it was on its way as the message was sent", async () => {
    pc.has.refuse = { status: 409, body: { error: "This chat is on its way to Mac", away: { standing: "held", to: { id: "mac" } } } };
    await post("One");
    expect(states()).toEqual(["One: waits"]);
    pc.move("mac");
    await pass(5000);
    expect([said(), box.sending(M)]).toMatchObject([["One"], [{ state: "taken" }]]);
  });

  it("stays there though an answer of the machine it left comes late", async () => {
    box.write(C, "Three");
    pc.has.slow = 1000;
    const late = box.running(C);
    pc.move("mac");
    await pass(2000);
    expect(await late).toBeNull();
    expect(written()).toEqual(["mac draft"]);
  });

  it("asks the machine it came back to, though nothing was written for it then", async () => {
    box.write(C, "Three");
    pc.move("mac");
    await pass();
    box.write(M, "");
    pc.move("pc");
    await pass();
    pc.went.length = 0;
    await box.stop(C);
    expect([pc.asked.at(-1), pc.went]).toEqual(["POST /sessions/c/stop", []]);
  });

  it("brings it back with the chat, whatever the other machine said of it before", async () => {
    await write();
    pc.move("mac");
    await pass();
    // The one it comes back to is off, and says still that it gave it away.
    pc.move("pc", "behind");
    await pass();
    expect([box.sending(C).map((m) => m.text), waits(), box.draft(C), written()]).toEqual([["One"], ["Two"], "Three", ["pc draft", "pc queue", "pc sending"]]);
  });
});

it("takes a note back once though the answer to that is lost, and none that its agent read", async () => {
  pc.begin("Theirs");
  await post("One");
  await post("Two");
  const [one, two] = box.sending(C).map(({ run, note }) => ({ run: run!, note: note! })) as [{ run: string; note: string }, { run: string; note: string }];
  await box.back(C, one.run, one.note);
  await box.back(C, one.run, one.note);
  expect([states(), pc.notes().map((note) => note.text)]).toEqual([["Two: in"], ["Two"]]);
  pc.read();
  await expect(box.back(C, two.run, two.note)).rejects.toThrow("no longer waits");
  expect(states()).toEqual(["Two: in"]);
});

it("says that the turn a message began is over, though the chat does not show it yet", async () => {
  await post("One");
  await pass(15_000);
  expect(box.sending(C)[0]!.over).toBeUndefined();
  await end();
  expect(box.sending(C)).toMatchObject([{ state: "taken", over: true }]);
});

it("goes on at the person's word though the turn that failed last is another than the one it stopped at", async () => {
  pc.begin("Theirs");
  for (const text of ["A", "B"]) await post(text, "when-done");
  await end("stopped");
  expect(box.queue(C)).toMatchObject({ paused: true, why: "stopped" });
  pc.begin("Theirs again");
  await end("error");
  box.goOn(C);
  await pass();
  expect([said().at(-1), waits(), box.queue(C).paused]).toEqual(["A", ["B"], false]);
  await end("error");
  expect([waits(), box.queue(C).paused]).toEqual([["B"], true]);
  // Where a turn runs, that one's end is what the next waits for: one that failed and is tried again too.
  pc.begin("Theirs again", { n: 3 });
  box.goOn(C);
  await pass();
  expect(box.queue(C).paused).toBe(false);
  await end("stopped");
  expect([waits(), box.queue(C).paused]).toEqual([["B"], true]);
});

it("keeps those that wait in the order the person gives them, and sends one of them into the turn", async () => {
  pc.begin("Theirs");
  for (const text of ["A", "B", "C"]) await post(text, "when-done");
  const id = (text: string) => box.queue(C).items.find((m) => m.text === text)!.id;
  box.move(C, id("C"), 0);
  expect(waits()).toEqual(["C", "A", "B"]);
  expect(box.take(C, id("A"))?.text).toBe("A");
  box.goNow(C, id("B"));
  await pass();
  expect([waits(), pc.notes()]).toMatchObject([["C"], [{ text: "B", body: { via: { row: "queue-next-step", by: "click" } } }]]);
  restart();
  expect(waits()).toEqual(["C"]);
});

it("takes a word to go on for the end the person saw, and for none that came hours later", async () => {
  pc.begin("Theirs");
  await post("A", "when-done");
  await end("stopped");
  pc.away(true);
  box.goOn(C);
  await pass(60 * 60_000);
  pc.away(false);
  pc.begin("Theirs again");
  await end("error");
  expect([waits(), box.queue(C)]).toMatchObject([["A"], { paused: true, why: "error" }]);
});

it("asks the person before a note goes whose turn ended without reading it over an hour ago", async () => {
  pc.begin("Theirs");
  await post("A");
  pc.away(true);
  pc.end("stopped");
  await pass(2 * 60 * 60_000);
  pc.away(false);
  await pass(5000);
  expect([said(), waits(), box.queue(C)]).toMatchObject([["Theirs"], ["A"], { paused: true, why: "away" }]);
  box.goOn(C);
  await pass(5000);
  expect(said()).toEqual(["Theirs", "A"]);
});

it("interrupts or weighs aside as the person asked", async () => {
  box.close();
  start({ run: { steer: "text", interrupts: true, weighs: true } });
  pc.begin("Theirs");
  await post("Now", "interrupt");
  await post("Aside", "aside");
  await post("/steer-fork this too");
  expect(pc.notes().map(({ body }) => [body.text, body.interrupt, body.weigh])).toEqual([["Now", undefined, undefined], ["Aside", undefined, true], ["this too", undefined, true]]);
});

it("keeps a draft for each chat over the app's end", async () => {
  box.write(C, "Half a th");
  await pass();
  restart();
  expect(box.draft(C)).toBe("Half a th");
  box.write(C, "");
  await pass();
  expect(pc.disk.size).toBe(0);
});

it("keeps a side question for the turn's end: the agent at work is not who it asks", async () => {
  await post("Work");
  await post("/btw what is this?");
  expect([pc.notes(), waits()]).toEqual([[], ["/btw what is this?"]]);
});

describe("what goes with a message", () => {
  const piece = async (name: string, kind: "image" | "text" = "image") => ({ id: name, kind, name, type: kind === "image" ? "image/png" : "text/plain", size: 9, file: await phone.here.keep(kind === "image" ? { uri: "x" } : { text: "hello" }, name) });
  const send = async (text: string, more: object, row?: Row) => { void box.post(C, text, row, more); await pass(); };

  it("goes with the turn it begins, its bytes by the phone's own files", async () => {
    await send("Look", { files: [await piece("a"), await piece("b", "text")], use: ["qa"] });
    const { body, carries } = pc.turns[0]!;
    expect(body).toMatchObject({ use: ["qa"], content: [{ type: "image", source: { data: "carried-a" } }, { text: "\n\nFile: b\n```\nhello\n```" }, { text: "Look" }] });
    expect(carries).toEqual({ "carried-a": expect.stringMatching(/^own:/) });
  });

  it("goes into a turn that reads pictures, and waits for the end of one that does not, or where it is no picture", async () => {
    box.close();
    start({ run: { steerImages: true } });
    await post("Work");
    await send("This", { files: [await piece("a")] });
    expect(pc.notes()).toMatchObject([{ text: "This", body: { images: [{ name: "a", mediaType: "image/png", data: "carried-a" }] } }]);
    await send("And this", { files: [await piece("b", "text")] });
    expect(waits()).toEqual(["And this"]);
    // Left unread, it is the next message with all that came with it.
    await end();
    expect(pc.turns[1]!.body.content).toMatchObject([{ source: { data: "carried-a" } }, { text: "This" }]);
    box.close();
    start();
    await post("Work");
    await send("This", { files: [await piece("c")] });
    expect([pc.notes(), waits()]).toEqual([[], ["This"]]);
  });

  it("stops where a file is gone, and says which", async () => {
    const files = [await piece("a")];
    phone.here.only([]);
    await send("Look", { files });
    expect(box.sending(C)).toMatchObject([{ state: "stopped", why: "a is no longer on this phone: take it out, or add it again" }]);
  });

  it("stays with a draft over the app's end and to another machine, and is let go once nothing has it", async () => {
    const [a, b, c] = [await piece("a"), await piece("b"), await piece("c")];
    box.attach(C, [a]);
    pc.begin("Theirs");
    await send("Later", { files: [b] }, "when-done");
    restart();
    expect(phone.own.has(c.file)).toBe(false);
    expect([box.files(C), phone.own.has(a.file), phone.own.has(b.file)]).toEqual([[a], true, true]);
    pc.move("mac");
    await pass();
    expect(box.files({ machine: "mac", chain: "c" })).toEqual([a]);
    expect(box.take({ machine: "mac", chain: "c" }, box.queue(C).items[0]!.id)).toMatchObject({ text: "Later", files: [b] });
  });
});
