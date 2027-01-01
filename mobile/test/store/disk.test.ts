/** @jest-environment node */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { noFiles, openDisk, type Disk, type Known } from "../../src/store/disk";
import { killed, onDisk, type OnDisk } from "./files";

let files: OnDisk;
let disk: Disk;
beforeEach(() => {
  files = onDisk();
  disk = openDisk(files);
});
afterEach(async () => {
  await disk.close();
  rmSync(files.folder, { recursive: true, force: true });
});
const again = async () => {
  await disk.close();
  return (disk = openDisk(files));
};
const row = (id: string, title = id) => ({ id, title });
const known = (more: Partial<Known> = {}): Known => ({ machine: "pc", version: "a.1", at: 5, rows: [row("chat:1"), row("chat:2")], ...more });

it("begins empty, and comes back with what it was told", async () => {
  expect([disk.feeds, disk.words]).toEqual([[], []]);
  const odd = { id: "chat:it's \"odd\"", title: "‘é’ 🙂 \u0000 \ud800 \\ \n", n: 1e21, last: { at: 0.1, none: null, list: [[]] } };
  await disk.feed({ ...known(), rows: [row("chat:1"), odd], gone: [] });
  await disk.feed({ ...known({ machine: "mac", version: "b.7", at: 9 }), gone: "all" });
  await disk.write([{ machine: "pc", chat: "1", kind: "draft", value: { text: odd.title } }]);
  await again();
  expect(disk.feeds.find(({ machine }) => machine === "pc")).toEqual({ machine: "pc", version: "a.1", at: 5, rows: expect.arrayContaining([row("chat:1"), odd]) });
  expect(disk.feeds.find(({ machine }) => machine === "mac")).toMatchObject({ version: "b.7", at: 9 });
  expect(disk.words).toEqual([{ machine: "pc", chat: "1", kind: "draft", value: { text: odd.title } }]);
});

it("writes what moved and leaves the rest, or all of it anew", async () => {
  await disk.feed({ ...known(), gone: [] });
  await disk.feed({ ...known({ version: "a.2", at: 6, rows: [row("chat:2", "new"), row("chat:3")] }), gone: ["chat:1", "chat:9"] });
  await again();
  expect(disk.feeds).toMatchObject([{ version: "a.2", at: 6 }]);
  expect(new Map(disk.feeds[0]!.rows.map((one) => [one.id, one.title]))).toEqual(new Map([["chat:2", "new"], ["chat:3", "chat:3"]]));
  await disk.feed({ ...known({ version: "b.1", rows: [] }), gone: "all" });
  await again();
  expect(disk.feeds).toEqual([{ machine: "pc", version: "b.1", at: 5, rows: [] }]);
});

it("holds a machine's rows and their version as one, wherever the app is killed", async () => {
  const at = (n: number) => ({ ...known({ version: `a.${n}`, at: n, rows: [row("chat:1", `${n}`), row(`chat:n${n}`)] }), gone: n === 3 ? ("all" as const) : [`chat:n${n - 1}`] });
  const kills: OnDisk[] = [];
  await disk.feed(at(1));
  files.before = () => kills.push(killed(files, `kill-${kills.length}`));
  for (const n of [2, 3, 4]) await disk.feed(at(n));
  files.before = null;
  expect(kills).toHaveLength(12);
  const seen = kills.map((kill) => {
    const { feeds, close } = openDisk(kill);
    void close();
    const [feed] = feeds;
    const n = Number(feed!.version.slice(2));
    expect(new Set(feed!.rows.map((one) => `${one.id} ${one.title}`))).toEqual(new Set([`chat:1 ${n}`, `chat:n${n} chat:n${n}`]));
    return n;
  });
  expect([...new Set(seen)]).toEqual([1, 2, 3]);
});

it("keeps what a machine said beside its rows, and what the person set on this phone", async () => {
  await disk.fact("pc", "library", { counts: { skills: 19 } });
  await disk.fact("pc", "library", { counts: { skills: 20 } });
  await disk.set("lists", { open: ["m:pc/chat:1"] });
  await again();
  expect([disk.facts, disk.settings]).toEqual([[{ machine: "pc", name: "library", value: { counts: { skills: 20 } } }], { lists: { open: ["m:pc/chat:1"] } }]);
  await disk.only(["mac"]);
  await again();
  expect([disk.facts, disk.settings]).toEqual([[], { lists: { open: ["m:pc/chat:1"] } }]);
});

it("takes the person's words whole or not at all", async () => {
  await disk.write([{ machine: "pc", chat: "1", kind: "queue", value: ["one"] }]);
  files.fails = new Error("database or disk is full");
  await expect(disk.write([{ machine: "pc", chat: "1", kind: "queue", value: undefined }, { machine: "pc", chat: "1", kind: "sending", value: ["one"] }])).rejects.toThrow("full");
  files.fails = null;
  await again();
  expect(disk.words).toMatchObject([{ kind: "queue", value: ["one"] }]);
  await disk.write([{ machine: "pc", chat: "1", kind: "queue", value: undefined }, { machine: "pc", chat: "1", kind: "sending", value: ["one"] }]);
  await again();
  expect(disk.words).toMatchObject([{ kind: "sending", value: ["one"] }]);
});

describe("a file that is of no use", () => {
  const spoil = async (name: string, text = "This was a database once, and is none now. ".repeat(40)) => {
    await disk.close();
    files.remove(name);
    writeFileSync(join(files.folder, name), text);
    disk = openDisk(files);
  };
  beforeEach(async () => {
    await disk.feed({ ...known(), gone: [] });
    await disk.write([{ machine: "pc", chat: "1", kind: "draft", value: "words" }]);
  });

  it("makes the rows anew, and loses no word with them", async () => {
    await spoil("known.db");
    expect(disk.feeds).toEqual([]);
    expect(disk.words).toMatchObject([{ value: "words" }]);
    await disk.feed({ ...known(), gone: [] });
    expect((await again()).feeds).toHaveLength(1);
  });

  it("does so for rows of another shape", async () => {
    await disk.close();
    const db = files.open("known.db");
    db.execSync("pragma user_version = 9");
    db.closeSync();
    disk = openDisk(files);
    expect(disk.feeds).toEqual([]);
    expect(disk.words).toHaveLength(1);
    await disk.feed({ ...known(), gone: [] });
    expect((await again()).feeds).toHaveLength(1);
  });

  it("throws away the words only where the file is ruined, and runs without them where it does not open", async () => {
    await disk.close();
    const { open } = files;
    files.open = (name) => { if (name === "written.db") throw new Error("unable to open database file"); return open(name); };
    disk = openDisk(files);
    expect([disk.words, disk.whole]).toEqual([[], false]);
    await disk.write([{ machine: "pc", chat: "1", kind: "draft", value: "lost" }]);
    await disk.close();
    files.open = open;
    disk = openDisk(files);
    expect([disk.words, disk.whole]).toMatchObject([[{ value: "words" }], true]);
    await spoil("written.db");
    expect(disk.words).toEqual([]);
    expect(disk.feeds).toHaveLength(1);
    await disk.write([{ machine: "pc", chat: "1", kind: "draft", value: "new" }]);
    expect((await again()).words).toMatchObject([{ value: "new" }]);
  });
});

it("keeps the newest page of the fifty chats opened last", async () => {
  expect(await disk.page("pc", "1")).toBeNull();
  for (let n = 1; n <= 52; n++) await disk.keepPage("pc", `${n}`, { turns: [n] }, n);
  await disk.keepPage("pc", "3", { turns: ["again"] }, 60);
  await again();
  expect(await Promise.all(["1", "2", "3", "4", "52"].map((chat) => disk.page("pc", chat)))).toEqual([null, null, { turns: ["again"] }, { turns: [4] }, { turns: [52] }]);
  expect(await disk.page("mac", "52")).toBeNull();
});

it("forgets every machine but those it is told of", async () => {
  for (const machine of ["pc", "mac"]) {
    await disk.feed({ ...known({ machine }), gone: [] });
    await disk.keepPage(machine, "1", [machine]);
    await disk.write([{ machine, chat: "1", kind: "draft", value: machine }]);
  }
  await disk.write([{ machine: "", chat: "new", kind: "draft", value: "For none yet" }]);
  await disk.only(["mac"]);
  await again();
  expect([disk.feeds, disk.words].map((all) => all.map(({ machine }) => machine).sort())).toEqual([["mac"], ["", "mac"]]);
  expect(disk.feeds[0]!.rows).toHaveLength(2);
  expect([await disk.page("pc", "1"), await disk.page("mac", "1")]).toEqual([null, ["mac"]]);
});

it("keeps nothing where there is no disk, and says so to nobody", async () => {
  const none = openDisk(noFiles);
  await none.feed({ ...known(), gone: "all" });
  await none.write([{ machine: "pc", chat: "1", kind: "draft", value: "x" }]);
  await none.keepPage("pc", "1", []);
  expect([none.feeds, none.words, await none.page("pc", "1")]).toEqual([[], [], null]);
});
