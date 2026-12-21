// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
<link rel="stylesheet" href="/ui/harness.css">
<link rel="stylesheet" href="/ui/harness/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
<body class="harness"><main style="width:100%;min-width:0"></main>
<script type="module">
  import { renderRemote } from "/ui/harness/settings/remote.js";
  const name = "Studio".repeat(18);
  window.el = selector => document.querySelector(selector);
  window.calls = [];
  renderRemote(el("main"), {}, {
    app: { machineMap: async () => ({ here: { name: "Workstation" }, nodes: [
      { id: "studio", name, outgoing: { state: "online", access: "full", grants: ["agents"] } }
    ] }) },
    machines: true,
    api: async (route, init) => {
      if (init?.method) calls.push(route);
      if (route === "/state") return { machine: { name: "Workstation" }, viewer: "local", config: {} };
      if (route === "/remote/devices") return { devices: [
        { id: "one", name, scope: "full", machine: "studio" },
        { id: "two", name: "Worker", scope: "agent", of: "one", grants: { agents: true } }
      ] };
      return { config: {} };
    }
  });
</script>`;

describe("Machines in Chrome", { skip: chromeSkip }, () => {
  const { page, send, press } = chromePage(html, "!!document.querySelector('.mnet-pick')");
  test("drag and keyboard open pairing without a write, narrow machines and the inspector fit", async () => {
    await page(`{
      const dataTransfer = new DataTransfer();
      el(".mnet-local button").dispatchEvent(new DragEvent("dragstart", { dataTransfer }));
      el(".mnet-node").dispatchEvent(new DragEvent("drop", { dataTransfer }));
    }`);
    assert.match(await page("el('.mnet-link').textContent"), /Link with Studio/);
    assert.equal(await page("el('.mnet-link').matches(':modal')"), true, "the rest of Settings cannot take input during pairing");
    await press("Escape");
    assert.equal(await page("!!el('.mnet-link')"), false);
    await page("el('.mnet-pick').focus()");
    await press("l");
    assert.equal(await page("!!el('.mnet-link')"), true);
    await press("Escape");
    await send("Emulation.setDeviceMetricsOverride", { width: 1360, height: 864, deviceScaleFactor: 1, mobile: false });
    await page("el('.mnet-pick').click()");
    assert.deepEqual(await page(`(() => {
      const inspector = el(".mnet-inspector"), grid = el(".mnet-grid");
      const switches = [...inspector.querySelectorAll('[role="switch"]')];
      return {
        beside: grid.getBoundingClientRect().right <= inspector.getBoundingClientRect().left,
        fits: inspector.scrollWidth <= inspector.clientWidth && grid.scrollWidth <= grid.clientWidth,
        rows: switches.map(b => [b.dataset.grant, b.getAttribute("aria-checked"), b.disabled]),
        separate: switches.every((b, i) => !i || b.getBoundingClientRect().top >= switches[i - 1].getBoundingClientRect().bottom),
      };
    })()`), {
      beside: true, fits: true, separate: true,
      rows: [["agents", "true", false], ["copies", "true", true], ["models", "false", false],
        ["unasked", "false", false], ["codingAgents", "false", false], ["full", "false", false]],
    });
    await press("Escape");
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: false });
    await page("el('.mnet-pick').click()");
    assert.equal(await page("getComputedStyle(el('.mnet-inspector')).position"), "fixed");
    assert.equal(await page(`el(".mnet-inspector .danger").getBoundingClientRect().top >= el(".mnet-inspector .rset-pills").getBoundingClientRect().bottom`), true, "a long Unlink action wraps below the permissions");
    assert.equal(await page("['.mnet', '.mnet-inspector'].every(s => el(s).scrollWidth <= el(s).clientWidth + 1 && el(s).getBoundingClientRect().right <= 321)"), true);
    await press("Escape");
    assert.equal(await page("!!el('.mnet-inspector')"), false);
    await page("el('.mnet .primary').click()");
    assert.equal(await page("el('.mnet-link').getBoundingClientRect().right <= 321 && el('.mnet-link').scrollWidth <= el('.mnet-link').clientWidth + 1"), true);
    await press("Escape");
    assert.deepEqual(await page("calls"), []);
  });
});
