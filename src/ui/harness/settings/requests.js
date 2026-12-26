// @ts-check
// Settings › Requests (the owner's of 12-26: the old console's Traffic, in the app): every model call this Filament
// carries, as it happens — the person's chats', other programs', Filament's own —, a turn one row with its calls under
// it. Read once in brief (`GET /requests?brief=1`), then each start and end as the server says it, over a stream of the
// page's own that lives as long as the page is looked at; what a running one has written so far is `GET /live`'s, once a
// second while one runs. A row opens its details (settings/request-details.js). The words are lib/request-view.js's.
import { h, morphChildren } from "../../lib/dom.js";
import { holdWhileShown } from "../../lib/put-away.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { segments, toggle } from "../lib/parts.js";
import { dayOf, isRunning, parentOf, requestRows, SHOWS, WHOSE } from "../lib/request-view.js";
import { WORDS } from "../lib/words.js";
import { alertStrip } from "../alerts.js";
import { openRequest } from "./request-details.js";

/** How many requests the page reads at first, and how many more with each Show older. */
const FIRST = 200;
const MORE = 300;
/** The most the page holds while it stands open: past it the oldest go, and Show older reads them again. */
const MOST = 2300;
/** How often what runs is read again. */
const LOOK_MS = 1000;
/** Scrolled past this, what comes in new waits over the list rather than moving it. */
const HELD_PX = 60;

/** The feed the page listens to while it stands. @param {(msg: any) => void} fn @returns {() => void} */
function listenTo(fn) {
  const source = new EventSource("/api/events?only=record");
  source.onmessage = (e) => {
    try {
      fn(JSON.parse(e.data));
    } catch {}
  };
  const letGo = holdWhileShown(() => source.close());
  return () => {
    letGo();
    source.close();
  };
}

/** What a request that starts or ends takes over the one listed: a turn's words of what it does now go with its end. @param {any} was @param {any} now */
const moved = (was, now) => (isRunning(now) ? { ...was, ...now } : now);

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, chatTitle?: (chain: string) => string, alerts?: import("../alerts.js").AlertKeeper }} [cb]  `chatTitle`: a chat's name in the left bar
 * @param {{ h?: typeof h, api?: typeof api, listen?: typeof listenTo, every?: (fn: () => void, ms: number) => () => void, now?: () => number, open?: typeof openRequest }} [io]
 */
export function renderRequests(body, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const now = io.now || Date.now;
  const every = io.every || ((fn, ms) => {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  });
  const toast = cb.onToast || (() => {});
  /** The chats' names as this draw said them: a turn's rows ask for one many times. @type {Map<string, string>} */
  const titles = new Map();
  const titleOf = (/** @type {string} */ chain) => {
    if (!titles.has(chain)) titles.set(chain, cb.chatTitle?.(chain) || "");
    return titles.get(chain) || "";
  };

  /** The requests known, by id; null before the first read. @type {Map<string, any> | null} */
  let known = null;
  /** The ids listed, the newest first: what came in while the page is scrolled waits in `fresh`. @type {string[]} */
  let listed = [];
  /** @type {Set<string>} */
  const fresh = new Set();
  let want = FIRST;
  /** Whether the server holds more than was read. */
  let older = false;
  let why = "";
  let show = "all";
  let whose = "all";
  let text = "";
  /** The turns whose calls show. @type {Set<string>} */
  const open = new Set();
  /** @type {Map<string, string>} */
  const names = new Map();
  const nameOf = (/** @type {string} */ id) => names.get(id) || id;

  const count = m("span", { class: "rq-count" });
  const search = /** @type {HTMLInputElement} */ (m("input", {
    class: "zc-input rq-search", type: "search", placeholder: WORDS.search, "aria-label": "Search the requests by chat, program, model, provider or error", spellcheck: "false",
    oninput: (/** @type {any} */ e) => { text = String(e.target.value || ""); narrowed(); },
  }));
  const bar = m("div", { class: "rq-bar" });
  const drawBar = () => morphChildren(bar, [
    m("h2", { "data-key": "h" }, "Requests"), count, m("span", { class: "rq-grow", "data-key": "g" }),
    m("div", { class: "rq-picks", "data-key": "p" },
      segments(m, { label: "Which requests", value: show, options: [...SHOWS], onChange: (id) => { show = id; drawBar(); narrowed(); } }),
      segments(m, { label: "Whose requests", value: whose, options: [...WHOSE], onChange: (id) => { whose = id; drawBar(); narrowed(); } })),
    search,
  ]);
  const newer = m("button", { class: "rq-newer", type: "button", hidden: "", onclick: () => { take(); scroller.scrollTop = 0; } });
  const list = m("div", { class: "rq-list", role: "table", "aria-label": "Requests, the newest first" });
  const foot = m("div", { class: "rq-foot" });
  const scroller = m("div", { class: "rq-scroll", onscroll: () => { if (fresh.size && scroller.scrollTop <= HELD_PX) take(); } }, list, foot);
  body.replaceChildren(m("div", { class: "nset rq" }, bar, alertStrip(cb.alerts, { h: m }), m("div", { class: "rq-box" }, newer, scroller)));

  /** The list narrowed: every request the server holds is what it is narrowed from, not the newest few (deep-online-research, 12-26: a search that misses what is older reads as "it never happened"). */
  function narrowed() {
    draw();
    if (!older || (show === "all" && whose === "all" && !text.trim())) return;
    want = MOST;
    void read();
  }

  /** What waited over the list comes into it. */
  function take() {
    listed = [...[...fresh].reverse(), ...listed];
    fresh.clear();
    draw();
  }

  /** A row's words as last drawn and its element, so one nothing moved on stands as it is. @type {Map<string, { said: string, el: HTMLElement }>} */
  let drawn = new Map();

  /** @param {import("../lib/request-view.js").Row} row */
  function rowEl(row) {
    const { r, standing } = row;
    return m("div", { class: `rq-row is-${standing.tone}${row.depth ? " is-under" : ""}`, role: "row", "data-key": r.id, ...(row.depth && { style: `--depth:${row.depth}` }) },
      m("button", { class: "rq-open", type: "button", "aria-label": `${row.who}${row.what ? `, ${row.what}` : ""}, ${row.model}: ${standing.word}`, onclick: () => show1(r.id) }),
      m("span", { class: "rq-at", role: "cell", title: new Date(row.at).toLocaleString() }, new Date(row.at).toLocaleTimeString()),
      m("span", { class: "rq-who", role: "cell" },
        row.calls ? m("button", { class: "rq-calls", type: "button", "aria-expanded": String(row.open), title: row.open ? "Put its calls away" : "Show its calls", onclick: () => { if (!open.delete(r.id)) open.add(r.id); draw(); } }, m("span", { class: "rq-chev", html: ICONS.chevronRight }), String(row.calls)) : null,
        m("span", { class: "rq-name", title: [row.who, row.what].filter(Boolean).join(" · ") }, row.depth && row.what ? null : m("b", {}, row.who), row.what ? m("span", { class: "rq-what" }, row.what) : null)),
      m("span", { class: "rq-model", role: "cell", title: [row.model, row.went].filter(Boolean).join(" · ") }, row.model || "–", row.went ? m("span", { class: "rq-went" }, row.went) : null, row.tried ? m("span", { class: "rq-tried", title: "A provider before it did not answer; the details say which and why" }, "backup") : null),
      m("span", { class: "rq-fig rq-read", role: "cell", title: "Tokens read, the cache's too" }, row.read),
      m("span", { class: "rq-fig rq-wrote", role: "cell", title: "Tokens written" }, row.wrote),
      m("span", { class: "rq-fig", role: "cell" }, row.took),
      m("span", { class: "rq-fig rq-price", role: "cell" }, row.price),
      m("span", { class: "rq-word", role: "cell", title: standing.title }, m("i", { class: "rq-dot", "aria-hidden": "true" }), standing.tone === "ok" ? null : m("span", { class: "rq-said" }, standing.word)),
      isRunning(r) ? m("button", { class: "rq-stop", type: "button", "data-writes": "", title: row.chain ? "Stop its turn" : "Stop this request", "aria-label": `Stop ${row.model}`, onclick: () => void stop(r.id) }, "Stop") : null);
  }

  /** A day's own line, or what runs': its name, and what the figures under it are. @param {string} name @param {string} key */
  const dayEl = (name, key) => m("div", { class: "rq-day", role: "row", "data-key": key }, m("span", { class: "rq-daynm" }, name),
    m("span", { class: "rq-fig rq-read" }, "Read"), m("span", { class: "rq-fig rq-wrote" }, "Wrote"), m("span", { class: "rq-fig" }, "Took"), m("span", { class: "rq-fig rq-price" }, "Cost"));

  /** @param {string} id */
  const show1 = (id) => void (io.open || openRequest)(id, { nameOf, titleOf, toast, stop: () => stop(id) });

  /** @param {string} id */
  async function stop(id) {
    try {
      await call(`/requests/${encodeURIComponent(id)}/cancel`, { method: "POST" });
      toast("Stopping it");
    } catch (/** @type {any} */ e) {
      toast(String(e?.message || e), "err");
    }
  }

  function draw() {
    if (!known) {
      morphChildren(list, [why ? m("p", { class: "set-error", "data-key": "why" }, `The requests could not be read: ${why}`) : m("p", { class: "rq-none", "data-key": "wait" }, "Reading the requests…")]);
      return;
    }
    const map = known;
    titles.clear();
    const seen = requestRows(listed.map((id) => map.get(id)).filter(Boolean), { show, whose, text, open, nameOf, titleOf });
    count.textContent = [seen.running ? `${seen.running} running` : "", seen.failed ? `${seen.failed} failed` : ""].filter(Boolean).join(" · ");
    /** @type {typeof drawn} */
    const next = new Map();
    /** @type {any[]} */
    const wanted = [];
    let day = "";
    /** @param {import("../lib/request-view.js").Row} row */
    const put = (row) => {
      const { r, ...words } = row;
      const said = JSON.stringify(words);
      const was = drawn.get(row.id);
      const el = was && was.said === said ? was.el : rowEl(row);
      next.set(row.id, { said, el });
      wanted.push(el);
    };
    // What runs stands on top, with its calls; the rest under its day.
    let running = false;
    /** @type {typeof seen.rows} */
    const rest = [];
    for (const row of seen.rows) {
      if (!row.depth) running = isRunning(row.r);
      if (!running) rest.push(row);
      else {
        if (!wanted.length) wanted.push(dayEl("Running now", "day:now"));
        put(row);
      }
    }
    for (const row of rest) {
      const of = row.depth ? day : dayOf(row.at, now());
      if (of !== day) wanted.push(dayEl((day = of), `day:${of}`));
      put(row);
    }
    if (!seen.rows.length) wanted.push(m("p", { class: "rq-none", "data-key": "none" }, emptyWords()));
    morphChildren(list, wanted);
    // A row drawn over the one that stood is the one that stood: its next draw is compared with that.
    const at = new Map([...list.children].map((el) => [el.getAttribute("data-key"), el]));
    for (const [id, d] of next) d.el = /** @type {HTMLElement} */ (at.get(id) || d.el);
    drawn = next;
    newer.toggleAttribute("hidden", !fresh.size);
    newer.textContent = fresh.size === 1 ? "1 new request" : `${fresh.size} new requests`;
    morphChildren(foot, older && show !== "running" ? [m("button", { class: "ghost sm", type: "button", "data-key": "older", onclick: () => { want = Math.min(MOST, want + MORE); void read(); } }, "Show older")] : []);
  }

  const emptyWords = () =>
    text.trim() ? `No request matches “${text.trim()}”.`
      : show === "running" ? "Nothing is running now."
        : show === "failed" ? "None of these requests failed."
          : whose === "programs" ? "No other program has used this Filament yet. Settings › Connect other apps says how one does."
            : "No request yet. Each one stands here as it starts.";

  let reads = 0;
  async function read() {
    const mine = ++reads;
    try {
      const got = await call(`/requests?scope=all&brief=1&limit=${want}`);
      if (mine !== reads) return;
      known = new Map(got.requests.map((/** @type {any} */ r) => [r.id, { ...known?.get(r.id), ...r }]));
      listed = got.requests.map((/** @type {any} */ r) => r.id);
      older = got.requests.length >= want && want < MOST;
      fresh.clear();
      why = "";
    } catch (/** @type {any} */ e) {
      if (mine !== reads) return;
      why = String(e?.message || e);
    }
    draw();
    void look();
  }

  let looking = false;
  /** What runs now, read again: how long, how much it wrote, what a turn does between two calls. */
  async function look() {
    if (looking || !known || ![...known.values()].some(isRunning)) return;
    looking = true;
    try {
      const { active } = await call("/live");
      const live = new Map((active || []).map((/** @type {any} */ r) => [r.id, r]));
      for (const [id, r] of known) if (isRunning(r) && live.has(id)) known.set(id, { ...r, ...lifeOf(live.get(id)) });
      draw();
    } catch {
      // The next look asks again; the list says what was read before.
    } finally {
      looking = false;
    }
  }
  /** @param {any} r */
  const lifeOf = ({ phase, elapsedMs, liveOutTokens, stalled, sinceOutputMs, ttftMs, now: doing }) => ({ phase, elapsedMs, liveOutTokens, stalled, sinceOutputMs, ttftMs, now: doing });

  let due = false;
  /** One draw for every move of one moment. */
  const soon = () => {
    if (due) return;
    due = true;
    queueMicrotask(() => { due = false; draw(); });
  };

  let greeted = false;
  /** @param {any} msg */
  function heard(msg) {
    // The stream came back: what moved while it was down was said to nobody.
    if (msg?.type === "hello") return void (greeted ? read() : (greeted = true));
    if (!known || !msg?.record?.id) return;
    const { id } = msg.record;
    if (!known.has(id)) {
      const parent = parentOf(msg.record);
      // A call of a turn listed already goes under it; any other new one would push down what is being read.
      if (scroller.scrollTop > HELD_PX && !(parent && listed.includes(parent))) fresh.add(id);
      else listed.unshift(id);
      if (listed.length > MOST) for (const gone of listed.splice(MOST - MORE)) known.delete(gone), (older = true);
    }
    known.set(id, moved(known.get(id), msg.record));
    soon();
  }

  drawBar();
  draw();
  void call("/state").then((/** @type {any} */ s) => {
    for (const u of s?.config?.upstreams || []) if (u.name) names.set(u.id, u.name);
    draw();
  }).catch(() => {});
  void read();
  const unheard = (io.listen || listenTo)((msg) => heard(msg));
  const still = every(() => {
    if (!body.isConnected || !scroller.isConnected) {
      still();
      unheard();
      return;
    }
    void look();
  }, LOOK_MS);
}
