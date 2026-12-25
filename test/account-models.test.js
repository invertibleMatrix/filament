// @ts-check
// Which of its agent's models a coding agent's account shows in the picker (ui/harness/lib/account-models.js, the owner's
// of 12-25): the list a page draws from what the server says (pure), and on the fake DOM the button that counts them, the
// one list open at a time, a tick, All, None, Copy from another account, a model that came since, and what is behind a
// line's arrow. Which models those are is the server's, in shown-models.test.js; the page is in coding-agents.test.js.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FILTER_OVER, accountModels, copiedList, modelLines } from "../src/ui/harness/lib/account-models.js";
import { keepingFocus } from "../src/ui/harness/lib/keep-focus.js";
import { buttonsOf, fakeH, textOf } from "./helpers/fake-dom.js";
import { apiError, cardOf, every, fakeBus, fakeServer, familyOf, flush, named, recordingDialogs, viewOf } from "./helpers/providers-fake.js";

const NOW = 1_758_000_000_000;
/** Claude Code's list, with its words: two models under names of its own, a dated one, and the ones they replaced. */
const WORDS = {
  opus: ["Opus 5.6", "For complex work and everyday tasks"],
  fable: ["Fable 5.2", "For your toughest challenges."],
  sonnet: ["Sonnet", "Sonnet 5.6 · Best for everyday tasks"],
  haiku: ["Haiku 5.5", "Haiku 5.5 · Fastest for quick answers"],
  "claude-opus-5-5": ["Opus 5.5"],
  "claude-sonnet-5": ["Sonnet 5"],
  "claude-haiku-4-5-20251001": ["Haiku 4.5"],
};
const NAMES = Object.keys(WORDS);
const families = (/** @type {string} */ up, names = NAMES) => names.map((n) => {
  const [label, note] = /** @type {any} */ (WORDS)[n] || [];
  return familyOf(up, n, [n], { ...(label ? { label } : {}), ...(note ? { note } : {}) });
});
const account = (/** @type {string} */ id, /** @type {any} */ o = {}) => viewOf({ id, name: id, type: "acp", agent: true, prefix: id, provider: null, modelCounts: { shown: NAMES.length, total: NAMES.length }, ...o });
const lines = (/** @type {any} */ u, /** @type {any} */ info = {}, /** @type {any} */ fams = families("cc")) => modelLines(fams, { u: { hiddenModels: [], models: [], ...u }, info: { listed: NAMES, ...info }, fresh: new Set((u.newModels || [])) });
const by = (/** @type {any[]} */ list, /** @type {string} */ name) => list.find((l) => l.name === name);

describe("an account's models as its list draws them", () => {
  test("each model once, in its agent's order and words; the ones a newer version replaced are older, whichever way the version is said", () => {
    const l = lines({ hiddenModels: ["fable"] });
    assert.deepEqual(l.map((x) => [x.name, x.note, x.on, x.older]), [
      ["Opus 5.6", "For complex work and everyday tasks", true, false],
      ["Fable 5.2", "For your toughest challenges", false, false],
      ["Sonnet", "Sonnet 5.6 · Best for everyday tasks", true, false],
      ["Haiku 5.5", "Fastest for quick answers", true, false],
      ["Opus 5.5", "", true, true],
      ["Sonnet 5", "", true, true],
      ["Haiku 4.5", "", true, true],
    ]);
  });

  test("models whose names say no version, or another model, are never older than one another", () => {
    const l = lines({}, {}, ["gpt-6.3", "gpt-6.3-astra", "gpt-6.2", "kimi-k3", "kimi-k2", "auto"].map((n) => familyOf("cx", n, [n])));
    assert.deepEqual(l.filter((x) => x.older).map((x) => x.id), ["cx/gpt-6.2"]);
  });

  test("a model that came since the list was changed is new while it is out, and never where it is an older one", () => {
    const u = { hiddenModels: ["haiku", "claude-sonnet-5"], newModels: ["haiku", "claude-sonnet-5", "opus"] };
    assert.deepEqual(lines(u).filter((x) => x.fresh).map((x) => x.name), ["Haiku 5.5"]);
  });

  // (fails before: yes — Settings drew the model a second time where the pickers leave its own row out)
  test("another name of a model goes on its line, in the picker while either name is", () => {
    const fams = [...families("cc"), familyOf("cc", "claude-fable-5-2[1m]", ["claude-fable-5-2[1m]"], { label: "Fable 5.2 (claude-fable-5-2[1m])" })];
    const info = { sameAs: { "claude-fable-5-2[1m]": "fable" }, listed: [...NAMES, "claude-fable-5-2[1m]"] };
    const one = lines({ hiddenModels: ["fable"] }, info, fams);
    assert.equal(one.length, NAMES.length);
    assert.deepEqual([by(one, "Fable 5.2").names, by(one, "Fable 5.2").on], [["fable", "claude-fable-5-2[1m]"], true]);
    assert.equal(by(lines({ hiddenModels: ["fable", "claude-fable-5-2[1m]"] }, info, fams), "Fable 5.2").on, false);
    assert.deepEqual(by(lines({ models: ["claude-fable-5-2[1m]"] }, info, fams), "Fable 5.2").typed, [{ name: "claude-fable-5-2[1m]", own: true }]);
  });

  test("a model of an id per level is partly in; a name only a route spells is always offered; models not for chat are left out", () => {
    const fams = [familyOf("cu", "Grok 4.7", ["grok-4.7", "grok-4.7-fast"]), { ...familyOf("cu", "auto", ["auto"]), members: [{ id: "cu/auto", name: "auto", source: "route" }] }, familyOf("cu", "embed", ["embed"], { kind: "other" })];
    const l = lines({ hiddenModels: ["grok-4.7-fast", "auto"] }, { listed: null }, fams);
    assert.deepEqual(l.map((x) => [x.id, x.on, x.partly, x.names]), [["cu/grok-4.7", true, true, ["grok-4.7", "grok-4.7-fast"]], ["cu/auto", true, false, []]]);
  });
});

describe("a list copied from another account", () => {
  const u = { hiddenModels: ["opus", "claude-opus-5-5"], models: [] };
  test("each model as the other has it; one the other does not have stays as it was", () => {
    const from = { hiddenModels: ["fable", "claude-opus-5-5"], models: [] };
    const there = { listed: NAMES.filter((n) => n !== "haiku" && n !== "claude-opus-5-5") };
    assert.deepEqual(copiedList(lines(u), u, from, there).hiddenModels, ["claude-opus-5-5", "fable"]);
    assert.deepEqual(copiedList(lines({ hiddenModels: ["haiku"] }), { hiddenModels: ["haiku"] }, from, there).hiddenModels, ["haiku", "fable"]);
  });
  test("an account that leaves nothing out hands on just that: the list follows its agent again", () => {
    assert.deepEqual(copiedList(lines(u), u, { hiddenModels: [], models: [] }, { listed: NAMES }), { hiddenModels: [], models: [] });
  });
  test("the names typed there come too, in or out as they are there", () => {
    assert.deepEqual(copiedList(lines({}), {}, { hiddenModels: ["nova-2"], models: ["nova-1", "nova-2", "opus"] }, { listed: NAMES }), { hiddenModels: ["nova-2"], models: ["nova-1", "nova-2"] });
  });
  test("another name of a model there says how its line stands here", () => {
    const fams = [...families("cc", ["opus", "fable"]), familyOf("cc", "claude-fable-5-2[1m]", ["claude-fable-5-2[1m]"])];
    const here = lines({}, { sameAs: { "claude-fable-5-2[1m]": "fable" } }, fams);
    assert.deepEqual(copiedList(here, {}, { hiddenModels: ["fable"] }, { listed: ["opus", "fable"] }).hiddenModels, ["fable", "claude-fable-5-2[1m]"]);
  });
});

/** The models of these accounts of one agent over a server. @param {any[]} upstreams @param {any} [o] */
const page = async (upstreams, o = {}) => {
  const srv = fakeServer({
    upstreams,
    families: Object.fromEntries(upstreams.map((u) => [u.id, families(u.id, o.names)])),
    cards: Object.fromEntries(upstreams.map((u) => [u.id, (o.names || NAMES).map((/** @type {string} */ n) => cardOf(`${u.id}/${n}`, { price: null }))])),
    info: Object.fromEntries(upstreams.map((u) => [u.id, { all: o.names || NAMES, listed: o.names || NAMES, ...(o.info?.[u.id] || {}) }])),
    ...o.server,
  });
  const bus = fakeBus();
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  /** @type {any[]} */
  const menus = [];
  const { dialog, shown } = recordingDialogs();
  const accounts = upstreams.map((u) => ({ upstream: u.id, agent: u.of || "claude-code", label: u.label || u.id, off: !!u.off }));
  let paints = 0;
  const lists = accountModels({ accounts: () => /** @type {any} */ (accounts), paint: () => { paints++; }, now: () => NOW, openMenu: (items) => void menus.push(items), onToast: (msg, kind) => void toasts.push([msg, kind]), subscribe: bus.subscribe },
    /** @type {any} */ ({ h: fakeH, api: srv.api, dialog }));
  await flush();
  const row = (/** @type {string} */ id) => /** @type {any} */ (accounts.find((a) => a.upstream === id));
  const open = async (/** @type {string} */ id) => {
    /** @type {any} */ (lists.button(row(id))).dispatch("click");
    await flush();
    return /** @type {any} */ (lists.list(row(id)));
  };
  return { srv, bus, toasts, menus, shown, lists, row, open, paints: () => paints };
};
const press = async (/** @type {any} */ el, /** @type {string} */ words) => {
  const b = buttonsOf(el).find((x) => textOf(x) === words || x.attrs["aria-label"] === words);
  assert.ok(b, `a button "${words}" in: ${textOf(el)}`);
  b.dispatch("click");
  await flush();
};
const tick = async (/** @type {any} */ el, /** @type {string} */ name, /** @type {boolean} */ on) => {
  const t = named(el, `In the picker: ${name}`);
  t.checked = on;
  t.onchange();
  await flush();
};
const drawn = (/** @type {any} */ el) => every(el, "cam-m").map((r) => [textOf(r.kids[0].kids[1]), r.kids[0].kids[0].checked]);

describe("an account's button and its list", () => {
  test("the button counts what the picker shows, and says Models while its agent was never asked; one list is open at a time", async () => {
    const p = await page([account("cc", { modelCounts: { shown: 3, total: 15 } }), account("work", { modelCounts: null }), account("solo", { modelCounts: { shown: 1, total: 1 } })]);
    assert.deepEqual(["cc", "work", "solo"].map((id) => textOf(p.lists.button(p.row(id)))), ["3 of 15 models", "Models", "1 of 1 model"]);
    assert.ok("data-writes" in /** @type {any} */ (p.lists.button(p.row("cc"))).attrs, "a view-only device's page has none: the list is read from /upstreams, a full device's");
    assert.equal(p.srv.made("POST", "/models/caps").length, 0, "nothing of a list is read before it opens");
    const el = await p.open("cc");
    assert.equal(textOf(every(el, "cam-title")[0]), "Shown in the picker for cc");
    assert.equal(p.lists.button(p.row("cc")).attrs["aria-expanded"], "true");
    assert.equal(p.lists.list(p.row("cc")), el, "the same element at every draw of the page");
    await p.open("work");
    assert.deepEqual([p.lists.list(p.row("cc")), p.lists.button(p.row("cc")).attrs["aria-expanded"]], [null, "false"]);
    assert.equal(await p.open("work"), null, "a press again closes it");
  });

  test("a line a model: its name and its agent's words, window and 30 days; the older ones folded and counted", async () => {
    const p = await page([account("cc", { hiddenModels: ["claude-opus-5-5", "claude-sonnet-5"] })], { server: { usage: [{ upstream: "cc", model: "opus", requests: 9, input: 1_000_000, output: 200_000, cacheRead: 27_600_000 }], models: [{ id: "cc/opus", upstream: "cc", upstreamModel: "opus", context_window: 1_000_000, agent_window: 1_000_000 }] } });
    const el = await p.open("cc");
    assert.deepEqual(every(el, "cam-pick").map((r) => textOf(r)), ["Opus 5.6|For complex work and everyday tasks|1M|28.8M in 30 days", "Fable 5.2|For your toughest challenges|200K|not used", "Sonnet|Sonnet 5.6 · Best for everyday tasks|200K|not used", "Haiku 5.5|Fastest for quick answers|200K|not used"]);
    assert.equal(textOf(every(el, "cam-fold")[0]), "3 older models|1 shown");
    every(el, "cam-fold")[0].dispatch("click");
    await flush();
    assert.deepEqual(drawn(el).slice(4), [["Opus 5.5", false], ["Sonnet 5", false], ["Haiku 4.5", true]]);
  });

  test("a model found by search: its account's list is open as the page is drawn, the older ones unfolded", async () => {
    const p = await page([account("cc")]);
    p.lists.open("cc");
    await flush();
    assert.equal(every(p.lists.list(p.row("cc")), "cam-m").at(-1)?.attrs["data-model"], "cc/claude-haiku-4-5-20251001");
  });

  test("a tick is kept at once and shows meanwhile; two pressed one after another are both kept", async () => {
    const p = await page([account("cc", { hiddenModels: ["fable"] })]);
    const el = await p.open("cc");
    for (const [name, on] of /** @type {const} */ ([["Opus 5.6", false], ["Fable 5.2", true]])) {
      const t = named(el, `In the picker: ${name}`);
      t.checked = on;
      t.onchange();
    }
    await flush();
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").map((c) => c.body.hiddenModels), [["fable", "opus"], ["opus"]]);
    assert.deepEqual(drawn(el).slice(0, 2), [["Opus 5.6", false], ["Fable 5.2", true]].map(([n, on], i) => [`${n}|${[WORDS.opus, WORDS.fable][i][1].replace(/\.$/, "")}`, on]));
    assert.deepEqual(p.toasts, [], "the tick says it");
    await tick(el, "Opus 5.6", true);
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").at(-1)?.body.hiddenModels, [], "none left out: it follows its agent again");
  });

  test("a change its server refuses is said, and the list shows what stands", async () => {
    const p = await page([account("cc")]);
    const el = await p.open("cc");
    p.srv.refuse = (_path, method) => (method === "PATCH" ? apiError(409, { error: "changed", stale: true, changes: ["upstreams.cc.enabled"] }) : undefined);
    await tick(el, "Opus 5.6", false);
    assert.match(p.toasts[0][0], /^cc changed elsewhere since this page read it/);
    assert.equal(named(el, "In the picker: Opus 5.6").checked, true);
  });

  test("a model that came since the list was last changed is unticked and new, and stays marked while the list is open", async () => {
    const p = await page([account("cc", { hiddenModels: ["fable", "haiku", "sonnet"], newModels: ["haiku", "sonnet"] })]);
    const el = await p.open("cc");
    const marked = () => every(el, "cam-new").map((x) => textOf(x)).length;
    assert.equal(marked(), 2);
    p.srv.upstreams[0].newModels = [];
    await tick(el, "Haiku 5.5", true);
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").at(-1)?.body.hiddenModels, ["fable", "sonnet"], "the other new one stays out");
    assert.equal(marked(), 1, "the change made it known, and it is new to the person still");
  });

  test("None, then All: every name of the list out, then nothing kept, so the models to come show", async () => {
    const p = await page([account("cc", { models: ["claude-fable-5.2"] })], { info: { cc: { sameAs: { "claude-fable-5.2": "fable" } } } });
    const el = await p.open("cc");
    await press(el, "None");
    assert.deepEqual([...p.srv.made("PATCH", "/upstreams/cc")[0].body.hiddenModels].sort(), [...NAMES, "claude-fable-5.2"].sort());
    assert.equal(drawn(el).filter(([, on]) => on).length, 0);
    await press(el, "All");
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc")[1].body.hiddenModels, []);
  });

  test("Copy from: the other accounts of its agent with what each shows, taken over once", async () => {
    const p = await page([account("cc"), account("work", { hiddenModels: ["fable"], modelCounts: { shown: 6, total: 7 } }), account("fresh", { modelCounts: null }), account("off", { off: true }), account("cx", { of: "codex" })]);
    const el = await p.open("cc");
    await press(el, "Copy from");
    assert.deepEqual(p.menus[0].map((/** @type {any} */ i) => [i.label, i.note, i.disabled]), [["work", "6 of 7", false], ["fresh", "not asked yet", true]]);
    p.menus[0][0].onClick();
    await flush();
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").map((c) => [c.body.hiddenModels, c.body.models]), [[["fable"], []]]);
    assert.equal(p.toasts[0][0], "cc shows what work shows now; each keeps a list of its own");
    assert.equal(named(el, "In the picker: Fable 5.2").checked, false);
    const alone = await p.open("cx");
    assert.ok(every(alone, "cam-act")[0].classList.contains("hidden"), "an agent's only account has none to copy from");
  });

  test("behind a line's arrow: its id, agents at once, a test whose answer it says, and Tune; one line at a time", async () => {
    const p = await page([account("cc")], { server: { slots: [{ upstream: "cc", model: "opus", set: 2, cap: 1, lowered: { from: "429", cap: 1 }, running: 0, waiting: 0 }] } });
    const el = await p.open("cc");
    assert.equal(textOf(every(el, "cam-said")[0]), "Agents at once: 1 of 2 for now — its provider said too many requests", "a hold is said without opening it");
    await press(el, "More on Fable 5.2");
    await press(el, "More on Opus 5.6");
    const more = every(el, "cam-more");
    assert.equal(more.length, 1);
    assert.equal(textOf(more[0]), "opus|Agents at once|Test|Tune…");
    const field = named(el, "opus: how many agents at once across your chats — empty for no limit");
    assert.equal(field.value, "2");
    field.value = "4";
    field.onchange();
    await flush();
    assert.deepEqual(p.srv.made("PUT", "/subagents/slots").map((c) => c.body), [{ upstream: "cc", model: "opus", n: 4 }]);
    await press(el, "Test opus");
    assert.deepEqual(p.srv.made("POST", "/models/ping").map((c) => c.body), [{ model: "cc/opus" }]);
    assert.match(textOf(every(el, "cam-more")[0]), /Answered in 840 ms: “pong”/);
    await press(el, "Tune Opus 5.6");
    assert.equal(p.shown.length, 1);
  });

  // (fails before: yes — the owner's of 11-10: Fable 5.2 tuned to 1M, the picker said 1M, while Claude Code ran it in
  // 200K, and nothing on its card said why)
  test("a model whose agent counts a window of its own, other than the one said for it here, says so under its line", async () => {
    const p = await page([account("cc", { name: "Claude Code" })], { server: { models: [{ id: "cc/fable", upstream: "cc", upstreamModel: "fable", context_window: 1_000_000, agent_window: 200_000, agent_window_add: "fable[1m]" }] } });
    assert.deepEqual(every(await p.open("cc"), "cam-said").map((x) => textOf(x)), ["Claude Code runs fable in 200K, its own count: the 1M said for it here doesn't reach Claude Code. Add fable[1m] by name on its card to run it in 1M."]);
  });

  test("a model of an id per level: each id with its tick, limit and test behind the arrow", async () => {
    const p = await page([account("cu")], { server: { families: { cu: [familyOf("cu", "Grok 4.7", ["grok-4.7", "grok-4.7-fast"])] }, cards: { cu: [cardOf("cu/grok-4.7")] } } });
    const el = await p.open("cu");
    await press(el, "More on Grok 4.7");
    assert.deepEqual(every(el, "cam-id").map((x) => textOf(x)), ["grok-4.7|standard|Agents at once|Test", "grok-4.7-fast|Fast|Agents at once|Test", "Tune…"]);
    await tick(el, "grok-4.7-fast", false);
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cu").at(-1)?.body.hiddenModels, ["grok-4.7-fast"]);
    assert.equal(named(el, "In the picker: Grok 4.7").indeterminate, true);
  });

  test("a long list has a field to filter it, over the older ones too", async () => {
    const names = [...Array.from({ length: FILTER_OVER }, (_, i) => `model-${String.fromCharCode(97 + i)}`), "gpt-6.3", "gpt-6.2"];
    const p = await page([account("oc")], { names });
    const el = await p.open("oc");
    assert.equal(every(el, "cam-find")[0].classList.contains("hidden"), false);
    const f = named(el, "Filter these models");
    f.value = "gpt";
    f.oninput();
    await flush();
    assert.deepEqual(drawn(el).map(([n]) => n), ["GPT-6.3", "GPT-6.2"]);
    const short = await page([account("cc")]);
    assert.ok(every(await short.open("cc"), "cam-find")[0].classList.contains("hidden"));
  });

  test("a model added by name; one the agent lists under a name of its own is there already; a typed one is taken off again", async () => {
    const p = await page([account("cc", { name: "Claude Code" })]);
    const el = await p.open("cc");
    await press(el, "Add a model by name");
    const field = named(el, "A model's name at Claude Code");
    field.value = "claude-opus-5-6";
    await press(el, "Add");
    assert.equal(textOf(every(el, "mrows-said")[0]), "claude-opus-5-6 is Claude Code's own Opus 5.6, in the picker already");
    field.value = "claude-nova-6";
    p.srv.families.cc.push(familyOf("cc", "claude-nova-6", ["claude-nova-6"]));
    await press(el, "Add");
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").map((c) => c.body.models), [["claude-nova-6"]]);
    assert.deepEqual(drawn(el).at(-1), ["Claude Nova 6|typed, not in its list", true]);
    await press(el, "More on Claude Nova 6");
    await press(el, "Take claude-nova-6 off the names you typed");
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").at(-1)?.body.models, []);
  });

  // The owner's of 11-11 (key-models.test.js): an account on an Anthropic API key also offers the models Anthropic lists
  // for the key and Claude Code's own list lacks (`keyed`), or says why they could not be asked for (`keyNote`).
  test("a model from the account's API key says so; why the key's could not be asked for is a quiet line", async () => {
    const keyNote = "Anthropic's list of the models this account's API key can use was refused (401 authentication_error): only the models Claude Code lists itself are offered.";
    const p = await page([account("cc"), account("two")], { info: { cc: { keyed: ["fable"] }, two: { keyNote } } });
    const el = await p.open("cc");
    assert.equal(textOf(every(el, "cam-pick")[1]), "Fable 5.2|For your toughest challenges · from your API key|200K|not used");
    assert.equal(every(el, "cam-why").length, 0);
    const why = every(await p.open("two"), "cam-why")[0];
    assert.deepEqual([textOf(why), why.attrs.class], [keyNote, "cam-why"]);
  });

  // (fails before: yes — with no line drawn yet, None and Copy from wrote an empty list, which shows every model)
  test("All, None and Copy from wait for the list's lines, and for a list that could not be read", async () => {
    const p = await page([account("cc", { hiddenModels: ["opus"] }), account("two")]);
    const acts = (/** @type {any} */ el) => ["All", "None", "Copy from"].map((words) => buttonsOf(el).find((b) => textOf(b) === words));
    /** @type {any} */ (p.lists.button(p.row("cc"))).dispatch("click");
    const el = /** @type {any} */ (p.lists.list(p.row("cc")));
    assert.deepEqual(acts(el).map((b) => b?.disabled), [true, true, true]);
    acts(el)[1]?.dispatch("click");
    await flush();
    assert.deepEqual([acts(el).map((b) => b?.disabled), p.srv.made("PATCH", "/upstreams/cc").length], [[false, false, false], 0]);
  });

  test("a list that could not be read is read again as Filament is back", async () => {
    const p = await page([account("cc", { hiddenModels: ["opus"] })]);
    p.srv.refuse = (path) => (path === "/models/caps" ? apiError(503, { error: "Filament is starting" }) : undefined);
    const el = await p.open("cc");
    assert.match(textOf(every(el, "cam-why")[0]), /Its models could not be read: /);
    assert.equal(buttonsOf(el).find((b) => textOf(b) === "None")?.disabled, true);
    p.srv.refuse = null;
    p.srv.version++;
    p.bus.say({ type: "hello" });
    await flush();
    assert.equal(drawn(el).length, 4);
  });

  // (fails before: yes — an account whose agent listed a model's other name since kept that name out, and never followed)
  test("every model ticked again, an account follows its agent, though another name of one came since", async () => {
    const more = "claude-fable-5-2[1m]";
    const p = await page([account("cc", { hiddenModels: ["sonnet", more], newModels: [more] })], { info: { cc: { sameAs: { [more]: "fable" } } } });
    p.srv.families.cc.push(familyOf("cc", more, [more]));
    const el = await p.open("cc");
    await tick(el, "Sonnet", true);
    assert.deepEqual(p.srv.made("PATCH", "/upstreams/cc").at(-1)?.body.hiddenModels, []);
  });

  // (fails before: yes — the field compared with what it was made with, so a step back to that sent nothing)
  test("agents at once: each step is written in turn, one back to the first too; what a redraw takes away half typed is not", async () => {
    const p = await page([account("cc")]);
    const el = await p.open("cc");
    await press(el, "More on Opus 5.6");
    const field = every(el, "mrow-limit-in")[0];
    const wrote = () => p.srv.made("PUT", "/subagents/slots").map((c) => c.body.n);
    for (const v of ["4", ""]) (field.value = v), field.onchange();
    await flush();
    assert.deepEqual(wrote(), [4, null]);
    field.value = "1";
    keepingFocus(null, () => (field.onchange(), field.onblur()), null);
    await flush();
    assert.deepEqual(wrote(), [4, null]);
    field.value = "12";
    field.onblur();
    field.onchange();
    await flush();
    assert.deepEqual(wrote(), [4, null, 12]);
  });

  test("a device that may only look is shown no list to change", async () => {
    const p = await page([account("cc")]);
    assert.equal((await p.open("cc")).attrs["data-writes"], "");
  });

  test("why nothing shows: being asked, failed, never asked", async () => {
    const p = await page([account("a"), account("b"), account("c")], { info: { a: { discovering: true }, b: { error: "signed out." }, c: { unasked: true } }, server: { families: {} } });
    const why = async (/** @type {string} */ id) => textOf(every(await p.open(id), "cam-why")[0]);
    assert.deepEqual([await why("a"), await why("b"), await why("c")], [
      "Asking a for its models…",
      "b did not list its models: signed out. Once that is fixed, press ↻ on its row.",
      "Not asked yet: press ↻ on its row, and c is asked for its models.",
    ]);
  });

  test("its agent's list answering is read again; the page left, nothing listens", async () => {
    const p = await page([account("cc")]);
    const el = await p.open("cc");
    p.srv.families.cc = families("cc", ["opus"]);
    p.srv.upstreams[0].modelCounts = { shown: 1, total: 1 };
    const before = p.paints();
    p.bus.say({ type: "models-discovered" });
    await flush();
    assert.equal(drawn(el).length, 1);
    assert.equal(textOf(p.lists.button(p.row("cc"))), "1 of 1 model");
    assert.ok(p.paints() > before, "the page draws the count");
    p.lists.stop();
    assert.equal(p.bus.listeners(), 0);
  });
});

describe("the list's look (settings.css)", () => {
  const css = readFileSync(new URL("../src/ui/harness/settings/settings.css", import.meta.url), "utf8");
  test("a line's name takes what its window and use leave, and every other column keeps its width, so the lines stand as a table", () => {
    assert.match(css, /\.cam-pick \{ display: grid; grid-template-columns: 16px minmax\(0, 1fr\) 44px 112px;/);
    assert.match(css, /\.cam \{ flex: 1 0 100%;/, "the list takes a line of its own under the account");
  });
});
