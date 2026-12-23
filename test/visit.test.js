// @ts-check
// The chat page as a website's visitor has it (src/ui/harness/lib/visit.js): which visit an address says, and the asks a
// visitor's page makes, held equal to what the server lets a visitor ask (src/http/admin/embed.js GUEST_ROUTES).
import { test } from "node:test";
import assert from "node:assert/strict";
import { GUEST_ROUTES } from "../src/http/admin/embed.js";
import { lift } from "./helpers/app-lift.js";
import { until } from "./helpers/wait.js";
import { GUEST_ASKS, guestAsk, siteTabOf, visitOf, whoOf, withSent } from "../src/ui/harness/lib/visit.js";

test("a visitor's page asks what the server takes from it: the same calls, queries and fields", () => {
  const server = Object.fromEntries(Object.entries(GUEST_ROUTES).map(([k, r]) => [k, { query: [...(/** @type {any} */ (r).query || [])].sort(), body: Object.keys(/** @type {any} */ (r).body || {}).sort() }]));
  for (const [k, r] of Object.entries(GUEST_ASKS)) {
    assert.ok(server[k], `${k} is no visitor's at the server`);
    assert.deepEqual([...(r.query || [])].sort(), server[k].query, `${k}: its query`);
    assert.deepEqual([...(r.body || [])].sort(), server[k].body, `${k}: its body`);
  }
  assert.deepEqual(Object.keys(server).filter((k) => !(k in GUEST_ASKS) && !/^GET \/runs\/socket/.test(k)), [], "the page knows each call it may make");
});

test("an ask is sent with what its row takes and nothing else; one that is no visitor's is never sent", () => {
  assert.deepEqual(guestAsk("/sessions/h1/turns", { method: "POST", body: { content: "hi", model: "x", sendId: "s1" } }), { path: "/sessions/h1/turns", init: { method: "POST", body: { content: "hi", sendId: "s1" } } });
  assert.deepEqual(guestAsk("/sessions/h1?open=1&meta=1"), { path: "/sessions/h1?open=1", init: undefined });
  for (const [path, method] of [["/config", "GET"], ["/sessions/h1/turns/3", "DELETE"], ["/sessions/holders", "GET"], ["/sessions/h1", "PATCH"]]) assert.equal(guestAsk(path, { method }), null, `${method} ${path}`);
});

test("an address says whose page it is, and the tab the website fills only on a visit to the whole", () => {
  assert.equal(visitOf("?host=website&visit=chat"), "chat");
  assert.equal(visitOf("?host=website&visit=full&view=chat"), "full");
  for (const s of ["", "?visit=full", "?host=jetbrains&visit=chat", "?host=website&visit=all", "?host=website&visit=full&pane=x"]) assert.equal(visitOf(s), "", s);
  assert.equal(siteTabOf("?host=website&visit=full&tab=Canvas"), "Canvas");
  for (const s of ["?host=website&visit=chat&tab=Canvas", "?host=website&visit=full", "?host=website&visit=full&tab=%3Cb%3E", `?host=website&visit=full&tab=${"a".repeat(25)}`]) assert.equal(siteTabOf(s), "", s);
});

test("the page opens with what the website sent beside its ticket, and nothing else of the address", () => {
  const sent = new URLSearchParams({ ticket: "secret", look: '{"dark":true}', tab: "Canvas", visit: "full" });
  const to = new URL(withSent("/ui/harness.html?host=website&visit=chat#/task/h1", sent), "http://x");
  assert.deepEqual([to.pathname, to.hash, Object.fromEntries(to.searchParams)], ["/ui/harness.html", "#/task/h1", { host: "website", visit: "chat", look: '{"dark":true}', tab: "Canvas" }]);
});

/** A visitor's page's own functions, run with what they reach stood in. @param {string[]} names @param {Record<string, any>} [scope] @returns {any} */
const lifted = (names, scope = {}) => {
  /** @type {any[]} */
  const said = [];
  /** @type {any[]} */
  const asked = [];
  const box = { over: "" };
  const page = {
    GUEST: true,
    VISIT: "chat",
    visit: { site: "https://site.example", full: false, until: 0 },
    VISIT_ENDS_MS: 300,
    VISIT_OVER_WORDS: "over",
    VISIT_OTHER_WORDS: "other",
    composer: { setOver: (/** @type {string} */ w) => void (box.over = w) },
    siteTalk: { framed: true, tell: (/** @type {string} */ type, /** @type {any} */ m) => void said.push([type, m?.why ?? ""]) },
    api: async (/** @type {string} */ path, /** @type {any} */ o) => void asked.push([path, o.body]),
    errText: String,
    answerWords: () => "yes",
    ...scope,
  };
  return { said, asked, box, page, ...lift(names, page) };
};

test("a visit's end is asked about ahead of it, and shuts the box at it, whatever is asked of the server", async () => {
  const p = lifted(["visitUntil", "visitOver", "wantTicket"]);
  p.page.visit.until = Date.now() + 340;
  p.visitUntil(p.page.visit.until);
  await until(() => p.said.length === 1, "the website asked");
  assert.deepEqual([p.said, p.box.over], [[["ticket-wanted", "ending"]], ""]);
  await until(() => p.box.over, "the box shut");
  assert.deepEqual([p.said.at(-1), p.box.over, p.page.visit.until], [["ticket-wanted", "over"], "over", 0]);
});

test("a page another visitor took the browser from asks for no ticket: one would end theirs", () => {
  const p = lifted(["visitOver", "wantTicket"]);
  p.page.visit.until = 5;
  p.visitOver(true);
  assert.deepEqual([p.said, p.box.over], [[["replaced", ""]], "other"]);
});

test("a visitor's answers go to their chat's asks, a sub-agent's and a coding agent's alike", async () => {
  const p = lifted(["askPath", "answerWorker", "answerAgent"], { subagentStore: { chainId: () => "c1", refresh: async () => {} } });
  await p.answerWorker("sa_1", { words: "red", choice: "1", allow: false, ask: 2 });
  await p.answerAgent({ chainId: "c1" }, { id: "q1", runId: "r9" }, { outcome: "answered", answers: { q: { chosen: ["a"] } } });
  assert.deepEqual(p.asked, [
    ["/sessions/c1/asks/sa_1.2/answer", { words: "red", allow: false }],
    ["/sessions/c1/asks/r9.q1/answer", { outcome: "answered", answers: { q: { chosen: ["a"] } } }],
  ]);
  for (const [path, body] of p.asked) assert.deepEqual(guestAsk(path, { method: "POST", body })?.init?.body, body, "all of it is a visitor's to send");
});

test("the page's address says whose it is, for the drafts it keeps", () => {
  assert.equal(whoOf("?host=website&visit=chat&who=eRB_cjSnOLhG"), "eRB_cjSnOLhG");
  assert.deepEqual([whoOf("?visit=chat"), whoOf("?who=a%20b"), whoOf(`?who=${"a".repeat(40)}`)], ["", "", ""]);
});
