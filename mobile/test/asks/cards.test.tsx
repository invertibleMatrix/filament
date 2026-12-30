// Every kind of card over a chat's composer: what it says, the ways to answer it, and the call each of them makes.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { Refused } from "../../src/acts/send";
import * as pages from "../../src/move/Pages";
import models from "../../src/sample/models.json";
import { dock, every, has, laid, letGo, pick, press, settle, sheet, show, toast, write } from "./there";

let made: Awaited<ReturnType<typeof show>>;
let all: ReturnType<typeof every>;
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  all = every();
});
afterEach(() => {
  made?.close();
  jest.useRealTimers();
});
const answered = (id: string, body: object) => [`POST /sessions/c/asks/${id}/answer`, { ...body, stream: true }];
const ALLOW = { choice: "allow" };
const command = (more: { id?: string; [key: string]: unknown } = {}) => ({ ...all.a3!, id: `ask:${more.id ?? "a3"}`, ask: { ...all.a3!.ask, command: "npm test", ...more } });
const gone = () => expect(screen.queryByTestId("ask-dock")).toBeNull();

describe("a command and a change", () => {
  it("is allowed, or denied, by a press", async () => {
    made = await show([command()]);
    expect(dock().getByLabelText("npm test")).toBeTruthy();
    expect(dock().getByText("It writes outside the folder")).toBeTruthy();
    await press(dock(), "Allow once");
    expect(made.did()).toEqual([answered("a3", ALLOW)]);
    gone();
    await made.say([command({ id: "b" })], ["ask:a3"]);
    await settle();
    made.did();
    await press(dock(), "Deny");
    expect(made.did()).toEqual([answered("b", { choice: "deny" })]);
  });

  it("is denied with why", async () => {
    made = await show([command()]);
    await pick("Deny, and say why…");
    await laid();
    await write("What should it do instead?", " Only the unit tests ");
    await press(sheet(), "Deny");
    expect(made.did()).toEqual([answered("a3", { choice: "deny", words: "Only the unit tests" })]);
  });

  it("is denied without the words where its agent hears none with it: they go into its turn by themselves", async () => {
    made = await show([command({ from: "coding-agent", form: { kind: "permission", judged: {} } })]);
    await pick("Deny, and say why…");
    await laid();
    await write("What should it do instead?", "Only the unit tests");
    await press(sheet(), "Deny");
    expect(made.did()).toEqual([answered("a3", { choice: "deny" })]);
    expect(made.box.post.mock.calls).toEqual([[expect.objectContaining({ machine: "pc", chain: "c" }), "Only the unit tests", "next-step"]]);
  });

  it("is allowed only once all of it was read: the sheet has the whole of it, and its answers", async () => {
    made = await show([all.a1!]);
    expect([has(dock(), "Allow once"), has(dock(), "Deny"), has(dock(), "See all of it")]).toEqual([false, true, true]);
    await press(dock(), "See all of it");
    await laid();
    expect(sheet().getByText(/It appears where the thumb lands/)).toBeTruthy();
    expect(has(sheet(), "Allow once")).toBe(true);
    // The card has the yes from here on.
    await letGo();
    expect(has(dock(), "Allow once")).toBe(true);
    // It asks for something else now, of the same name: that was not read.
    await made.say([{ ...all.a1!, ask: { ...all.a1!.ask, judged: { ...all.a1!.ask.judged, changes: all.a2!.ask.judged.changes } } }]);
    await settle();
    expect(has(dock(), "Allow once")).toBe(false);
    await press(dock(), "See all of it");
    await laid();
    for (const file of ["fire.js", "pause-button.js", "touch.spec.js", "controls.md"]) expect(sheet().getByText(file)).toBeTruthy();
    await press(sheet(), "Allow once");
    expect(made.did()).toEqual([answered("a1", ALLOW)]);
    gone();
  });

  it("is always allowed only after what is kept was shown, word for word: kept first, then allowed", async () => {
    const keeps = { hand: "bash", folder: "/w", commands: ["npm test", "npm run lint"] };
    made = await show([command({ judged: { keeps } })]);
    await pick("Always allow in this chat…");
    await laid();
    for (const words of keeps.commands) expect(sheet().getByLabelText(words)).toBeTruthy();
    expect(made.did()).toEqual([]);
    await press(sheet(), "Always allow");
    expect(made.did()).toEqual([["POST /sessions/c/rules/always", { keeps }], answered("a3", ALLOW)]);
    expect(toast()!.getByText("Always allowed in this chat")).toBeTruthy();
  });

  it("confirms the rule its project waits to have confirmed", async () => {
    made = await show([command({ judged: { offer: { tool: "bash", shape: "npm test *", itemId: 41 } } })]);
    await pick("Always allow in this project…");
    await laid();
    expect(sheet().getByLabelText("npm test *")).toBeTruthy();
    await press(sheet(), "Always allow");
    expect(made.did()).toEqual([["POST /memory/items/41", { status: "confirmed" }], answered("a3", ALLOW)]);
  });

  it("is not allowed where what it was to keep was not kept", async () => {
    made = await show([command({ judged: { offer: { tool: "bash", shape: "npm test *", itemId: null } } })], { answers: { "POST /sessions/c/rules": new Refused("That is no rule", 400) } });
    await pick("Always allow in this project…");
    await laid();
    await press(sheet(), "Always allow");
    expect(made.did().map(([ask]) => ask)).toEqual(["POST /sessions/c/rules/always"]);
    expect(toast()!.getByText("That is no rule")).toBeTruthy();
    expect(has(dock(), "Allow once")).toBe(true);
  });

  it("says that what it kept holds all the same, where another screen answered meanwhile", async () => {
    made = await show([command({ judged: { keeps: { hand: "bash", folder: "/w", commands: ["npm test"] } } })], { answers: { "POST /sessions/c/asks": new Refused("ask a3 waits no more: it was answered, or what asked it ended", 409) } });
    await pick("Always allow in this chat…");
    await laid();
    await press(sheet(), "Always allow");
    expect(toast()!.getByText(/^It waits no more: .*\. Always allowed in this chat$/)).toBeTruthy();
    gone();
  });

  it("calls a yes that holds from then on what it is", async () => {
    made = await show([{ ...command(), ask: { ...command().ask, judged: undefined, from: "coding-agent", form: { agent: "Codex", judged: { always: true } } } }]);
    expect([has(dock(), "Allow always"), has(dock(), "Allow once")]).toEqual([true, false]);
  });
});

describe("questions", () => {
  it("are asked one at a time, each answer kept as the person goes back, and sent as one", async () => {
    made = await show([all.a4!]);
    expect(dock().getByText("1 of 3 · Stick")).toBeTruthy();
    // What it looks like stands under the choices, of the one that is picked.
    expect(dock().getByLabelText(/\( o \)/)).toBeTruthy();
    await press(dock(), /^Fixed, bottom left/);
    await press(dock(), "Next");
    expect(dock().getByText("2 of 3 · Buttons")).toBeTruthy();
    await press(dock(), "Dash");
    await press(dock(), /^Map/);
    await press(dock(), "Next");
    await press(dock(), "Back");
    expect(dock().getAllByRole("button").filter((el) => el.props.accessibilityState?.checked).map((el) => el.props.accessibilityLabel)).toEqual(["Dash", "Map, Only where there is one."]);
    await press(dock(), "Next");
    await press(dock(), "A whole number");
    await laid();
    await write("Your answer", "five");
    expect(sheet().getByRole("button", { name: "Keep it" }).props.accessibilityState).toMatchObject({ disabled: true });
    await write("Your answer", "56");
    await press(sheet(), "Keep it");
    expect(dock().getByLabelText("Your answer: 56")).toBeTruthy();
    expect(made.did()).toEqual([]);
    await press(dock(), "Answer");
    expect(made.did()).toEqual([answered("run.a4", { outcome: "answered", answers: { q1: { chosen: ["x"] }, q2: { chosen: ["d", "m"] }, q3: { chosen: [], words: "56" } } })]);
  });

  it("take the person's own words instead of a choice, or are skipped", async () => {
    made = await show([{ ...all.a4!, id: "ask:run.b4", ask: { ...all.a4!.ask, id: "run.b4" } }]);
    await press(dock(), /^In your own words/);
    await laid();
    await write("Your answer", "In the middle");
    await press(sheet(), "Keep it");
    expect(dock().getByLabelText(/In your own words…, In the middle/)).toBeTruthy();
    await pick("Skip all of them");
    expect(made.did()).toEqual([answered("run.b4", { outcome: "skipped" })]);
  });

  it("keep no word that is hidden as it is typed", async () => {
    const token = { ...all.a4!, id: "ask:run.t", ask: { ...all.a4!.ask, id: "run.t", form: { kind: "question", title: "The token?", questions: [{ id: "q", prompt: "The token?", choices: [], words: "secret", required: true }] } } };
    made = await show([token], { answers: { "POST /sessions/c/asks": new Refused("Main PC does not answer. Nothing was changed.") } });
    await press(dock(), "Answer in words");
    await laid();
    expect(sheet().getByLabelText("Your answer").props.secureTextEntry).toBe(true);
    await write("Your answer", "s3cret");
    await press(sheet(), "Answer");
    expect(made.did()).toEqual([answered("run.t", { outcome: "answered", answers: { q: { chosen: [], words: "s3cret" } } })]);
    // It came to nothing: it is typed anew.
    await press(dock(), "Answer in words");
    await laid();
    expect(sheet().getByLabelText("Your answer").props.value).toBe("");
  });
});

/** An agent's form of these questions. */
const form = (id: string, questions: object[]) => ({ ...all.a4!, id: `ask:run.${id}`, ask: { ...all.a4!.ask, id: `run.${id}`, form: { kind: "question", title: "Before I go on", questions } } });
const COLOUR = { id: "colour", prompt: "Which colour?", required: true, words: "text", choices: [{ id: "r", label: "Red" }, { id: "b", label: "Blue" }] };
const TOKEN = { id: "token", prompt: "The token?", required: true, words: "secret", choices: [] };
const off = (name: string) => dock().getByRole("button", { name }).props.accessibilityState?.disabled === true;

describe("a form", () => {
  it("goes on only once what it needs is there, which a second press does not take away", async () => {
    made = await show([form("f1", [COLOUR, { ...COLOUR, id: "other", prompt: "And another?", required: false }])]);
    expect(off("Next")).toBe(true);
    await press(dock(), "Red");
    await press(dock(), "Red");
    expect(off("Next")).toBe(false);
    await press(dock(), "Next");
    await press(dock(), "Blue");
    await press(dock(), "Blue");
    await press(dock(), "Answer");
    expect(made.did()).toEqual([answered("run.f1", { outcome: "answered", answers: { colour: { chosen: ["r"] } } })]);
  });

  it("is sent with nothing in it where it needs nothing, as a yes, and not as skipped", async () => {
    made = await show([form("f2", [{ ...COLOUR, required: false }])]);
    await press(dock(), "Answer");
    expect(made.did()).toEqual([answered("run.f2", { outcome: "answered", answers: {} })]);
  });

  it("keeps every answer where it did not go, and none once its ask is over, wherever that was answered", async () => {
    const ask = form("f3", [COLOUR, TOKEN]);
    made = await show([ask], { answers: { "POST /sessions/c/asks": new Refused("Main PC does not answer. Nothing was changed.") } });
    await press(dock(), "Blue");
    await press(dock(), "Next");
    expect(off("Answer")).toBe(true);
    await press(dock(), "Hidden as you type");
    await laid();
    await write("Your answer", "s3cret");
    await press(sheet(), "Keep it");
    expect(dock().getByLabelText("Your answer: Written")).toBeTruthy();
    const sent = answered("run.f3", { outcome: "answered", answers: { colour: { chosen: ["b"] }, token: { chosen: [], words: "s3cret" } } });
    await press(dock(), "Answer");
    await press(dock(), "Answer");
    expect(made.did()).toEqual([sent, sent]);
    await made.say([], ["ask:run.f3"]);
    await made.say([ask]);
    await settle();
    expect([dock().getByText("1 of 2"), off("Next")]).toEqual([expect.anything(), true]);
    await press(dock(), "Blue");
    await press(dock(), "Next");
    expect(dock().queryByLabelText("Your answer: Written")).toBeNull();
  });

  it("is skipped from its sheet, which goes with it", async () => {
    made = await show([form("f4", [{ ...COLOUR, prompt: "Which colour? ".repeat(80).trim() }])]);
    await press(dock(), "Read all of it");
    await laid();
    await press(sheet(), "More ways");
    // Of two that lie over all else, each hides the other from this library.
    const over = { includeHiddenElements: true };
    await fireEvent(screen.getByTestId("menu", over), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 100 } } });
    await fireEvent(screen.getByText("Skip it", over), "buttonPress", { nativeEvent: {} });
    await settle();
    expect([made.did(), screen.queryByTestId("sheet")]).toEqual([[answered("run.f4", { outcome: "skipped" })], null]);
  });
});

describe("a plan", () => {
  const ways = (choices: object[]) => ({ ...all.a5!, ask: { ...all.a5!.ask, readOnly: true, form: { ...all.a5!.ask.form, questions: [{ id: "way", prompt: "", choices, words: "text", required: true }] } } });
  const GO = { id: "go", label: "Yes, and edit", kind: "allow_once" };
  const NO = { id: "no", label: "No, keep planning", kind: "reject_once", hears: true };

  it("is read whole before it is accepted, and a yes lets a chat that only reads change files first", async () => {
    made = await show([ways([GO, NO])]);
    expect(has(dock(), "Go on")).toBe(false);
    await press(dock(), "Read the plan");
    await laid();
    expect(sheet().getByText(/What stays/)).toBeTruthy();
    expect(sheet().getByText(/a yes also moves it to Ask before changes/)).toBeTruthy();
    await press(sheet(), "Go on");
    expect(made.did()).toEqual([["PATCH /sessions/c/settings", { patch: { loop: { permissions: "ask" } } }], answered("run.a5", { outcome: "answered", answers: { way: { chosen: ["go"] } } })]);
  });

  it("goes back with what should change, and its chat still only reads", async () => {
    made = await show([ways([GO, NO])]);
    await press(dock(), "Read the plan");
    await laid();
    await press(sheet(), "No, keep planning");
    await press(sheet(), "Send it back");
    await laid();
    await write("What should change?", "Smaller steps");
    await press(sheet(), "Send it back");
    expect(made.did()).toEqual([answered("run.a5", { outcome: "answered", answers: { way: { chosen: ["no"], words: "Smaller steps" } } })]);
  });

  it("goes back without the words where its agent hears none with it: they are the chat's next message", async () => {
    made = await show([ways([GO, { ...NO, hears: false }])]);
    await press(dock(), "Read the plan");
    await laid();
    await press(sheet(), "No, keep planning");
    await press(sheet(), "Send it back");
    await laid();
    await write("What should change?", "Smaller steps");
    await press(sheet(), "Send it back");
    expect(made.did()).toEqual([answered("run.a5", { outcome: "answered", answers: { way: { chosen: ["no"] } } })]);
    expect(made.box.post.mock.calls).toEqual([[expect.objectContaining({ chain: "c" }), "Smaller steps", "when-done"]]);
  });

  it("with no ways of its own is accepted or sent back", async () => {
    made = await show([{ ...ways([]), ask: { ...ways([]).ask, readOnly: false, form: { ...all.a5!.ask.form, questions: [] } } }]);
    await press(dock(), "Read the plan");
    await laid();
    await press(sheet(), "Go on");
    expect(made.did()).toEqual([answered("run.a5", { outcome: "accepted" })]);
  });
});

describe("a link", () => {
  it("is opened with the address in sight, and then said to be; one that did not open is not", async () => {
    const open = jest.spyOn(Linking, "openURL").mockRejectedValueOnce(new Error("none")).mockResolvedValue(undefined);
    made = await show([all.a6!]);
    const { url } = all.a6!.ask.form.link;
    expect(dock().getByLabelText(url)).toBeTruthy();
    expect(dock().getByText(/It leads back to that computer itself/)).toBeTruthy();
    await press(dock(), "Open");
    expect([made.did(), !!toast()!.getByText("This phone could not open it")]).toEqual([[], true]);
    await press(dock(), "Open");
    expect(open).toHaveBeenLastCalledWith(url);
    expect(made.did()).toEqual([answered("run.a6", { outcome: "accepted" })]);
    open.mockRestore();
  });
  it("is declined", async () => {
    made = await show([all.a6!]);
    await press(dock(), "Decline");
    expect(made.did()).toEqual([answered("run.a6", { outcome: "declined" })]);
  });
});

describe("a secret", () => {
  const LABEL = "The store's upload key";
  it("goes to its machine alone: typed hidden, gone from the field as it is sent, and typed anew where it was not kept", async () => {
    made = await show([all.a7!], { answers: { "POST /runs/run/asks/a7/secret": { kept: false, said: "It is a key of another project." } } });
    expect(dock().getByText("It is sent to androidpublisher.googleapis.com")).toBeTruthy();
    await press(dock(), "Enter it…");
    await laid();
    const field = () => sheet().getByLabelText(`${LABEL}, hidden as you type`).props;
    expect(field()).toMatchObject({ secureTextEntry: true, autoCorrect: false, autoComplete: "off", importantForAutofill: "no" });
    await write(`${LABEL}, hidden as you type`, "k3y");
    await press(sheet(), "Keep");
    expect(made.did()).toEqual([["POST /runs/run/asks/a7/secret", { value: "k3y" }]]);
    expect([field().value, !!sheet().getByText("It is a key of another project.")]).toEqual(["", true]);
    made.answers["POST /runs/run/asks/a7/secret"] = { kept: true, said: "Google answered with it" };
    await write(`${LABEL}, hidden as you type`, "k3y-2");
    await press(sheet(), "Keep");
    expect(toast()!.getByText("Google answered with it")).toBeTruthy();
    gone();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/k3y/);
  });
  it("stands where it was refused, and goes where it waits no more", async () => {
    const ROUTE = "POST /runs/run/asks/a7/secret";
    made = await show([all.a7!], { answers: { [ROUTE]: new Refused("Another device writes there", 409), "GET /sessions/c/asks": { asks: [{ id: "run.a7" }] } } });
    const keep = async () => {
      await press(dock(), "Enter it…");
      await laid();
      await write(`${LABEL}, hidden as you type`, "k3y");
      await press(sheet(), "Keep");
    };
    await keep();
    expect(sheet().getByText("Another device writes there")).toBeTruthy();
    await letGo();
    expect(has(dock(), "Enter it…")).toBe(true);
    made.answers["GET /sessions/c/asks"] = { asks: [] };
    await keep();
    expect(toast()!.getByText(/^It waits no more/)).toBeTruthy();
    gone();
  });
  it("is left for another time", async () => {
    made = await show([all.a7!]);
    await press(dock(), "Not now");
    expect(made.did()).toEqual([answered("run.a7", { outcome: "declined" })]);
  });
});

describe("what is not answered here", () => {
  it("says so where this app does not know it, or its agent is not the chat's now", async () => {
    made = await show([all.a9!]);
    expect(dock().getByText("Which of the three icons?")).toBeTruthy();
    expect(dock().getByText(/This app does not know this kind of question yet/)).toBeTruthy();
    expect(dock().queryAllByRole("button")).toEqual([]);
    await made.say([all.a8!], ["ask:a9"]);
    await settle();
    expect(dock().getByText("What shall the level be called?")).toBeTruthy();
    expect(dock().getByText(/Switch the chat back to answer it/)).toBeTruthy();
    expect(dock().queryAllByRole("button")).toEqual([]);
  });

  it("shows a phone that may only look all of it, and no answer", async () => {
    const names = /^(Allow|Deny|Answer|Go on|Send it back|Open|Decline|Enter|Not now|Accept|Ignore|One at a time|Cancel|Next|More ways)/;
    made = await show(Object.values(all), { viewOnly: true });
    for (const _ of Object.values(all)) {
      expect(dock().queryAllByRole("button", { name: names })).toEqual([]);
      expect(dock().queryByText(/This phone may only look there|does not know this kind|Switch the chat back/)).toBeTruthy();
      await press(dock(), /show the next$/);
    }
    // What is longer than its card is read whole all the same, and has no answers there.
    await press(dock(), "See all of it");
    await laid();
    expect(sheet().getByText(/It appears where the thumb lands/)).toBeTruthy();
    expect(sheet().queryAllByRole("button", { name: names })).toEqual([]);
  });

  it("reads one that was too long for the feed from its chat, and only then has an answer", async () => {
    const part = { ...all.a1!, ask: { ...all.a1!.ask, judged: undefined, formApart: true } };
    const list = "/api/sessions/c/asks";
    made = await show([part], { lists: { [list]: undefined } });
    expect([has(dock(), /^(Allow|Deny)/), !!dock().getByText("The rest of it could not be read.")]).toEqual([false, true]);
    await screen.unmount();
    made.close();
    made = await show([part], { lists: { [list]: { asks: [all.a1!.ask] } } });
    await press(dock(), "See all of it");
    await press(await laid(), "Allow once");
    expect(made.did()).toEqual([answered("a1", ALLOW)]);
  });

  it("reads the rest of a long one again by a press, and by itself as its machine is back", async () => {
    const part = { ...all.a1!, ask: { ...all.a1!.ask, judged: undefined, formApart: true } };
    const list = "/api/sessions/c/asks";
    made = await show([part], { lists: { [list]: undefined } });
    expect(dock().getByText("The rest of it could not be read.")).toBeTruthy();
    const { answers, standing } = made.chat;
    await act(async () => standing.set({ state: "off" }));
    answers[list] = { asks: [{ ...all.a1!.ask, loopOnly: true }] };
    await press(dock(), "Try again");
    expect(has(dock(), "See all of it")).toBe(true);
    await screen.unmount();
    made.close();

    made = await show([part], { lists: { [list]: undefined } });
    await act(async () => made.chat.standing.set({ state: "off" }));
    made.chat.answers[list] = { asks: [all.a1!.ask] };
    await act(async () => made.chat.standing.set({ state: "live" }));
    await settle();
    expect(has(dock(), "See all of it")).toBe(true);
  });

  it("takes of the list what the feed left out alone: all else is as the feed says it now", async () => {
    const part = { ...all.a1!, ask: { ...all.a1!.ask, judged: undefined, formApart: true } };
    const waits = { ...part, ask: { ...part.ask, options: [], loopOnly: true } };
    made = await show([waits], { lists: { "/api/sessions/c/asks": { asks: [{ ...all.a1!.ask, options: [], loopOnly: true }] } } });
    expect(dock().getByText(/Switch the chat back to answer it/)).toBeTruthy();
    await made.say([part]);
    await settle();
    expect([has(dock(), "Deny"), has(dock(), "See all of it")]).toEqual([true, true]);
  });
});

describe("what holds no turn up", () => {
  const held = () => ({ "GET /sessions/c/held-launches": { holds: [{ id: "h1", paused: false, left: 42_000 }] } });
  it("counts down by its machine's clock, and is accepted, always too", async () => {
    made = await show([all.h1!], { answers: held() });
    expect(dock().getByLabelText(/^Build the floating stick, /)).toBeTruthy();
    expect(dock().getByText(/0:4\d/)).toBeTruthy();
    await settle(20_000);
    expect(dock().getByText(/0:[12]\d/)).toBeTruthy();
    await press(dock(), "Accept");
    expect(made.did()).toEqual([["POST /sessions/c/held-launches/h1", { answer: "accept" }]]);
    gone();
  });
  it("is declined, or accepted from then on", async () => {
    made = await show([all.h1!], { answers: held() });
    await press(dock(), "One at a time");
    expect(made.did()).toEqual([["POST /sessions/c/held-launches/h1", { answer: "decline" }]]);
    await made.say([{ ...all.h1!, id: "card:h2", card: { ...all.h1!.card, held: { ...all.h1!.card.held, id: "h2" } } }], ["card:h1"]);
    await settle();
    await pick("Always accept in this chat");
    expect(made.did()).toEqual([["POST /sessions/c/held-launches/h2", { answer: "always" }]]);
    expect(toast()!.getByText(/start without asking in this chat/)).toBeTruthy();
  });
  it("counts anew as another launch joins it, and no more once its time is long over", async () => {
    made = await show([all.h1!], { answers: held() });
    await settle(20_000);
    made.answers["GET /sessions/c/held-launches"] = { holds: [{ id: "h1", paused: false, left: 58_000 }] };
    const { held: was } = all.h1!.card;
    await made.say([{ ...all.h1!, card: { ...all.h1!.card, held: { ...was, until: was.until + 21_000, launches: [...was.launches, { ...was.launches[0], n: 3, description: "Write the notes" }] } } }]);
    await settle();
    expect(dock().getByText(/0:5\d/)).toBeTruthy();
    await settle(58_000);
    expect(dock().getByText(/Starting them/)).toBeTruthy();
    await settle(12_000);
    expect(dock().queryByText(/Starting them|0:\d\d/)).toBeNull();
    expect(has(dock(), "Accept")).toBe(true);
  });
  it("starts no task where its chat names no model for them", async () => {
    made = await show([{ ...all.side!, card: { ...all.side!.card, side: { ...all.side!.card.side, model: "" } } }]);
    expect([off("Accept"), off("Ignore")]).toEqual([true, false]);
    expect(dock().getByText(/^This chat names no model/)).toBeTruthy();
  });
  it("starts tasks side by side where there is room, and nothing where there is none", async () => {
    const facts = { running: 1, turn: true, repo: true, worktree: true, checkoutMs: null, now: 1_800_000_000_000 };
    made = await show([all.side!], { answers: { "GET /sessions/c/graph/side-run": { ...facts, max: 4, running: 4 } } });
    expect(dock().getByLabelText("Hold to fire, reads only")).toBeTruthy();
    await press(dock(), "Accept");
    expect(made.did()).toEqual([]);
    expect(toast()!.getByText(/^Nothing started: /)).toBeTruthy();
    made.answers["GET /sessions/c/graph/side-run"] = facts;
    made.answers["POST /sessions/c/graph/side-run"] = { ok: true, started: ["stick", "fire"], later: false, refused: [] };
    await press(dock(), "Accept");
    expect(made.did()).toMatchObject([["POST /sessions/c/graph/side-run", { offer: 1_800_000_000_000, tasks: [{ id: "stick", model: "claude-opus-5-6" }, { id: "fire" }] }]]);
    await made.say([], [all.side!.id]);
    gone();
  });
  it("lets a suggestion go, and cancels a sub-agent that needs an account", async () => {
    made = await show([all.side!, all.w1!]);
    await press(dock(), "Ignore");
    expect(made.did()).toEqual([["POST /sessions/c/graph/side-offer/ignore", { at: 1_800_000_000_000 }]]);
    await press(dock(), "Cancel the sub-agent");
    expect(made.did()).toEqual([["POST /sessions/c/worker-choices/w1", { answer: "cancel" }]]);
  });
});

describe("a sub-agent that needs an answer about its account", () => {
  const AT = "/sessions/c/worker-choices/w1";
  const CODEX = "codex/gpt-6.3-astra";
  const signed = { account: { identity: { email: "you@example.com" } } };
  const accounts = (workerHistory: string) => ({ agents: models.accounts.map((one) => ({ ...one, ...signed, ...(one.upstream === "codex" ? { type: "codex", workerHistory } : {}) })) });
  const target = (model: string, history: string | null, more: object = {}) => ({ target: { model, upstream: model.split("/")[0], account: "Default", history, version: `v ${model}`, ...more } });
  const asked = (workerHistory: string, more: Record<string, unknown> = {}) => ({
    answers: { "GET /agent-accounts": accounts(workerHistory), "GET /models": models.answer, "GET /upstreams": { upstreams: models.upstreams }, "GET /agents": { shipped: [], saved: [] }, [`POST ${AT}`]: { ok: true, choice: { account: "Default", model: CODEX } }, ...more },
  });

  it("starts where the person signed in once more on the computer, as soon as its machine says so", async () => {
    made = await show([all.w1!], asked("blocked"));
    expect(dock().getByText(/^It would run on Codex · you@work\. .*Where should this sub-agent's thread go\?$/)).toBeTruthy();
    expect(dock().getByText("Sign in on that computer, in Settings › Coding agents. This card goes on from there.")).toBeTruthy();
    expect([has(dock(), "Start"), has(dock(), "Cancel the sub-agent")]).toEqual([false, true]);
    made.answers["GET /agent-accounts"] = accounts("separate");
    made.answers[`GET ${AT}`] = target(CODEX, "separate");
    await settle(11_000);
    expect(dock().getByText(/^Runs on Default · GPT-6\.3 Astra/)).toBeTruthy();
    await press(dock(), "Start");
    expect(made.did()).toEqual([[`POST ${AT}`, { answer: "start", model: CODEX, version: `v ${CODEX}` }]]);
    expect(toast()!.getByText(`Builder started on Default · ${CODEX}`)).toBeTruthy();
    expect(made.prefs.get().workers).toEqual({});
    gone();
  });

  it("asks nothing of its machine for a page that cannot be seen", async () => {
    const shown = jest.spyOn(pages, "useShown").mockReturnValue(false);
    made = await show([all.w1!], asked("blocked", { [`GET ${AT}`]: target(CODEX, "separate") }));
    made.answers["GET /agent-accounts"] = accounts("separate");
    await settle(30_000);
    expect(has(dock(), "Start")).toBe(false);
    shown.mockReturnValue(true);
    await made.say([{ ...all.w1!, card: { ...all.w1!.card, at: 2 } }]);
    await settle();
    expect(has(dock(), "Start")).toBe(true);
    shown.mockRestore();
  });

  it("is let show in the Codex app only after what that holds for was read", async () => {
    made = await show([all.w1!], asked("blocked", { "PATCH /agent-accounts/codex": { agent: accounts("shared").agents.find(({ upstream }) => upstream === "codex") }, [`GET ${AT}`]: target(CODEX, "shared") }));
    await fireEvent(dock().getByRole("button", { name: /^Show it in the Codex app/ }), "buttonPress", { nativeEvent: {} });
    await press(dock(), "Review sharing…");
    await laid();
    expect(made.did()).toEqual([]);
    expect(sheet().getByText(/^Sub-agents of every chat on .* then start with no question/)).toBeTruthy();
    await press(sheet(), "Show sub-agents");
    expect(made.did()).toEqual([["PATCH /agent-accounts/codex", { shareWorkerHistory: true }]]);
    expect(dock().getByText(/shown in the Codex app/)).toBeTruthy();
    await press(dock(), "Start");
    expect(made.did()).toEqual([[`POST ${AT}`, { answer: "start", model: CODEX, version: `v ${CODEX}` }]]);
  });

  it("runs on another model, of those that may run it alone", async () => {
    made = await show([all.w1!], asked("blocked", { [`GET ${AT}?model=claude`]: target("claude/claude-opus-5-6", null), [`GET ${AT}?model=openrouter`]: target("openrouter/z-ai/glm-5.3", null) }));
    await press(dock(), /^Use another model/);
    await press(dock(), "Change the model, Opus 5.6");
    await laid();
    expect(sheet().queryByRole("button", { name: /^Codex/ })).toBeNull();
    await press(sheet(), "OpenRouter");
    await press(sheet(), /^GLM-5\.3,/);
    await settle();
    expect(has(dock(), "Change the model, GLM-5.3")).toBe(true);
    await press(dock(), "Start");
    expect(made.did()).toEqual([[`POST ${AT}`, { answer: "start", model: "openrouter/z-ai/glm-5.3", version: "v openrouter/z-ai/glm-5.3" }]]);
  });

  it("offers no start its machine did not say stands as it was asked", async () => {
    made = await show([all.w1!], asked("separate", { [`GET ${AT}`]: target(CODEX, "shared") }));
    expect(dock().getByText("The account changed. Check the profile again.")).toBeTruthy();
    expect(has(dock(), "Start")).toBe(false);
    made.answers[`GET ${AT}`] = target(CODEX, "separate", { chatChanged: true });
    await press(dock(), "Check again");
    expect(dock().getByText(/^The chat has newer messages\. Review them before starting\. · Runs on Default/)).toBeTruthy();
    made.answers[`POST ${AT}`] = new Refused("Sign in again", 409);
    made.answers["GET /sessions/c/worker-choices"] = { choices: [{ id: "w1", state: "waiting" }] };
    made.answers["POST /agent-accounts/codex/check"] = new Refused("It is not signed in", 409);
    const press1 = fireEvent(dock().getByRole("button", { name: "Start" }), "buttonPress", { nativeEvent: {} });
    made.answers[`GET ${AT}`] = target(CODEX, "separate", { version: "v2" });
    await press1;
    await settle();
    expect(toast()!.getByText("Sign in again")).toBeTruthy();
    // How it stands was asked for anew, as was its account: what was refused is not sent again.
    made.answers[`POST ${AT}`] = { ok: true, choice: { account: "Default", model: CODEX } };
    await press(dock(), "Start");
    expect(made.did()).toEqual([
      [`POST ${AT}`, { answer: "start", model: CODEX, version: `v ${CODEX}` }],
      ["POST /agent-accounts/codex/check", undefined],
      [`POST ${AT}`, { answer: "start", model: CODEX, version: "v2" }],
    ]);
  });

  it("comes back as the person left it, with a model picked while it was away", async () => {
    made = await show([all.w1!], asked("separate", { [`GET ${AT}?model=claude`]: target("claude/claude-opus-5-6", null), [`GET ${AT}?model=openrouter`]: target("openrouter/z-ai/glm-5.3", null) }));
    await press(dock(), /^Use another model/);
    await press(dock(), "Change the model, Opus 5.6");
    await laid();
    await made.stand(false);
    await settle();
    gone();
    await press(sheet(), "OpenRouter");
    await press(sheet(), /^GLM-5\.3,/);
    await made.stand(true);
    await settle();
    expect(dock().getByRole("button", { name: /^Use another model/ }).props.accessibilityState).toMatchObject({ checked: true });
    expect(has(dock(), "Change the model, GLM-5.3")).toBe(true);
  });

  it("starts the next ones of its account as this one, where the person says so", async () => {
    const answers = asked("separate", { [`GET ${AT}`]: target("claude/claude-opus-5-6", null), "GET /sessions/c/worker-choices/w2": target("claude/claude-opus-5-6", null) });
    made = await show([all.w1!], answers);
    await press(dock(), /^Use another model/);
    await pick("Use this answer for every sub-agent on Codex · you@work");
    expect(made.did()).toEqual([[`POST ${AT}`, { answer: "start", model: "claude/claude-opus-5-6", version: "v claude/claude-opus-5-6" }]]);
    expect(made.prefs.get().workers).toEqual({ "pc/codex": { account: "you@work", way: "other", model: "claude/claude-opus-5-6" } });
    const next = (id: string, account: string) => ({ ...all.w1!, id: `card:${id}`, card: { ...all.w1!.card, worker: { ...all.w1!.card.worker, id, account } } });
    await made.say([next("w2", "you@work")], [all.w1!.id]);
    await settle();
    expect(dock().getByRole("button", { name: /^Use another model/ }).props.accessibilityState).toMatchObject({ checked: true });
    // It is that account's: another's asks as it always did.
    await made.say([next("w3", "you@home")], ["card:w2"]);
    await settle();
    expect(dock().getByRole("button", { name: /^Keep it out of the Codex app/ }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it.each([
    ["The chat, worker or account changed. Request this worker again.", "failed", "The chat, worker or account changed. Request this worker again."],
    ["This worker choice is no longer waiting.", "cancelled", "It waits no more: it was answered already, or what asked it ended"],
  ])("remembers no start that came to nothing: %s", async (refusal, state, says) => {
    made = await show([all.w1!], asked("separate", { [`GET ${AT}`]: target(CODEX, "separate"), [`POST ${AT}`]: new Refused(refusal, 409), "GET /sessions/c/worker-choices": { choices: [{ id: "w1", state }] }, [`GET ${AT}?`]: target(CODEX, "separate") }));
    await pick("Start, and remember it");
    expect(toast()!.getByText(says)).toBeTruthy();
    expect(made.prefs.get().workers).toEqual({});
  });

  it("says why its computer did not say what it could run on, and asks it anew", async () => {
    made = await show([all.w1!], asked("separate", { "GET /models": new Refused("Main PC did not answer", 500), [`GET ${AT}`]: target(CODEX, "separate") }));
    expect(dock().getByText("Main PC did not answer")).toBeTruthy();
    made.answers["GET /models"] = models.answer;
    await press(dock(), "Try again");
    expect(has(dock(), "Start")).toBe(true);
    // What it can run on is read anew where another model is asked for.
    made.answers["GET /models"] = { ...models.answer, models: [], families: [] };
    await press(dock(), /^Use another model/);
    expect(has(dock(), "No other model available")).toBe(true);
  });

  it("says in the sheet why its account's sub-agents were not let show, and shuts no sheet but its own", async () => {
    made = await show([all.w1!], asked("blocked", { "PATCH /agent-accounts/codex": new Refused("The Codex app is open", 409) }));
    await fireEvent(dock().getByRole("button", { name: /^Show it in the Codex app/ }), "buttonPress", { nativeEvent: {} });
    await press(dock(), "Review sharing…");
    await laid();
    await press(sheet(), "Show sub-agents");
    expect(sheet().getByText("The Codex app is open")).toBeTruthy();
    let answer!: (said: object) => void;
    made.answers["PATCH /agent-accounts/codex"] = new Promise((done) => { answer = done; });
    await press(sheet(), "Show sub-agents");
    await press(sheet(), "Not now");
    await press(dock(), /^Use another model/);
    await press(dock(), "Change the model, Opus 5.6");
    await laid();
    await act(async () => answer({ agent: accounts("shared").agents.find(({ upstream }) => upstream === "codex") }));
    await settle();
    expect(sheet().getByText("Model")).toBeTruthy();
  });

  it("starts nothing while its turn is held", async () => {
    made = await show([{ ...all.w1!, card: { ...all.w1!.card, worker: { ...all.w1!.card.worker, state: "paused" } } }], asked("separate"));
    expect(dock().getByText("Resume the turn to choose a model.")).toBeTruthy();
    expect(dock().getByRole("button", { name: "Paused" }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});
