// @ts-check
// The three bridges' maps of chats to agent sessions, written off the server's thread (src/adapters/agents/whole-file.js):
// no write of a map holds the thread, the writes of one map go one at a time so the later always ends on the disk, and
// a stop waits for its map's write as a restart reads it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { AcpBridge } from "../src/adapters/agents/acp/bridge.js";
import { SessionMap } from "../src/adapters/agents/acp/sessions.js";
import { CodexBridge } from "../src/adapters/agents/codex/bridge.js";
import { CursorSdkBridge } from "../src/adapters/agents/cursor-sdk.js";
import { writeWhole } from "../src/adapters/agents/whole-file.js";
import { FIXTURES } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const HOUR = 3600_000;
const SDK = () => import(pathToFileURL(join(FIXTURES, "fake-cursor-sdk.mjs")).href);
/** node:fs and node:fs/promises as the bridges import them, whose calls a test holds or refuses. */
const fs = createRequire(import.meta.url)("node:fs");
const fsp = createRequire(import.meta.url)("node:fs/promises");
/** A chat as each bridge's map holds one. @param {string} id */
const chat = (id) => ({ sessionId: `s-${id}`, agentId: `a-${id}`, upstreamId: id, cwd: tmpdir(), turns: 1, lastUsed: Date.now(), idleMs: HOUR });
/** The chats a map's file holds. @param {string} file */
const onDisk = (file) => Object.keys(JSON.parse(readFileSync(file, "utf8")).conversations || {});

/**
 * Each bridge, as a test drives its map: a chat put in it, and its map written now — the ACP agents' by its flush,
 * Codex's and Cursor's by their stop, which writes theirs.
 * @type {Record<string, (stateFile: string, log: (level: string, msg: string) => void) => { put: (key: string) => void, write: () => Promise<void> }>}
 */
const MAPS = {
  acp: (stateFile, log) => {
    const map = new SessionMap({ stateFile, log });
    return { put: (key) => void map.set(key, chat("acp")), write: () => map.flush() };
  },
  codex: (stateFile, log) => {
    const b = new CodexBridge({ log, stateFile });
    return { put: (key) => void b.convs.set(key, /** @type {any} */ (chat("codex"))), write: () => b.shutdown() };
  },
  cursor: (stateFile, log) => {
    const b = new CursorSdkBridge(/** @type {any} */ ({ log, loader: SDK, stateFile }));
    return { put: (key) => void b.convs.set(key, chat("cursor")), write: () => b.shutdown() };
  },
};

/**
 * The first write of `file`'s text beside it held until `release`: as a busy disk holds a write while the thread goes on.
 * @param {string} file
 */
const holdFirstWrite = (file) => {
  const real = fsp.writeFile;
  /** @type {() => void} */
  let open = () => {};
  const gate = new Promise((r) => (open = () => r(undefined)));
  const state = { held: false };
  fsp.writeFile = async (/** @type {any} */ path, /** @type {any[]} */ ...rest) => {
    if (!state.held && String(path) === `${file}.tmp`) {
      state.held = true;
      await gate;
    }
    return real(path, ...rest);
  };
  syncBuiltinESMExports();
  return {
    state,
    release() {
      open();
      fsp.writeFile = real;
      syncBuiltinESMExports();
    },
  };
};

/** Every move of a text into `file`'s place held until `release`. @param {string} file */
const holdRenames = (file) => {
  const real = fsp.rename;
  /** @type {() => void} */
  let open = () => {};
  const gate = new Promise((r) => (open = () => r(undefined)));
  const state = { held: 0 };
  fsp.rename = async (/** @type {any} */ from, /** @type {any} */ to) => {
    if (String(to) === file) {
      state.held++;
      await gate;
    }
    return real(from, to);
  };
  syncBuiltinESMExports();
  return {
    state,
    release() {
      open();
      fsp.rename = real;
      syncBuiltinESMExports();
    },
  };
};

describe("a bridge's map, written off the thread", () => {
  // (fails before: yes — each map was written with writeFileSync and renameSync on the server's thread: under a busy
  // disk 20-72 ms at the 95th percentile, past 100 ms at times, measured with 4 and 8 writers loading the disk; here the
  // thread's own calls are refused, so nothing reached the disk and each bridge logged "could not save")
  test("no bridge writes its map with the thread's own file calls: the ACP agents', Codex's and Cursor's each reach the disk without them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-whole-thread-"));
    /** @type {string[]} */
    const warned = [];
    const log = (/** @type {string} */ level, /** @type {string} */ msg) => void (level === "warn" && warned.push(msg));
    const real = { writeFileSync: fs.writeFileSync, renameSync: fs.renameSync };
    const refused = (/** @type {string} */ name) => (/** @type {any} */ path, /** @type {any[]} */ ...rest) => {
      if (String(path).startsWith(dir)) throw new Error(`${name} held the thread on ${path}`);
      return /** @type {any} */ (real)[name](path, ...rest);
    };
    fs.writeFileSync = refused("writeFileSync");
    fs.renameSync = refused("renameSync");
    syncBuiltinESMExports();
    try {
      for (const [name, make] of Object.entries(MAPS)) {
        const file = join(dir, `${name}-sessions.json`);
        const map = make(file, log);
        map.put("one");
        await map.write();
        assert.deepEqual(onDisk(file), ["one"], `${name}'s map on the disk`);
      }
      assert.deepEqual(warned, []);
    } finally {
      fs.writeFileSync = real.writeFileSync;
      fs.renameSync = real.renameSync;
      syncBuiltinESMExports();
      await removeDirs(dir);
    }
  });

  // (fails before: yes, but only as its hold reaches a write made off the thread, which the synchronous write never was,
  // and there two writes could not interleave; what it guards is whole-file.js's one-at-a-time order: checked by taking
  // that order out, where the two writes went into the one file beside the map at once and the ACP agents' map was left
  // torn, no JSON)
  test("two writes of a map in quick succession, the first held by the disk, end with the later one on it: the ACP agents', Codex's and Cursor's", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-whole-order-"));
    try {
      for (const [name, make] of Object.entries(MAPS)) {
        const file = join(dir, `${name}-sessions.json`);
        const map = make(file, () => {});
        map.put("one");
        const hold = holdFirstWrite(file);
        try {
          const first = map.write();
          await until(() => hold.state.held || null, `${name}'s first write under way`);
          map.put("two");
          const second = map.write();
          hold.release();
          await Promise.all([first, second]);
        } finally {
          hold.release();
        }
        assert.deepEqual(onDisk(file), ["one", "two"], `${name}'s map as it was written last`);
        assert.equal(existsSync(`${file}.tmp`), false, `${name}'s file beside it moved into place`);
      }
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — whole-file.js is new; it guards that of the texts asked while a write is under way the newest
  // is written, after it, and each asker's promise settles once a text as new as its own is in place: checked by taking
  // its one-at-a-time order out, where the held first write landed last and every asker read "1")
  test("texts asked while a write is under way: the newest is written after it, and every asker hears once a text as new as its own is in place", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-whole-newest-"));
    const file = join(dir, "map.json");
    const hold = holdFirstWrite(file);
    /** @type {string[]} */
    const seen = [];
    try {
      const first = writeWhole(file, "1", () => {});
      await until(() => hold.state.held || null, "the first write under way");
      const asked = ["2", "3", "4"].map((t) => writeWhole(file, t, () => {}).then(() => seen.push(readFileSync(file, "utf8"))));
      hold.release();
      await first;
      assert.equal(readFileSync(file, "utf8"), "1", "the first, as the disk let it go");
      await Promise.all(asked);
      assert.deepEqual(seen, ["4", "4", "4"], "each heard once the newest was in place");
    } finally {
      hold.release();
      await removeDirs(dir);
    }
  });

  // (fails before: yes, but only as its hold reaches a write made off the thread: the synchronous write was on the disk
  // before the stop returned; what it guards is the stop's wait for the write: checked by leaving the write out of what
  // the ACP bridge's stop waits for, where the stop ended while the write was held)
  test("a stop ends once its map is on the disk, as the next start reads it: the ACP agents', Codex's and Cursor's", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-whole-stop-"));
    /** @type {Record<string, (stateFile: string) => { put: (key: string) => void, stop: () => Promise<void> }>} */
    const bridges = {
      acp: (stateFile) => {
        const b = new AcpBridge(/** @type {any} */ ({ log: () => {}, stateFile }));
        return { put: (key) => void b.convs.set(key, chat("acp")), stop: () => b.shutdown() };
      },
      codex: (stateFile) => {
        const b = new CodexBridge({ log: () => {}, stateFile });
        return { put: (key) => void b.convs.set(key, /** @type {any} */ (chat("codex"))), stop: () => b.shutdown() };
      },
      cursor: (stateFile) => {
        const b = new CursorSdkBridge(/** @type {any} */ ({ log: () => {}, loader: SDK, stateFile }));
        return { put: (key) => void b.convs.set(key, chat("cursor")), stop: () => b.shutdown() };
      },
    };
    try {
      for (const [name, make] of Object.entries(bridges)) {
        const file = join(dir, `${name}-sessions.json`);
        const b = make(file);
        b.put("one");
        const hold = holdRenames(file);
        let stopped = false;
        try {
          const stop = b.stop().then(() => void (stopped = true));
          await until(() => hold.state.held || null, `${name}'s map's write under way`);
          await new Promise((r) => setTimeout(r, 100));
          assert.equal(stopped, false, `${name}'s stop waits for its map's write`);
          hold.release();
          await stop;
        } finally {
          hold.release();
        }
        assert.deepEqual(onDisk(file), ["one"], `${name}'s map on the disk as its stop ended`);
      }
    } finally {
      await removeDirs(dir);
    }
  });
});
