import { createLists, type About } from "../../src/composer/lists";
import { tokenAt } from "../../src/composer/typed";
import { sampleTyped } from "../../src/sample/typed";

const ROWS = [{ id: "chat:c1", chain: "c1", title: "Landing page" }, { id: "chat:c2", chain: "c2", title: "Touch controls" }];
const ABOUT: About = { chain: "c", folder: "/w/app", run: "", memory: true, cards: [{ tag: "qa", name: "Quality" }], finds: (words) => words === "opus" };
let asked: string[] = [];
let slow: Record<string, number> = {};
let lists: ReturnType<typeof createLists>;
const make = (more: Partial<About> = {}) => {
  lists = createLists({ about: () => ({ ...ABOUT, ...more }), now: () => Date.now(), ask: async (path) => {
    asked.push(path);
    await new Promise((done) => setTimeout(done, slow[path.split("?")[0]!] ?? 0));
    if (path.includes("/agent-commands")) return { agent: "Claude Code", commands: [{ name: "review", description: "Reads the change" }] };
    const said = sampleTyped(`/api${path}`, ROWS as never);
    if (!said) throw new Error("No.");
    return said;
  } });
};
beforeEach(() => { jest.useFakeTimers(); asked = []; slow = {}; make(); });
afterEach(() => jest.useRealTimers());
const type = async (text: string, ms = 200) => { lists.look(tokenAt(text, text.length)); await jest.advanceTimersByTimeAsync(ms); };
const open = () => lists.now.get().open;
const labels = () => open()?.rows.map(({ label }) => label);

it("lists the commands at a slash in their groups, asked for once, with the way to the model", async () => {
  await type("/");
  expect(open()).toMatchObject({ sign: "/", title: "Commands", searching: false });
  expect(labels()).toEqual(expect.arrayContaining(["/btw <question>", "/plan <words>", "/compact", "Change the model…"]));
  await type("/pla");
  expect(labels()).toEqual(["/plan <words>"]);
  await type("/opus");
  expect(open()!.rows).toMatchObject([{ kind: "model", picker: "opus" }]);
  // The page's own are not offered where no page is.
  for (const own of ["/craft", "/compaction"]) {
    await type(own);
    expect(labels()).toEqual([]);
  }
  await type("/zzz");
  expect(open()).toMatchObject({ rows: [], none: "No matching commands" });
  expect(asked).toEqual(["/commands"]);
});

it("puts a coding agent's own commands first", async () => {
  make({ run: "r7" });
  await type("/re");
  expect(open()!.rows[0]).toMatchObject({ section: "Claude Code's commands", insert: "/review " });
  expect(asked).toEqual(["/commands", "/runs/r7/agent-commands"]);
});

it("finds agents at once, then chats and files, neither waiting for the other", async () => {
  slow = { "/files/mentions": 1000 };
  await type("Ask @");
  expect(labels()).toEqual(["Quality", "Landing page", "Touch controls"]);
  await type("Ask @p");
  expect(open()).toMatchObject({ searching: true });
  expect(labels()).toEqual(["Landing page"]);
  await jest.advanceTimersByTimeAsync(1000);
  expect(open()!.searching).toBe(false);
  expect(labels()).toEqual(expect.arrayContaining(["Landing page", "PLAN.md"]));
});

it("offers agents at the head of a message too, where one is whom it is for", async () => {
  await type("@q");
  expect(labels()).toEqual(["Quality"]);
  expect(open()).toMatchObject({ title: "Agents, chats and files" });
});

it("asks once the finger rests, and answers the last word alone", async () => {
  slow = { "/memory/sessions": 400 };
  await type("#t", 200);
  await type("#to", 50);
  await type("#tou", 50);
  await jest.advanceTimersByTimeAsync(1000);
  expect(asked).toEqual(["/memory/sessions?limit=20&q=t", "/memory/sessions?limit=20&q=tou"]);
  expect(labels()).toEqual(["Touch controls"]);
});

it("carries the lines typed after a path, and lists the names of the code", async () => {
  await type("see @fire.js#L10-20");
  expect(open()!.rows).toMatchObject([{ insert: "@src/game/fire.js#L10-20 " }]);
  await type("see @#");
  expect(open()).toMatchObject({ rows: [], none: "Type a name: the project's names its language servers know" });
  await type("see @#firest");
  expect(open()!.rows).toMatchObject([{ insert: "@src/game/fire.js#L12-48 " }]);
});

it("shows skills, and nothing over a price or a variable", async () => {
  await type("it costs $5");
  expect([open(), asked]).toEqual([null, []]);
  await type("use $");
  expect(labels()).toEqual(["$frontend-design", "$release-notes", "$pixel-art", "$playtest", "$figma:read-design"]);
  await type("use $PATH");
  expect(open()).toBeNull();
  expect(asked).toEqual([`/skills?place=${encodeURIComponent("chat:c")}`]);
});

it("stays closed for the word it was closed on, and opens on the next", async () => {
  await type("/");
  lists.close();
  await type("/pl");
  expect(open()).toBeNull();
  await type("/pl ");
  await type("/pl @");
  expect(open()!.sign).toBe("@");
});

it("says so where its machine does not answer, and asks again", async () => {
  const was = lists;
  lists = createLists({ about: () => ABOUT, ask: async (path) => { asked.push(path); throw new Error("PC does not answer"); } });
  await type("#x");
  expect(open()).toMatchObject({ rows: [], none: "No past chats match" });
  await type("$");
  await type("$");
  expect(asked.filter((path) => path.startsWith("/skills"))).toHaveLength(2);
  lists = was;
});
