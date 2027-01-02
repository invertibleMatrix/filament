import { act, screen } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { DRAFT, NEW } from "../../src/chat/fresh";
import { sampleTyped } from "../../src/sample/typed";
import { button, pass, prepare, press, settle, sheet, show, toast, writes, type Page } from "../composer/shown";

let page: Page;
prepare(() => page);
const ROW = { id: "chat:c9", chain: "c9", title: "New chat", project: "filament", projectId: "filament", kind: "interactive", ranOn: { model: "claude-opus-5-6" } };
const open = async (answers: Record<string, unknown> = {}) => {
  page = await show({ chat: NEW, answers: { "POST /sessions": (body: any) => { if (body?.stream) return { turn: 1, run: "r1" }; page.made.say("pc", [{ ...ROW, when: Date.now(), cwd: body.cwd }]); return { id: "c9" }; }, ...answers } });
};
const starts = () => page.asked.filter(({ ask }) => ask === "POST /sessions").map(({ at, body: { sendId, ...body } }) => [at, body]);
const pick = async (name: RegExp, item: RegExp) => { await press((await sheet(name)).getByRole("button", { name: item })); await pass(400); await settle(); };

it("begins in no project on a computer that answers, makes the chat with its first message and opens it", async () => {
  await open({ "POST /memory/projects/everything": { cwd: "C:/Everything" } });
  expect(screen.getByText("New chat")).toBeTruthy();
  await writes("What is new?");
  await press(button("Send"));
  await settle();
  expect(starts()).toEqual([["pc", { cwd: "C:/Everything", model: "claude-opus-5-6", autoTitle: true }]]);
  expect(page.asked.at(-1)).toMatchObject({ at: "pc", ask: "POST /sessions/c9/turns", body: { content: [{ text: "What is new?" }] } });
  expect([page.view.get().chat, page.box.draft(DRAFT)]).toEqual(["m:pc/chat:c9", ""]);
});

it("starts where the person says: its computer, its project, a worktree named for the message, and the mode", async () => {
  await open({ "GET /git/places/new": sampleTyped("/api/git/places/new?cwd=/w/filament&name=fix-login", []) });
  await writes("Fix the login");
  await pick(/^Its computer/, /^MacBook/);
  await pick(/^Its project/, /^filament/);
  await pick(/^Where it works/, /^In a worktree of its own/);
  await pick(/What the agent may do$/, /^Ask/);
  page.answers["POST /sessions"] = () => { page.made.say("mac", [{ ...ROW, when: Date.now() }]); return { id: "c9" }; };
  await press(button("Send"));
  await settle();
  expect(starts()).toEqual([["mac", { cwd: "/w/filament", model: "claude-opus-5-6", autoTitle: true, settings: { loop: { permissions: "ask" } }, worktree: { name: "fix-login", made: true } }]]);
});

it("keeps the words where it could not be made, and makes it once however often it is sent", async () => {
  await open({ "POST /memory/projects/everything": { cwd: "C:/E" } });
  const { "POST /sessions": makes } = page.answers;
  page.answers["POST /sessions"] = new Refused("Main PC was lost before it answered.", 0, null, "cut");
  await writes("Hello");
  await press(button("Send"));
  await settle();
  expect([toast(), page.box.draft(DRAFT), page.view.get().chat]).toEqual(["Main PC was lost before it answered.", "Hello", NEW]);
  page.answers["POST /sessions"] = makes;
  await press(button("Send"));
  await settle();
  const names = page.asked.filter(({ ask }) => ask === "POST /sessions").map(({ body }) => body.sendId);
  expect([names.length, new Set(names).size]).toEqual([2, 1]);
});

it("is made once in its worktree though its words, which name that, are others by now", async () => {
  let made = 0;
  await open({ "GET /git/places/new": sampleTyped("/api/git/places/new?cwd=/w/filament&name=fix-login", []) });
  await pick(/^Its project/, /^filament/);
  await pick(/^Where it works/, /^In a worktree of its own/);
  page.answers["POST /sessions"] = () => { if (++made < 3) throw new Refused("It was lost.", 0, null, "cut"); page.made.say("mac", [{ ...ROW, when: Date.now() }]); return { id: "c9" }; };
  await writes("Fix the login");
  await press(button("Send"));
  await settle();
  await writes("Mend the login page");
  await press(button("Send"));
  await settle();
  const names = page.asked.filter(({ ask }) => ask === "POST /sessions").map(({ body }) => body.sendId);
  expect([names.length > 1, new Set(names).size]).toEqual([true, 1]);
});

it("takes nothing more while it is made, and leaves the person in the chat they went to meanwhile", async () => {
  let makes = (_: unknown) => {};
  await open({ "POST /memory/projects/everything": { cwd: "C:/E" }, "POST /sessions": () => new Promise((done) => { makes = done; }) });
  await writes("Hello");
  await press(button("Send"));
  await settle();
  await press(button("Add to the message"));
  await settle();
  expect(screen.queryByText("Photos")).toBeNull();
  await act(async () => page.view.set({ chat: "m:mac/chat:store" }));
  page.made.say("pc", [{ ...ROW, when: Date.now() }]);
  await act(async () => makes({ id: "c9" }));
  await settle();
  expect([page.view.get().chat, page.asked.at(-1)]).toEqual(["m:mac/chat:store", expect.objectContaining({ at: "pc", ask: "POST /sessions/c9/turns" })]);
});

it("keeps what is written for none yet while the machines come and go", async () => {
  await open();
  await writes("Later");
  await act(async () => page.made.machines.set({ all: [] }));
  await settle();
  expect(screen.getByText(/^No computer lets this phone start a chat/)).toBeTruthy();
  expect(page.box.draft(DRAFT)).toBe("Later");
});

it("is made for the agents its first message is for, named by it, and its own agent is sent nothing", async () => {
  await open({ "POST /memory/projects/everything": { cwd: "C:/Everything" }, "GET /agents": { shipped: [{ tag: "product", name: "Product" }], saved: [] } });
  await settle();
  await writes("@product Who is it for?");
  await press(button("Send"));
  await settle();
  expect(starts()).toEqual([["pc", { cwd: "C:/Everything", model: "claude-opus-5-6", title: "Who is it for?" }]]);
  expect(page.does.askSaved).toHaveBeenCalledWith({ machine: "pc", chain: "c9" }, expect.objectContaining({ tags: ["product"], question: "Who is it for?" }), []);
  expect(page.asked.some(({ ask }) => ask.endsWith("/turns"))).toBe(false);
  expect([page.view.get().chat, page.box.draft(DRAFT)]).toEqual(["m:pc/chat:c9", ""]);
});
