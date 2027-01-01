// The page of the app's own round what an agent made: what it lets out of its frame, and what of that the phone takes.
import { runInNewContext } from "node:vm";
import { artifactIn, drawingFile, drawingIn, heard, linkTo, lookTold } from "../../../src/panes/artifact/frame";

const AT = "https://192.168.1.20:20344/launch-week/~cGFzcw.c2ln/_filament/v/2/";
const looks = { dark: true, still: false };
const says = (says: unknown, by = true) => heard(JSON.stringify({ by, says }));

/** The wrapper's own script, run beside a frame: what it hands on of each message. */
function wrapper(html: string, grows = false) {
  const inside = { postMessage: jest.fn() };
  const frame = { contentWindow: inside, dataset: (grows ? { grows: "1" } : {}) as Record<string, string>, style: {} as Record<string, string> };
  let hear = (_e: { data: unknown; source: unknown }) => {};
  const out: any[] = [];
  const document = { querySelector: () => frame, activeElement: null as unknown };
  const navigator = { userActivation: { isActive: false } };
  const world: Record<string, any> = { document, navigator, addEventListener: (_: string, f: typeof hear) => (hear = f), webkit: { messageHandlers: { filament: { postMessage: (words: string) => out.push(JSON.parse(words)) } } } };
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
