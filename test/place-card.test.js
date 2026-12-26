// @ts-check
// The git card the place chip opens (ui/harness/place-card.js and lib/place-words.js; the owner's of 12-26): the branch
// and its folder, what is in the way, three comparisons each told by what it is against, the last commits with the ones
// the remote lacks marked, and asks that write into the message box, never a git act.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

const g = /** @type {any} */ (globalThis);
/** What the server answers for the place and its facts. @type {{ place: any, facts: any }} */
const says = { place: null, facts: null };
/** @type {string[]} */
const asked = [];
const realFetch = g.fetch;
g.fetch = async (/** @type {any} */ url, /** @type {any} */ init) => {
  if (typeof url !== "string" || !url.startsWith("/api/git/place")) return realFetch(url, init);
  asked.push(url);
  return new Response(JSON.stringify(url.startsWith("/api/git/place/facts") ? says.facts : says.place), { status: 200, headers: { "content-type": "application/json" } });
};
after(() => { g.fetch = realFetch; });
const { createHeader } = await import("../src/ui/harness/header.js");
const w = await import("../src/ui/harness/lib/place-words.js");

const NOW = Date.now();
const loose = (/** @type {any} */ o = {}) => ({ files: 0, added: 0, removed: 0, untracked: 0, staged: 0, conflicted: 0, uncounted: 0, ...o });
const MAIN = { ok: true, cwd: "H:/app", place: "H:/app", main: "H:/app", worktree: false, branch: "main", detached: false, head: "abc1234", base: "main", onBase: true, ahead: 0, behind: 0, doing: "", upstream: { name: "origin/main", ahead: 2, behind: 0, gone: false }, uncommitted: loose({ files: 5, added: 40, removed: 3, untracked: 2 }), sinceBase: { files: 5, added: 40, removed: 3 }, also: [] };
const PAGES = { name: "origin", site: "GitHub", home: "https://github.com/o/r", branch: "https://github.com/o/r/tree/main", commit: "https://github.com/o/r/commit/", request: null };
const FACTS = { ok: true, commits: [{ hash: "abc1234", at: NOW - 60_000, subject: "Newest", there: false }, { hash: "def5678", at: NOW - 3 * 3_600_000, subject: "Older", there: true }], onRemote: { name: "origin/main", ahead: 2, behind: 0, gone: false }, remote: PAGES, checkedAt: NOW - 2 * 3_600_000 };

test("the words: uncommitted in parts, the base, the remote, the pill's word on the base", () => {
  assert.equal(w.uncommittedParts(loose({ files: 5, untracked: 2, staged: 1 })), "3 changed, 2 new · 1 staged");
  assert.equal(w.uncommittedParts(loose({ files: 2, untracked: 2, uncounted: 1 })), "all new · lines of 1 large file not counted");
  assert.equal(w.uncommittedParts(loose()), "");
  assert.deepEqual([w.baseSaid(MAIN), w.baseSaid({ ...MAIN, onBase: false, ahead: 6, behind: 2 }), w.baseSaid({ ...MAIN, onBase: false, ahead: 0, behind: 1, fresh: false }), w.baseSaid({ ...MAIN, onBase: false, fresh: true })],
    [null, "6 commits ahead, 2 behind", "merged, 1 commit behind", "nothing of its own yet"]);
  const said = (/** @type {any} */ on, /** @type {any} */ p = MAIN) => { const r = w.remoteSaid(p, { ...FACTS, onRemote: on }); return r && [r.label, r.said, r.push, r.pull]; };
  assert.deepEqual(said({ name: "origin/main", ahead: 3, behind: 0, gone: false }), ["On origin", "3 commits to push", true, false]);
  assert.deepEqual(said({ name: "origin/main", ahead: 3, behind: 1, gone: false }), ["On origin", "3 to push, 1 to pull", true, true]);
  assert.deepEqual(said({ name: "origin/main", ahead: 0, behind: 0, gone: false }), ["On origin", "up to date", false, false]);
  assert.deepEqual(said({ name: "origin/main", ahead: null, behind: null, gone: true }), ["On origin", "origin/main is gone", false, false]);
  assert.deepEqual(said(null), ["On origin", "not there yet", true, false]);
  assert.deepEqual(said({ name: "origin/main", ahead: 1, behind: 2, gone: false }, { ...MAIN, branch: "fix", onBase: false }), ["Against origin/main", "1 commit ahead, 2 behind", false, false], "one of another name: compared, nothing to push there");
  assert.equal(w.remoteSaid(MAIN, null)?.said, "2 commits to push", "before the facts are read, the status's word");
  assert.deepEqual([w.pushWords(MAIN), w.pushWords({ ...MAIN, onBase: false }), w.pushWords({ ...MAIN, upstream: { name: "origin/main", ahead: 0, behind: 0, gone: false } })], ["2 to push", "", ""]);
});

test("what is in the way: a merge half done, conflicts, no branch; nothing on an ordinary place", () => {
  assert.equal(w.inTheWay(MAIN), null);
  assert.deepEqual([w.inTheWay({ ...MAIN, doing: "a rebase", uncommitted: loose({ files: 1, conflicted: 1 }) })?.title, w.inTheWay({ ...MAIN, doing: "a merge" })?.sub], ["A rebase is half done", "no conflicts left: it waits to be finished"]);
  assert.match(String(w.inTheWay({ ...MAIN, doing: "a merge", uncommitted: loose({ files: 1, conflicted: 1 }) })?.ask), /^Finish the merge that stands half done in this folder: resolve its conflicts/);
  assert.equal(w.inTheWay({ ...MAIN, branch: null, detached: true })?.title, "No branch is checked out");
});

test("how long ago, short", () => {
  const at = (/** @type {number} */ min) => w.ageShort(NOW - min * 60_000, NOW);
  assert.deepEqual([at(0.4), at(5), at(61), at(60 * 50), at(60 * 24 * 21)], ["now", "5 min", "1 h", "2 d", "3 w"]);
  assert.equal(w.heardWords(NOW - 120 * 60_000, NOW), "last heard of 2 h ago");
});

/** The header's chip on a page, its card opened. @param {any} [cb] */
async function opened(cb = {}) {
  const d = stubDocument();
  const doc = /** @type {any} */ (d.document);
  const noop = () => {};
  const hd = /** @type {any} */ (createHeader(/** @type {any} */ ({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, onToast: noop, getChat: () => null, ...cb })));
  hd.folderIn.dispatchEvent = () => true;
  doc.body.append(hd.place);
  hd.setChat({ id: "c", chainId: "s", cwd: "H:/app", turns: [] });
  const until = async (/** @type {() => any} */ is) => { for (let i = 0; i < 200 && !is(); i++) await new Promise((r) => setTimeout(r, 5)); return is(); };
  await until(() => !hd.place.querySelector(".place-chip").classList.contains("hidden"));
  hd.place.querySelector(".place-chip").click();
  const card = () => doc.body.querySelector(".place-card");
  await until(() => card()?.querySelector(".gc-rows"));
  return { d, doc, hd, card, until };
}

test("the card opens on what the header read, then its facts; each ask writes into the message box and closes it", async () => {
  Object.assign(says, { place: MAIN, facts: FACTS });
  asked.length = 0;
  /** @type {string[]} */
  const box = [];
  const { d, card, until } = await opened({ onAsk: (/** @type {string} */ words) => box.push(words) });
  try {
    assert.equal(card().querySelector(".gc-name").textContent, "main");
    await until(() => card().querySelector(".gc-commit"));
    assert.ok(asked.some((u) => u === "/api/git/place/facts?cwd=H%3A%2Fapp"));
    assert.deepEqual([...card().querySelectorAll(".gc-commit")].map((/** @type {any} */ c) => [c.tagName.toLowerCase(), c.classList.contains("is-mine"), c.getAttribute("href")]), [["div", true, null], ["a", false, "https://github.com/o/r/commit/def5678"]], "one the remote lacks has no page there");
    const lines = card().querySelector(".gc-lines");
    assert.equal(lines.getAttribute("aria-label"), "40 lines added, 3 lines removed");
    assert.deepEqual([...card().querySelectorAll(".gc-ask")].map((/** @type {any} */ b) => b.textContent), ["Commit…", "Push…"]);
    assert.ok([...card().querySelectorAll(".gc-ask")].every((/** @type {any} */ b) => b.hasAttribute("data-writes")), "a view-only device has none");
    [...card().querySelectorAll(".gc-ask")][1].click();
    assert.deepEqual(box, ["Push main to origin."]);
    assert.equal(card(), null, "closed, the box in sight");
  } finally {
    d.restore();
  }
});

test("an open card follows the place: a merge begun meanwhile stands over the rows, and Move is offered as the turn ends", async () => {
  Object.assign(says, { place: MAIN, facts: FACTS });
  const { d, hd, card, until } = await opened({ onMove: () => {} });
  try {
    assert.equal(card().querySelector(".gc-way"), null);
    says.place = { ...MAIN, doing: "a merge", uncommitted: loose({ files: 2, conflicted: 2 }) };
    hd.gitMoved({ type: "git-moved", what: "place", folders: ["H:/app"] });
    assert.ok(await until(() => card().querySelector(".gc-way")), "drawn in the card that stands");
    assert.match(card().querySelector(".gc-way").textContent, /A merge is half done.*2 files in conflict/);
    assert.ok(hd.place.querySelector(".place-chip").classList.contains("is-way"), "and on the pill");
  } finally {
    d.restore();
  }
});
