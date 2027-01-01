// @ts-check
// Settings › Machines in Chrome, in the frame Settings draws it in: the list and the one picked beside it, each scrolled
// by itself, or one of the two on a narrow page; nothing past its width, a machine's name however long; and the sheet a
// link starts on, over all of it.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SEARCH_ROWS } from "../src/ui/harness/settings/machine-words.js";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { HARNESS_SHEETS } from "./helpers/page-source.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
${HARNESS_SHEETS}
<link rel="stylesheet" href="/ui/harness/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
<link rel="stylesheet" href="/ui/harness/parts.css">
<body class="harness"><div class="app-shell"><main style="position:relative;flex:1;min-width:0">
  <div class="settings"><div class="settings-main is-full"><div class="settings-body"></div></div></div></main></div>
<script type="module">
  import { renderMachines } from "/ui/harness/settings/machines.js";
  import { lightRow } from "/ui/harness/settings/search.js";
  const name = "Studio".repeat(18);
  window.el = selector => document.querySelector(selector);
  window.all = selector => [...document.querySelectorAll(selector)];
  window.shows = selector => !!el(selector)?.getClientRects().length;
  window.pick = key => el('.mch-it[data-pick="' + key + '"]').click();
  window.as = label => all(".mch-as button").find(b => b.textContent === label).click();
  /** What runs past the page's width or its own, by its class: a name in the list and an address are cut short, with …. */
  window.over = () => {
    const at = el(".mch").getBoundingClientRect();
    return all(".mch-bar *, .mch-list, .mch-list *, .mch-det, .mch-det *").filter(n => n.getClientRects().length && !n.closest("svg")).filter(n => {
      const box = n.getBoundingClientRect();
      return box.right > at.right + 1 || box.left < at.left - 1 || (n.clientWidth && n.scrollWidth > n.clientWidth + 1 && !n.matches(".mch-nm, .mch-st, .cset-code"));
    }).map(n => n.getAttribute("class") || n.localName);
  };
  window.calls = [];
  const studio = { id: "one", name, scope: "full", machine: "studio" };
  const agents = { id: "two", name: "Worker", scope: "agent", of: "one", grants: { agents: true }, copies: { count: 2, bytes: 3e9, folder: "C:/Users/Someone/AppData/Local/Filament/copies/studio" } };
  const browsers = Array.from({ length: 8 }, (_, i) => ({ id: "b" + i, name: "Browser " + i, scope: "full", kind: "browser" }));
  const row = { id: "studio", name, on: true, models: false, full: false, kept: true, ready: true, words: null, agents: [{ name: "Claude Code", state: "in", who: null }, { name: "Codex", state: "out", who: null }] };
  const said = async () => ({});
  const leaf = { type: "boolean", default: false, description: "" };
  /** The page drawn anew, opened on \`start\`; \`reader\`: the device it is read by, where it is another machine's. */
  const draw = (start = null, reader = null) => renderMachines(el(".settings-body"), { start }, {
    bus: () => () => {},
    desk: { hidden: () => new Set(), move: async () => ({ ok: true }) },
    app: {
      machineMap: async () => ({ here: { name: "Workstation" }, nodes: [{ id: "studio", name, outgoing: { state: "online", access: "full", grants: ["agents"] } }] }),
      agentMachines: async () => ({ machines: [row] }),
      addMachine() {}, sshSetup: said, agentsOn: said, agentsModels: said, agentsFull: said, browserOn: said, copyKeys: said, openOn: async () => true,
    },
    api: async (route, init) => {
      if (init?.method) calls.push([init.method, route]);
      if (route === "/remote/pair") return { id: "p1", code: "ABCD-EFGH", expiresAt: Date.now() + 300000, links: ["https://studio.local/ui/pair.html#code=ABCD-EFGH"] };
      if (route === "/state") return { machine: { name: "Workstation" }, ...(reader ? { viewer: "remote", device: reader } : { viewer: "local", ownerless: { count: 0, refused: true } }), config: { server: { lan: { enabled: true, port: 20343 }, tailscale: { serve: true } } } };
      if (route === "/schema") return { config: { server: { lan: { enabled: leaf, port: { ...leaf, type: "number", default: 20345 } }, link: { enabled: leaf, port: { ...leaf, type: "number", default: 20348 }, outsidePort: { ...leaf, type: "number", default: 0 }, name: { ...leaf, type: "string", default: "" } }, tailscale: { serve: leaf, trustOwnLogin: leaf }, awake: { ...leaf, type: "enum", default: "power" }, same: { settings: { ...leaf, default: true }, memories: { ...leaf, default: true } } }, ui: { desk: { overload: leaf } } } };
      if (route === "/remote/lan") return { listening: { port: 20343 }, addresses: ["https://workstation-in-the-back-office.local:20343", "https://192.168.0.7:20343"], fingerprint: "AB:".repeat(31) + "CD", platform: "win32", firewall: { fix: true, words: "Windows Firewall keeps other machines on this network from reaching Filament." } };
      if (route === "/remote/link") return { on: false, listening: 0, outside: 0, address: "", open: false, behind: "", words: "", reachedAt: 0 };
      if (route === "/remote/tailscale") return { installed: true, running: true, name: "workstation.tail1234.ts.net", address: "https://workstation.tail1234.ts.net", https: true };
      if (route === "/group") return { machines: [{ mark: "s", id: "studio", name, kind: "desktop", role: "own", by: [{ here: true }], brought: [], memories: { at: 1, words: "" }, settings: { at: 1, words: "" } }] };
      if (route === "/push") return { key: null, phones: [{ device: "b0", name, team: "ABCDE12345", wants: { needs: true, finished: true }, at: 1 }] };
      if (route === "/remote/devices/two") return { device: Object.assign(agents, { grants: { ...agents.grants, ...init.body.grants } }) };
      if (route === "/remote/devices") return { devices: [studio, agents, ...browsers] };
      return { config: {} };
    }
  });
  /** A result of Settings' search opened, as settings/page.js does it: the words of the row lit, and whether they are in sight. */
  window.found = async (row, { letIn = true, reader = null } = {}) => {
    agents.grants = { ...agents.grants, agents: letIn };
    draw(row.start, reader);
    lightRow(el(".settings-body"), { section: "machines", ...row });
    for (const until = Date.now() + 3000; Date.now() < until; await new Promise(r => setTimeout(r, 25))) {
      const box = el(".is-lit")?.getBoundingClientRect();
      if (box) return [el(".is-lit").textContent, box.height > 0 && box.top >= 0 && box.bottom <= innerHeight];
    }
    return null;
  };
  draw();
</script>`;

describe("Machines in Chrome", { skip: chromeSkip }, () => {
  const { page, send, press } = chromePage(html, "!!document.querySelector('.mch-it[data-pick=\"studio\"]')");
  /** @param {number} width @param {number} [height] */
  const sized = (width, height = 864) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  /** Which of the list, the details and the way back to the list are in sight. */
  const sight = () => page("[shows('.mch-list'), shows('.mch-det'), shows('.mch-back')]");

  test("a narrow page shows the list alone until one is picked, then its details with the way back; a wide one both, side by side", async () => {
    await sized(480);
    assert.deepEqual(await sight(), [true, false, false]);
    await page("pick('studio')");
    assert.deepEqual(await sight(), [false, true, true]);
    assert.equal(await page("el('.mch-in').dataset.of"), "studio");
    assert.equal(await page("el('.mch-back').textContent"), "All machines");
    await page("el('.mch-back').click()");
    assert.deepEqual(await sight(), [true, false, false]);

    // Down moves along the list alone there: a pick would take the list away.
    await page("el('.mch-it').focus()");
    await press("ArrowDown");
    assert.deepEqual([await sight(), await page("[...document.querySelectorAll('.mch-it')].indexOf(document.activeElement)")], [[true, false, false], 1]);

    await page("pick('studio')");
    for (const [width, both] of /** @type {[number, boolean][]} */ ([[1360, true], [640, true], [639, false], [320, false]])) {
      await sized(width);
      assert.deepEqual(await sight(), [both, true, !both], `at ${width}`);
    }
    await sized(1360);
    assert.deepEqual(await page("(() => { const list = el('.mch-list').getBoundingClientRect(), det = el('.mch-det').getBoundingClientRect(); return [list.width, list.right <= det.left, det.right === innerWidth]; })()"), [292, true, true]);
  });

  test("nothing runs past the page's width, wide or narrow, a machine's name however long: the list, and its details with what opens in them", async () => {
    /** What runs past, by where: every width read before any is judged. @type {Record<string, string[]>} */
    const past = {};
    for (const width of [1360, 900, 640, 480, 320]) {
      await sized(width);
      for (const key of ["here", "studio", "device:b0"]) {
        await page(`pick(${JSON.stringify(key)}); all(".mch-fold[aria-expanded='false']").forEach(b => b.isConnected && b.click())`);
        const [fits, over] = await page("[document.documentElement.scrollWidth <= innerWidth, over()]");
        assert.equal(fits, true, `${key} at ${width}`);
        if (!key.startsWith("device:")) assert.ok(await page("shows('.mch-more')"), `${key}'s rows opened`);
        if (over.length) past[`${key} at ${width}`] = over;
      }
      await page("el('.mch-back').click()");
      const over = await page("over()");
      if (over.length) past[`the list at ${width}`] = over;
    }
    assert.deepEqual(past, {});
  });

  test("the map takes the page whole and fits it; a narrow page has no room for one, and shows the list in its place", async () => {
    await sized(1360);
    await page("as('Map')");
    assert.deepEqual(await page("[shows('.mch-map'), shows('.mch-list'), el('.mch-map').scrollWidth <= el('.mch-map').clientWidth, el('.mnet-grid').scrollWidth <= el('.mnet-grid').clientWidth]"), [true, false, true, true]);
    await sized(480);
    assert.deepEqual(await page("[shows('.mch-map'), shows('.mch-list')]"), [false, true]);
  });

  test("the list and the details each scroll by themselves, the page never; a switch pressed keeps the focus, and the details their place", async () => {
    await sized(1360, 420);
    await page("pick('studio')");
    assert.deepEqual(await page(`(() => {
      const list = el(".mch-list"), det = el(".mch-det"), body = el(".settings-body");
      list.scrollTop = 40;
      const alone = det.scrollTop;
      det.scrollTop = 60;
      return { list: list.scrollTop, alone, det: det.scrollTop, page: [body, document.documentElement].map(n => n.scrollHeight > n.clientHeight), bar: el(".mch-bar").getBoundingClientRect().top };
    })()`), { list: 40, alone: 0, det: 60, page: [false, false], bar: 0 });
    // Drawn again twice, off while it saves.
    await page("{ const s = el('[data-grant=\"models\"]'); s.focus({ preventScroll: true }); s.click(); }");
    assert.deepEqual(await page("new Promise(r => setTimeout(r, 200)).then(() => [document.activeElement.dataset.grant, document.activeElement.getAttribute('aria-checked'), el('.mch-det').scrollTop, el('.mch-list').scrollTop])"), ["models", "true", 60, 40]);
    assert.deepEqual(await page("calls"), [["PATCH", "/remote/devices/two"]], "that switch alone is written, whatever was picked and opened before");
  });

  test("a machine's switches stand one under another, a line between a card's rows and none over its first; its presses are under them, a long one wrapped", async () => {
    for (const width of [1360, 320]) {
      await sized(width);
      await page("pick('studio')");
      assert.deepEqual(await page(`all('[data-grant]').map(b => [b.dataset.grant, b.getAttribute("aria-checked"), b.disabled])`), [["agents", "true", false], ["codingAgents", "false", false], ["models", "true", false], ["unasked", "false", false], ["full", "false", false]]);
      assert.deepEqual(await page(`(() => {
        const switches = all('[data-grant]').map(b => b.getBoundingClientRect());
        const rows = all(".mch-det .mch-card").flatMap(card => [...card.children].map((row, i) => [i, getComputedStyle(row)]));
        const line = s => s.borderTopStyle === "solid" && parseFloat(s.borderTopWidth) === 1 && s.borderTopColor !== "rgba(0, 0, 0, 0)";
        return {
          separate: switches.every((b, i) => !i || b.top >= switches[i - 1].bottom),
          between: rows.filter(([i]) => i).length > 5 && rows.filter(([i]) => i).every(([, s]) => line(s)),
          first: rows.filter(([i, s]) => !i && line(s)).length,
          under: el(".mch-foot").getBoundingClientRect().top >= all(".mch-det .mch-card").at(-1).getBoundingClientRect().bottom,
        };
      })()`), { separate: true, between: true, first: 0, under: true }, `at ${width}`);
    }
    assert.equal(await page("(() => { const b = document.createElement('button'); b.className = 'pt-btn'; b.hidden = true; document.body.append(b); const d = getComputedStyle(b).display; b.remove(); return d; })()"), "none");
  });

  test("on the map a drag and L open pairing, over the rest of Settings, its code gone with the sheet; at a phone's width the sheet fits", async () => {
    await sized(1360);
    await page("calls.length = 0; as('Map')");
    await page(`{
      const dataTransfer = new DataTransfer();
      el(".mnet-local .mnet-add").dispatchEvent(new DragEvent("dragstart", { dataTransfer }));
      el(".mnet-node").dispatchEvent(new DragEvent("drop", { dataTransfer }));
    }`);
    assert.match(await page("el('.mch-sheet').textContent"), /Link with Studio/);
    assert.equal(await page("el('.mch-sheet').matches(':modal')"), true, "the rest of Settings cannot take input during pairing");
    await press("Escape");
    assert.equal(await page("!!el('.mch-sheet')"), false);
    assert.equal(await page("document.activeElement.matches('.mch-add')"), true, "the focus is back where a link starts");
    await page("el('.mnet-pick').focus()");
    await press("l");
    assert.equal(await page("!!el('.mch-sheet')"), true);
    await press("Escape");

    await sized(320, 680);
    await page("el('.mch-add').click()");
    await page("all('.mch-sheet .is-go').find(b => b.textContent.startsWith('A computer with Filament')).click()");
    assert.equal(await page("el('.mch-code').textContent"), "ABCD-EFGH");
    assert.equal(await page("el('.mch-sheet').getBoundingClientRect().right <= 321 && el('.mch-sheet').scrollWidth <= el('.mch-sheet').clientWidth + 1"), true);
    await press("Escape");
    assert.equal(await page("!!el('.mch-sheet')"), false);
    assert.deepEqual((await page("calls")).map((/** @type {string[]} */ c) => c[0]), ["POST", "DELETE", "POST", "DELETE", "POST", "DELETE"], "each sheet's code ends with it, and nothing else is written");
  });

  test("Settings' search finds each of the page's rows and lights it, in sight, on what the page opens on for it", async () => {
    await sized(1360, 700);
    /** Drawn only so: a chat's machine not let in yet, the page read from another machine. @type {Record<string, any>} */
    const only = { "Run chats I send from it": { letIn: false }, "This device": { reader: { id: "one", name: "Studio", scope: "full" } } };
    /** @type {Record<string, any>} */
    const lost = {};
    for (const row of SEARCH_ROWS) {
      const lit = await page(`found(${JSON.stringify(row)}, ${JSON.stringify(only[row.label] || {})})`);
      if (!lit?.[0].includes(row.label) || !lit[1]) lost[row.label] = lit;
    }
    assert.deepEqual(lost, {});
  });
});
