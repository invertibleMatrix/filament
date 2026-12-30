// @ts-check
// A sub-agent's address opened in a real page (lib/router.js `agent`): what a row of another machine's list, a
// notification and the tray's card open.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { fakeUpstream, startApp } from "./helpers/app.js";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { until } from "./helpers/wait.js";
import { routeFor } from "../src/ui/harness/lib/router.js";

describe("a sub-agent's address", { skip: chromeSkip }, () => {
  const { page, send } = chromePage("<!doctype html><body>Ready</body>", "document.body?.innerText === 'Ready'");
  /** @param {string} expression @param {string} what */
  const visible = (expression, what) => until(() => page(expression).catch(() => false), what);

  // (fails before: yes — the owner's of 12-30: "when i click a sub agent from mac it opens the Agents page and if i open
  // the PC from drop down and click sub agent then it opens the sidebar")
  test("opens it beside its chat, on the whole page and on the chat alone another machine's list shows; a second press opens it again", async (t) => {
    const up = await fakeUpstream(() => undefined);
    t.after(() => up.close());
    const shim = await startApp({
      configure(cfg, { dataDir }) {
        cfg.upstreams = [{ id: "m", name: "Test", type: "anthropic", baseUrl: up.url, apiKey: "test", enabled: true }];
        cfg.routes = [{ match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [dataDir], readerModel: "" };
      },
    });
    t.after(() => shim.stop());
    const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "brain-model", preset: "plain" } })).json();
    const started = await shim.api(`/api/sessions/${id}/subagents`, { method: "POST", body: { worker: "reviewer", prompt: "Read the build file", deliver: false } });
    assert.equal(started.status, 200, await started.clone().text());
    const agents = async () => (await (await shim.api(`/api/sessions/${id}/subagents`)).json()).subagents;
    const [agent] = await until(async () => { const l = await agents(); return l.length ? l : null; }, "the sub-agent listed");

    const own = JSON.stringify(routeFor("task", { id }));
    const at = JSON.stringify(routeFor("task", { id, agent: agent.id }));
    const pane = `document.querySelector('[data-thread=${JSON.stringify(agent.id)}]')`;
    for (const query of ["", "?only=chat"]) {
      const place = query || "the whole page";
      await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
      // Its page not yet open there: the address opens the chat and the pane.
      await send("Page.navigate", { url: `${shim.url}/ui/harness.html${query}${JSON.parse(at)}` });
      await visible(`document.readyState === "complete" && ${pane}?.offsetWidth > 0`, `the sub-agent's pane, ${place}`);
      assert.equal(await page(`location.hash === ${own}`), true, `the chat's own address after, ${place}`);
      assert.equal(await page("!!document.querySelector('.sd-task')?.offsetWidth"), false, `not the Agents tab, ${place}`);
      assert.equal(await page("document.querySelector('.composer')?.offsetWidth > 0"), true, `the chat beside it, ${place}`);
      // Pressed again from another view of the chat: heard again, back on the chat with the pane.
      await page(`location.hash = ${JSON.stringify(routeFor("task", { id, view: "side" }))}`);
      await visible("document.querySelector('.sd-task')?.offsetWidth > 0", `the Agents tab, ${place}`);
      await page(`location.hash = ${at}`);
      await visible(`${pane}?.offsetWidth > 0 && !document.querySelector('.sd-task')?.offsetWidth && location.hash === ${own}`, `the pane again, ${place}`);
    }
  });
});
