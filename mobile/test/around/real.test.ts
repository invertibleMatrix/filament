/** @jest-environment node */
// The pages round the chats over a real Filament: what each reads is there in the shape it is drawn from, for a phone
// that does all and for one that only looks, and a setting changed there is changed.
import { LIBRARY_COUNTS } from "../../../src/ui/harness/lib/library-rows.js";
import { GROUPS } from "../../src/around/holdings";
import { DEFAULTS, knobsOf } from "../../src/around/knobs";
import { ACCOUNTS } from "../../src/around/limits";
import { createSearch } from "../../src/around/search";
import { createSend, Refused } from "../../src/acts/send";
import { docsOf } from "../../src/acts/settings";
import { createSaid } from "../../src/store/said";
import { app, type App } from "../acts/there";
import { filament, until } from "../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let looks: App;
beforeAll(async () => {
  there = await filament("PC");
  [phone, looks] = [await app([there]), await app([there], "/code-view")];
});
afterAll(async () => {
  await looks?.close();
  await phone?.close();
  await there?.stop();
});
const asks = (one: App) => {
  const send = createSend({ wire: one.wire, machines: one.machines });
  return { send, said: createSaid(send), machine: one.all[0]!.id };
};
const LIBRARY = Object.entries(LIBRARY_COUNTS) as [keyof typeof GROUPS, (typeof LIBRARY_COUNTS)["agents"]][];
const READS = [ACCOUNTS, "/upstreams", "/memory/models", "/remote/devices", DEFAULTS, ...LIBRARY.flatMap(([, { reads }]) => reads)];

it("reads all it draws, and a phone that only looks is refused what the app says it is", async () => {
  const [all, some] = [asks(phone), asks(looks)];
  const get = async ({ send, machine }: typeof all, path: string) => send(machine, path, { again: {} }).then(({ said }) => said, (why) => { if (!(why instanceof Refused)) throw why; return why.status; });
  const full = Object.fromEntries(await Promise.all(READS.map(async (path) => [path, await get(all, path)])));
  for (const [path, said] of Object.entries(full)) expect([path, typeof said]).toEqual([path, "object"]);
  const view = await Promise.all(READS.map(async (path) => [path, await get(some, path)] as const));
  expect(view.filter(([, said]) => said === 403).map(([path]) => path).sort()).toEqual(["/mcp-servers/where", "/mcp-servers?scope=all", "/memory/claims/scopes", "/memory/models", "/plugins/installed", "/remote/devices", "/upstreams"]);
  expect(view.filter(([, said]) => typeof said === "number" && said !== 403)).toEqual([]);

  // As many rows as the left bar counts of the page.
  for (const [id, { reads, count }] of LIBRARY) {
    const said = reads.map((path) => full[path]);
    const entries = GROUPS[id](...said).flatMap((group) => group.entries);
    expect([id, entries.every((one) => one.name && one.icon && one.tone && typeof one.words === "string")]).toEqual([id, true]);
    if (id !== "memory") expect([id, entries.length]).toEqual([id, count(...said)]);
  }
  expect(GROUPS.agents(full["/agents"]).map(({ name, entries }) => [name, entries.length > 0])).toEqual([["Orchestrators", true], ["Worker agents", true]]);
  expect(GROUPS.memory(full["/memory/claims/scopes"])[0]!.entries[0]!.name).toBe("Everywhere");
  expect(full["/upstreams"].upstreams[0]).toMatchObject({ id: "m", name: "m", enabled: true });
  expect(full["/remote/devices"].devices.map((one: any) => [one.name, one.scope]).sort()).toEqual([["Galaxy", "full"], ["Galaxy", "view"]]);
  expect(full["/remote/devices"].devices.map((one: any) => one.id)).toContain(phone.all[0]!.device);
  expect(typeof full["/memory/models"].enabled).toBe("boolean");
});

it("changes a setting of the machine's, and not from a phone that only looks", async () => {
  const [all, some] = [asks(phone), asks(looks)];
  const [mine, theirs] = [knobsOf(docsOf(all))(all.machine), knobsOf(docsOf(some))(some.machine)];
  await Promise.all([all.said.ask(all.machine, DEFAULTS), some.said.ask(some.machine, DEFAULTS)]);
  expect(theirs.now.get()["loop.permissions"]).toBe(mine.now.get()["loop.permissions"]);
  const rule = { tool: "bash", pattern: "npm test", verdict: "allow" };
  await mine.set("loop.rules", [rule]);
  // The person's own, by which a page tells them from a pack's.
  expect(all.said.of(all.machine, DEFAULTS).body.layer.loop.rules).toEqual([rule]);
  for (const [path, value] of [["loop.permissions", "ask"], ["loop.cardWait", 30], ["loop.learnedPermissions.enabled", false], ["instructions.load", false], ["plugins.web.fetch", true], ["plugins.web.search", true], ["plugins.browser", false], ["context.compaction.mode", "ask"], ["context.compaction.resumeQuestion", false], ["context.compaction.changeQuestion", false]] as const) {
    await mine.set(path, value);
    expect([path, mine.now.get()[path]]).toEqual([path, value]);
  }
  await some.said.ask(some.machine, DEFAULTS);
  expect(theirs.now.get()).toMatchObject({ "loop.permissions": "ask", "loop.cardWait": 30, "loop.rules": [rule] });
  await mine.set("loop.rules", undefined);
  expect(mine.now.get()["loop.rules"] ?? []).toEqual([]);
  await expect(theirs.set("loop.permissions", "auto")).rejects.toThrow();
  expect(theirs.now.get()["loop.permissions"]).toBe("ask");
});

it("finds a chat by what was said in it, and opens one that is archived", async () => {
  const id = String(await there.tell(`/agent?${encodeURIComponent("The zeppelin is moored at dawn")}`));
  const machine = phone.all[0]!.id;
  await until("its turn", async () => (await there.tell(`/turns?${id}`)) === 1);
  const chat = await until("its row", () => phone.row(id));
  await phone.acts.rename(chat, "A quiet morning");
  await phone.acts.archive(phone.row(id)!);
  await until("it to leave the lists", () => !phone.row(id));
  for (const one of [phone, looks]) {
    const search = createSearch({ desk: one.desk, wire: one.wire, machines: one.machines });
    const hits = await until("the find", async () => {
      search.type("");
      search.type("zeppelin moored");
      await until("the machine's answer", () => !search.found.get().out.length);
      const { there: found } = search.found.get();
      return found.length ? found[0]!.hits : null;
    });
    expect(hits).toEqual([expect.objectContaining({ key: `m:${machine}/chat:${id}`, title: "A quiet morning", project: expect.stringMatching(/./), at: expect.any(Number), archived: true, row: expect.objectContaining({ id: `open:${id}` }) })]);
    expect(Date.now() - hits[0]!.at).toBeLessThan(600_000);
    expect(hits[0]!.said!.filter((piece) => piece.hit).map((piece) => piece.words.toLowerCase())).toEqual(expect.arrayContaining(["zeppelin", "moored"]));
    search.close();
    // Opened with nothing known of it but its name, as the app does when it starts on it.
    one.view.set({ chat: `m:${machine}/chat:${id}` });
    await until("the open chat", () => one.row(id)?.title === "A quiet morning");
  }
  // What is done to it there stands by the machine's word, not by the press alone.
  const said = () => phone.opened.now.get().by[machine]!.rows[`open:${id}`];
  await phone.acts.rename(phone.row(id)!, "A loud evening");
  await until("its name as the machine says it", () => said()?.title === "A loud evening");
  await phone.acts.remove(phone.row(id)!);
  await until("it to be gone there", () => !said());
  expect(phone.row(id)).toBeUndefined();
});
