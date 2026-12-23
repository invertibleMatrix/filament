// @ts-check
// A chat on another machine still knows each memory by the number it read (src/services/memory/chat-refs.js): what it
// is shown there is said in its own numbers, an id it gives reaches the memory it means, and one that stayed is said so.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { world } from "./fixtures/memory-world.mjs";
import { executeMemoryTool } from "../src/app/memory-tools.js";
import { createChatPackages } from "../src/app/sessions/chat-package.js";
import { numbersIn } from "../src/services/memory/chat-refs.js";

const packages = (/** @type {any} */ w) =>
  createChatPackages({ archive: () => w.svc.archive, results: null, notes: null, artifacts: null, arrived: (id) => w.svc.brain.chatArrived(id) });
/** A chat moved from one world to another's archive, into the project `project` there. @param {any} from @param {any} to @param {string} id @param {string} project */
async function move(from, to, id, project, transfer = "t1") {
  const seal = randomBytes(32), pack = join(to.dir, `pack-${transfer}`), at = join(to.dir, `staged-${transfer}`);
  const packed = await packages(from).pack(id, { out: pack, seal });
  await packages(to).stage({ from: pack, seal, at });
  await packages(to).settle({ at, id, transfer, project, homes: [] });
  return packed;
}
const RULE = "Always run the cerulean smoke test before shipping.";
const PORT = "The API server listens on port 8080.";
const THREAD = "The retry wrapper is still missing in the uploader.";
const text = (/** @type {any} */ w, /** @type {number} */ id) => w.svc.archive.items.get(id)?.text;
const number = (/** @type {string} */ id) => Number(id.slice(1));

describe("a chat that came from another machine and its memories' numbers", () => {
  // Each chat below reads its memories' numbers in its own words before it goes: a number it never read is none of its.
  test("it is shown each by the number it read, and an id it gives names the one it means", () =>
    world({ cwd: "C:\\pc" }, (pc) =>
      world({ cwd: "C:\\mac" }, async (mac) => {
        const chat = pc.session("moving");
        const rule = (await chat.remember(RULE, { kind: "rule" })).item.id;
        const port = (await chat.remember(PORT)).item.id;
        const { prep } = await chat.send("which port does the API server listen on?", { reply: `8080 (${port}); and ${rule} holds.` });
        const id = prep.chain;
        const beside = await pc.session("elsewhere", { cwd: "C:\\other" }).remember("The other project deploys on Fridays.");
        pc.svc.archive.injections.add({ requestId: null, chainId: id, turnId: null, kind: "search", ids: [beside.item.id], tokens: 1 });

        // The other machine has memories of its own under the same numbers, one of them a twin of the port's.
        const own = [];
        for (const t of ["Textures are exported at 4K.", "The Mac builds with Xcode 26.", PORT]) own.push((await mac.session("there").remember(t)).item.id);
        const project = mac.svc.archive.projects().find((/** @type {any} */ p) => p.cwd?.toLowerCase().endsWith("mac")).id;
        assert.equal(own[0], rule, "the test's own ground: a number each archive gave to another memory");

        const packed = await move(pc, mac, id, project);
        assert.deepEqual([packed.counts.memories, packed.counts.memoriesStay], [2, 1]);
        const { refs, items } = mac.svc.archive;
        const here = (/** @type {string} */ ref) => text(mac, number(/** @type {string} */ (refs.here(id, ref))));
        assert.deepEqual([here(rule), here(port)], [RULE, PORT]);
        assert.equal(refs.here(id, port), own[2], "one that says what a memory there says is that one");
        assert.equal(mac.svc.archive.items.list({ projectId: project }).filter((/** @type {any} */ it) => it.text === PORT).length, 1);

        // Its next message: the rule and the port as it knows them, and another machine's memory under a number of its own.
        const scope = mac.svc.scope({ role: "model", project, chain: id });
        const call = async (/** @type {string} */ verb, /** @type {any} */ args) => JSON.parse(await executeMemoryTool(scope, `filament_memory_${verb}`, args));
        const found = (await call("search", { query: "Textures exported 4K" })).results[0];
        assert.ok(found.text.startsWith("Textures") && number(found.id) > 1_000_000_000, found.id);
        assert.equal((await call("search", { query: "API server port 8080" })).results[0].id, port);
        const ruled = (await call("search", { query: "cerulean smoke test" })).results[0];
        assert.equal(ruled.id, rule);
        assert.equal((await call("confirm", { id: found.id })).id, found.id);
        assert.match((await call("confirm", { id: beside.item.id })).error, /stayed on the machine this chat came from/);

        // A correction of the number it read corrects that memory, and answers in its numbers.
        const fixed = await call("correct", { id: port, text: "The API server listens on port 9090.", reason: `it is not what ${port} says` });
        assert.deepEqual([fixed.ok, fixed.replaces], [true, port]);
        assert.equal(here(fixed.id), "The API server listens on port 9090.");
        assert.equal(text(mac, number(own[0])), "Textures are exported at 4K.", "the memory of that number there is as it was");
        assert.equal(items.events(number(own[2])).at(-1).reason, `it is not what ${own[2]} says`, "its reason is kept in the archive's numbers");
        const again = await call("correct", { id: port, text: "The API server listens on port 7070." });
        assert.match(again.error, new RegExp(`^${port} was replaced by ${fixed.id},`));

        // A page of the owner's goes by the archive's own numbers, a chat that never moved too.
        assert.equal(mac.svc.scope({ role: "owner", project, chain: id }).claim(own[0]).text, "Textures are exported at 4K.");
        assert.equal((await mac.svc.scope({ role: "model", project, chain: "none" }).search("Textures exported 4K"))[0].id, own[0]);
      })));

  test("what Filament says to it unasked is in its numbers: its briefing, a correction, a reminder, a brief", () =>
    world({ cwd: "C:\\pc" }, (pc) =>
      world({ cwd: "C:\\mac" }, async (mac) => {
        const chat = pc.session("moving", { memoryChannel: "prompt" });
        const rule = (await chat.remember(RULE, { kind: "rule" })).item.id;
        const trap = (await chat.remember("Never run `docker compose up` bare here: run it as `docker compose -f dev.yml up`.", { kind: "rule" })).item.id;
        const { prep } = await chat.send("hello", { reply: `Hello. ${rule} and ${trap} hold.` });
        await mac.session("there").remember("Textures are exported at 4K.", { kind: "rule" });
        await mac.session("there").remember("The Mac builds with Xcode 26.", { kind: "rule" });
        const project = mac.svc.archive.projects().find((/** @type {any} */ p) => p.cwd?.toLowerCase().endsWith("mac")).id;
        await move(pc, mac, prep.chain, project);
        const { refs, items } = mac.svc.archive;

        /** Each line of a text that shows a memory names it by the chat's number. @param {string} said */
        const named = (said) => {
          const lines = said.split("\n").filter((l) => /^- \[(memory )?i\d+/.test(l) || l.startsWith("[memory i"));
          for (const l of lines) {
            const it = items.get(number(/** @type {string} */ (refs.here(prep.chain, `i${numbersIn(l)[0]}`))));
            assert.ok(l.includes(it.text.slice(0, 30)), l);
          }
          return lines.length;
        };
        const brief = await mac.svc.scope({ role: "agent", project, chain: prep.chain }).brief({ purpose: "subagent", task: "ship the build", tools: ["bash"] });
        assert.ok(named(brief.text) >= 4, brief.text);
        assert.ok(brief.text.includes(`[${rule} rule`));

        const [reminder] = mac.svc.scope({ role: "model", project, chain: prep.chain }).reminders("bash", { command: "docker compose up" });
        assert.equal(reminder?.id, trap);
        assert.equal(named(reminder.line), 1);

        // A question about its rule names what would replace it as the chat knows that one.
        const other = items.list({ projectId: project }).find((/** @type {any} */ it) => it.text.startsWith("The Mac builds"));
        const asked = { action: "retire", id: number(/** @type {string} */ (refs.here(prep.chain, trap))), replacement: other.id, reason: "newer" };
        const { id: q } = mac.svc.archive.inbox.add({ projectId: project, kind: "retire", key: "test", itemIds: [asked.id], proposal: asked, reason: "newer" });
        const person = mac.svc.scope({ role: "person", project, chain: prep.chain });
        const [question] = person.questions();
        const alias = `i${question.proposal.replacement}`;
        assert.deepEqual([question.claims[0].id, question.proposal.id, refs.here(prep.chain, alias)], [trap, number(trap), `i${other.id}`]);
        const again = (await mac.svc.scope({ role: "agent", project, chain: prep.chain }).brief({ purpose: "subagent", task: "ship the build", tools: ["bash"] })).text;
        assert.ok(again.includes(`the user is asked if ${alias} replaces it`), again);
        await person.decide(`q${q}`, "reject");

        // Its rule is replaced by another chat there: its next message is told, by the number it read.
        const there = /** @type {string} */ (refs.here(prep.chain, rule));
        await mac.svc.scope({ role: "owner", project }).correct(there, { text: "Always run the crimson smoke test before shipping.", reason: "renamed" });
        const said = mac.svc.brain.sayErrata(prep.chain).text;
        assert.ok(said.startsWith(`Memory correction: [${rule}] "${RULE}"`), said);

        const moved = mac.session("moving", { cwd: "C:\\mac", memoryChannel: "prompt" });
        const next = await moved.send("hello again");
        assert.equal(next.prep.chain, prep.chain, "the same chat goes on");
        assert.equal(next.prep.briefingInForce, prep.briefingInForce, "under the briefing it had");
        next.prep.agentMemory.compacted();
        const renewed = (await moved.send("go")).prep.briefingInForce;
        assert.ok(named(renewed) >= 3, renewed);
      })));

  test("a fork and a thread of it know the same numbers, another chat reads it in its own, and deleted it leaves none", () =>
    world({ cwd: "C:\\pc" }, (pc) =>
      world({ cwd: "C:\\mac" }, async (mac) => {
        const chat = pc.session("moving");
        const rule = (await chat.remember(RULE, { kind: "rule" })).item.id;
        const { prep } = await chat.send("say the rule", { reply: `The rule is memory ${rule}, and file ${rule}.js is another thing.` });
        await mac.session("there").remember("Textures are exported at 4K.");
        const { projects, refs } = mac.svc.archive;
        const project = projects.call(mac.svc.archive).find((/** @type {any} */ p) => p.cwd?.toLowerCase().endsWith("mac")).id;
        await move(pc, mac, prep.chain, project);
        const now = refs.here(prep.chain, rule);
        assert.notEqual(now, rule);
        const fork = mac.svc.archive.forkChain(prep.chain, { atTurn: 2, key: "n:fork" });
        assert.equal(refs.here(fork.id, rule), now);
        refs.inherit(prep.chain, "a-thread");
        assert.equal(refs.here("a-thread", rule), now);

        const reader = mac.svc.scope({ role: "model", project, chain: (await mac.session("there").send("hi")).prep.chain });
        const read = JSON.stringify(reader.load(prep.chain, { view: "chat" }));
        assert.ok(read.includes(`memory ${now}, and file ${rule}.js`), read);
        const typed = mac.session("typing");
        mac.svc.pendingLoads.set((await typed.send("hello")).sit.key, { chainId: prep.chain, view: "chat" }); // `@mem load`
        const pasted = (await typed.send("go on from there")).seen;
        assert.ok(pasted.includes(`memory ${now}, and file ${rule}.js`), pasted);
        assert.ok(JSON.stringify(mac.svc.scope({ role: "model", project, chain: fork.id }).load(prep.chain, { view: "chat" })).includes(`memory ${rule},`), "one that knows it by that number reads that number");

        mac.svc.archive.db.prepare("DELETE FROM chains WHERE id = ?").run(fork.id);
        assert.equal(mac.svc.archive.db.prepare("SELECT COUNT(*) AS n FROM chat_refs WHERE chain_id = ?").get(fork.id).n, 0);
      })));

  test("one retired on the other machine is retired here, and the chats here that were shown it hear of it once", () =>
    world({ cwd: "C:\\pc" }, (pc) =>
      world({ cwd: "C:\\mac" }, async (mac) => {
        await mac.session("there").remember(PORT);
        const other = (await mac.session("reading").send("which port does the API server listen on?")).prep.chain;
        assert.equal(mac.svc.archive.injections.shownIn(other, 0).length, 1);
        const chat = pc.session("moving");
        const port = (await chat.remember(PORT)).item.id;
        const { prep } = await chat.send("hello");
        await new Promise((r) => setTimeout(r, 5));
        await pc.svc.scope({ role: "person", project: prep.project, chain: prep.chain }).correct(port, { text: "The API server listens on port 9090.", reason: "it moved" });
        const project = mac.svc.archive.projects().find((/** @type {any} */ p) => p.cwd?.toLowerCase().endsWith("mac")).id;
        await move(pc, mac, prep.chain, project);
        const [was] = mac.svc.archive.items.list({ projectId: project }).filter((/** @type {any} */ it) => it.text === PORT);
        assert.equal(was.status, "superseded");
        assert.equal(text(mac, was.superseded_by), "The API server listens on port 9090.");
        const said = mac.svc.brain.sayErrata(other).text;
        assert.match(said, /port 8080\." no longer holds — now \[i\d+\] "The API server listens on port 9090\."/);
        assert.equal(mac.svc.brain.sayErrata(other).text, "");
        assert.equal(mac.svc.archive.metaOf(prep.chain, ["arrived"]).arrived.moved, undefined);
        await mac.settle();
        assert.ok(mac.engineRows().some((/** @type {any} */ r) => r.content.includes("9090")), "the engine's copy is made there");
      })));
});

test("a memory that comes back is as it was left there: its history goes on from what stands here", () =>
  world({ cwd: "C:\\pc" }, (pc) =>
    world({ cwd: "C:\\mac" }, async (mac) => {
      const chat = pc.session("moving");
      const { prep } = await chat.send("hello");
      const learned = async (/** @type {string} */ text) => (await pc.svc.brain.fileLearned({ projectId: prep.project, chainId: prep.chain, kind: "fact", text, importance: 0.7 })).id;
      const [wrong, back, merged] = [await learned("The levels are kept in levels.json."), await learned("The boss has three phases."), await learned("The boss has 3 phases in all.")];
      const person = (/** @type {any} */ w, /** @type {string | null} */ project) => w.svc.scope({ role: "person", project });
      await person(pc, prep.project).confirm(`i${wrong}`);
      await person(pc, prep.project).forget(`i${back}`, { reason: "not so" });
      const other = pc.session("beside");
      const { prep: seen } = await other.send("where are the levels kept, and how many phases has the boss?");
      assert.ok(pc.svc.archive.injections.shownIn(seen.chain, 0).includes(`i${merged}`));

      const home = mac.svc.archive.ensureProject("C:\\mac").id;
      await move(pc, mac, prep.chain, home, "t1");
      const wait = () => new Promise((r) => setTimeout(r, 5));
      await wait();
      // There the person's word changes one, brings one back, and the curator merges one away.
      await person(mac, home).correct(`i${wrong}`, { text: "The levels are kept in levels.db.", reason: "moved" });
      await mac.svc.scope({ role: "owner", project: home }).setStatus(back, "confirmed", { reason: "it is so" });
      await mac.svc.brain.setItemStatus(merged, "superseded", { by: "curator", replacement: back, reason: `merged: says the same as i${back}`, errata: false });
      pc.svc.archive.db.prepare("DELETE FROM chains WHERE id = ?").run(prep.chain);
      pc.svc.archive.items.note(wrong, "evidence", { by: "learner", detail: { chain: seen.chain } });
      await move(mac, pc, prep.chain, prep.project, "t2");

      const { items } = pc.svc.archive;
      assert.deepEqual([wrong, back, merged].map((n) => items.get(n).status), ["superseded", "confirmed", "superseded"]);
      assert.equal(text(pc, items.get(wrong).superseded_by), "The levels are kept in levels.db.");
      assert.equal(items.get(merged).superseded_by, back);
      assert.equal(items.events(wrong).filter((/** @type {any} */ e) => e.action === "created").length, 1, "its history is one");
      const said = pc.svc.brain.sayErrata(seen.chain).text;
      assert.ok(said.includes("levels.json") && !said.includes("3 phases"), `a merge is no correction: ${said}`);
      const count = items.events(wrong).length;
      pc.svc.archive.db.prepare("DELETE FROM chains WHERE id = ?").run(prep.chain);
      await wait();
      await person(pc, prep.project).forget(`i${back}`, { reason: "gone from the game" });
      await move(mac, pc, prep.chain, prep.project, "t3");
      assert.deepEqual([items.events(wrong).length, items.get(back).status], [count, "dismissed"], "one that changed only here stays as it is here");
    })));

test("every number a chat may have read is found, in its words and in their JSON", () => {
  assert.deepEqual(numbersIn('i1 [i12 fact · user confirmed] [memory i7 · open thread] {"id":"i9"} {\\"id\\":\\"i10\\"} [i3, i4] `i5` (i6). See i8.'), [1, 12, 7, 9, 10, 3, 4, 5, 6, 8]);
  assert.deepEqual(numbersIn(JSON.stringify(JSON.stringify("first\ni2\ti3 i4/i5 i6-i7"))), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(numbersIn("src/i12.js i12.png hi4 i0 i5x C:\\\\work\\\\i6 i7-b x+i8+y"), []);
});
