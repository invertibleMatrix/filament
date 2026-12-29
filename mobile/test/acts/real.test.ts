/** @jest-environment node */
// What the person does to a chat, done on a real Filament: as it goes, with its answer lost, and refused.
import { filament, until } from "../wire/filament";
import { app, type App } from "./there";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let looks: App;
let id: string;
beforeAll(async () => {
  there = await filament();
  phone = await app([there]);
  looks = await app([there], "/code-view");
  id = phone.all[0]!.id;
});
afterAll(async () => {
  await looks?.close();
  await phone?.close();
  await there?.stop();
});

const made = async () => {
  const chain: string = await there.tell("/chat");
  await until("the chat", () => phone.row(chain) && looks.row(chain));
  return { machine: id, chain };
};
const settings = (chain: string) => `/api/sessions/${chain}/settings`;
const written = (chain: string) => `PATCH ${settings(chain)}`;

/** What each act leaves of a chat's row in its machine's own feed. */
const ACTS = {
  pin: { path: written, act: (chat: Parameters<App["acts"]["pin"]>[0], { acts }: App) => acts.pin(chat, true), is: (row: any) => row?.pinned === true },
  unread: { path: written, act: (chat, { acts }) => acts.unread(chat), is: (row) => row?.unread === true },
  rename: { path: written, act: (chat, { acts }) => acts.rename(chat, "Another name"), is: (row) => row?.title === "Another name" },
  archive: { path: (chain) => `POST /api/sessions/${chain}/archive`, act: (chat, { acts }) => acts.archive(chat), is: (row) => !row },
  delete: { path: (chain) => `POST /api/memory/sessions/${chain}/delete`, act: (chat, { acts }) => acts.remove(chat), is: (row) => !row },
} satisfies Record<string, { path: (chain: string) => string; act: (chat: Parameters<App["acts"]["pin"]>[0], app: App) => Promise<unknown>; is: (row: any) => boolean }>;

describe.each(Object.entries(ACTS))("%s", (_name, { path, act, is }) => {
  it("shows at once, and is so on the machine", async () => {
    const chat = await made();
    const over = act(chat, phone);
    expect(is(phone.changed(chat.chain))).toBe(true);
    expect(is(phone.fed(chat.chain))).toBe(false);
    await over;
    await until("the machine's own word", () => is(phone.fed(chat.chain)));
  });

  it("is done though its answer is lost on the way", async () => {
    const chat = await made();
    phone.net.lose(path(chat.chain));
    await act(chat, phone);
    expect(phone.net.lost()).toBe(0);
    await until("the machine's own word", () => is(phone.fed(chat.chain)));
  });

  it("is put back where the machine refuses it, and says why", async () => {
    const chat = await made();
    const before = looks.row(chat.chain);
    const over = act(chat, looks);
    expect(is(looks.changed(chat.chain))).toBe(true);
    await expect(over).rejects.toThrow(/look|view/i);
    expect(looks.row(chat.chain)).toEqual(before);
  });
});

const answered = async (chat: { machine: string; chain: string }) => {
  await phone.wire.at(id)!.call(`/api/sessions/${chat.chain}/turns`, { headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "hello", stream: true }) });
};
const titles = () => Object.values(phone.desk.get().chats).length;

it("lists the archived chats in the others' place, and brings one back", async () => {
  const [kept, old] = [await made(), await made()];
  await phone.acts.rename(old, "An old one");
  await phone.acts.archive(old);
  await until("the archive", () => !phone.fed(old.chain));
  expect(phone.row(old.chain)).toBeUndefined();
  phone.view.set({ archived: true, projects: {} });
  await until("the archived chats", () => phone.row(old.chain));
  const inLists = () => phone.desk.get().projects.flatMap((project) => project.rows.map((one) => one.key));
  const key = ({ chain }: { chain: string }) => `m:${id}/chat:${chain}`;
  expect(phone.row(old.chain)).toMatchObject({ title: "An old one", archived: true });
  expect([inLists().includes(key(old)), inLists().includes(key(kept))]).toEqual([true, false]);
  expect((await phone.acts.unarchive(old)).words).toMatch(/An old one/);
  expect(phone.row(old.chain)).toMatchObject({ archived: false });
  expect(inLists()).not.toContain(key(old));
  await until("it back there", () => phone.fed(old.chain));
  // Archived while they are looked at, it comes to them.
  await phone.acts.archive(kept);
  await until("it among them", () => inLists().includes(key(kept)));
  phone.view.set({ archived: false });
  expect([inLists().includes(key(old)), phone.row(kept.chain)]).toEqual([true, undefined]);
});

it("lists the transcripts of rounds and agents beside the chats", async () => {
  const chat = await made();
  const chain: string = await there.tell("/round");
  phone.view.set({ agents: true });
  await until("the transcript", () => phone.row(chain));
  expect(phone.row(chain)).toMatchObject({ inside: "round", archived: false });
  expect(phone.row(chat.chain)).toMatchObject({ inside: "" });
  phone.view.set({ agents: false });
  expect(phone.row(chain)).toBeUndefined();
});

it("makes an empty thread of a chat, and archives and brings back both", async () => {
  const lead = await made();
  const thread = await phone.acts.child(lead, "Its thread", false);
  expect(thread.machine).toBe(id);
  await until("the thread", () => phone.row(thread.chain));
  expect([phone.row(thread.chain), phone.acts.about(lead).threads]).toMatchObject([{ title: "Its thread", thread: true }, true]);
  await expect(phone.acts.archive(lead)).rejects.toMatchObject({ ask: { all: "Archive all 2" } });
  expect(phone.row(lead.chain)).toBeDefined();
  const { plan } = (await phone.acts.archiveAsked(lead))!;
  const { words, undo } = await phone.acts.archive(lead, plan, true);
  expect(words).toBe("2 chats archived. The archive keeps them");
  await until("both gone there", () => !phone.fed(lead.chain) && !phone.fed(thread.chain));
  expect((await undo!()).words).toMatch(/and its thread are back$/);
  await until("both back there", () => phone.fed(lead.chain) && phone.fed(thread.chain));
  // A thread at the deepest makes none.
  const under = await phone.acts.child(thread, "", true);
  await until("the thread under it", () => phone.row(under.chain));
  expect([phone.acts.about(lead).noChild, phone.acts.about(under).noChild]).toEqual([null, expect.stringContaining("levels deep")]);
  await expect(phone.acts.child(under, "", false)).rejects.toThrow("levels deep");
  phone.net.lose(`POST /api/sessions/${thread.chain}/detach`);
  expect((await phone.acts.detach(thread)).words).toBe("Its thread is a chat of its own now");
  await until("no thread any more", () => phone.fed(thread.chain)?.threadOf === null);
});

it("forks a chat at its newest finished turn, and never twice", async () => {
  const chat = await made();
  await expect(phone.acts.forkable(chat)).rejects.toThrow("no finished turn");
  await answered(chat);
  const from = await phone.acts.forkable(chat);
  expect(from).toEqual({ turn: 1, newest: true, carry: "ditto", files: null });
  const { chat: fork, words } = await phone.acts.fork(chat, { ...from, results: null, files: false });
  expect(words).toBe("Fork created: your next message continues from that turn");
  await until("the fork", () => phone.row(fork.chain));
  const before = titles();
  phone.net.lose(`POST /api/sessions/${chat.chain}/fork`);
  await expect(phone.acts.fork(chat, { ...from, results: "line", files: false })).rejects.toThrow("it may be done");
  await until("the one its answer was lost of", () => titles() === before + 1);
  await expect(looks.acts.fork(chat, { ...from, results: null, files: false })).rejects.toThrow(/look|view/i);
});

it("forks a chat at an earlier turn", async () => {
  const chat = await made();
  await answered(chat);
  await there.tell(`/say?${chat.chain} and then`);
  expect(await phone.acts.forkable(chat)).toMatchObject({ turn: 2, newest: true });
  const from = await phone.acts.forkable(chat, 1);
  expect(from).toMatchObject({ turn: 1, newest: false });
  const { chat: fork } = await phone.acts.fork(chat, { ...from, results: null, files: false });
  await until("the fork", () => phone.row(fork.chain));
  expect([await there.tell(`/turns?${chat.chain}`), await there.tell(`/turns?${fork.chain}`)]).toEqual([2, 1]);
});

const moves = (chain: string) => `POST /api/memory/sessions/${chain}/move`;
const inFolder = async () => ({ folder: String(await there.tell("/folder")) });
const isIn = (folder: string, chain: string) => until(`the chat in ${folder}`, () => phone.fed(chain)?.cwd === folder);

it("moves a chat to a project once its effects are read, and back", async () => {
  const [chat, to] = [await made(), await inFolder()];
  const from = phone.fed(chat.chain)!.cwd;
  expect((await phone.acts.folders(id, to.folder)).dirs.map((d) => d.name)).toEqual(["within"]);
  const plan = await phone.acts.planMove(chat, to);
  expect([plan.cwd, plan.fromCwd, phone.fed(chat.chain)!.cwd]).toEqual([to.folder, from, from]);
  const { words, undo } = await phone.acts.move(chat, to, plan);
  expect(words).toMatch(new RegExp(`^Moved to ${plan.name}\\.`));
  await isIn(to.folder, chat.chain);
  await until("its project", () => phone.acts.about(chat).targets.some((p) => p.cwd === from));
  expect(phone.acts.about(chat)).toMatchObject({ row: { projectMove: expect.any(String), previousProject: plan.from } });
  expect(phone.acts.about(chat).targets.some((p) => p.cwd === to.folder)).toBe(false);
  await undo!();
  await isIn(from, chat.chain);
});

it("moves nothing on a plan that no longer holds, and says when it cannot know", async () => {
  const [chat, to, other] = [await made(), await inFolder(), await inFolder()];
  const from = phone.fed(chat.chain)!.cwd;
  const plan = await phone.acts.planMove(chat, to);
  await expect(phone.acts.move(chat, other, plan)).rejects.toThrow("Open a fresh preview");
  expect(phone.changed(chat.chain)!.cwd).toBe(from);
  phone.net.lose(moves(chat.chain));
  await expect(phone.acts.move(chat, to, plan)).rejects.toThrow("it may be done");
  await isIn(to.folder, chat.chain);
  await expect(looks.acts.planMove(chat, other)).rejects.toThrow(/look|view/i);
});

it("lets a move wait for a turn at work, and calls it off", async () => {
  const [chat, to] = [await made(), await inFolder()];
  const turn = there.tell("/turn?" + chat.chain);
  await until("the turn at work", () => there.tell("/waits"));
  const plan = await phone.acts.planMove(chat, to);
  expect(plan.waiting).toBe(true);
  const { words, back, undo } = await phone.acts.move(chat, to, plan);
  expect([words, back]).toEqual([expect.stringContaining(plan.name), "Cancel"]);
  await until("the row's own word of it", () => phone.acts.about(chat).row.moveWaits);
  phone.net.lose(moves(chat.chain));
  expect((await undo!()).words).toBe("No move of this chat waits any more");
  await until("no move waiting", () => !phone.acts.about(chat).row.moveWaits);
  await there.tell("/answer");
  await turn;
});

it("moves a chat to a new worktree, back, and to one there is", async () => {
  const { id: chain, folder }: { id: string; folder: string } = await there.tell("/repository");
  const chat = { machine: id, chain };
  await until("the chat", () => phone.row(chain) && looks.row(chain));
  expect([await phone.acts.worktrees(chat), (await phone.acts.copied(chat)).ok]).toEqual([[], true]);
  const to = { name: "level-two", made: true };
  const plan = await phone.acts.planWorktree(chat, to);
  expect(plan).toMatchObject({ goes: [], others: 1, blocked: [], to: { new: true, name: "level-two" } });
  const { words, undo } = await phone.acts.toWorktree(chat, to, plan);
  expect(words).toMatch(/^Moved to .*level-two$/);
  await until("the chat there", () => phone.fed(chain)?.cwd.endsWith("level-two"));
  const [main] = await phone.acts.worktrees(chat);
  expect(main).toMatchObject({ branch: "main" });
  expect((await undo!()).words).toMatch(/^Moved back to repository-/);
  await isIn(folder, chain);
  phone.net.lose(`POST /api/sessions/${chain}/move`);
  const again = { name: "level-three", made: false };
  await expect(phone.acts.toWorktree(chat, again, await phone.acts.planWorktree(chat, again))).rejects.toThrow("it may be done");
  await until("moved all the same", () => phone.fed(chain)?.cwd.endsWith("level-three"));
  await expect(looks.acts.toWorktree(chat, to, plan)).rejects.toThrow(/look|view/i);
});

it("archives a project and brings it back, makes and deletes its Space, and deletes it", async () => {
  const { id: chain }: { id: string } = await there.tell("/repository");
  await until("the chat", () => phone.fed(chain));
  const key = `m:${id}/project:${phone.fed(chain)!.projectId}`;
  const at = await until("its project", () => phone.acts.projects(key)[0]);
  expect(at).toMatchObject({ on: "PC", project: phone.fed(chain)!.projectId, real: true, space: false, back: false, viewOnly: false });
  const listed = () => phone.desk.get().projects.some((project) => project.id === key);

  const over = phone.acts.archiveProject(at);
  expect([listed(), phone.changed(chain)?.shelved]).toEqual([false, true]);
  const { undo } = await over;
  await until("archived there", () => phone.fed(chain)?.shelved);
  expect(listed()).toBe(false);
  expect((await undo!()).words).toMatch(/ is back$/);
  await until("both back", () => listed() && !phone.fed(chain)?.shelved);

  const its = (what: "space" | "back") => phone.acts.projects(key)[0]?.[what];
  expect((await phone.acts.makeSpace(at)).words).toMatch(/'s Space is made$/);
  await until("its Space", () => its("space"));
  expect(await phone.acts.goes(at, "space")).toMatch(/Bring it back as it was/);
  phone.net.lose(`DELETE /api/space/${at.project}`);
  const { undo: again } = await phone.acts.removeSpace(at);
  await until("its Space deleted, and kept", () => !its("space") && its("back"));
  phone.net.lose(`POST /api/space/${at.project}/back`);
  expect((await again!()).words).toMatch(/'s Space is back$/);
  await until("its Space again", () => its("space"));

  await expect(looks.acts.removeProject(at)).rejects.toThrow(/look|view/i);
  expect(looks.row(chain)).toBeDefined();
  expect(await phone.acts.goes(at, "project")).toMatch(/^Every session under it.*cannot be undone\.$/);
  phone.net.lose(`POST /api/memory/projects/${at.project}/delete`);
  await phone.acts.removeProject(at);
  await until("deleted there", () => !phone.fed(chain) && !phone.acts.projects(key).length);
});

it("writes a chat's marks without taking it from the window that writes in it", async () => {
  const chat = await made();
  const line = phone.wire.at(id)!;
  expect(await line.show(chat.chain, true)).toMatchObject({ you: true });
  const refused = await line.request(settings(chat.chain), { method: "PATCH", headers: { "content-type": "application/json", "x-filament-tab": "another" }, body: JSON.stringify({ patch: { display: { pinned: true } } }) });
  expect(JSON.parse(refused.body)).toMatchObject({ readOnly: true });
  await phone.acts.pin(chat, true);
  await until("its pin", () => phone.fed(chat.chain)?.pinned);
  expect(await line.show(chat.chain)).toMatchObject({ you: true });
});
