// @ts-check
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { pressAllow, startOAuthMcp } from "./helpers/oauth-mcp-fake.js";
import { until } from "./helpers/wait.js";

describe("chat connector recovery with Library in another browser", { skip: chromeSkip }, () => {
  const browser = () => chromePage("<title>Ready</title>", "document.title === 'Ready'");
  const composer = browser(), library = browser();

  // The Library used to take the one-time completion and test by name, leaving the chat's bound Test a 409.
  test("Library polls first but only the composer tests the recovered grant", async (t) => {
    const remote = await startOAuthMcp();
    t.after(() => remote.close());
    const up = await fakeUpstream(() => anthropicReply("Done", { model: "m-1" }));
    t.after(() => up.close());
    const shim = await startApp({
      configure(cfg, { dataDir }) {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, models: ["m-1"] }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [dataDir], readerModel: "" };
      },
    });
    t.after(() => shim.stop());
    assert.equal((await shim.api("/api/mcp-servers/all/issues", { method: "PUT", body: { url: remote.url } })).status, 200);
    const { id } = await (await shim.post("/api/sessions", { cwd: shim.dataDir, model: "m-1", preset: "plain" })).json();
    assert.equal((await shim.post("/api/sessions/" + id + "/turns", { content: "Check issues", stream: false })).status, 200);
    const scope = "chat:" + id;
    const { notices: [notice] } = await (await shim.api("/api/mcp-servers?recovery=1&scope=" + scope)).json();
    assert.ok(notice?.id);
    // Serve both components on the app's origin with their own real API clients. Drive the two polling clocks by hand.
    for (const { page, send } of [composer, library]) {
      await send("Page.navigate", { url: shim.url + "/ui/harness.css" });
      await until(() => page("location.pathname === '/ui/harness.css' && document.readyState === 'complete'").catch(() => false), "fixture origin");
      await page(`(async () => {
        const { api } = await import('/ui/harness/lib/api.js');
        document.body.replaceChildren();
        window.polls = [];
        window.tests = [];
        window.toasts = [];
        window.io = {
          later: fn => polls.push(fn),
          open: url => { window.opened = url; },
          api: (path, options) => {
            if (path === '/mcp-servers/test') tests.push(options.body);
            return api(path, options);
          }
        };
      })()`);
    }
    await composer.page(`(async () => {
      const { createMcpRecovery } = await import('/ui/harness/conversation/mcp-recovery.js');
      const chat = createMcpRecovery({ allowed: () => true, onToast: msg => toasts.push(msg) }, io);
      document.body.append(chat.el);
      chat.setChain(${JSON.stringify(id)});
    })()`);
    await until(() => composer.page("!!document.querySelector('.mcp-recovery button')"), "Sign in");
    await composer.page("document.querySelector('.mcp-recovery button').click()");
    await until(() => composer.page("window.opened && polls.length"), "chat sign-in started");
    await library.page(`(async () => {
      const { createMcpList } = await import('/ui/harness/lib/mcp-list.js');
      const list = createMcpList({ scope: ${JSON.stringify(scope)} }, io);
      document.body.append(list.el);
    })()`);
    await until(() => library.page("polls.length"), "Library sees the pending sign-in");
    const back = await pressAllow(await composer.page("opened"));
    assert.equal((await fetch(back)).status, 200);
    await library.page("polls.shift()()");
    await composer.page("polls.shift()()");
    assert.deepEqual(await library.page("tests"), []);
    assert.deepEqual(await composer.page("tests"), [{ scope, server: { name: "issues", recovery: notice.id } }]);
    assert.match(await composer.page("toasts.at(-1)"), /1 tool available from your next message/);
    assert.equal(await composer.page("document.querySelector('.mcp-recovery').childElementCount"), 0);
  });
});
