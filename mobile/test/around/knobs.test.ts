// A machine's settings under the finger: at once, in order, and back where the machine says no.
import { docsOf } from "../../src/acts/settings";
import { DEFAULTS, knobsOf } from "../../src/around/knobs";
import { machinesOf, refused } from "./there";

const GET = `pc GET ${DEFAULTS}`;
const SET = `pc PATCH ${DEFAULTS}`;
const begin = async (set: unknown) => {
  const there = machinesOf({ [GET]: { flat: { "loop.permissions": "edit", "loop.cardWait": 10 } }, [SET]: set });
  const all = knobsOf(docsOf(there));
  const knobs = all("pc");
  await there.said.ask("pc", DEFAULTS);
  return { ...there, all, knobs };
};
const tick = () => new Promise((done) => setTimeout(done, 0));

it("moves at once, says it nested as the settings are, and keeps what the machine made of it", async () => {
  const { knobs, did } = await begin({ flat: { "loop.permissions": "ask", "loop.cardWait": 10, "loop.rules": [] } });
  const done = knobs.set("loop.permissions", "ask");
  expect(knobs.now.get()).toEqual({ "loop.permissions": "ask", "loop.cardWait": 10 });
  await done;
  expect(did()).toEqual([{ machine: "pc", ask: `PATCH ${DEFAULTS}`, body: { patch: { loop: { permissions: "ask" } } } }]);
  expect(knobs.now.get()).toEqual({ "loop.permissions": "ask", "loop.cardWait": 10, "loop.rules": [] });
});

it("is the same until something of it moves, and the same to a page that is opened again", async () => {
  let done = (_: unknown) => {};
  const { knobs, all, said, did } = await begin(() => new Promise((answer) => (done = answer)));
  const was = knobs.now.get();
  said.keep("pc", "/agents", {});
  expect(knobs.now.get()).toBe(was);
  void knobs.set("loop.cardWait", 30);
  await tick();
  const again = all("pc");
  expect(again.now.get()["loop.cardWait"]).toBe(30);
  void again.set("loop.cardWait", 60);
  await tick();
  // Behind the press of the page before.
  expect(did()).toHaveLength(1);
  done({ flat: { "loop.cardWait": 30 } });
  await tick();
  expect(did()).toHaveLength(2);
  expect(all("mac").now.get()).toEqual({});
});

it("gives a setting back to what stands without it", async () => {
  const { knobs, did } = await begin({ flat: { "loop.permissions": "edit", "loop.cardWait": 10 } });
  await knobs.set("loop.cardWait", undefined);
  expect(did()[0]!.body).toEqual({ unset: ["loop.cardWait"] });
});

it("is not put back by what the machine said before the press", async () => {
  const { knobs, said, answers } = await begin({ flat: { "loop.permissions": "ask", "loop.cardWait": 10 } });
  let late = (_: unknown) => {};
  answers[GET] = () => new Promise((answer) => (late = answer));
  const asked = said.ask("pc", DEFAULTS);
  await knobs.set("loop.permissions", "ask");
  late({ flat: { "loop.permissions": "edit", "loop.cardWait": 10 } });
  await asked;
  expect(knobs.now.get()["loop.permissions"]).toBe("ask");
  expect(said.of("pc", DEFAULTS).asking).toBe(false);
});

it("goes back where it is refused, and says why", async () => {
  const { knobs } = await begin(refused(403));
  await expect(knobs.set("loop.permissions", "auto")).rejects.toThrow("view-only");
  expect(knobs.now.get()["loop.permissions"]).toBe("edit");
});

it("ends on the last of several presses, whatever the ones before came to", async () => {
  const waits: ((said: unknown) => void)[] = [];
  const { knobs, did } = await begin(() => new Promise((done) => waits.push(done)));
  const all = Promise.allSettled([knobs.set("loop.permissions", "ask"), knobs.set("loop.permissions", "read-only"), knobs.set("loop.cardWait", 30)]);
  await tick();
  // One after another: the second goes once the first is answered.
  expect(did()).toHaveLength(1);
  waits[0]!(refused(500));
  await tick();
  expect(knobs.now.get()).toMatchObject({ "loop.permissions": "read-only", "loop.cardWait": 30 });
  waits[1]!({ flat: { "loop.permissions": "read-only", "loop.cardWait": 10 } });
  await tick();
  expect(knobs.now.get()).toMatchObject({ "loop.permissions": "read-only", "loop.cardWait": 30 });
  waits[2]!({ flat: { "loop.permissions": "read-only", "loop.cardWait": 30 } });
  expect((await all).map(({ status }) => status)).toEqual(["rejected", "fulfilled", "fulfilled"]);
  expect(knobs.now.get()).toEqual({ "loop.permissions": "read-only", "loop.cardWait": 30 });
});
