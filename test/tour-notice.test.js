// @ts-check
// The left bar's card that asks to open the welcome tour (the owner's of 12-05: "add a card on the left bar that stays
// open until someone press Don't show again. The card asks users to open the welcome tour window. it is the similar card
// as filament update card."): the update's kind of card at the bar's foot, shown while `ui.welcome.card` is on; Open the
// tour opens the tour and leaves it there, Don't show again lets it go for the data folder. Its own file: the page's API
// binds the `fetch` of when it loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { startApp } from "./helpers/app.js";
import { CONFIG_SCHEMA } from "../src/core/schema.js";

/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];

// (fails before: yes — no lib/tour-notice.js: the left bar had no card for the tour)
test("the card asks to open the tour; Open opens it and the card stays; Don't show again lets it go for good", async () => {
  const doc = stubDocument();
  try {
    const { tourNotice, TOUR_NOTICE } = await import("../src/ui/harness/lib/tour-notice.js");
    /** @type {string[]} */
    const did = [];
    let asks = false;
    const card = tourNotice({ shows: () => asks, open: () => did.push("open"), letGo: () => did.push("let go") });
    const el = /** @type {any} */ (card.el);
    assert.equal(el.hidden, true, "hidden while nothing asks for it (no configuration read yet)");
    asks = true;
    card.paint();
    assert.equal(el.hidden, false, "shown once the configuration asks for it");
    assert.ok(el.classList.contains("upd-notice"), "the update's kind of card");
    assert.equal(el.textContent, `${TOUR_NOTICE.title}${TOUR_NOTICE.sub}OpenDon't show again`);
    assert.equal(el.textContent, "The welcome tourSet Filament up in a few minutes and see what it does. Every step can be skipped.OpenDon't show again");
    const go = el.querySelector(".upd-go");
    assert.equal(go.getAttribute("aria-label"), "Open the welcome tour", "its one word named whole for a screen reader");
    go.dispatch("click");
    assert.deepEqual(did, ["open"]);
    assert.equal(el.hidden, false, "Open leaves the card where it is");
    el.querySelector(".upd-later").dispatch("click");
    assert.deepEqual(did, ["open", "let go"]);
    assert.equal(el.hidden, true, "Don't show again: gone at once");
    card.paint();
    assert.equal(el.hidden, true, "and gone still, whatever a read says before the write lands");
  } finally {
    doc.restore();
  }
});

// (fails before: yes — no `ui.welcome.card` in the configuration and no `tourCardShows`)
test("the configuration asks for the card until Don't show again turns `ui.welcome.card` off; none read, no card", async () => {
  const { tourCardShows } = await import("../src/ui/harness/lib/tour-notice.js");
  assert.equal(tourCardShows(undefined), false, "no configuration: no card");
  assert.equal(tourCardShows({}), false, "the page's copy before it is read: no card, so one let go never shows for a moment");
  assert.equal(tourCardShows({ ui: { welcome: { seen: false, card: true } } }), true, "the server's, with its default: the card");
  assert.equal(tourCardShows({ ui: { welcome: { seen: true, card: true } } }), true, "the tour seen: the card stays");
  assert.equal(tourCardShows({ ui: { welcome: { seen: true, card: false } } }), false, "Don't show again: no card");
  assert.equal(/** @type {any} */ (CONFIG_SCHEMA).ui.welcome.card.default, true);
});

/**
 * The left bar on a stubbed page, with no chat, built from these ways and handed to `check`; the page as it was after.
 * @param {any} extra  the page's ways beyond the bar's own
 * @param {(host: any) => Promise<void>} check
 */
async function onBar(extra, check) {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  d.visibilityState = "visible";
  Object.assign(g.window, { setTimeout, clearTimeout, setInterval, clearInterval });
  g.EventSource = class {
    constructor() {
      this.onmessage = null;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  g.fetch = async () => ({ ok: true, status: 200, json: async () => ({ sessions: [], projects: [], runs: [], subagents: [] }) });
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const host = document.createElement("div");
    document.body.append(host);
    createSidebar(/** @type {any} */ (host), {
      onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {},
      limits: { rows: () => [], listen: () => () => {} },
      ...extra,
    });
    await check(host);
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    delete d.visibilityState;
    doc.restore();
  }
}

// (fails before: yes — the bar's foot had the update's card and the star's, and no card for the tour)
test("the bar's foot: the tour's card under the update's, above the star's, drawn again as the configuration moves", async () => {
  const { tourCardShows } = await import("../src/ui/harness/lib/tour-notice.js");
  const S = await import("../src/ui/harness/state.js");
  /** @type {string[]} */
  const did = [];
  await onBar({ tour: { shows: () => tourCardShows(S.state.config), open: () => did.push("open"), letGo: () => did.push("let go") } }, async (host) => {
    const cards = all(host, "upd-notice");
    // An IDE's ask to press first (lib/ide-notice.js), the Discord card between the tour's and the star's (the owner's
    // of 12-11, test/community.test.js).
    assert.equal(cards.length, 5, "the IDE's ask, the update's, the tour's, the Discord one and the star's");
    assert.ok(cards[0].classList.contains("ide-notice"), "the IDE's ask first");
    assert.ok(cards[2].classList.contains("tour-notice"), "the tour's third, under the update's");
    assert.ok(cards[3].classList.contains("community-notice"), "the Discord one below it");
    assert.ok(cards[4].classList.contains("star-notice"), "the star's last");
    const tour = cards[2];
    assert.equal(tour.hidden, true, "the configuration not read yet: hidden");
    const was = S.state.config;
    try {
      S.state.config = { ui: { welcome: { seen: false, card: true } } };
      S.configMoved();
      assert.equal(tour.hidden, false, "read, and it asks for the card: shown");
      tour.querySelector(".upd-go").dispatch("click");
      assert.deepEqual(did, ["open"]);
      S.state.config = { ui: { welcome: { seen: true, card: false } } };
      S.configMoved();
      assert.equal(tour.hidden, true, "turned off for the data folder (another window's Don't show again): gone");
      S.state.config = { ui: { welcome: { seen: true, card: true } } };
      S.configMoved();
      assert.equal(tour.hidden, false, "turned on again (`filament settings set ui.welcome.card true`): back");
    } finally {
      S.state.config = was;
    }
  });
  await onBar({}, async (host) => {
    assert.equal(all(host, "tour-notice").length, 0, "a page that hands no tour has no card");
  });
});

// (fails before: yes — the configuration had no `ui.welcome.card`: Don't show again's write was refused)
test("the data folder keeps Don't show again: the card asked for at first, turned off through the harness's own fields", async () => {
  const shim = await startApp({});
  try {
    const st = await (await shim.api("/api/state")).json();
    assert.equal(st.config?.ui?.welcome?.card, true);
    const w = await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "ui.welcome.card": false } } });
    assert.equal(w.status, 200, await w.clone().text());
    assert.equal((await (await shim.api("/api/state")).json()).config?.ui?.welcome?.card, false);
  } finally {
    await shim.stop();
  }
});
