// What a machine's agents made, asked of it: each answer, and each way it comes to nothing, in the words the page says.
import type { Machine, Reply } from "../../../modules/filament-transport";
import { createMade } from "../../../src/panes/artifact/made";
import { createStore } from "../../../src/store/store";
import { Lost } from "../../../src/wire/line";
import { PC, reply } from "../../wire/machine";

let asked: [string, unknown][];
let answer: (path: string) => Reply;
let shown: () => Promise<{ url: string | null; status: number }>;
const line = {
  request: async (path: string, o?: unknown) => { asked.push([path, o]); return answer(path); },
  page: (name: string, v?: number) => { asked.push([`page ${name} ${v ?? ""}`, undefined]); return shown(); },
};
const made = (shows = true) => createMade({ wire: { at: (id: string) => (id === "pc" ? line : undefined) as never }, machines: createStore<{ all: readonly Machine[] }>({ all: [PC] }), shows });
beforeEach(() => { asked = []; });
const fails = (why: unknown) => () => { throw why; };

it("says where an artifact is shown from, or why it is not", async () => {
  shown = async () => ({ url: "https://10.0.0.2:4889/a/~p.s/", status: 302 });
  expect(await made().address("pc", "a", 2)).toBe("https://10.0.0.2:4889/a/~p.s/");
  expect(asked).toEqual([["page a 2", undefined]]);
  const why = (to: ReturnType<typeof made> = made(), machine = "pc") => to.address(machine, "a").then(() => "", (e: Error) => e.message);
  expect(await why(made(false))).toBe("This phone cannot show it yet. It opens on Main PC.");
  expect(await why(made(), "gone")).toBe("This phone is not paired with that computer any more.");
  const said: [unknown, RegExp][] = [
    [async () => ({ url: null, status: 403 }), /^Main PC does not show it to this phone\.$/], [async () => ({ url: null, status: 0 }), /^Main PC shows its artifacts nowhere this phone reaches/],
    [async () => fails(new Lost("unreachable"))(), /^Main PC does not answer\.$/], [async () => fails(new Lost("trust"))(), /^Another computer answers at Main PC's address\. Nothing was shown\.$/],
    [async () => fails(new Lost("locked"))(), /pair again/], [async () => fails(new Lost("cut"))(), /^Main PC was lost before it answered\.$/],
  ];
  for (const [is, words] of said) {
    shown = is as typeof shown;
    expect(await why()).toMatch(words);
  }
});

it("fetches an artifact as a file by the name its machine gives it, however long it is", async () => {
  answer = () => ({ status: 200, headers: { "content-disposition": `attachment; filename="launch-week.zip"` }, body: "", file: "file:///cache/1" });
  expect(await made().file("pc", "launch-week", 3)).toEqual({ uri: "file:///cache/1", name: "launch-week.zip" });
  expect(asked).toEqual([["/api/artifacts/launch-week/download?v=3", { file: true, limit: 0 }]]);
  answer = () => ({ status: 200, headers: { "content-disposition": `attachment; filename="../../etc/x"` }, body: "", file: "file:///cache/1" });
  expect(await made().file("pc", "launch-week")).toMatchObject({ name: "launch-week.html" });
  answer = () => reply({ error: "No artifact launch-week" }, 404);
  await expect(made().file("pc", "launch-week")).rejects.toThrow("No artifact launch-week");
});

it("finds a drawing by the turn it was made in, which the chat's own list says where that is not known", async () => {
  const place = { machine: "pc", chain: "c" };
  answer = (path) => reply(path.endsWith("/made") ? { made: [{ kind: "artifact", name: "v1" }, { kind: "picture", id: "v1", turn: 4 }] } : { title: "a_curve", code: "<svg/>" });
  expect(await made().drawing(place, "v1", 2)).toEqual({ title: "a_curve", code: "<svg/>" });
  await made().drawing(place, "v1", null);
  await made().drawing(place, "v2", null);
  expect(asked.map(([path]) => path)).toEqual(["/api/sessions/c/turns/2/visuals/v1", "/api/sessions/c/made", "/api/sessions/c/turns/4/visuals/v1", "/api/sessions/c/made", "/api/sessions/c/visuals/v2"]);
  answer = () => ({ status: 502, headers: {}, body: "<html>", file: null });
  await expect(made().drawing(place, "v1", 2)).rejects.toThrow("Main PC answered 502");
});
