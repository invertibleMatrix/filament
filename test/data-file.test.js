// @ts-check
// The logs' files name a file inside the data folder (observability.logFile, observability.ops.logFile): one given as a
// full path was joined under the folder (data\C:\…\filament.log) and every write failed with ENOENT (k16-live, 11-29),
// and one with `..` climbed out of it. Such a name is refused at a save in words that say where the file goes, and a
// config.json edited by hand writes no such file and says so once (core/data-file.js, t-logfile-abs).
import "./helpers/clean-env.js";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dataFilePath, dataFileProblem } from "../src/core/data-file.js";
import { validateConfig } from "../src/services/config/store.js";
import { defaultConfig } from "../src/config.js";
import { UsageStore } from "../src/services/records.js";
import { OpLog } from "../src/services/oplog.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs, until } from "./helpers/wait.js";
import { startApp, fakeUpstream } from "./helpers/app.js";

const top = scratchDir("filament-data-file-");
after(() => removeDirs(top));
/** A full path outside the data folder, where nothing may be written. */
const ELSEWHERE = join(top, "elsewhere", "filament.log");

// (fails before: yes — a full path and one out of the folder were joined under it)
test("a file inside the data folder, or a folder of its own there; never a full path, one out of it, or a folder", () => {
  for (const name of ["requests.jsonl", "logs/requests.jsonl", "logs\\ops.jsonl", "a/../requests.jsonl", ""]) assert.equal(dataFileProblem(name), "", name);
  for (const name of ["C:\\logs\\filament.log", "C:filament.log", "/var/log/filament.log", "\\\\server\\share\\f.log", "\\f.log"]) assert.equal(dataFileProblem(name), "is a full path", name);
  for (const name of ["../requests.jsonl", "..", "logs/../../x.jsonl", "..\\x.jsonl"]) assert.equal(dataFileProblem(name), "climbs out of the data folder", name);
  for (const name of [".", "logs/", "logs\\"]) assert.equal(dataFileProblem(name), "names a folder", name);
  const dir = join(top, "data");
  assert.equal(dataFilePath(dir, "logs\\ops.jsonl"), join(dir, "logs", "ops.jsonl"));
  assert.equal(dataFilePath(dir, "requests.jsonl"), join(dir, "requests.jsonl"));
  assert.equal(dataFilePath(dir, ELSEWHERE), null);
  assert.equal(dataFilePath(dir, ""), null);
});

// (fails before: yes — the save took them)
test("a save of either log's file as a full path or out of the data folder is refused, saying where it goes", () => {
  const cfg = defaultConfig();
  cfg.observability.logFile = ELSEWHERE;
  cfg.observability.ops = { ...cfg.observability.ops, logFile: "../ops.jsonl" };
  const { ok, errors } = validateConfig(cfg);
  assert.equal(ok, false);
  const words = "it takes a file's name inside the data folder, where config.json is, or a folder of its own there and the file in it — or empty, for none";
  assert.ok(errors.includes(`observability.logFile "${ELSEWHERE}" is a full path: ${words}`), errors.join("\n"));
  assert.ok(errors.includes(`observability.ops.logFile "../ops.jsonl" climbs out of the data folder: ${words}`), errors.join("\n"));
  cfg.observability.logFile = "logs/requests.jsonl";
  cfg.observability.ops.logFile = "";
  assert.deepEqual(validateConfig(cfg).errors.filter((e) => e.includes("logFile")), []);
  cfg.observability.logFile = /** @type {any} */ (3);
  assert.ok(validateConfig(cfg).errors.includes("observability.logFile must be a file's name inside the data folder, or empty for none"));
});

// (fails before: yes — every write failed with ENOENT, said at each, or wrote out of the folder)
test("a log whose file a hand-edited config names outside the data folder writes nothing and says so once; one in a folder of its own is written", async () => {
  const dir = scratchDir("filament-data-file-logs-");
  /** @type {string[]} */
  const said = [];
  const usage = new UsageStore({ dataDir: dir, options: { logFile: ELSEWHERE } });
  usage.on("warn", (m) => said.push(m));
  const ops = new OpLog({ dataDir: dir, options: { ops: { logFile: "../ops.jsonl" } } });
  ops.on("warn", (m) => said.push(m));
  for (const n of [1, 2]) {
    usage.persist({ id: `r${n}` });
    ops.record("log", `op ${n}`);
  }
  await usage.flush();
  await ops.flush();
  assert.deepEqual(said, [
    `observability.logFile "${ELSEWHERE}" is a full path: it takes a file's name inside the data folder (${dir}), or a folder of its own there and the file in it — or empty, for none: no request is written to a log`,
    `ops: observability.ops.logFile "../ops.jsonl" climbs out of the data folder: it takes a file's name inside the data folder (${dir}), or a folder of its own there and the file in it — or empty, for none: no operation is written to a log`,
  ]);
  assert.equal(existsSync(ELSEWHERE), false);
  assert.equal(existsSync(join(dir, "..", "ops.jsonl")), false);
  assert.deepEqual(readdirSync(dir), [], "nothing written in the data folder either");
  // A name in a folder of its own inside it: the folder is made, the file written.
  usage.configure({ logFile: "logs/requests.jsonl" });
  usage.persist({ id: "r3" });
  await usage.flush();
  assert.equal(JSON.parse(readFileSync(join(dir, "logs", "requests.jsonl"), "utf8")).id, "r3");
});

// (fails before: yes — the run's every request warned `could not write C:\…: ENOENT`)
test("Filament started with a full path for its request log says once where the file goes, and writes it nowhere", async (t) => {
  const up = await fakeUpstream();
  const app = await startApp({
    configure: (cfg) => {
      cfg.upstreams = [{ id: "u", name: "u", type: "anthropic-compatible", baseUrl: up.url, apiKey: "s" }];
      cfg.routes = [{ match: "claude-*", upstream: "u", upstreamModel: "{model}" }];
      cfg.observability.logFile = ELSEWHERE;
    },
  });
  t.after(async () => {
    await app.stop();
    await up.close();
  });
  for (const text of ["one", "two"]) assert.equal((await app.post("/v1/messages", { model: "claude-x", max_tokens: 16, messages: [{ role: "user", content: text }] })).status, 200);
  const titles = await until(async () => {
    const got = (await (await app.api("/api/ops?kinds=log&limit=200")).json()).ops.filter((/** @type {any} */ o) => o.kind === "log").map((/** @type {any} */ o) => String(o.title));
    return got.some((x) => x.includes("observability.logFile")) ? got : null;
  }, "the refusal in the operations");
  assert.deepEqual(titles.filter((x) => x.includes("observability.logFile")).map((x) => x.slice(0, 200)), [`observability.logFile "${ELSEWHERE}" is a full path: it takes a file's name inside the data folder (${app.dataDir})`.slice(0, 200)], "said once");
  assert.deepEqual(titles.filter((x) => /could not write|ENOENT/.test(x)), []);
  assert.equal(existsSync(ELSEWHERE), false);
});
