// @ts-check
// What is in a coding agent's window, beside the chat (the Next request pane in an agent's chat): every piece of it
// under whose it is, its size and its own words, and each compaction the agent made — what it held before and after,
// the summary it kept, what Filament put back, and what Filament has said since. Read from the agent's own session file
// where it keeps one, else from Filament's log (src/app/agent-window). Each paint is made in place, so what is open
// stays open as the agent works.
import { h, morphChildren } from "../../lib/dom.js";
import { alike, drawnParts, filamentIn, readWindow, readWords, sum } from "../lib/agent-window.js";
import { releasesWithChat } from "../lib/release.js";
import { ago, icon, kids, segmented, stackBar, tok } from "../widgets/kit.js";

/** @typedef {import("../lib/agent-window.js").WindowNow} WindowNow */
/** @typedef {import("../lib/agent-window.js").Piece} Piece */
/** @typedef {import("../lib/agent-window.js").Cut} Cut */
/** @typedef {{ chat: any, coder: () => string, goToTurn: (n: number) => void, onToast: (msg: string, kind?: string) => void }} AgentWindowCtx */
/** @typedef {"now" | "cuts"} View */

/** How much of a piece's words is drawn at first, and how many of a long list of alike pieces. */
const WORDS_SHOWN = 5000;
const LIST_SHOWN = 12;

/**
 * How each chat's pane stands: its view; what is open in it — a part, alike pieces, a compaction, a piece's words, each
 * by its own key —; whether the compactions before what is read were asked for; and whether the newest is to be opened as
 * it is drawn. Kept as the pane closes and is drawn anew, until the page lets the chat go.
 * @type {Map<string, { view: View, open: Set<string>, all: boolean, newest: boolean }>}
 */
const standing = new Map();
releasesWithChat((chain) => void standing.delete(chain));
/** @param {string} chain */
function standingOf(chain) {
  const at = standing.get(chain) || { view: /** @type {View} */ ("now"), open: new Set(["part:filament"]), all: false, newest: true };
  standing.set(chain, at);
  return at;
}
/** The pane shows this view as it is drawn next: the popover's link to what came back. @param {string} chain @param {View} view */
export const showWindowView = (chain, view) => void Object.assign(standingOf(chain), { view, newest: true });

/** Each drawn pane's read again. @type {WeakMap<HTMLElement, () => void>} */
const drawers = new WeakMap();

const timeOf = (/** @type {number} */ at) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayOf = (/** @type {number} */ at) => {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString() ? "" : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, `;
};

/** @param {HTMLElement} body @param {AgentWindowCtx} ctx */
export function renderAgentWindow(body, ctx) {
  const chainId = String(ctx.chat?.chainId || "");
  if (!chainId) {
    body.append(h("div", { class: "pane-empty" }, "Nothing sent yet. What fills the agent's window shows here once the chat has started."));
    return;
  }
  const who = ctx.coder() || "The agent";
  const at = standingOf(chainId);
  const { open } = at;
  /** @type {WindowNow | null | undefined} */
  let win;
  let reading = false;
  let again = false;
  /** The compactions before those each read tells, once asked for. @type {Cut[] | null} */
  let earlier = null;
  let error = "";
  /** @type {Map<string, string | null>} */
  const words = new Map();
  const root = h("div", { class: "pane-scroll aw" });
  body.append(root);

  /** @param {string} key */
  const toggle = (key) => {
    if (!open.delete(key)) open.add(key);
    paint();
  };
  /** @param {string} key @param {any[]} line @param {() => any[]} inside @param {{ cls?: string, title?: string }} [o] */
  const fold = (key, line, inside, { cls = "", title = "" } = {}) => {
    const on = open.has(key);
    return h("div", { class: `aw-fold ${cls}${on ? " is-open" : ""}`, "data-key": key },
      h("button", { class: "aw-line", type: "button", "aria-expanded": String(on), ...(title ? { title } : {}), onclick: () => toggle(key) }, icon(h, "chevronRight", "aw-chev"), ...kids(line)),
      on ? h("div", { class: "aw-in" }, ...kids(inside())) : null);
  };

  /** @param {Piece} p @param {string} [where] */
  const pieceRow = (p, where = "") => {
    const key = `${where}${p.ref || `${p.label}:${p.at}`}`;
    const when = [p.turn ? `turn ${p.turn}` : "", p.at ? `${dayOf(p.at)}${timeOf(p.at)}` : ""].filter(Boolean).join(" · ");
    const line = [
      h("span", { class: "aw-what" }, h("span", { class: "aw-name" }, p.label), p.says ? h("span", { class: "aw-says" }, p.says.replace(/^\[Filament: /, "")) : null),
      when ? h("span", { class: "aw-when" }, when) : null,
      h("span", { class: "aw-tok" }, tok(p.tokens)),
    ];
    if (!p.ref) return h("div", { class: "aw-line is-still", "data-key": key, title: "The agent keeps these words sealed" }, h("span", { class: "aw-chev" }), ...kids(line));
    const ref = p.ref;
    return fold(key, line, () => {
      if (!words.has(ref)) {
        words.set(ref, null);
        readWords(chainId, ref).then((t) => words.set(ref, t || "Nothing is kept of these words."), () => words.set(ref, "These words could not be read.")).then(() => root.isConnected && paint());
      }
      const text = words.get(ref);
      if (text == null) return [h("div", { class: "aw-quiet" }, "Reading…")];
      const whole = open.has(`all:${key}`);
      return [
        h("pre", { class: "aw-words" }, whole ? text : text.slice(0, WORDS_SHOWN)),
        text.length > WORDS_SHOWN ? h("button", { class: "inst-link aw-more", type: "button", onclick: () => toggle(`all:${key}`) }, whole ? "Show less" : `Show all of it (${tok(p.tokens)} tokens)`) : null,
      ];
    }, { cls: "is-piece" });
  };
  /** @param {Piece[]} list @param {string} key @param {string} [where] */
  const pieceList = (list, key, where = "") => {
    const whole = open.has(`all:${key}`) || list.length <= LIST_SHOWN + 3;
    return [
      ...(whole ? list : list.slice(0, LIST_SHOWN)).map((p) => pieceRow(p, where)),
      whole && list.length <= LIST_SHOWN + 3 ? null : h("button", { class: "inst-link aw-more", type: "button", "data-key": `more:${key}`, onclick: () => toggle(`all:${key}`) }, whole ? "Show fewer" : `Show all ${list.length}`),
    ];
  };
  /** Alike pieces as one line, the largest first; a kind of one piece is that piece. @param {Piece[]} list @param {string} key */
  const alikeList = (list, key) => alike(list).map((g) => (g.pieces.length === 1
    ? pieceRow(g.pieces[0])
    : fold(`${key}/${g.key}`, [h("span", { class: "aw-what" }, h("span", { class: "aw-name" }, g.label)), h("span", { class: "aw-when" }, `${g.pieces.length} times`), h("span", { class: "aw-tok" }, tok(g.tokens))], () => pieceList([...g.pieces].sort((a, b) => b.tokens - a.tokens), `${key}/${g.key}`))));

  /** @param {WindowNow} w */
  const nowView = (w) => {
    const parts = drawnParts(w);
    const pieces = /** @type {Piece[]} */ (w.pieces || []);
    const held = w.held || sum(parts);
    return [
      h("div", { class: "aw-card", "data-key": "bar" },
        h("div", { class: "aw-fig" }, h("b", {}, tok(held)), h("span", {}, " tokens as its newest request went"), w.at ? h("span", { class: "aw-quiet" }, ` · ${ago(w.at)}`) : null),
        stackBar(h, parts.map((p) => ({ value: p.tokens, color: p.color || "var(--inst-track)", label: `${p.label(who)}: ${tok(p.tokens)}` })), { total: held, tall: true })),
      ...parts.map((p) => {
        const mine = pieces.filter((x) => p.parts.includes(x.part));
        const line = [
          h("span", { class: `inst-dot${p.color ? "" : " is-hollow"}`, style: p.color ? `background:${p.color}` : "" }),
          h("span", { class: "aw-what" }, h("span", { class: "aw-part" }, p.label(who))),
          h("span", { class: "aw-when" }, `${Math.max(1, Math.round((p.tokens / held) * 100))}%`),
          h("span", { class: "aw-tok" }, tok(p.tokens)),
        ];
        if (!mine.length) return h("div", { class: "aw-line is-part is-still", "data-key": `part:${p.id}`, title: p.title }, h("span", { class: "aw-chev" }), ...line);
        return fold(`part:${p.id}`, line, () => {
          if (p.id === "filament") {
            const tools = mine.filter((x) => /\.t\./.test(x.ref || "") && x.label.startsWith("Filament's tools"));
            const start = mine.filter((x) => !tools.includes(x) && /\.s\.|^g/.test(x.ref || "") && !x.back && x.at === mine[0]?.at);
            const rest = mine.filter((x) => !tools.includes(x) && !start.includes(x));
            return [...sub("Its standing words", start, "f-start"), ...sub("Its tools", tools, "f-tools"), ...sub(w.cuts ? "Since the last compaction, in order" : "Since, in order", rest, "f-since")];
          }
          return alikeList(mine, p.id);
        }, { cls: "is-part", title: p.title });
      }),
    ];
  };
  /** @param {string} title @param {Piece[]} list @param {string} key @param {string} [where] */
  const sub = (title, list, key, where = "") => (list.length ? [h("div", { class: "aw-sub", "data-key": `sub:${where}${key}` }, h("span", {}, title), h("span", { class: "aw-tok" }, tok(sum(list)))), ...pieceList(list, `${where}${key}`, where)] : []);

  /** @param {Cut} c @param {number} i @param {number} most */
  const cutCard = (c, i, most) => {
    const { standing: stood, back, notes } = filamentIn(c.first, c.filament);
    const summary = c.first.filter((p) => p.part === "summary");
    const again = c.first.filter((p) => ["own", "files"].includes(p.part) && !/\.s\./.test(p.ref || ""));
    const where = `cut${c.at}/`;
    const bar = (/** @type {number} */ n, /** @type {string} */ cls) => h("span", { class: `aw-bar ${cls}` }, h("span", { style: `width:${Math.max(1, Math.round((n / most) * 100))}%` }));
    const facts = [
      sum(summary) ? `summary ${tok(sum(summary))}` : "",
      sum(back) ? `Filament put back ${tok(sum(back))}` : "",
      notes.length ? `${notes.length} note${notes.length === 1 ? "" : "s"} since, ${tok(sum(notes))}` : "",
    ].filter(Boolean).join(" · ");
    return fold(`cut:${c.at}`, [
      h("span", { class: "aw-what is-cut" },
        h("span", { class: "aw-cut-head" }, h("b", {}, `${tok(c.before)} → ${tok(c.after)}`), h("span", { class: "aw-when" }, [c.turn ? `turn ${c.turn}` : "", `${dayOf(c.at)}${timeOf(c.at)}`, c.trigger === "manual" ? "you asked for it" : ""].filter(Boolean).join(" · "))),
        h("span", { class: "aw-bars", role: "img", "aria-label": `${tok(c.before)} before, ${tok(c.after)} after` }, bar(c.before, "is-before"), bar(c.after, "is-after")),
        facts ? h("span", { class: "aw-quiet" }, facts) : null),
    ], () => [
      ...sub("Its own summary", summary, "sum", where),
      ...sub("What Filament put back", back, "back", where),
      ...sub(`What ${who} read again or said to itself`, again, "again", where),
      ...sub("What Filament has said since, in order", notes, "notes", where),
      stood.length ? fold(`${where}stand`, [h("span", { class: "aw-what" }, h("span", { class: "aw-name" }, "Filament's words and tools that stood through it")), h("span", { class: "aw-tok" }, tok(sum(stood)))], () => pieceList(stood, `${where}stand`, where)) : null,
      c.turn ? h("button", { class: "inst-link aw-more", type: "button", onclick: () => ctx.goToTurn(Number(c.turn)) }, `Go to turn ${c.turn}`, icon(h, "chevronRight", "inst-link-chev")) : null,
    ], { cls: `is-cut${i === 0 ? " is-newest" : ""}` });
  };
  /** @param {WindowNow} w */
  const cutsView = (w) => {
    const list = [...(w.stretches || [])].reverse();
    const most = Math.max(1, ...list.map((c) => c.before));
    return [
      ...list.map((c, i) => cutCard(c, i, most)),
      !list.length ? h("div", { class: "pane-empty", "data-key": "none" }, w.more ? `${who} has not compacted in what was read so far.` : `${who} has not compacted its context in this session.`) : null,
      w.more ? h("button", { class: "ghost sm aw-earlier", type: "button", "data-key": "earlier", ...(reading && at.all ? { disabled: true } : {}), onclick: () => { at.all = true; draw(); } }, reading && at.all ? "Reading the earlier ones…" : "Earlier compactions") : null,
    ];
  };

  const seg = segmented(h, {
    ariaLabel: "What to show",
    options: [{ id: "now", label: "In it now" }, { id: "cuts", label: "Compactions" }],
    value: () => at.view,
    onChange: (v) => {
      at.view = v === "cuts" ? "cuts" : "now";
      paint();
    },
  });
  const listBox = h("div", { class: "aw-list" });
  const foot = h("p", { class: "aw-foot" });
  root.append(seg.el, listBox, foot);

  function paint() {
    if (win === undefined) return void morphChildren(listBox, [h("div", { class: "pane-empty" }, error || "Reading what it holds…")]);
    if (!win) return void morphChildren(listBox, [h("div", { class: "pane-empty" }, `Nothing is known yet of what ${who} holds: it shows after its first turn.`)]);
    if (at.view === "cuts" && at.newest && win.stretches?.length) {
      at.newest = false;
      open.add(`cut:${win.stretches.at(-1)?.at}`);
    }
    morphChildren(listBox, kids(at.view === "now" ? nowView(win) : cutsView(win)));
    morphChildren(foot, [win.source === "file"
      ? `Read from ${who}'s own session file, as it was sent. The sizes are estimates, brought to its own count.`
      : `${who} keeps no file Filament can read, so this is Filament's own log of what it put in, the chat's messages, and ${who}'s own count. The rest is said as not itemised.`]);
    seg.paint();
  }

  /** One read at a time; one asked for meanwhile — the earlier compactions — follows it. */
  function draw() {
    if (reading) return void (again = true);
    reading = true;
    again = false;
    paint();
    const all = at.all && !earlier;
    readWindow(chainId, { all })
      .then((w) => {
        if (all && w) earlier = w.stretches || [];
        const from = w?.stretches?.[0]?.at ?? Infinity;
        win = w && earlier ? { ...w, more: false, stretches: [...earlier.filter((c) => c.at < from), ...(w.stretches || [])] } : w;
        error = "";
      }, (e) => { error = `It could not be read: ${String(e?.message || e)}`; })
      .then(() => {
        reading = false;
        if (!root.isConnected) return;
        paint();
        if (again) draw();
      });
  }
  drawers.set(body, () => (reading ? paint() : draw()));
  draw();
}

/** @param {HTMLElement} body @param {AgentWindowCtx} ctx */
export function refreshAgentWindow(body, ctx) {
  const draw = drawers.get(body);
  if (draw) return draw();
  body.replaceChildren();
  renderAgentWindow(body, ctx);
}
