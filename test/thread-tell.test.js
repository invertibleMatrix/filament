// @ts-check
// A thread the person starts of a chat with "Tell <chat> it started" ticked, in the whole app: the chat's agent hears of
// it once the thread's first message goes, never while the thread stands empty (app/threads.js `messageSent`).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, startApp } from "./helpers/app.js";
import { countedUpstream } from "./helpers/counted-upstream.js";

describe("the lead of a thread the person starts", () => {
  /** @type {any} */ let shim;
  /** @type {any} */ let up;
  /** What the last call to the model held. */
  let asked = "";
  before(async () => {
    up = await countedUpstream(async (/** @type {any} */ call) => {
      asked = JSON.stringify(call.body?.messages ?? []);
      return anthropicReply("Done.", { model: "m-1" });
    });
    shim = await startApp({
      memory: true,
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.capture = { ...cfg.memory.capture, learn: false };
        cfg.memory.models = { summarizer: "off", curator: "off" };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await up?.close();
  });
  /** @param {string} path @param {any} body */
  const post = async (path, body) => {
    const r = await shim.api(`/api/sessions${path}`, { method: "POST", body });
    const text = await r.text();
    assert.equal(r.status, 200, `${path}: ${text}`);
    return text;
  };
  /** @param {string} chat @param {string} content  → what its model was asked */
  const say = async (chat, content) => (await post(`/${chat}/turns`, { content, stream: false }), asked);
  const lead = async () => {
    const { id } = JSON.parse(await post("", { cwd: shim.dataDir, model: "m-1" }));
    await say(id, "hello");
    return id;
  };
  /** @param {string} id @param {any} input @returns {Promise<string>} */
  const child = async (id, input) => JSON.parse(await post(`/${id}/child`, input)).thread.id;
  /** How often a request says that a thread was started. @param {string} text @param {string} thread */
  const told = (text, thread) => text.split("the person started a thread of this chat").length - 1 + (text.includes(`(${thread})`) ? 0.5 : 0);

  // (fails before: yes — the owner's of 12-27: the lead was told as the empty chat was made)
  test("is told of it once its first message goes, and once alone", async () => {
    const id = await lead(), t = await child(id, { title: "The docs", tell: true });
    assert.equal(told(await say(id, "one"), t), 0, "nothing while the thread stands empty");
    const first = await say(t, "Write the docs.");
    assert.ok(first.includes(`a thread of the chat`) && first.includes(`(${id})`), "the thread is told whose it is");
    const heard = await say(id, "two");
    assert.equal(told(heard, t), 1.5, heard);
    assert.ok(heard.includes('\\"The docs\\"') && heard.includes("its first message has gone"), heard);
    await say(t, "And the index.");
    assert.equal(told(await say(id, "three"), t), 1.5, "the one notice, in the turn it came with");
  });

  test("hears nothing of one it is not to be told of, nor of one detached before its first message", async () => {
    const id = await lead(), quiet = await child(id, {}), gone = await child(id, { tell: true });
    await say(quiet, "Alone.");
    await post(`/${gone}/detach`, {});
    await say(gone, "On my own.");
    const heard = await say(id, "one");
    assert.deepEqual([told(heard, quiet), told(heard, gone)], [0, 0], heard);
  });
});
