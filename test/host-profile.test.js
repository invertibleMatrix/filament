// @ts-check
// The JetBrains plugin of 12-10: Filament's page inside an IDE reads the IDE's profile from its address once
// (src/ui/harness/lib/host-profile.js) — the IDE's kind and name, the project its window holds, what it does in the
// page's place — and asks the IDE through `window.filamentHost.call`; a file the page opens goes there by its whole path
// (panes/pane-data.js `wholePathOf`). No profile, and the page is as it was.
// (fails before: yes — the profile and `wholePathOf` are new)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { COMPOSE_MAX, attentionInHost, composedIn, confirmHostProject, hostCall, hostFolder, hostProfileOf } from "../src/ui/harness/lib/host-profile.js";
import { wholePathOf } from "../src/ui/harness/panes/pane-data.js";
import { lookOf, lookVars } from "../src/ui/harness/lib/host-look.js";

describe("the host's profile", () => {
  test("an address that names no host is no profile: the page as it always was", () => {
    for (const search of ["", "?pane=changes", "?host=", "?host=Jet Brains&provides=files", "?provides=files&project=C:\\w"]) {
      const p = hostProfileOf(search);
      assert.equal(p.host, "", search);
      assert.equal(p.project, "", search);
      assert.equal(p.has("files"), false, search);
    }
  });

  test("an IDE's profile: its kind, its own name, its project and only what the page knows it may provide", () => {
    const p = hostProfileOf(`?host=jetbrains&name=IntelliJ%20IDEA&project=${encodeURIComponent("C:\\w\\app")}&provides=files,eval,terminal`);
    assert.equal(p.host, "jetbrains");
    assert.equal(p.name, "IntelliJ IDEA");
    assert.equal(p.project, "C:\\w\\app");
    assert.equal(p.has("files"), true);
    assert.equal(p.has("terminal"), true);
    assert.equal(p.has("eval"), false);
    assert.equal(p.has("diff"), false);
  });

  test("a name it would show as something else is the kind's", () => {
    assert.equal(hostProfileOf("?host=jetbrains&name=%3Cb%3ERider%3C%2Fb%3E").name, "jetbrains");
    assert.equal(hostProfileOf("?host=jetbrains").name, "jetbrains");
    assert.equal(hostProfileOf("?host=jetbrains&name=Rider").name, "Rider");
  });

  // (fails before: yes — a link in a chat's words that carried `?host=…&project=<any folder>` opened a chat there, and
  // made that folder every new chat's)
  test("the address's project counts only once the server knows the project it stands in", async () => {
    const at = (/** @type {string} */ folder) => hostProfileOf(`?host=jetbrains&project=${encodeURIComponent(folder)}`);
    /** @type {any[]} */
    const asked = [];
    const api = async (/** @type {string} */ path, /** @type {any} */ init) => {
      asked.push([path, init.body.paths]);
      const folder = init.body.paths[0];
      if (folder === "C:\\down") throw new Error("Filament went");
      return { projects: [folder === "C:\\w\\app-wt" ? { id: "p1", cwd: "C:\\w\\app", name: "app", known: true } : { id: "p9", cwd: folder, name: "x", known: false }] };
    };
    const ide = at("C:\\w\\app-wt");
    assert.equal(hostFolder(ide), "", "not before the server said");
    assert.deepEqual(await confirmHostProject(api, ide), { id: "p1", name: "app", cwd: "C:\\w\\app" }, "a worktree's folder stands in its main folder's project");
    assert.equal(hostFolder(ide), "C:\\w\\app-wt", "the IDE's folder as it is");
    await confirmHostProject(api, ide);
    assert.equal(asked.length, 1, "asked once a page");
    assert.deepEqual(asked[0], ["/memory/projects/of", ["C:\\w\\app-wt"]]);
    const linked = at("C:\\Users\\me\\secrets");
    assert.equal(await confirmHostProject(api, linked), null, "a folder no known project holds");
    assert.equal(hostFolder(linked), "");
    assert.equal(await confirmHostProject(api, hostProfileOf("")), null, "no host: nothing asked");
    assert.equal(asked.length, 2);
    const down = at("C:\\down");
    await assert.rejects(confirmHostProject(api, down));
    await assert.rejects(confirmHostProject(api, down), "a failure is asked again");
    assert.equal(asked.length, 4);
  });
});

// (fails before: yes — the page inside an IDE wore Filament's own colours and fonts, whatever the IDE's theme)
describe("the host's look", () => {
  const sent = {
    dark: true,
    colors: { background: "#2B2D30", panel: "#1e1f22", input: "#2b2d30", text: "#dfe1e5", muted: "#868a91", line: "#393b40", accent: "#3574f0", selection: "#2e436e", error: "#db5c5c", warning: "#f2c55c" },
    font: { family: "Inter", size: 13 },
    code: { family: "JetBrains Mono", size: 13.4 },
  };

  test("the address carries it, and the page takes only what holds", () => {
    const p = hostProfileOf(`?host=jetbrains&look=${encodeURIComponent(JSON.stringify(sent))}`);
    const look = lookOf(p.look);
    assert.equal(look?.dark, true);
    assert.equal(look?.colors.background, "#2b2d30", "lower case");
    assert.deepEqual([look?.font, look?.code], [{ family: "Inter", size: 13 }, { family: "JetBrains Mono", size: 13 }]);
    assert.equal(hostProfileOf(`?look=${encodeURIComponent(JSON.stringify(sent))}`).look, null, "no host, no look");
    assert.equal(hostProfileOf("?host=jetbrains&look=%7Bnot%20json").look, null);
    assert.equal(hostProfileOf("?host=jetbrains&look=%7Bnot%20json").host, "jetbrains", "a broken look leaves the rest");
    for (const bad of [null, "dark", { colors: {} }, { dark: "yes" }]) assert.equal(lookOf(bad), null, JSON.stringify(bad));
    const odd = lookOf({ dark: false, colors: { text: "red", line: "#12345", accent: "#11223344", background: "url(x)" }, font: { family: '"; } body { x', size: 400 }, code: { family: ".AppleSystemUIFont", size: 12 } });
    assert.deepEqual(odd?.colors, { accent: "#11223344" }, "a colour that is no #rrggbb(aa) is left out");
    assert.equal(odd?.font, null, "no family CSS could name, no size it would take");
    assert.deepEqual(odd?.code, { family: "", size: 12 }, "a family the system names by a dot is none; its size holds");
  });

  test("its colours stand in for the sheet's, the tones made from its words' colour, its fonts named first", () => {
    const v = lookVars(/** @type {any} */ (lookOf(sent)));
    assert.equal(v["--color-background"], "#2b2d30");
    assert.equal(v["--color-sidebar"], "#2b2d30");
    assert.equal(v["--color-panel"], "#1e1f22");
    assert.equal(v["--color-input"], "#2b2d30");
    assert.equal(v["--color-foreground"], "#dfe1e5");
    assert.equal(v["--color-foreground-subtle"], "#868a91");
    assert.equal(v["--color-foreground-subtlest"], "color-mix(in oklab, #dfe1e5 30%, transparent)");
    assert.equal(v["--color-border"], "#393b40");
    assert.equal(v["--color-sys-blue"], "#3574f0");
    assert.equal(v["--color-selected"], "#2e436e");
    assert.equal(v["--color-destructive"], "#db5c5c");
    assert.equal(v["--color-warning"], "#f2c55c");
    assert.match(v["--font"], /^"Inter", /);
    assert.match(v["--mono"], /^"JetBrains Mono", /);
    const bare = lookVars(/** @type {any} */ (lookOf({ dark: false, colors: { background: "#ffffff" } })));
    assert.deepEqual(Object.keys(bare).sort(), ["--color-background", "--color-header", "--color-panel", "--color-popover-header", "--color-sidebar", "--color-tab", "--color-tab-active", "--color-window"], "what it leaves out keeps Filament's");
  });
});

// (fails before: yes — the IDE's tool window said nothing while a chat of its project waited for the person)
test("what needs the person is told to the host as it moves, again once the host's bridge comes with the page's load", async () => {
  const ide = hostProfileOf("?host=jetbrains");
  /** @type {Record<string, () => void>} */
  const heard = {};
  /** @type {number[]} */
  const told = [];
  let answers = true;
  const w = /** @type {any} */ ({ addEventListener: (/** @type {string} */ t, /** @type {() => void} */ f) => (heard[t] = f) });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  attentionInHost(2, w, ide);
  assert.equal(told.length, 0, "no bridge yet: nothing to tell");
  w.filamentHost = {
    call: async (/** @type {string} */ op, /** @type {any} */ a) => {
      if (op === "attention") told.push(a.needs);
      if (!answers) throw new Error("the IDE's page went");
      return true;
    },
  };
  heard.filamenthost();
  await settle();
  assert.deepEqual(told, [2], "the bridge came with the load: told");
  attentionInHost(2, w, ide);
  attentionInHost(0, w, ide);
  await settle();
  assert.deepEqual(told, [2, 0], "only as it moves");
  answers = false;
  attentionInHost(1, w, ide);
  await settle();
  attentionInHost(1, w, ide);
  await settle();
  assert.deepEqual(told, [2, 0, 1, 1], "a call that went unanswered is made again");
  const before = told.length;
  attentionInHost(5, w, hostProfileOf(""));
  await settle();
  assert.equal(told.length, before, "no host: nothing told");
});

// (fails before: yes — the IDE's Ask Filament and Fix with Filament had no way into the message box)
test("the words a host sends for the message box are taken whole, and only as words that fit", () => {
  assert.equal(composedIn({ compose: "`src/a.kt`, line 3:\n```kt\nval x = 1\n```\n" }), "`src/a.kt`, line 3:\n```kt\nval x = 1\n```\n");
  for (const bad of [null, {}, { compose: 5 }, { compose: "  \n" }, { compose: "x".repeat(COMPOSE_MAX + 1) }, { look: { dark: true } }]) assert.equal(composedIn(bad), "", JSON.stringify(bad)?.slice(0, 40));
});

describe("a call to the host", () => {
  test("no host answers here: null, and the page does it itself", async () => {
    assert.equal(await hostCall("openFile", { path: "C:/w/a.js" }, {}), null);
  });

  test("the host's answer; its own no; a call that failed is null", async () => {
    /** @type {any[]} */
    const asked = [];
    const w = { filamentHost: { call: async (/** @type {string} */ op, /** @type {any} */ args) => (asked.push([op, args]), op === "openFile" ? args.path !== "C:/w/gone.js" : undefined) } };
    assert.equal(await hostCall("openFile", { path: "C:/w/a.js", line: 3 }, w), true);
    assert.equal(await hostCall("openFile", { path: "C:/w/gone.js" }, w), false);
    // An answer of nothing is a call taken.
    assert.equal(await hostCall("notify", {}, w), true);
    assert.deepEqual(asked[0], ["openFile", { path: "C:/w/a.js", line: 3 }]);
    const failing = { filamentHost: { call: async () => { throw new Error("This IDE does not do that"); } } };
    assert.equal(await hostCall("showDiff", {}, failing), null);
  });
});

test("a file's whole path, from its folder and its path there", () => {
  assert.equal(wholePathOf({ cwd: "C:\\w\\app", path: "src/a.js" }), "C:/w/app/src/a.js");
  assert.equal(wholePathOf({ cwd: "C:/w/app/", path: "src\\a.js" }), "C:/w/app/src/a.js");
  assert.equal(wholePathOf({ cwd: "C:/", path: "top.txt" }), "C:/top.txt");
  assert.equal(wholePathOf({ cwd: "/", path: "etc/hosts" }), "/etc/hosts");
  assert.equal(wholePathOf({ cwd: "C:/w/app", path: "D:/other/b.js" }), "D:/other/b.js");
  assert.equal(wholePathOf({ cwd: "", path: "a.js" }), "a.js");
});
