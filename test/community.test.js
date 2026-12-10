// @ts-check
// The ask to join Filament's Discord (the owner's of 12-11: "add another one asking people to join discord community",
// its link "on github so that it can be updated on the fly"): the invite read from the public repository with the
// shipped copy beneath it (src/services/community.js), its route (src/http/admin/community.js) and the card at the
// left bar's foot (src/ui/harness/lib/community-notice.js).
// (fails before: yes — there was no community card, link or route)
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { startApp } from "./helpers/app.js";
import { COMMUNITY_FRESH_MS, COMMUNITY_REMOTE, COMMUNITY_RETRY_MS, createCommunity, discordInvite, shippedLinks } from "../src/services/community.js";
import { COMMUNITY_LOOK_MS, communityInvite, communityNotice } from "../src/ui/harness/lib/community-notice.js";

/** @type {ReturnType<typeof stubDocument>} */
let doc;
beforeEach(() => {
  doc = stubDocument();
});
afterEach(() => doc.restore());

const flush = () => new Promise((r) => setImmediate(r));

test("an invite is a Discord one, and nothing else: discord.gg/<code> or discord.com/invite/<code>, https alone", () => {
  assert.equal(discordInvite("https://discord.gg/bQd8kPxpE"), "https://discord.gg/bQd8kPxpE");
  assert.equal(discordInvite(" https://discord.gg/abc-1/ "), "https://discord.gg/abc-1");
  assert.equal(discordInvite("https://discord.com/invite/abc"), "https://discord.com/invite/abc");
  for (const no of ["http://discord.gg/abc", "https://discord.gg.evil.com/abc", "https://evil.com/discord.gg/abc", "https://discord.com/abc", "https://discord.gg/abc?x=1", "https://u@discord.gg/abc", "https://discord.gg/a/b", "javascript:alert(1)", "", 42, null])
    assert.equal(discordInvite(no), "", String(no));
  // The copy every build ships holds the owner's invite.
  assert.equal(shippedLinks().discord, "https://discord.gg/bQd8kPxpE");
  assert.equal(COMMUNITY_REMOTE, "https://raw.githubusercontent.com/invertibleMatrix/filament/main/src/community.json");
});

test("the links: the repository's file once it reads, at most every six hours, one read however many ask; else the last read, else the shipped one", async () => {
  let t = 1000;
  /** @type {string[]} */
  const asked = [];
  /** @type {() => Promise<Response>} */
  let answer = async () => new Response(JSON.stringify({ discord: "https://discord.gg/new" }), { status: 200 });
  const community = createCommunity({
    fetch: async (url) => (asked.push(url), answer()),
    now: () => t,
    shipped: () => ({ discord: "https://discord.gg/shipped" }),
  });
  const [a, b] = await Promise.all([community.links(), community.links()]);
  assert.deepEqual([a.discord, b.discord, asked.length], ["https://discord.gg/new", "https://discord.gg/new", 1]);
  t += COMMUNITY_FRESH_MS - 1;
  await community.links();
  assert.equal(asked.length, 1, "fresh: not read again");
  // GitHub down: the last invite read stands, and it is tried again in half an hour.
  t += 1;
  answer = async () => new Response("", { status: 503 });
  assert.equal((await community.links()).discord, "https://discord.gg/new");
  assert.equal(asked.length, 2);
  t += COMMUNITY_RETRY_MS - 1;
  await community.links();
  assert.equal(asked.length, 2, "not before its retry");
  // The owner took the invite away there: the card goes everywhere.
  t += 1;
  answer = async () => new Response(JSON.stringify({ discord: "" }), { status: 200 });
  assert.equal((await community.links()).discord, "");
  // Never read: the shipped invite; a file that is no JSON, or sent on to no https address, is no read.
  const offline = createCommunity({ fetch: async () => { throw new Error("offline"); }, shipped: () => ({ discord: "https://discord.gg/shipped" }) });
  assert.equal((await offline.links()).discord, "https://discord.gg/shipped");
  const broken = createCommunity({ fetch: async () => new Response("<html>", { status: 200 }), shipped: () => ({ discord: "https://discord.gg/shipped" }) });
  assert.equal((await broken.links()).discord, "https://discord.gg/shipped");
  const sent = createCommunity({ fetch: async () => new Response(null, { status: 302, headers: { location: "http://example.com/x.json" } }), shipped: () => ({ discord: "https://discord.gg/shipped" }) });
  assert.equal((await sent.links()).discord, "https://discord.gg/shipped");
});

test("GET /community shows the card with the invite until POST /community/seen lets it go for the data folder", async () => {
  // A test's Filament reaches no GitHub (test/helpers/app.js): the shipped invite.
  const shim = await startApp({});
  try {
    assert.deepEqual(await (await shim.api("/api/community")).json(), { shows: true, discord: "https://discord.gg/bQd8kPxpE" });
    const seen = await shim.api("/api/community/seen", { method: "POST", body: {} });
    assert.equal(seen.status, 200, await seen.clone().text());
    assert.deepEqual(await (await shim.api("/api/community")).json(), { shows: false, discord: "" });
    assert.equal((await (await shim.api("/api/state")).json()).config?.ui?.community?.card, false);
  } finally {
    await shim.stop();
  }
});

/** A fake `api`: what GET /community answers, from a list; the POSTs it was sent. */
function fakeApi(/** @type {any[]} */ answers) {
  /** @type {string[]} */
  const posted = [];
  let i = 0;
  const api = async (/** @type {string} */ path, /** @type {any} */ o) => {
    if (o?.method === "POST") return posted.push(path), { shows: false, discord: "" };
    return answers[Math.min(i++, answers.length - 1)];
  };
  return { api, posted };
}

test("the card: shown while an invite is known, looked at each hour; Join opens it and Don't show again hides it, both for good", async () => {
  const yes = { shows: true, discord: "https://discord.gg/bQd8kPxpE" };
  const no = { shows: false, discord: "" };
  assert.equal(communityInvite(yes), yes.discord);
  assert.equal(communityInvite(no), "");
  assert.equal(communityInvite({ shows: true, discord: "javascript:alert(1)" }), "", "an address that is no web page is never opened");

  /** @type {(() => void)[]} */
  const timers = [];
  /** @type {any[]} */
  const stopped = [];
  /** @type {string[]} */
  const opened = [];
  const { api, posted } = fakeApi([no, yes, yes]);
  const n = communityNotice({ api, open: (u) => opened.push(u), every: (f, ms) => (assert.equal(ms, COMMUNITY_LOOK_MS), timers.push(f), "t"), stopEvery: (t) => stopped.push(t) });
  const el = /** @type {any} */ (n.el);
  await flush();
  assert.equal(el.hidden, true, "no invite yet: nothing");
  timers[0]();
  await flush();
  assert.equal(el.hidden, false, "an hour later the invite is known");
  assert.match(String(el.textContent), /^Join the communityMeet other Filament users on Discord.*Join DiscordDon't show again$/);
  assert.deepEqual(stopped, [], "shown: it still looks, so an invite changed or taken away reaches it");
  el.querySelector(".upd-go").dispatch("click");
  await flush();
  assert.deepEqual([opened, posted, el.hidden, stopped], [[yes.discord], ["/community/seen"], true, ["t"]]);

  // Don't show again: hidden, said, nothing opened.
  const b = fakeApi([yes]);
  /** @type {string[]} */
  const opened2 = [];
  const m = communityNotice({ api: b.api, open: (u) => opened2.push(u), every: () => "t", stopEvery: () => {} });
  await flush();
  const el2 = /** @type {any} */ (m.el);
  assert.equal(el2.hidden, false);
  el2.querySelector(".upd-later").dispatch("click");
  await flush();
  assert.deepEqual([el2.hidden, opened2, b.posted], [true, [], ["/community/seen"]]);

  // A view-only device's page: no card, nothing asked.
  const c = fakeApi([yes]);
  const v = communityNotice({ api: c.api, viewOnly: () => true, every: () => assert.fail("no looks") });
  await flush();
  assert.equal(/** @type {any} */ (v.el).hidden, true);
});
