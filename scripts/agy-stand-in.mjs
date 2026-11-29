// @ts-check
// What agy runs with where a check runs it on a stand-in for Gemini's API on this machine (scripts/agy-tools-check.mjs,
// scripts/parity-probe.mjs): no Google account of the person's, and nothing leaving the machine. Google permits
// Antigravity for a person's own interactive work and suspends accounts it takes for automation, so a check never runs
// agy on the person's sign-in.
//   - The keyring's Google sign-in is kept out of the check's throwaway --gemini-dir: agy reads a sign-in from the folder
//     it is given only where it is told it runs over SSH (SSH_CONNECTION), and that folder holds none. Filament itself
//     never tells agy so (src/core/catalogues.js keeps one Antigravity account for that reason).
//   - A fence: every proxied request agy makes goes to a server here that refuses it and keeps its host, so a check says
//     what agy tried to reach (`fenced`) and none of it reached anyone. Its stand-in, on this machine, is never proxied.
//     It sees only what agy sends through a proxy: a Google service among what it tried (`googleHost`) fails a check,
//     the sign that agy reached for an account and the two above no longer hold.
import { createServer } from "node:http";

/** Whether a host the fence refused (`host:port`) is one of Google's. @param {string} host */
export const googleHost = (host) => /(^|\.)(google|googleapis|gstatic|googleusercontent|gvt1)\.com(:\d+)?$/i.test(String(host));

/**
 * The fence and the variables agy starts with behind it. `close` ends the fence.
 * @returns {Promise<{ env: Record<string, string>, fenced: () => string[], close: () => void }>}
 */
export async function agyStandInEnv() {
  /** @type {Set<string>} */
  const hosts = new Set();
  const fence = createServer((req, res) => {
    hosts.add(String(req.headers.host || req.url || "?"));
    res.writeHead(403);
    res.end();
  });
  // A proxied HTTPS request opens with CONNECT: refused before any of it goes on.
  fence.on("connect", (req, socket) => {
    hosts.add(String(req.url || "?"));
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise((r) => fence.listen(0, "127.0.0.1", () => r(null)));
  const proxy = `http://127.0.0.1:${/** @type {any} */ (fence.address()).port}`;
  return {
    env: {
      SSH_CONNECTION: "127.0.0.1 0 127.0.0.1 0",
      HTTPS_PROXY: proxy,
      HTTP_PROXY: proxy,
      https_proxy: proxy,
      http_proxy: proxy,
      NO_PROXY: "127.0.0.1,localhost",
      no_proxy: "127.0.0.1,localhost",
    },
    fenced: () => [...hosts].sort(),
    close: () => void fence.close(),
  };
}
