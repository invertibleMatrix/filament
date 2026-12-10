// @ts-check
// The JetBrains plugin of 12-10: Filament's page inside an IDE reads the IDE's profile from its address once
// (src/ui/harness/lib/host-profile.js) — the IDE's kind and name, the project its window holds, what it does in the
// page's place — and asks the IDE through `window.filamentHost.call`; a file the page opens goes there by its whole path
// (panes/pane-data.js `wholePathOf`). No profile, and the page is as it was.
// (fails before: yes — the profile and `wholePathOf` are new)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { hostCall, hostProfileOf, inHostProject } from "../src/ui/harness/lib/host-profile.js";
import { wholePathOf } from "../src/ui/harness/panes/pane-data.js";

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

  test("the project compares as the page compares folders: separators, a trailing one and case aside", () => {
    const p = hostProfileOf(`?host=jetbrains&project=${encodeURIComponent("C:\\w\\App\\")}`);
    assert.equal(inHostProject("c:/w/app", p), true);
    assert.equal(inHostProject("C:\\w\\app-two", p), false);
    assert.equal(inHostProject("anything", hostProfileOf("")), true);
  });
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
