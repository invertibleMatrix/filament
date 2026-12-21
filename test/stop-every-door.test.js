// @ts-check
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { comeBackLater, comeBackOf } from "../src/adapters/tools/hands.js";
import { afterStop } from "../src/app/sessions/turn-stop.js";
import { createWaker } from "../src/app/sessions/wake.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

test("stopping a chat cancels its pending retry without dropping another chat's retry", () => {
  const waker = createWaker({ post: async () => assert.fail("a stopped retry fired"), due: () => true, attended: () => false });
  try {
    waker.ended("A", false);
    waker.ended("B", false);
    assert.deepEqual(waker.waiting().map(w => w.session), ["A", "B"]);
    afterStop("A", "harness", { wakes: { stop: id => waker.letGo(id) } });
    assert.deepEqual(waker.waiting().map(w => w.session), ["B"]);
  } finally {
    waker.stop();
  }
});

describe("a chat stays stopped until the person writes again", () => {
  const root = scratchDir("stop-doors-");
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {(() => Promise<void>) | null} */
  let stop;
  /** @type {string[]} */
  const sent = [];
  /** @param {string} path @param {any} body */
  const post = (path, body) => shim.api("/api/" + path, { method: "POST", body });
  const app = () => /** @type {any} */ (shim.app);
  before(async () => {
    up = await fakeUpstream(async (call) => {
      if (call.kind !== "anthropic") return undefined;
      if (call.body.tools?.length) {
        sent.push(JSON.stringify(call.body.messages.at(-1)));
        const act = stop;
        stop = null;
        if (act) await act();
      }
      return anthropicReply("OK", { model: "m-1" });
    });
    shim = await startApp({
      memory: true,
      overrides: { wakeClock: { now: Date.now, setTimeout: () => ({}), clearTimeout: () => {} } },
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await up?.close();
  });

  for (const door of ["session", "session force", "run", "run force", "traffic"]) {
    test(door + " drops the timer and holds the next letter through the stop", async () => {
      const { sessions, memory, letters } = app();
      const id = sessions.create({ cwd: root, model: "agent/m-1", preset: "plain" }).id;
      const t = sessions.create({ cwd: root, model: "agent/m-1", preset: "plain", thread: id }).id;
      const path = "sessions/" + id;
      const idle = () => !sessions.besideFacts(id).busy;
      let status = 0;
      let previous = "";
      stop = async () => {
        const run = app().runs.runningIn(id)[0];
        previous = run.id;
        comeBackLater(id, { seconds: 600, note: "check again" });
        assert.ok(comeBackOf(id));
        const force = door.endsWith("force");
        const res = door.startsWith("session") ? await post(path + "/stop", { force })
          : door === "traffic" ? await post("requests/" + run.id + "/cancel", {})
          : await post("runs/" + run.id + "/steer", { kind: "stop", force, from: "harness" });
        status = res.status;
        await res.text();
      };
      const turn = await post(path + "/turns", { content: "first", stream: false });
      await turn.text();
      await until(() => idle() && status, "stop and release");
      assert.equal(status, 200);
      assert.equal(comeBackOf(id), null);
      const mark = memory.archive.metaOf(id, ["lastStop"]).lastStop;
      assert.deepEqual([mark.turn, mark.by], [1, "harness"]);
      const n = sent.length;
      assert.equal(letters.send(t, { to: id, subject: "Delivery update", text: "The parcel landed." }).ok, true);
      assert.equal(sessions.besideFacts(id).last.stopped, true);
      const again = await post(path + "/turns", { content: "go on", stream: false });
      assert.equal(again.status, 200, await again.text());
      assert.match(sent[n], /go on/);
      assert.match(sent[n], /Delivery update/);
      assert.doesNotMatch(sent[n], /The parcel landed/);
      await until(() => memory.archive.newestTurnN(id) === 3 && idle(), "a wake with the open letter");
      assert.match(sent[n + 1], /still sealed/);
      assert.match(sent[n + 2], /The parcel landed/);
      if (door.startsWith("run")) {
        const stale = await post("runs/" + previous + "/steer", { kind: "stop", force: door.endsWith("force") });
        assert.equal(stale.status, 409);
        assert.deepEqual(memory.archive.metaOf(id, ["lastStop"]).lastStop, mark, "a refused stop of the first run cannot stop the latest turn");
      }
    });
  }
});
