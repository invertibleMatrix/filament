/** @jest-environment node */
// An agent's page over a real Filament on scratch data (test/transport/real.mjs): followed to its end while it is open,
// asked more, and its copy's changes brought in past a file of the person's own.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOpenChats, type OpenAgent, type OpenChats } from "../../../src/chat/open";
import { app, type App } from "../../acts/there";
import { said } from "../../chat/there";
import { filament, until } from "../../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let chats: OpenChats;
beforeAll(async () => {
  there = await filament();
  phone = await app([there]);
  chats = createOpenChats({ wire: phone.wire as never, kept: phone.kept, feeds: phone.kept.feeds });
});
afterAll(async () => {
  chats?.close();
  await phone?.close();
  await there?.stop();
});

const place = (chain: string) => ({ machine: phone.all[0]!.id, chain });
async function opened(chain: string): Promise<[OpenAgent, () => void]> {
  await until("its chat", () => phone.row(chain));
  const [{ id }] = await there.tell(`/agents?${chain}`);
  const agent = chats.agent(place(chain), id)!;
  const leave = chats.showAgent(agent);
  await until("its words", () => agent.now.get().state === "there");
  return [agent, leave];
}
const lines = (agent: OpenAgent) => agent.rows.get().map(said);
const last = (agent: OpenAgent) => agent.its.get().row.exchanges.at(-1);

it("follows one to its end while it is open, and takes more from there", async () => {
  const [agent, leave] = await opened(await there.tell("/sub?wait"));
  expect(agent.its.get().row.status).toBe("running");
  await until("its run", () => agent.now.get().live);
  await until("its question", () => there.tell("/waits"));
  await there.tell("/answer");
  await until("its report", () => last(agent).status === "done" && lines(agent).some((one) => /^text: Here it is/.test(one)));
  await until("its end", () => !agent.now.get().live);
  expect(lines(agent).filter((one) => one.startsWith("text:"))).toHaveLength(1);

  await phone.acts.askAgent(agent.place, agent.agent, "Once more");
  agent.again();
  await until("its second report", () => last(agent).status === "done" && agent.now.get().turns.length === 2 && lines(agent).filter((one) => one.startsWith("text:")).length === 2);
  expect(lines(agent)).toContain("mine: Once more");
  leave();
});

it("brings in what its copy holds, past a file of the person's own that it was told to leave", async () => {
  const { id: chain, folder } = await there.tell("/copied");
  const [agent, leave] = await opened(chain);
  const work = await until("its changes", () => { agent.again(); return agent.its.get().row?.work?.pending && agent.its.get().row.work; });
  expect(work.files.map((file: any) => file.path)).toEqual(["notes.txt"]);
  expect(existsSync(join(folder, "notes.txt"))).toBe(false);
  expect(await phone.acts.diffAgent(agent.place, agent.agent, "notes.txt")).toMatch(/\+Line 1 of the notes/);

  writeFileSync(join(folder, "notes.txt"), "Mine\n");
  const first = await phone.acts.tryAgent(agent.place, agent.agent, {});
  expect([first.conflicts.map(({ path, kind }) => [path, kind]), first.came]).toEqual([[["notes.txt", "added"]], []]);
  const refused = await phone.acts.applyAgent(agent.place, agent.agent, {}, {}).then(() => null, (why) => why);
  expect(refused?.body.conflicts.map((one: any) => one.path)).toEqual(["notes.txt"]);
  expect(readFileSync(join(folder, "notes.txt"), "utf8")).toBe("Mine\n");

  // What they chose on moved since: nothing is written over it.
  const chosen = { "notes.txt": "its" } as const;
  expect(await phone.acts.tryAgent(agent.place, agent.agent, chosen)).toMatchObject({ conflicts: [], came: [{ path: "notes.txt", how: "replaced" }], yours: {} });
  writeFileSync(join(folder, "notes.txt"), "Mine, and more\n");
  const moved = await phone.acts.applyAgent(agent.place, agent.agent, chosen, first.yours).then(() => null, (why) => why);
  expect(moved?.body.yours["notes.txt"]).not.toBe(first.yours["notes.txt"]);
  expect(readFileSync(join(folder, "notes.txt"), "utf8")).toBe("Mine, and more\n");

  await phone.acts.applyAgent(agent.place, agent.agent, chosen, moved.body.yours);
  expect(readFileSync(join(folder, "notes.txt"), "utf8")).toMatch(/^Line 1 of the notes/);
  agent.again();
  await until("it to have none", () => agent.its.get().row.work.pending === 0);
  expect(agent.its.get().row.work.lastApplied).toMatchObject({ by: "owner", files: 1 });
  leave();
});
