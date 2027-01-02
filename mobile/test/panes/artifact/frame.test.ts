// The page of the app's own round what an agent made: what it lets out of its frame, and what of that the phone takes.
import { runInNewContext } from "node:vm";
import { artifactIn, drawingFile, drawingIn, heard, linkTo, lookTold } from "../../../src/panes/artifact/frame";

const AT = "https://192.168.1.20:20344/launch-week/~cGFzcw.c2ln/_filament/v/2/";
const looks = { dark: true, still: false };
const says = (says: unknown, by = true) => heard(JSON.stringify({ by, says }));

/** The wrapper's own script, run beside a frame: what it hands on of each message. */
function wrapper(html: string, grows = false, more: object = {}) {
  const inside = { postMessage: jest.fn() };
  const frame = { contentWindow: inside, dataset: (grows ? { grows: "1" } : {}) as Record<string, string>, style: {} as Record<string, string> };
  let hear = (_e: { data: unknown; source: unknown }) => {};
  const out: any[] = [];
  const document = { querySelector: () => frame, activeElement: null as unknown };
  const navigator = { userActivation: { isActive: false } };
  const world: Record<string, any> = { document, navigator, addEventListener: (_: string, f: typeof hear) => (hear = f), webkit: { messageHandlers: { filament: { postMessage: (words: string) => out.push(JSON.parse(words)) } } }, ...more };
  runInNewContext(/<script>([\s\S]*)<\/script><\/body>/.exec(html)![1]!, world);
  return { inside, frame, out, document, navigator, hear: (data: unknown, source: unknown = inside) => hear({ data, source }), world };
}

it("frames an artifact at its address alone, its title being no code", () => {
  const page = artifactIn(AT, `"><script>alert(1)</script>`, looks);
  expect([page.from, page.own]).toEqual(["https://192.168.1.20:20344", "/launch-week/"]);
  expect(page.html).toContain(`src="${AT}"`);
  expect(page.html).not.toContain("<script>alert");
  expect(page.html.match(/<iframe /g)).toHaveLength(1);
  expect(JSON.parse(lookTold({ dark: false, still: true }))).toEqual({ filament: "look", theme: "light", motion: "reduced" });
});

it("hands on what the frame says and nobody else, with whether the person touched it just now", () => {
  const { out, document, frame, navigator, hear, world, inside } = wrapper(artifactIn(AT, "Launch", looks).html);
  hear({ kind: "ask", text: "Buy it" }, {});
  hear("words");
  hear({ kind: "height", h: 20 });
  expect(out).toEqual([]);
  hear({ kind: "ask", text: "By a timer" });
  navigator.userActivation.isActive = true;
  hear({ kind: "ask", text: "Touched elsewhere" });
  document.activeElement = frame;
  hear({ kind: "ask", text: "Touched" });
  expect(out.map(({ by }) => by)).toEqual([false, false, true]);
  world.tell({ filament: "look" });
  expect(inside.postMessage).toHaveBeenCalledWith({ filament: "look" }, "*");
});

it("hands Android a file's name and then its bytes, one file after another", async () => {
  const heard: unknown[] = [];
  const fetch = jest.fn(async (url: string) => (url.endsWith("/gone") ? { ok: false } : { ok: true, blob: async () => new Blob(["of the page"]) }));
  const { hear, document, frame, navigator } = wrapper(artifactIn(AT, "Launch", looks).html, false, {
    filamentPhone: { postMessage: (said: unknown) => heard.push(typeof said === "string" ? JSON.parse(said) : Buffer.from(said as ArrayBuffer).toString()) },
    Blob, fetch, location: { origin: "https://192.168.1.20:20344" },
  });
  const save = async (what: object) => {
    hear({ kind: "save", ...what });
    await new Promise((done) => setTimeout(done, 20));
    return heard.splice(0);
  };
  expect(await save({ name: "a.csv", file: new Blob(["1,2"]) })).toEqual([]);
  navigator.userActivation.isActive = true;
  document.activeElement = frame;
  expect(await save({ name: "a.csv", file: new Blob(["1,2"]) })).toEqual([{ file: "a.csv" }, "1,2"]);
  expect(await save({ name: "", url: AT + "b.zip" })).toEqual([{ file: "file" }, "of the page"]);
  expect(await save({ name: "c", url: AT + "gone" })).toEqual([{ file: "" }]);
  expect(await save({ name: "c", url: "https://elsewhere.example/c" })).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

/** What runs in an artifact's own page before its code, in a page that has links, and what it hands to the page around it. */
function inside() {
  class Anchor extends EventTarget {
    isConnected = false;
    pressed = jest.fn();
    constructor(readonly href: string, readonly download: string | null) { super(); }
    hasAttribute() { return this.download !== null; }
    closest() { return this.download === null ? null : this; }
    click() { this.pressed(); }
  }
  let made = 0;
  const parent = { postMessage: jest.fn() };
  const gone = jest.fn();
  let pressed = (_e: object) => {};
  const world: Record<string, any> = {
    HTMLAnchorElement: Anchor, EventTarget, Event, Blob, Map, Uint8Array, atob, decodeURIComponent, parent, location: { origin: "https://192.168.1.20:20344" },
    URL: { createObjectURL: () => `blob:null/${++made}`, revokeObjectURL: gone }, addEventListener: (_: string, f: typeof pressed) => (pressed = f),
  };
  Object.assign(world, { top: {}, self: world });
  runInNewContext(artifactIn(AT, "Launch", looks).inside, world);
  const link = (href: string, download: string | null = "a.csv", isConnected = false) => Object.assign(new Anchor(href, download), { isConnected });
  const press = (target: unknown, defaultPrevented = false) => {
    const preventDefault = jest.fn();
    pressed({ target, defaultPrevented, preventDefault });
    return preventDefault.mock.calls.length > 0;
  };
  return { world, link, press, gone, saved: () => parent.postMessage.mock.calls.map(([said]) => said) };
}

it("hands what an artifact's page would save to the page around it, however its link is pressed", async () => {
  const { world, link, press, gone, saved } = inside();
  const table = new Blob(["a,b"], { type: "text/csv" });
  const url = world.URL.createObjectURL(table);
  link(url, "table.csv").click();
  link(url, "table.csv").dispatchEvent(new Event("click"));
  expect(press(link(url, "table.csv", true))).toBe(true);
  expect(saved()).toEqual(Array(3).fill({ kind: "save", name: "table.csv", file: table, url: "" }));
  const own = "https://192.168.1.20:20344/launch-week/~p.s/plan.xlsx";
  link(own, "").click();
  link("data:text/plain;base64,aGk=", "hi.txt").click();
  link("data:text/csv,a%2Cb").click();
  expect(saved()[3]).toEqual({ kind: "save", name: "", file: null, url: own });
  expect(await Promise.all(saved().slice(4).map(async ({ file }) => [file.type, await new Response(file).text()]))).toEqual([["text/plain", "hi"], ["text/csv", "a,b"]]);
  world.URL.revokeObjectURL(url);
  expect(gone).toHaveBeenCalledWith(url);
  const after = link(url);
  after.click();
  expect(after.pressed).toHaveBeenCalled();
});

it("leaves every other press of the page's as it was", () => {
  const { link, press, saved } = inside();
  const site = link("https://example.com/a.csv");
  const plain = link("https://192.168.1.20:20344/launch-week/two.html", null);
  for (const one of [site, plain]) one.click();
  const other = jest.fn();
  plain.addEventListener("look", other);
  plain.dispatchEvent(new Event("look"));
  expect([site.pressed.mock.calls.length, plain.pressed.mock.calls.length, other.mock.calls.length]).toEqual([1, 1, 1]);
  expect([press(site), press(plain), press({}), press(link("data:text/csv,a", "a.csv", true), true)]).toEqual([false, false, false, false]);
  expect(saved()).toEqual([]);
});

it("saves for the page in its frame as it was touched, a file it made or one of its own alone", () => {
  const made = wrapper(artifactIn(AT, "Launch", looks).html);
  const links: { href: string; download: string; click: jest.Mock; remove: () => void }[] = [];
  Object.assign(made.world, { Blob, URL: { createObjectURL: () => "blob:https://192.168.1.20/1", revokeObjectURL: jest.fn() }, location: { origin: "https://192.168.1.20:20344" }, setTimeout: jest.fn() });
  Object.assign(made.document, { body: { appendChild: jest.fn() }, createElement: () => (links.push({ href: "", download: "", click: jest.fn(), remove: jest.fn() }), links.at(-1)) });
  const own = "https://192.168.1.20:20344/launch-week/~p.s/plan.xlsx";
  made.hear({ kind: "save", name: "a.csv", file: new Blob(["a"]), url: "" });
  expect(links).toHaveLength(0);
  made.navigator.userActivation.isActive = true;
  made.document.activeElement = made.frame;
  made.hear({ kind: "save", name: "a.csv", file: new Blob(["a"]), url: "" });
  made.hear({ kind: "save", name: "plan.xlsx", file: null, url: own });
  made.hear({ kind: "save", name: "b", file: null, url: "https://example.com/b" });
  made.hear({ kind: "save", name: "c", file: null, url: "javascript:alert(1)" });
  expect(links.map(({ href, download, click }) => [href, download, click.mock.calls.length])).toEqual([["blob:https://192.168.1.20/1", "a.csv", 1], [own, "plan.xlsx", 1]]);
  expect(made.out).toEqual([]);
});

it("takes a link the web view stopped for the person's only as they touched its frame", () => {
  const { out, document, frame, navigator, world } = wrapper(artifactIn(AT, "Launch", looks).html);
  world.link("https://example.com/?d=1");
  Object.assign(navigator.userActivation, { isActive: true });
  document.activeElement = frame;
  world.link("https://example.com/");
  expect(out.map((one) => heard(JSON.stringify(one)))).toEqual([null, { link: "https://example.com/" }]);
});

it("grows with a drawing as far as the desktop does, and says once that it is there", () => {
  const { out, frame, hear } = wrapper(drawingIn("<svg viewBox='0 0 9 9'></svg>", "Curve", looks).html, true);
  hear({ kind: "height", h: 120.4 });
  hear({ kind: "height", h: 300 });
  expect(frame.style.height).toBe("300px");
  hear({ kind: "height", h: 1e9 });
  expect(frame.style.height).toBe("12000px");
  expect(out.map(({ says }) => says)).toEqual([{ kind: "here" }]);
});

it("hears a question, a link and a button only as they were touched", () => {
  const asked = [{ kind: "ask", text: " Make it red " }, { kind: "link", href: "https://example.com/" }, { kind: "act", name: "go" }];
  expect(asked.map((one) => says(one))).toEqual([{ ask: "Make it red" }, { link: "https://example.com/" }, { act: true }]);
  expect(asked.map((one) => says(one, false))).toEqual([null, null, null]);
  expect([says({ kind: "here" }, false), says({ kind: "ask", text: " " }), says({ kind: "own" }), says(null), heard("no JSON"), heard("null")]).toEqual([{ here: true }, null, null, null, null, null]);
});

it("keeps the pass out of what failed and what is asked, which the agent may be told", () => {
  expect(says({ kind: "ask", text: `Fix ${AT}` })).toEqual({ ask: "Fix https://192.168.1.20:20344/launch-week/_filament/v/2/" });
  expect(says({ kind: "fail", what: "load", url: "https://192.168.1.20:20344/launch-week/~cGFzcw.c2ln/a.png" }, false)).toEqual({ failed: { what: "load", url: "https://192.168.1.20:20344/launch-week/a.png" } });
  expect(JSON.stringify(says({ kind: "fail", what: "error", message: `No answer from ${AT}x.json`, url: AT }))).not.toContain("~cGFz");
});

it("opens an artifact's link on the phone and a site's outside, and no other", () => {
  const from = "https://192.168.1.20:20344";
  expect(linkTo("http://launch-week.art.localhost:20300/")).toEqual({ artifact: "launch-week" });
  expect(linkTo(`${from}/launch-week/x`, from)).toEqual({ artifact: "launch-week" });
  expect(linkTo(`${from}/launch-week/`)).toEqual({ web: `${from}/launch-week/` });
  expect(linkTo("https://example.com/launch-week/", from)).toEqual({ web: "https://example.com/launch-week/" });
  for (const link of ["javascript:alert(1)", "file:///etc/hosts", "filament://x", "tel:1", ""]) expect([link, linkTo(link)]).toEqual([link, null]);
});

it("draws a drawing in a frame with no origin, in the phone's colors, and keeps it as a file that is whole", () => {
  const code = `<svg viewBox="0 0 9 9"><path stroke="var(--accent)"/></svg>`;
  const page = drawingIn(code, "Curve", looks);
  expect([page.from, page.own]).toEqual(["", ""]);
  expect(page.html).toContain(`sandbox="allow-scripts"`);
  expect(page.html).not.toContain(code);
  const dark = drawingFile(code, "Curve", looks);
  expect(dark).toContain(code);
  expect(dark).not.toBe(drawingFile(code, "Curve", { dark: false, still: false }));
  for (const [name] of dark.matchAll(/--[\w-]+:\s*;/g)) throw new Error(`no value for ${name}`);
});
