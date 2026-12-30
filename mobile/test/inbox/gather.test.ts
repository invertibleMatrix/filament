// What the Inbox holds, over the samples' three machines.
import type { Machine } from "../../modules/filament-transport";
import { elsewhereWords, lede } from "../../src/inbox/words";
import { MACHINES } from "../../src/sample/desk";
import type { Row } from "../../src/store/disk";
import { given } from "../chats/given";

const NOW = 1_800_000_000_000;
let made: ReturnType<typeof given>;
beforeEach(() => { jest.useFakeTimers({ now: NOW }); });
afterEach(() => {
  made.close();
  jest.useRealTimers();
});
const inbox = () => made.inbox.get();
const cards = () => inbox().cards.map(({ kind, chat, agent }) => [kind, chat.replace(/^m:(\w+)\/chat:/, "$1 "), ...(agent ? [agent] : [])].join(" "));
const words = () => lede(inbox(), made.desk.get()).map((piece) => piece.words).join("");
const row = (chain: string, more: Partial<Row>): Row => ({ id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "needs", title: chain, project: "x", fact: "", tone: "asks", at: NOW, under: [], ...more });
const permit = (id: string, chain: string, from = "chat"): Row => ({ id: `ask:${id}`, chain, ask: { id, kind: "permission", from, question: "", command: "ls", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], words: true, at: NOW } });

it("holds what waits on every machine, what failed under it, and what is done", () => {
  made = given();
  expect(cards()).toEqual(["ask pc touch", "ask srv night", "failed srv crab"]);
  const [touch, night, crab] = inbox().cards;
  expect(touch).toMatchObject({ title: "Touch controls on phones", project: "orbit-drift", of: "", folder: "/w/orbit-drift", ask: { command: "npx playwright test touch.spec.js" } });
  expect(night).toMatchObject({ of: "Thread of Filament mobile apps", ask: { questions: [{ choices: [{ label: "Internal testers", best: true }, { label: "Closed track" }] }] } });
  expect(crab).toMatchObject({ why: "DeepSeek stopped answering after 40 s. Its work up to then is kept.", turn: 3 });
  expect(inbox().done).toMatchObject([{ title: "Store page and screenshots", turn: 3, words: "Eight screenshots, two feature graphics and the copy are ready. I kept every line under the store's limit." }]);
  expect(words()).toBe("3 chats need you. 1 finished since you looked, and 5 are working on two machines.");
});

it("is there whether Now is folded or not", () => {
  made = given({ view: { nowOpen: false } });
  expect([cards().length, inbox().done.length]).toEqual([3, 1]);
});

it("shows one machine's where one is chosen, and says what waits on the rest", () => {
  made = given({ view: { machine: "mac" } });
  expect([cards(), inbox().done.length, inbox().needs, inbox().waits]).toEqual([[], 1, 3, 0]);
  expect(inbox().elsewhere).toEqual({ chats: 3, on: ["pc", "srv"] });
  expect(elsewhereWords(inbox(), ["PC", "build-1"])).toBe("3 more wait for you on PC and build-1");
  expect(words()).toBe("Nothing needs you. 1 finished since you looked, and 3 are working on one machine.");
});

it("tells each ask of a chat by itself: its own, and those of its agents", () => {
  made = given();
  made.say("pc", [permit("sa_1.1", "touch", "sa_1"), permit("sa_2.1", "bake", "sa_2"), row("bake", { id: "now:thread:sa_2", key: "thread:sa_2", thread: "sa_2", title: "Builder · for Bake the arena lighting" })]);
  expect(cards()).toEqual(expect.arrayContaining(["ask pc touch", "ask pc touch sa_1", "ask pc bake sa_2"]));
  expect(inbox().cards.find((card) => card.agent === "sa_2")!.title).toBe("Builder · for Bake the arena lighting");
  // Four chats wait, by six cards.
  expect([inbox().cards.length, inbox().needs]).toEqual([5, 4]);
});

it("has a card too for what no card answers: a flow, a failed agent, an ask not told yet", () => {
  made = given();
  made.say("pc", [
    row("rel", { id: "now:flow:f1", key: "flow:f1", fact: "Review the plan" }),
    row("rel", { id: "now:thread:sa_9", key: "thread:sa_9", thread: "sa_9", title: "Scout · for Release", fact: "stopped answering", tone: "error" }),
    row("tide", { fact: "waits for your yes" }),
  ]);
  expect(inbox().cards.filter((card) => ["rel", "tide"].includes(card.chain)).map((card) => [card.kind, card.kind === "waits" ? card.fact : card.kind === "failed" ? [card.why, card.turn] : ""])).toEqual([
    ["waits", "Review the plan"], ["waits", "waits for your yes"], ["failed", ["stopped answering", 0]],
  ]);
});

it("lets an answered ask go at once, with no other card for its chat meanwhile, and brings it back where the answer came to nothing", () => {
  made = given();
  const laid = made.changes.lay([{ machine: "pc", chain: "touch" }], () => ({ answered: "ask:touch-1" }));
  expect([cards(), inbox().needs]).toEqual([["ask srv night", "failed srv crab"], 2]);
  laid.undone();
  expect(cards()).toHaveLength(3);
  made.changes.lay([{ machine: "pc", chain: "touch" }], () => ({ answered: "ask:touch-1" })).done();
  // Its machine says so, and that the chat went on; then it asks once more.
  made.say("pc", [row("touch", { group: "works", tone: "" })], ["ask:touch-1"]);
  expect(cards()).toHaveLength(2);
  made.say("pc", [permit("touch-2", "touch"), row("touch", {})]);
  expect(cards()).toEqual(["ask pc touch", "ask srv night", "failed srv crab"]);
});

it("has no second card for an ask that went before Now says its chat goes on, on whichever phone it was answered", () => {
  made = given();
  expect(cards()).toHaveLength(3);
  made.say("pc", [], ["ask:touch-1"]);
  expect([cards(), inbox().needs]).toEqual([["ask srv night", "failed srv crab"], 2]);
  // It asks anew, and what it asks is not told yet.
  made.say("pc", [row("touch", { fact: "waits for your yes", at: NOW + 1 })]);
  expect(cards()).toEqual(["waits pc touch", "ask srv night", "failed srv crab"]);
});

it("keeps two asks of one chat apart as they are answered", () => {
  made = given();
  made.say("pc", [permit("sa_1.1", "touch", "sa_1")]);
  const place = [{ machine: "pc", chain: "touch" }];
  const first = made.changes.lay(place, () => ({ answered: "ask:touch-1" }));
  made.changes.lay(place, () => ({ answered: "ask:sa_1.1" }));
  expect(cards()).toEqual(["ask srv night", "failed srv crab"]);
  first.undone();
  expect(cards()).toEqual(["ask pc touch", "ask srv night", "failed srv crab"]);
});

it("hands back what stands while other chats work", () => {
  made = given();
  const before = inbox();
  made.say("pc", [{ id: "now:chat:bake", fact: "step 13" }]);
  expect(inbox()).toBe(before);
  made.say("mac", [{ id: "now:chat:store", at: NOW }]);
  expect(inbox()).not.toBe(before);
  expect(inbox().cards).toBe(before.cards);
});

it("says nothing needs you only of the machines that answer", async () => {
  const two: readonly Machine[] = MACHINES.slice(0, 2);
  made = given({ all: two, rows: { pc: [] } });
  expect(words()).toBe("Nothing needs you on those that answer. ");
  made = given({ all: two, rows: {} });
  expect(words()).toBe("");
  made = given({ all: two, rows: { pc: [], mac: [] } });
  expect(words()).toBe("Nothing needs you. ");
  made.stand("mac", false);
  expect(words()).toBe("Nothing needs you. ");
  await jest.advanceTimersByTimeAsync(60_000);
  expect(words()).toBe("Nothing needs you on those that answer. ");
});
