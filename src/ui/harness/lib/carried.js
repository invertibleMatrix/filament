// @ts-check
// Which of the page's calls go on its WebSocket (`runSocket.ask`) and which are requests of the browser's own. A browser
// gives a page six connections to Filament, and a call holds one until its answer ends: with four turns, the events'
// stream and a compaction under way no other chat opened (the owner's of 12-23). So what a person's press starts goes on
// the socket, whatever it does — a turn, a compaction, an install, a checkout, a dialog that waits for them — and the six
// are left to the reads. A read that waits for a model, an MCP server or another machine goes on the socket too.

/**
 * The writes the browser asks itself: a sign-out, whose answer sets a cookie, which no script can, and a device taken
 * out, which may be this page's own, whose socket ends with it before the answer.
 */
const BROWSERS_OWN = /^(?:POST \/api\/remote\/sign-out|DELETE \/api\/remote\/devices\/[^/]+)$/;

/** The reads that wait for something other than Filament, as the admin API names them; one of them by its query. @type {readonly string[]} */
export const WAITING_READS = Object.freeze([
  "/models?refresh=1",
  "/upstreams/:id/test",
  "/sessions/:id/second-looks/:look",
  "/sessions/:id/thread-view",
  "/space/:project/pulls/tools",
  "/space/:project/needs/:id/draft",
  "/space/:project/dashboards/:name/tools",
  "/lsp/symbols",
  "/remote-work/places",
  "/remote/tailscale",
  "/remote/lan",
  "/community",
]);

const READS = WAITING_READS.map((row) => {
  const [path, query = ""] = row.split("?");
  return { path: new RegExp(`^/api${path.replace(/:[a-z]+/g, "[^/]+")}$`), query };
});

/** Whether a call goes on the page's socket. @param {string} method @param {string} url  its address on the page's own host */
export function carried(method, url) {
  const [path, query = ""] = String(url).split("?");
  const how = method.toUpperCase();
  if (how !== "GET") return !BROWSERS_OWN.test(`${how} ${path}`);
  return READS.some((r) => r.path.test(path) && (!r.query || query.split("&").includes(r.query)));
}
