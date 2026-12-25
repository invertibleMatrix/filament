// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
<link rel="stylesheet" href="/ui/harness.css">
<link rel="stylesheet" href="/ui/harness/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
<link rel="stylesheet" href="/ui/harness/parts.css">
<style>.mnet-inspector { max-height: 60vh; }</style>
<body class="harness"><main style="width:100%;min-width:0"></main>
<script type="module">
  import { renderRemote } from "/ui/harness/settings/remote.js";
  const name = "Studio".repeat(18);
  window.el = selector => document.querySelector(selector);
  window.calls = [];
  renderRemote(el("main"), {}, {
    bus: () => () => {},
    app: { machineMap: async () => ({ here: { name: "Workstation" }, nodes: [
      { id: "studio", name, outgoing: { state: "online", access: "full", grants: ["agents"] } }
    ] }) },
    machines: true,
    api: async (route, init) => {
      if (init?.method) calls.push([init.method, route]);
      if (route === "/remote/pair") return { id: "p1", code: "ABCD-EFGH", expiresAt: Date.now() + 300000, links: ["https://studio.local/ui/pair.html#code=ABCD-EFGH"] };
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
  test("drag and L open pairing, its code gone with the sheet; narrow machines and the inspector fit", async () => {
    await page(`{
      const dataTransfer = new DataTransfer();
      el(".mnet-local button").dispatchEvent(new DragEvent("dragstart", { dataTransfer }));
      el(".mnet-node").dispatchEvent(new DragEvent("drop", { dataTransfer }));
    }`);
    assert.match(await page("el('.mnet-link').textContent"), /Link with Studio/);
    assert.equal(await page("el('.mnet-link').matches(':modal')"), true, "the rest of Settings cannot take input during pairing");
    await press("Escape");
    assert.equal(await page("!!el('.mnet-link')"), false);
    assert.equal(await page("document.activeElement.matches('.mnet-link-new')"), true, "the focus is back where a link starts");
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
      rows: [["agents", "true", false], ["codingAgents", "false", false], ["models", "false", false],
        ["unasked", "false", false], ["full", "false", false]],
    });
    // A switch pressed is drawn again twice, off while it saves: it keeps the focus, and the inspector its scroll.
    await send("Emulation.setDeviceMetricsOverride", { width: 1360, height: 420, deviceScaleFactor: 1, mobile: false });
    await page(`{ const s = el('[data-grant="models"]'); s.focus(); el(".mnet-inspector").scrollTop = 60; s.click(); }`);
    assert.deepEqual(await page("new Promise(r => setTimeout(r, 200)).then(() => [document.activeElement.dataset.grant, el('.mnet-inspector').scrollTop])"), ["models", 60]);
    assert.equal(await page("(() => { const b = document.createElement('button'); b.className = 'pt-btn'; b.hidden = true; document.body.append(b); const d = getComputedStyle(b).display; b.remove(); return d; })()"), "none");
    await press("Escape");
    assert.equal(await page("!!el('.mnet-inspector')"), false, "Escape from the switch closes the inspector");
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: false });
    await page("el('.mnet-pick').click()");
    assert.equal(await page("getComputedStyle(el('.mnet-inspector')).position"), "absolute", "a sheet at the page's foot");
    assert.equal(await page(`el(".mnet-unlink").getBoundingClientRect().top >= [...document.querySelectorAll(".mnet-inspector .pt-grp")].at(-1).getBoundingClientRect().bottom`), true, "a long Unlink action wraps below the permissions");
    assert.equal(await page("['.mnet', '.mnet-inspector'].every(s => el(s).scrollWidth <= el(s).clientWidth + 1 && el(s).getBoundingClientRect().right <= 321)"), true);
    await press("Escape");
    assert.equal(await page("!!el('.mnet-inspector')"), false);
    await page("el('.mnet-link-new').click()");
    assert.equal(await page("el('.mnet-code').textContent"), "ABCD-EFGH");
    assert.equal(await page("el('.mnet-link').getBoundingClientRect().right <= 321 && el('.mnet-link').scrollWidth <= el('.mnet-link').clientWidth + 1"), true);
    await press("Escape");
    const calls = await page("calls");
    assert.deepEqual(calls.map(c => c[0]), ["POST", "DELETE", "POST", "DELETE", "PATCH", "POST", "DELETE"], "each sheet's code ends with it, and nothing else is written");
  });
});
