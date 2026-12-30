// The phone offers what the desktop does, over one recorded list of models and for every model in it: what the desktop's
// picker and tuning card draw of it is recorded beside it (test/model-book.test.js).
import { act, within } from "@testing-library/react-native";
import book from "../../src/sample/models.json";
import { pass, prepare, press, sheet, show, type Page } from "./shown";

let page: Page;
prepare(() => page);
type Part = ReturnType<typeof within>;
const labels = (part: Part, role = "button") => part.queryAllByRole(role as "button").map((one) => String(one.props.accessibilityLabel ?? "") || within(one).getAllByText(/./).map((word) => word.props.children).join(", "));

it("lists every source with its models, each with the facts the desktop says of it", async () => {
  page = await show({ answers: { "GET /agent-accounts": { agents: book.accounts }, "GET /agents": { shipped: [], saved: [] } } });
  const picker = await sheet(/Pick a model/);
  const lists = () => picker.getAllByTestId("sheet-scroll");
  expect(labels(within(lists()[0]!)).slice(0, -1).map((name) => name.split(", ")[0])).toEqual(book.offered.map(({ name }) => name));
  for (const { name, rows } of book.offered) {
    await press(within(lists()[0]!).getByRole("button", { name: new RegExp(`^${name}(,|$)`) }));
    expect(labels(within(lists()[1]!))).toEqual(rows.map(([model, ...facts]) => [model, facts.join(" · ")].filter(Boolean).join(", ")));
  }
});

it("lets every model be tuned by just what the desktop's card has for it", async () => {
  let name = "";
  page = await show({ answers: { "GET /sessions/store/settings": () => ({ flat: { "model.name": name }, effective: { model: { name } }, sources: { "model.name": "session" }, hash: name }) } });
  const runs = async (id: string) => {
    name = id;
    await act(async () => page.made.say("mac", [{ id: "chat:store", when: Date.now() + 1 }]));
    await pass(20);
  };
  // What is tuned here first decides that the sheet has something to show.
  await runs("codex/gpt-6-terra");
  const card = await sheet(/Tune the model/);
  const texts = () => new Set(card.queryAllByText(/./).map((one) => String([one.props.children].flat().filter((piece) => typeof piece === "string").join(""))));
  const tuned = Object.entries(book.tuned as Record<string, { name: string; effort?: any; thinking?: string[]; speed?: { options: string[]; says: string[] }; window?: { options: string[]; says: string[] } }>);
  expect(tuned.length).toBeGreaterThan(15);
  for (const [id, wants] of tuned) {
    await runs(book.answer.families.find((family) => family.id === id)!.members[0]!.id);
    const says = texts();
    expect(says).toContain(wants.name);
    const { effort, thinking, speed, window } = wants;
    const buttons = labels(card).filter((label) => label !== "Close" && label !== "Use the defaults" && !label.startsWith("Close "));
    // Fast alone, which the desktop has as Standard and Fast side by side, is a switch here.
    const alone = !!speed && !speed.options.some((one) => one === "Flex" || one === "Inherit");
    expect([id, buttons]).toEqual([id, [...(effort?.levels ?? []).map((level: string) => expect.stringMatching(new RegExp(`^${({ Med: "Medium", "X-High": "Extra high" } as Record<string, string>)[level] ?? level}(, needs|$)`))), ...(speed && !alone ? speed.options : []), ...(window?.options ?? [])]]);
    for (const word of [effort?.now, effort?.says, ...(thinking ?? []), ...(window?.says ?? [])]) if (word) expect(says).toContain(word);
    if (speed && !alone) expect([...says].some((one) => one.startsWith(speed.says[0]!))).toBe(true);
    expect(labels(card, "switch").map((label) => label.split(",")[0])).toEqual([...(thinking ? [thinking[0]] : []), ...(alone ? ["Fast"] : [])]);
  }
});
