// Where a chat goes on once its account is out of room: the model sheet's foot, the order alone or one row of it, and
// the order's own sheet, saved as it changes.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { prepare, press, settle, sheet, show, toast, type Page } from "./shown";

let page: Page;
prepare(() => page);
const the = () => within(screen.getByTestId("sheet"));
const tap = async (name: RegExp | string, role: "button" | "switch" = "button") => {
  await press(the().getByRole(role, { name }));
  await settle();
};
const begin = async (o: Parameters<typeof show>[0] = {}) => {
  page = await show(o);
  await sheet(/Pick a model/);
};
const undo = async () => {
  await press(screen.getByRole("button", { name: "Undo", includeHiddenElements: true }));
  await settle();
};
const orders = () => page.did().filter(([ask]) => ask === "PUT /fallback-order").map(([, body]) => body.order?.rows.map((row: any) => row.upstream) ?? body.presets.map((one: any) => one.name));
const places = () => the().getAllByRole("button", { name: /, position \d of \d/ }).map((one) => String(one.props.accessibilityLabel).split(",")[0]);

it("says where the chat runs and what is next, and puts it on one row alone and back", async () => {
  await begin();
  expect(the().getByRole("button", { name: /^Fallback, Fallback order\. Now Default · 38% left of 5-hour · next Codex/ })).toBeTruthy();
  await tap(/^Fallback, /);
  expect(the().getByRole("button", { name: /^Fallback order/ }).props.accessibilityState).toMatchObject({ selected: true });
  await tap(/^Only Codex/);
  expect(screen.queryByTestId("sheet")).toBeNull();
  expect(toast()).toBe("This chat runs on Codex alone");
  // Its model with it, and the chat's own effort as far as that one has it.
  expect(page.did()).toEqual([["PATCH /sessions/store/settings", { patch: { model: expect.objectContaining({ fallbackOrder: false, name: "codex/gpt-6.3-astra" }) }, unset: ["model.accountRecovery"] }]]);
  await sheet(/Pick a model/);
  expect(the().getByRole("button", { name: /^Fallback, Only Default\. Stays on Codex · 82% left of 5-hour/ })).toBeTruthy();
});

it("moves a row, leaves one out and takes both back, each at once", async () => {
  await begin();
  await tap("Edit order…");
  expect(places()).toEqual(["Claude Code", "Codex", "OpenRouter"]);
  expect(the().getByText(/a chat could stop here: OpenRouter asks for paid use\./)).toBeTruthy();
  await tap(/^OpenRouter, position 3/);
  await tap("Move up · OpenRouter");
  expect(places()).toEqual(["Claude Code", "OpenRouter", "Codex"]);
  expect(toast()).toBe("Order saved: Default → OpenRouter → Codex");
  await tap("Leave out · OpenRouter");
  expect(places()).toEqual(["Claude Code", "Codex"]);
  await undo();
  expect(places()).toEqual(["Claude Code", "OpenRouter", "Codex"]);
  expect(orders()).toEqual([["claude", "openrouter", "codex"], ["claude", "codex"], ["claude", "openrouter", "codex"]]);
});

it("adds a connection with a model of its choice, and another model on one it has", async () => {
  await begin();
  await tap("Edit order…");
  await tap("Add a fallback…");
  expect(the().getByRole("button", { name: /^Add Claude Code/ })).toBeTruthy();
  await tap("Providers");
  await tap(/^Anthropic, .*Pick another model$/);
  await tap(/^Claude Sonnet 5\.6/);
  await tap("High");
  await tap(/^Use Claude Sonnet 5\.6 · High/);
  expect(places()).toEqual(["Claude Code", "Codex", "OpenRouter", "Anthropic"]);
  expect(page.did()).toMatchObject([["PUT /fallback-order", { order: { rows: [{}, {}, {}, { upstream: "anthropic", model: "anthropic/claude-sonnet-5-6", effort: "high" }] } }]]);
});

it("keeps other orders by a name, changes one without the rest, and deletes it", async () => {
  await begin();
  await tap("Edit order…");
  await tap("New preset");
  await act(async () => fireEvent.changeText(the().getByLabelText("Its name"), "Night"));
  await tap("Save");
  expect(the().getByRole("button", { name: "Night" }).props.accessibilityState).toMatchObject({ selected: true });
  await tap("Stop and ask me");
  const [, changed] = page.did().map(([, body]) => body);
  expect(changed.presets).toMatchObject([{ id: "night", name: "Night", then: "ask" }]);
  await tap("Default");
  expect(the().getByRole("button", { name: "Go to the next" }).props.accessibilityState).toMatchObject({ selected: true });
  await tap("Night");
  await tap("Delete");
  expect(toast()).toBe("Night deleted");
  expect(the().queryByRole("button", { name: "Night" })).toBeNull();
});

it("asks before an hour of paid use, and takes it back with one press", async () => {
  await begin();
  await tap("Edit order…");
  await tap("Allow for 1 hour");
  expect(the().getByRole("header", { name: "Allow paid turns on OpenRouter for an hour?" })).toBeTruthy();
  expect(page.did()).toEqual([]);
  await tap("Allow for 1 hour");
  expect(page.did()).toMatchObject([["POST /agent-accounts/openrouter/payment", { durationMs: 3_600_000, uncapped: true, review: "sample" }]]);
  expect(the().getByRole("button", { name: /^Allowed · / }).props.accessibilityState).toMatchObject({ selected: true });
  await tap("Skip it");
  expect(page.did()).toMatchObject([["DELETE /agent-accounts/openrouter/payment", undefined], ["PUT /fallback-order", { order: { paid: { openrouter: "skip" } } }]]);
});

it("shows the order as its machine has it now where it was changed there meanwhile, and says so", async () => {
  await begin();
  await tap("Edit order…");
  const { order, ...view } = page.mine.said.of("mac", "/fallback-order").body;
  page.answers["GET /fallback-order"] = { ...view, order: { ...order, rows: order.rows.slice(0, 2) } };
  page.answers["PUT /fallback-order"] = new Refused("The Fallback order changed. Read it again before saving.", 409);
  await tap(/^Go back to your pick/, "switch");
  expect(the().getByText("The Fallback order changed. Read it again before saving.")).toBeTruthy();
  expect(places()).toEqual(["Claude Code", "Codex"]);
  expect(the().getByRole("switch", { name: /^Go back to your pick/ }).props.accessibilityState).toMatchObject({ checked: true });
});
