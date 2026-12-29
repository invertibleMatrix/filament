import { askOf, isPress } from "../../src/asks/ask";
import { plain } from "../../src/words/plain";

const PERMIT = { id: "run1", kind: "permission", from: "chat", tool: "bash", question: "May I run this command?", command: "npm test", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], words: true, at: 5 };
const QUESTION = { id: "run2", kind: "question", from: "chat", tool: "ask", question: "Which channel?", options: [{ id: "1", label: "Testers (Recommended)", description: "No review." }, { id: "2", label: "Closed track" }], words: true, at: 6 };
const read = (ask: object) => askOf("pc", { id: "ask:x", chain: "touch", ask });

it("reads a permission and a question as a card shows them", () => {
  const permit = read(PERMIT)!;
  expect(permit).toMatchObject({ id: "run1", machine: "pc", chain: "touch", agent: null, kind: "permission", command: "npm test", words: true, always: false, apart: "", at: 5 });
  expect(isPress(permit)).toBe(true);
  const question = read(QUESTION)!;
  expect(question.choices).toEqual([{ id: "1", label: "Testers", line: "No review.", best: true }, { id: "2", label: "Closed track", line: "", best: false }]);
  expect(isPress(question)).toBe(false);
  expect(isPress(read({ ...PERMIT, options: [{ id: "once", label: "Yes" }, { id: "never", label: "No" }] })!)).toBe(false);
});

it("names the agent that asks, and none for the chat's own", () => {
  expect([read({ ...PERMIT, from: "coding-agent" })!.agent, read({ ...PERMIT, id: "sa_1.2", from: "sa_1" })!.agent]).toEqual([null, "sa_1"]);
});

it("offers no answer where a card would show a part of what it answers", () => {
  const apart = [
    { ...PERMIT, command: undefined },
    { ...PERMIT, formApart: true },
    { ...PERMIT, kind: "plan" },
    // A form of several questions, or one that takes several choices.
    { ...QUESTION, from: "coding-agent", options: [], words: false, form: { questions: [{}, {}] } },
    { ...QUESTION, options: [], form: { kind: "secret" } },
  ].map((ask) => read(ask)!);
  for (const ask of apart) expect([ask.apart !== "", ask.choices, ask.words]).toEqual([true, [], false]);
  expect(read({ ...QUESTION, options: [] })).toMatchObject({ apart: "", choices: [], words: true });
});

it("says where allowing it once allows it from then on", () => {
  expect(read({ ...PERMIT, from: "coding-agent", form: { judged: { always: true } } })!.always).toBe(true);
});

it("reads nothing of what is no ask", () => {
  for (const ask of [null, {}, { id: "../x" }]) expect(askOf("pc", { id: "ask:x", chain: "a", ask })).toBeNull();
});

it.each([
  ["Touch **works** now. See [the test](test/a.js), and `npm test`.", "Touch works now. See the test, and npm test."],
  ["## Done\n\n- **Left:** a stick\n- Right: hold\n\n> Try it", "Done • Left: a stick • Right: hold Try it"],
  ["```js\nconst a = 1;\n```\nThat is all.", "const a = 1; That is all."],
  ["| a | b |\n| --- | --- |\n| 1 | 2 |", "| a | b | | 1 | 2 |"],
  ["Run_this_file and 2 * 3 * 4, _really_, *yes*, __init__.py", "Run_this_file and 2 * 3 * 4, really, yes, __init__.py"],
])("says %j plainly", (markdown, words) => expect(plain(markdown)).toBe(words));
