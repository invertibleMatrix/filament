// @ts-check
// Where git's helper (login-helper.js) asks this Filament for a login: a named pipe on Windows, a socket in a folder of
// this user's own elsewhere. Neither is on a network, no page can reach one, and another account of the computer can
// write to neither: a pipe Node makes takes writes from its own user, the system and the administrators, and its name
// is drawn anew at each start. One ask a connection, a line of JSON; one answer, and it closes.
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tryRemoveFileSync } from "../../files/remove-tree.js";

/** The longest ask read: a repository's path and a token fit many times over. */
const ASK_BYTES = 64 * 1024;
/** How long an ask may take to come whole. */
const ASK_MS = 10_000;
/** The longest a socket's path may be: macOS holds 104 bytes with its end, Linux 108. */
const SOCKET_PATH_MAX = 100;

/**
 * @param {{ dir: string, answer: (ask: Record<string, unknown>) => Promise<object>, platform?: string }} o
 *   `dir`: this user's own folder the socket stands in, where its path is short enough to be one's
 */
export function createLoginDoor({ dir, answer, platform = process.platform }) {
  /** @type {net.Server | null} */
  let server = null;
  /** @type {Set<net.Socket>} */
  const open = new Set();

  /** @param {net.Socket} s */
  function heard(s) {
    open.add(s);
    let said = "";
    s.setEncoding("utf8").setTimeout(ASK_MS, () => s.destroy());
    s.on("error", () => {});
    s.on("close", () => void open.delete(s));
    s.on("data", (d) => {
      said += d;
      if (said.length > ASK_BYTES) return void s.destroy();
      const end = said.indexOf("\n");
      if (end < 0) return;
      s.removeAllListeners("data").setTimeout(0);
      /** @type {any} */
      let ask;
      try {
        ask = JSON.parse(said.slice(0, end));
      } catch {
        return void s.destroy();
      }
      if (!ask || typeof ask !== "object") return void s.destroy();
      Promise.resolve()
        .then(() => answer(ask))
        .catch((e) => ({ why: `Filament failed on it: ${String(e?.message || e)}` }))
        .then((a) => void s.end(JSON.stringify(a)));
    });
  }

  return {
    /** Listening from now on. → where it is asked at. @returns {Promise<string>} */
    async open() {
      let at = `\\\\.\\pipe\\filament-git-${randomBytes(16).toString("hex")}`;
      if (platform !== "win32") {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        at = join(dir, "door.sock");
        if (Buffer.byteLength(at) > SOCKET_PATH_MAX) at = join(mkdtempSync(join(tmpdir(), "filament-git-")), "door.sock");
        tryRemoveFileSync(at);
      }
      const made = net.createServer(heard);
      await new Promise((resolve, reject) => void made.once("error", reject).listen(at, () => resolve(undefined)));
      made.on("error", () => {});
      if (platform !== "win32") chmodSync(at, 0o600);
      server = made;
      return at;
    },
    close() {
      const was = server;
      server = null;
      for (const s of open) s.destroy();
      return new Promise((r) => (was ? was.close(() => r(undefined)) : r(undefined)));
    },
  };
}
