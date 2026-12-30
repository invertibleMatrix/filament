// A settings document under the finger: every press stands at once, in the order it was made, and the machine's word is the last.
import { docsOf } from "../../src/acts/settings";
import { machinesOf, refused } from "../around/there";

const AT = "/sessions/c/settings";
const doc = (model: object, own: readonly string[] = []) => ({
  flat: Object.fromEntries(Object.entries(model).map(([key, value]) => [`model.${key}`, value])), effective: { model, loop: { permissions: "ask" } },
  sources: Object.fromEntries(Object.keys(model).map((key) => [`model.${key}`, own.includes(key) ? "session" : "global"])),
});
/** Its answers to what is written, let go one by one. */
const held = () => {
  const waits: ((said: unknown) => void)[] = [];
  const there = machinesOf({ [`pc GET ${AT}`]: doc({ name: "a", effort: "high" }), [`pc PATCH ${AT}`]: () => new Promise((done) => waits.push(done)) });
  return { ...there, of: docsOf(there)("pc", AT), waits };
};
const tick = () => new Promise((done) => setTimeout(done, 0));

it("shows a press before the machine has it, beside what it did not touch, and as the chat's own", async () => {
  const { of, waits, did } = held();
  await of.ask();
  const first = of.now.get();
  const done = of.write({ patch: { model: { effort: "low", thinking: { budget: 4 } } } });
  expect(of.now.get()).toMatchObject({ flat: { "model.name": "a", "model.effort": "low", "model.thinking.budget": 4 }, effective: { model: { name: "a", effort: "low", thinking: { budget: 4 } }, loop: { permissions: "ask" } }, sources: { "model.effort": "session", "model.name": "global" } });
  expect(of.now.get().effective.loop).toBe(first.effective.loop);
  await tick();
  expect(did()).toMatchObject([{ ask: `PATCH ${AT}`, body: { patch: { model: { effort: "low" } } } }]);
  waits[0]!(doc({ name: "a", effort: "low" }, ["effort"]));
  await done;
  expect(of.now.get()).toEqual(doc({ name: "a", effort: "low" }, ["effort"]));
});

it("sends one change after another, and never shows the first one's answer over the second", async () => {
  const { of, waits, did } = held();
  await of.ask();
  const [one, two] = [of.write({ patch: { model: { effort: "low" } } }), of.write({ patch: { model: { effort: "max" } } })];
  await tick();
  expect(did()).toHaveLength(1);
  waits[0]!(doc({ name: "a", effort: "low" }, ["effort"]));
  await one;
  expect(of.now.get().effective.model.effort).toBe("max");
  await tick();
  expect(did()).toHaveLength(2);
  waits[1]!(doc({ name: "a", effort: "max" }, ["effort"]));
  await two;
  expect(of.now.get().effective.model.effort).toBe("max");
});

it("goes back to what stood where the machine says no, and the next change goes all the same", async () => {
  const { of, waits } = held();
  await of.ask();
  const [one, two] = [of.write({ patch: { model: { effort: "low" } } }), of.write({ patch: { model: { fast: true } } })];
  await tick();
  waits[0]!(refused(400));
  await expect(one).rejects.toThrow();
  expect(of.now.get().effective.model).toEqual({ name: "a", effort: "high", fast: true });
  await tick();
  waits[1]!(doc({ name: "a", effort: "high", fast: true }, ["fast"]));
  await two;
  expect(of.now.get().effective.model.fast).toBe(true);
});

it("leaves what a setting gives way to for the machine to say", async () => {
  const { of, waits } = held();
  await of.ask();
  const done = of.write({ unset: ["model.effort"] });
  expect(of.now.get().flat!["model.effort"]).toBeUndefined();
  expect(of.now.get().effective.model.effort).toBe("high");
  await tick();
  waits[0]!(doc({ name: "a", effort: "medium" }));
  await done;
  expect(of.now.get().effective.model.effort).toBe("medium");
});

it("is one document for all who ask for it", () => {
  const there = machinesOf({});
  const docs = docsOf(there);
  expect(docs("pc", AT)).toBe(docs("pc", AT));
  expect(docs("mac", AT)).not.toBe(docs("pc", AT));
});
