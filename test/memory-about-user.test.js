// @ts-check
// What is learned of the user holds in every project (`memory.aboutUser.everywhere`), for a Filament one person uses: how
// they like to work and their style, a hint in a new session's briefing, never the kind of thing they make.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LEARN_PROMPT } from "../src/services/memory/learn.js";
import { world } from "./fixtures/memory-world.mjs";

const HEAD = "About the user, learned in earlier sessions";
const HAND_DRAWN = "Picked the hand-drawn look over two realistic ones.";
const slot = (/** @type {string} */ attribute, /** @type {string} */ value, subject = "user") => ({ subject, attribute, value, multi: false });

/** A learner's model that files what `next` holds, and the prompts it was given. */
const scripted = () => {
  /** @type {{ next: any[], asked: { system: string, user: string }[], fn: (a: any) => Promise<string> }} */
  const model = { next: [], asked: [], fn: async (a) => (a.purpose === "learn" ? (model.asked.push(a), JSON.stringify({ items: model.next })) : JSON.stringify({ sections: [] })) };
  return model;
};
const on = (/** @type {any} */ w, lookFor = "") => void (w.cfg.memory.aboutUser = { everywhere: true, lookFor });

test("what a session shows of the user is known in their next project: said at once, only chosen after a second session, and never what they make", () => {
  const model = scripted();
  return world({ models: { summarizer: "judge" }, callModel: model.fn }, async (w) => {
    on(w, "their humour");
    const party = await w.session("a", { cwd: "C:\\games\\party" }).send("I prefer short answers with no lists. Make a party game, the second look please.");
    model.next = [
      { kind: "preference", text: "The user prefers short answers with no lists.", importance: 0.8, turn: 1, slot: slot("answers", "short, no lists") },
      { kind: "fact", text: HAND_DRAWN, importance: 0.5, turn: 1, slot: slot("drawing style", "hand-drawn") },
      { kind: "fact", text: "The game is a party game for a TV.", importance: 0.6, turn: 1, slot: slot("genre", "party game", "project") },
    ];
    assert.equal((await w.svc.learn(party.prep.chain)).items, 3);
    assert.ok(model.asked[0].system.startsWith(LEARN_PROMPT) && model.asked[0].system.endsWith("Look first for: their humour"));

    const shooter = w.session("b", { cwd: "C:\\games\\shooter" });
    const first = await shooter.send("Make a shooting game.");
    const told = first.seen.slice(first.seen.indexOf(HEAD)).split("\n\n")[0];
    assert.match(told, /never a reason to steer or narrow what they ask for[^]*prefers short answers/);
    assert.ok(!first.seen.includes(HAND_DRAWN) && !told.includes("party"), "one choice is no taste, and what they made is that project's");
    const asked = await shooter.send("Which of the two looks, hand-drawn or realistic?");
    assert.ok(!asked.seen.includes(HAND_DRAWN), "nor is it a turn's related memory");
    assert.match(JSON.stringify(await w.svc.brain.search("the hand-drawn look over realistic ones", { projectId: null })), /Picked the hand-drawn/);

    model.next = [{ kind: "fact", text: "Chose the hand-drawn enemies again.", importance: 0.5, turn: 1, slot: slot("drawing style", "Hand-drawn") }];
    await w.svc.learn(first.prep.chain);
    assert.match(model.asked[1].user, /What memory holds of the user already:\n- answers = short, no lists: [^]*- drawing style = hand-drawn: Picked/);
    assert.ok((await w.session("c", { cwd: "C:\\games\\quest" }).send("Make a role-playing game.")).seen.includes(HAND_DRAWN), "two sessions showed it");
  });
});

test("what the user had memory forget of themselves is not learned again", () => {
  const model = scripted();
  return world({ models: { summarizer: "judge" }, callModel: model.fn }, async (w) => {
    on(w);
    const one = await w.session("a", { cwd: "C:\\games\\one" }).send("Something dry, please.");
    model.next = [{ kind: "fact", text: "The user enjoys dry humour.", importance: 0.5, turn: 1, slot: slot("humor", "dry") }];
    await w.svc.learn(one.prep.chain);
    const [held] = w.svc.brain.ofUser();
    await w.svc.scope({ role: "owner" }).forget(`i${held.id}`, { reason: "not so" });
    const two = await w.session("b", { cwd: "C:\\games\\two" }).send("Dry again.");
    model.next = [{ kind: "fact", text: "Dry jokes are what the user likes.", importance: 0.5, turn: 1, slot: slot("humor", "dry") }];
    assert.equal((await w.svc.learn(two.prep.chain)).items, 0);
    assert.match(model.asked[1].user, /had memory forget of themselves; file one again only where they say it outright: humor$/);
    assert.deepEqual(w.svc.brain.ofUser(), []);

    const three = await w.session("c", { cwd: "C:\\games\\three" }).send("I love dry humour, always keep it.");
    model.next = [{ kind: "preference", text: "The user loves dry humour.", importance: 0.8, turn: 1, slot: slot("humor", "dry") }];
    assert.equal((await w.svc.learn(three.prep.chain)).items, 1, "their own words bring it back");
  });
});

test("two readings that show the same thing at once file it once, and a decision or a sub-agent's finding stays its project's", () =>
  world({ models: { summarizer: "judge" }, callModel: async () => "{}" }, async (w) => {
    on(w);
    const [a, b] = [await w.session("a", { cwd: "C:\\games\\one" }).send("Dry."), await w.session("b", { cwd: "C:\\games\\two" }).send("Dry.")];
    const dry = { subject: "user", slot: "user · humor", value: "dry", multi: false };
    const file = (/** @type {any} */ s, /** @type {string} */ text, o = {}, kind = "fact") =>
      w.svc.brain.fileLearned({ projectId: w.svc.archive.getChain(s.prep.chain).project_id, chainId: s.prep.chain, kind, text, importance: 0.5, slot: dry }, { ofUser: true, ...o });
    const two = await Promise.all([file(a, "Chose the dry joke."), file(b, "Took the dry line.")]);
    assert.deepEqual(two.map((r) => r.filed).sort(), ["added", "evidence"]);
    assert.equal(w.svc.brain.ofUser().length, 1);
    const found = await file(a, "The user wants dry copy in the docs.", { origin: "subagent" });
    assert.notEqual(w.svc.archive.items.get(found.id).project_id, null);
  }));

test("switched off again, what it learned is given to no chat, and each project learns on its own as before", () => {
  const model = scripted();
  return world({ models: { summarizer: "judge" }, callModel: model.fn }, async (w) => {
    on(w);
    const one = await w.session("a", { cwd: "C:\\games\\one" }).send("I prefer short answers.");
    model.next = [{ kind: "preference", text: "The user prefers short answers.", importance: 0.8, turn: 1, slot: slot("answers", "short") }];
    await w.svc.learn(one.prep.chain);
    w.cfg.memory.aboutUser.everywhere = false;
    const two = w.session("b", { cwd: "C:\\games\\two" });
    const said = await two.send("I prefer short answers, please.");
    assert.ok(!said.seen.includes("The user prefers short answers."));
    assert.equal((await w.svc.learn(said.prep.chain)).items, 1, "the project's own");
  });
});

test("off, as it is at first, nothing changes: each project keeps what it learned of the user, and the learner is told what it always was", () => {
  const model = scripted();
  return world({ models: { summarizer: "judge" }, callModel: model.fn }, async (w) => {
    const one = await w.session("a", { cwd: "C:\\games\\one" }).send("I prefer short answers.");
    model.next = [{ kind: "preference", text: "The user prefers short answers.", importance: 0.8, turn: 1, slot: slot("answers", "short") }];
    await w.svc.learn(one.prep.chain);
    assert.equal(model.asked[0].system, LEARN_PROMPT);
    assert.deepEqual(w.svc.brain.ofUser(), []);
    assert.ok(!(await w.session("b", { cwd: "C:\\games\\two" }).send("Make a game.")).seen.includes(HEAD));
  });
});

test("before a stop, what waits to be learned is read without its rest; with nothing to read, or no model, nothing holds the stop", () => {
  const model = scripted();
  return world({ models: { summarizer: "judge" }, callModel: model.fn }, async (w) => {
    on(w);
    assert.equal(w.svc.readNow(), 0);
    await w.session("a").send("Use tabs.");
    w.cfg.memory.aboutUser.everywhere = false;
    assert.equal(w.svc.readNow(), 0, "the switch is off: a stop waits for no reading, as before");
    w.cfg.memory.aboutUser.everywhere = true;
    w.cfg.memory.capture.learn = false;
    assert.equal(w.svc.readNow(), 0, "learning is off");
    w.cfg.memory.capture.learn = true;
    assert.equal(w.svc.readNow(), 1);
    assert.equal(w.svc.readNow(), 1, "asked again meanwhile: it is being read");
    assert.equal(w.svc.learner.holding.length, 1);
    w.cfg.memory.aboutUser.everywhere = false;
    assert.deepEqual(w.svc.learner.holding, [], "off, a reading holds nothing back");
    w.cfg.memory.aboutUser.everywhere = true;
    while (w.svc.learner.running.size) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([model.asked.length, w.svc.readNow()], [1, 0]);
  });
});
