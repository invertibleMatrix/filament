// @ts-check
// A chat opens at once however many others are at work, in a real Chrome against the whole app: four chats' turns sent
// from this page and a fifth's compaction, each waiting for its model, beside the page's feed, once held all six
// connections a browser gives a page, and every chat clicked then showed an empty page till one ended (the owner's of
// 12-23).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, startApp } from "./helpers/app.js";
import { countedUpstream } from "./helpers/counted-upstream.js";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { until } from "./helpers/wait.js";

describe("four chats at work and a fifth compacting", { skip: chromeSkip }, () => {
  const { page, send, type } = chromePage("<!doctype html><title>.</title>", "true");
  /** @type {any} */ let shim;
  /** @type {any} */ let up;
  /** @type {string[]} */ const ids = [];
  /** Lets the model answer what it holds. */
  let answer = () => {};
  /** The model's calls held now. */
  let held = 0;
  before(async () => {
    const answered = new Promise((r) => void (answer = () => r(undefined)));
    let holds = false;
    up = await countedUpstream(async (/** @type {any} */ call) => {
      if (holds) {
        held++;
        await answered;
      }
      const said = JSON.stringify((call.body?.messages ?? []).at(-1) ?? "");
      return anthropicReply(`The reply to ${/chat \d/.exec(said)?.[0] ?? "it"}. `.repeat(200), { model: "m-1" });
    });
    shim = await startApp({
      memory: true,
      summarizer: "m-1",
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.capture = { ...cfg.memory.capture, learn: false };
        cfg.memory.models = { summarizer: "m-1", curator: "off" };
      },
    });
    for (let i = 0; i < 6; i++) {
      const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "m-1" } })).json();
      ids.push(id);
      for (const t of ["first", "second"]) await (await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: `${t} words of chat ${i}`, stream: false } })).text();
    }
    holds = true;
  });
  after(async () => {
    answer();
    await shim?.stop();
    await up?.close();
  });
  const shows = (/** @type {number} */ i) => until(() => page(`document.body.innerText.includes("second words of chat ${i}")`).catch(() => false), `chat ${i}`);

  // (fails before: yes — the sixth chat stayed empty)
  test("the sixth chat clicked shows its words", async () => {
    await send("Page.navigate", { url: `${shim.url}/ui/harness.html#/task/${ids[0]}` });
    for (let i = 0; i < 4; i++) {
      await page(`void (location.hash = "#/task/${ids[i]}")`);
      await shows(i);
      await page("document.querySelector('.composer-input').focus()");
      await type(`go on, chat ${i}`);
      await until(() => page("!document.querySelector('.composer-bar .send').disabled"), "send");
      await page("document.querySelector('.composer-bar .send').click()");
      await until(() => held === i + 1, `chat ${i} at work`);
    }
    await page(`(async () => {
      const { api } = await import(new URL("lib/api.js", document.getElementById("page-program").src));
      void api("/sessions/${ids[4]}/compact", { method: "POST", body: {} }).catch(() => {});
    })()`);
    await until(() => held === 5, "the compaction at its model");
    const at = Date.now();
    await page(`void (location.hash = "#/task/${ids[5]}")`);
    await shows(5);
    const ms = Date.now() - at;
    assert.ok(ms < 5000, `${ms} ms`);
    assert.equal(held, 5, "all of them still at work");
  });
});
