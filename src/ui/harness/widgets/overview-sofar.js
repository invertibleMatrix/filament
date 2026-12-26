// @ts-check
// Overview's This chat so far tiles that have no pill (proposal_ux §4.6): Tokens processed, Activity, Files changed,
// Compactions, How models did, Goal. Activity takes the page's whole width: the chat turn by turn, what it held over what
// it did, a compaction and a change of settings marked where they came. Each shows what the chat used since it started — a figure, one bar
// or one chart, at most three rows then "+N more" (§5.3) — and its back gives the rest. Their figures are
// lib/overview.js's, the chat's changes the page's read (`chatChanges`); a widget never fetches.
import { h } from "../../lib/dom.js";
import { goalPreviewEl } from "../conversation/cards.js";
import { planAround } from "../conversation/working.js";
import { activityOf, compactionsOf, foldColumns, modelsOf, storyOf, tokensOf } from "../lib/overview.js";
import { compactionFacts, compactionWords } from "../lib/labels.js";
import { prettyModel } from "../lib/families.js";
import { ago, barStrip, group, hero, legend, link, note, pct, row, spanWords, stackBar, tok } from "./kit.js";
import { factsHeld } from "./context.js";
import { cacheSaid, promptOf, seenPrompt } from "../../lib/cache-facts.js";

/** @typedef {import("./kit.js").Mk} Mk */
/** @typedef {import("./registry.js").WidgetContext} WidgetContext */
/** @typedef {import("./frame.js").WidgetSpec} WidgetSpec */

/** The most rows a tile's list shows before "+N more" (§5.3 rule 2). */
const ROWS = 3;

/** The parts of the tokens' bar, each in its thing's colour (§5.4): the cache green, what is new blue, out amber. */
const TOKEN_PARTS = Object.freeze([
  { key: "cacheRead", label: "From cache", color: "var(--color-sys-green)" },
  { key: "cacheWrite", label: "Into cache", color: "var(--color-sys-teal)" },
  { key: "input", label: "New in", color: "var(--color-sys-blue)" },
  { key: "output", label: "Out", color: "var(--color-sys-orange)" },
]);

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function tokensWidget(ctx) {
  const figures = () => tokensOf(ctx.view()?.settings?.usage);
  /** Some request of the chat said its cache numbers (lib/cache-facts.js): the cache's parts are figures then, else nothing counted them. */
  const said = () => cacheSaid(ctx.view()?.settings?.usage);
  /** And some said none: the share read back is of those that did, and says so. */
  const partial = () => {
    const u = ctx.view()?.settings?.usage;
    return said() && seenPrompt(u) < promptOf(u);
  };
  const parts = () => {
    const t = figures();
    return t ? TOKEN_PARTS.filter((p) => said() || !p.key.startsWith("cache")).map((p) => ({ label: p.label, color: p.color, value: t[/** @type {"cacheRead" | "cacheWrite" | "input" | "output"} */ (p.key)] })) : [];
  };
  return {
    id: "tokens",
    label: "Tokens processed",
    icon: "layers",
    ledger: true,
    state: () => (figures()?.total ? `${tok(/** @type {number} */ (figures()?.total))}` : "none yet"),
    tileTrail: (mk) => {
      const t = figures();
      const a = activityOf(ctx.turns());
      // A coding agent's turn is one request of Filament's, however many it made itself: turns, there.
      const what = ctx.accounts?.session?.() ? "turn" : "request";
      return t?.requests ? mk("span", { class: "ov-quiet" }, `${a.rounds && a.counted === a.turns ? `${a.rounds} step${a.rounds === 1 ? "" : "s"} · ` : ""}${t.requests} ${what}${t.requests === 1 ? "" : "s"}`) : null;
    },
    tile: (mk) => {
      const t = figures();
      if (!t?.total) return [note(mk, "Fills as you work: what each request reads, writes to the cache and gets back.")];
      return [
        hero(mk, { value: tok(t.total), caption: t.readShare != null ? `${pct(t.readShare, 1)} read back from cache${partial() ? ", where reported" : ""}` : "" }),
        stackBar(mk, parts()),
        legend(mk, parts().filter((p) => p.value > 0).map((p) => ({ color: p.color, label: p.label, value: tok(p.value) }))),
      ];
    },
    now: () => {
      const t = figures();
      if (!t?.total) return note(h, "No request has booked on this chat yet.");
      return group(h, ...parts().map((p) => row(h, { label: p.label, value: `${p.value.toLocaleString("en-US")} tokens` })), row(h, { label: "Requests", value: String(t.requests) }));
    },
    link: () => ({ label: "Open the run", onClick: () => ctx.openPane?.("run") }),
  };
}

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function activityWidget(ctx) {
  const figures = () => activityOf(ctx.turns());
  /** @param {Mk} mk @param {string} value @param {string} words @param {boolean} [warn] */
  const count = (mk, value, words, warn = false) => mk("span", { class: `ov-stat${warn ? " is-warn" : ""}` }, mk("b", {}, value), mk("span", {}, words));
  return {
    id: "activity",
    label: "Activity",
    icon: "listTodo",
    state: () => `${figures().turns} turn${figures().turns === 1 ? "" : "s"}`,
    empty: () => !figures().turns,
    tileTrail: (mk) => link(mk, "Open the run", () => ctx.openPane?.("run")),
    tile: (mk, size) => {
      const a = figures();
      // Older turns were kept before Filament counted their calls: the counts are the counted turns', said so.
      const partly = a.counted < a.turns;
      const stats = mk("div", { class: "ov-stats" },
          count(mk, String(a.turns), a.turns === 1 ? "turn" : "turns"),
          count(mk, a.counted ? String(a.rounds) : "—", a.rounds === 1 ? "step" : "steps"),
          count(mk, a.counted ? String(a.calls) : "—", "tool calls"),
          count(mk, String(a.failed), a.failed === 1 ? "failed request" : "failed requests", a.failed > 0),
          a.worked >= 1000 ? count(mk, spanWords(a.worked), "at work") : null,
          partly && a.counted ? mk("span", { class: "ov-quiet ov-stats-note", title: `${a.turns - a.counted} older turn${a.turns - a.counted === 1 ? " was" : "s were"} kept before Filament counted their calls` }, `in ${a.counted} of ${a.turns} turns`) : null);
      if (size === "W") return [mk("div", { class: "ov-act" }, stats, storyEl(mk, storyOf(ctx.turns(), factsHeld), (n) => ctx.scrollToTurn(n)))];
      return [
        stats,
        size === "S" ? null : barStrip(mk, foldColumns(a.perTurn).map((c, i, all) => ({ value: c.value, label: `${c.label}: ${c.value} tool call${c.value === 1 ? "" : "s"}`, mark: i === all.length - 1 })), { height: 30, ariaLabel: "Tool calls per turn", slots: 24 }),
      ];
    },
    now: () => {
      const a = figures();
      return [
        group(h,
          row(h, { label: "Turns", value: String(a.turns) }),
          row(h, { label: "Steps", sub: "the main agent's goes: each calls tools, then reads what they answer", value: String(a.rounds) }),
          row(h, { label: "Tool calls", value: String(a.calls) }),
          row(h, { label: "At work", sub: "each turn's own time, added up", value: a.worked ? spanWords(a.worked) : "—" }),
          row(h, { label: "Failed requests", sub: "the main agent's that ended in an error", value: String(a.failed) })),
        a.counted < a.turns ? note(h, `${a.turns - a.counted} older turn${a.turns - a.counted === 1 ? " was" : "s were"} kept before Filament counted their calls; they count none.`) : null,
      ].filter(Boolean);
    },
    link: () => ({ label: "Open the run", onClick: () => ctx.openPane?.("run") }),
  };
}

/**
 * The chat's story (lib/overview.js `storyOf`): a column for each turn, or for a group of the oldest — what it held in
 * the window over what the turn did —, with a mark where the chat was compacted and one where its settings moved, its
 * ends dated. A column pressed opens its turn in the chat; the picture is said whole in words to a screen reader.
 * @param {Mk} mk @param {ReturnType<typeof storyOf>} cols @param {(n: number) => void} open
 */
export function storyEl(mk, cols, open) {
  if (!cols.length) return null;
  const held = Math.max(1, ...cols.map((c) => c.held));
  const calls = Math.max(1, ...cols.map((c) => c.calls));
  const cuts = cols.reduce((n, c) => n + c.cuts, 0);
  const set = cols.reduce((n, c) => n + c.set, 0);
  const share = (/** @type {number} */ v, /** @type {number} */ of) => (v > 0 ? Math.max(6, Math.round((v / of) * 100)) : 0);
  const ends = [cols[0].at, cols[cols.length - 1].at].map((at) => (at ? ago(at) : ""));
  const when = ends[0] && ends[1] && ends[0] !== ends[1] ? ends.join(" → ") : ends[1];
  /** @param {(typeof cols)[number]} c */
  const words = (c) => [
    c.from === c.to ? `Turn ${c.to}` : `Turns ${c.from}–${c.to}`,
    c.at ? ago(c.at) : "",
    c.held ? `${tok(c.held)} held` : "",
    `${c.calls} tool call${c.calls === 1 ? "" : "s"}`,
    c.took ? `took ${spanWords(c.took)}` : "",
    c.failed ? `${c.failed} failed` : "",
    c.cuts ? (c.cuts === 1 ? "compacted before it" : `${c.cuts} compactions`) : "",
    c.set ? "settings changed before it" : "",
  ].filter(Boolean).join(" · ");
  const key = (/** @type {string} */ cls, /** @type {string} */ text) => mk("span", { class: "ov-story-key" }, mk("i", { class: cls }), text);
  return mk("div", { class: "ov-story" },
    mk("div", {
      class: "ov-story-cols", role: "img", style: `--n:${Math.max(cols.length, 42)}`,
      "aria-label": `The chat turn by turn, ${cols.length === 1 ? "one turn" : `turn ${cols[0].from} to ${cols[cols.length - 1].to}`}: at most ${tok(held)} tokens held${cuts ? `, ${cuts} compaction${cuts === 1 ? "" : "s"}` : ""}`,
    }, ...cols.map((c, i) => mk("span", {
      class: `ov-story-col${i === cols.length - 1 ? " is-last" : ""}`, title: `${words(c)} — press to open it`,
      onclick: (/** @type {Event} */ e) => { e.stopPropagation(); open(c.to); },
    },
      mk("i", { class: "ov-story-held" }, mk("i", { style: `height:${share(c.held, held)}%` })),
      mk("i", { class: `ov-story-mark${c.cuts ? " is-cut" : ""}${c.set ? " is-set" : ""}` }),
      mk("i", { class: "ov-story-did" }, mk("i", { class: c.failed ? "is-failed" : "", style: `height:${share(c.calls || (c.failed ? 1 : 0), calls)}%` }))))),
    mk("div", { class: "ov-story-foot" },
      key("is-held", "held in the window"), key("is-did", "tool calls"),
      cuts ? key("is-cut", `${cuts} compaction${cuts === 1 ? "" : "s"}`) : null,
      set ? key("is-set", `${set} change${set === 1 ? "" : "s"} of settings`) : null,
      mk("span", { class: "ov-story-when" }, when)));
}

/** A changed file's kind as the tile's legend says it, and its colour. @param {any} f */
const fileKind = (f) =>
  f.status === "added" ? { words: "new", color: "var(--color-sys-green)" }
  : f.status === "deleted" ? { words: "gone", color: "var(--color-sys-red)" }
  : f.status === "renamed" ? { words: "moved", color: "var(--color-sys-blue)" }
  : { words: "changed", color: "var(--color-sys-orange)" };

/** A path's last part. @param {string} p */
const leaf = (p) => String(p || "").split(/[\\/]/).filter(Boolean).at(-1) || String(p || "");

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function filesWidget(ctx) {
  const answer = () => ctx.chatChanges?.() ?? null;
  /** The files, most changed lines first. */
  const files = () => [...(answer()?.files || [])].sort((a, b) => (b.added + b.removed) - (a.added + a.removed));
  return {
    id: "files",
    label: "Files changed",
    icon: "fileDiff",
    state: () => {
      const t = answer()?.totals;
      return t?.files ? `+${t.added} −${t.removed}` : "none yet";
    },
    tileSub: () => (ctx.chat?.()?.git?.branch ? `on ${ctx.chat?.()?.git?.branch}` : ""),
    tileTrail: (mk) => link(mk, "Open Changes", () => ctx.openPane?.("changes")),
    // Nothing written yet: off the page until something is (the design pass of 10-24); the header's Changes stays.
    // A read that failed says so: it is no chat that changed nothing.
    empty: () => answer()?.totals?.files === 0 && !answer()?.unread,
    tile: (mk) => {
      const a = answer();
      if (a === null) return note(mk, "Reading what this chat changed…");
      const t = a.totals || { files: 0, added: 0, removed: 0 };
      if (!t.files) return [hero(mk, { value: "No changes" }), note(mk, a.note && !/recorded no change/.test(String(a.note)) ? String(a.note) : "Nothing this chat's agents wrote shows in git yet.")];
      const all = files();
      const top = all.slice(0, ROWS);
      const rest = all.slice(ROWS);
      const lines = rest.reduce((n, f) => n + f.added + f.removed, 0);
      return [
        mk("div", { class: "ov-diff" },
          mk("span", { class: "ov-diff-add" }, `+${t.added}`),
          mk("span", { class: "ov-diff-del" }, `−${t.removed}`),
          mk("span", { class: "ov-quiet" }, `${t.files} file${t.files === 1 ? "" : "s"}`)),
        stackBar(mk, [
          ...top.map((f) => ({ value: f.added + f.removed || 1, color: fileKind(f).color, label: `${f.path} +${f.added} −${f.removed}` })),
          ...(rest.length ? [{ value: lines || rest.length, color: "var(--inst-label-3)", label: `${rest.length} more, ${lines} lines` }] : []),
        ], { tall: true }),
        mk("div", { class: "ov-legend-line" }, ...top.map((f) => mk("span", { class: "ov-legend-item" }, mk("span", { class: "inst-dot", style: `background:${fileKind(f).color}` }), `${leaf(f.path)} ${fileKind(f).words}`)),
          rest.length ? mk("span", { class: "ov-legend-item" }, mk("span", { class: "inst-dot", style: "background:var(--inst-label-3)" }), `${rest.length} more`) : null),
      ];
    },
    now: () => {
      const list = files();
      if (!list.length) return note(h, "No file changes yet.");
      return [
        group(h, ...list.slice(0, 6).map((f) => row(h, { label: leaf(f.path), sub: f.path, value: f.binary ? "binary" : `+${f.added} −${f.removed}` }))),
        list.length > 6 ? note(h, `+${list.length - 6} more in Changes`) : null,
      ].filter(Boolean);
    },
    link: () => ({ label: "Open Changes", onClick: () => ctx.openPane?.("changes") }),
  };
}

/** A compaction's way in a few words: the agent's own, or Filament's summary. @param {any} b */
const compactionWay = (b) => (b.method === "own" ? "the agent's own" : b.method === "fold" ? "folded" : "Filament's summary");

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function compactionsWidget(ctx) {
  const list = () => compactionsOf(ctx.turns());
  return {
    id: "compactions",
    label: "Compactions",
    icon: "foldVertical",
    width: 360,
    state: () => String(list().length),
    empty: () => list().length === 0,
    tile: (mk) => {
      const all = list();
      const last = all.at(-1);
      if (!last) return [hero(mk, { value: "0" }), note(mk, "None yet. Earlier turns are kept as your sheet says.")];
      const facts = compactionFacts(last).split(" · ").filter(Boolean)[0] || "";
      return [
        hero(mk, { value: String(all.length) }),
        mk("div", { class: "ov-lines" },
          mk("span", {}, `${compactionWay(last)}${last.at ? ` · ${ago(Number(last.at))}` : ""}`),
          facts ? mk("span", {}, `${facts} tokens`) : null),
      ];
    },
    now: () => {
      const all = [...list()].reverse();
      if (!all.length) return note(h, "No compaction in this chat yet.");
      return [
        group(h, ...all.slice(0, 6).map((b) => row(h, { label: compactionWords(b), sub: `${b.at ? ago(Number(b.at)) : ""}${compactionFacts(b)}` }))),
        all.length > 6 ? note(h, `${all.length - 6} older`) : null,
      ].filter(Boolean);
    },
    link: () => (ctx.openHow ? { label: "How earlier turns are kept", onClick: () => ctx.openHow?.() } : null),
  };
}

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function modelsWidget(ctx) {
  const list = () => modelsOf(ctx.turns(), ctx.subagents?.rows() || []);
  /** Whose work a row is: the agent's own, a helper it asks by itself (its figures say what that wrote, not how often), or its sub-agents'. @param {ReturnType<typeof modelsOf>[number]} m */
  const whose = (m) => (m.who === "side" ? "sub-agents" : m.calls ? "the agent" : "its helper");
  /** @param {ReturnType<typeof modelsOf>[number]} m */
  const words = (m) => {
    const what = m.who === "side" ? "agent" : "call";
    return [m.calls ? `${m.calls} ${what}${m.calls === 1 ? "" : "s"}` : "", m.output ? `${tok(m.output)} out` : "", m.calls || m.failed ? `${m.failed} failed` : ""].filter(Boolean).join(" · ") || "no figures";
  };
  return {
    id: "models",
    label: "How models did",
    icon: "chartColumn",
    width: 380,
    state: () => `${list().length} model${list().length === 1 ? "" : "s"}`,
    empty: () => !list().length,
    tile: (mk) => {
      const all = list();
      if (!all.length) return note(mk, "Fills as models answer: the agent's, and the sub-agents'.");
      return [
        mk("div", { class: "ov-rows" }, ...all.slice(0, ROWS).map((m) =>
          mk("div", { class: `ov-row${m.failed ? " is-warn" : ""}` },
            mk("span", { class: "ov-row-name" }, mk("b", {}, prettyModel(m.model)), mk("span", { class: "ov-quiet" }, ` · ${whose(m)}`)),
            mk("span", { class: "ov-row-value" }, words(m))))),
        all.length > ROWS ? mk("span", { class: "ov-more" }, `+${all.length - ROWS} more`) : null,
      ];
    },
    now: () => {
      const all = list();
      if (!all.length) return note(h, "No model has answered in this chat yet.");
      return [
        group(h, ...all.map((m) => row(h, { label: prettyModel(m.model), sub: whose(m), value: words(m) }))),
        note(h, "Memory's own calls book on no chat; Usage stats has them."),
      ];
    },
    link: () => (ctx.openUsage ? { label: "Open Usage stats", onClick: () => ctx.openUsage?.() } : null),
  };
}

/** @param {WidgetContext} ctx @returns {WidgetSpec} */
export function goalWidget(ctx) {
  const goal = () => ctx.chat?.()?.goal || null;
  const list = () => ctx.checklist?.() || [];
  /** The plan as the Plan page counts it: the task graph where the chat has one, else its agent's checklist. */
  const progress = () => {
    const p = planAround(ctx.status?.() || { plan: list() }, { atWork: false });
    return { done: p?.done || 0, all: p?.all || 0, next: p?.items.find((x) => x.state !== "done")?.text || "" };
  };
  return {
    id: "goal",
    label: "Goal and progress",
    icon: "goal",
    // Its Accept and Clear are for the instructions it showed as it opened.
    nowStays: true,
    // With no goal there is nothing of its own to say: the plan's progress stands on This turn.
    empty: () => !goal(),
    state: () => (goal() ? String(goal().status || "active") : progress().all ? `${progress().done} of ${progress().all}` : "none"),
    tileTrail: (mk) => (goal() ? mk("span", { class: "ov-quiet" }, "set by /goal") : null),
    tile: (mk) => {
      const g = goal();
      const p = progress();
      if (!g && !p.all) return [hero(mk, { value: "No goal" }), note(mk, "/goal and a few words sets one; a checklist the agent writes shows its progress here.")];
      return [
        g ? mk("p", { class: "ov-goal" }, String(g.text || "")) : null,
        p.all
          ? mk("div", { class: "ov-progress" },
              mk("div", { class: "ov-meter" }, mk("span", { class: "ov-meter-fill is-good", style: `width:${Math.round((p.done / p.all) * 100)}%` })),
              mk("span", { class: "ov-progress-n" }, `${p.done} of ${p.all}`))
          : null,
        p.next ? mk("p", { class: "ov-quiet ov-next" }, `Next: ${p.next}`) : null,
      ].filter(Boolean);
    },
    now: () => {
      const g = goal();
      const p = progress();
      return [
        g ? group(h, row(h, { label: "Goal", sub: g.status || "active", value: g.drive?.words || "" }), row(h, { label: String(g.text || "") })) : note(h, "No goal set. /goal and a few words sets one."),
        g?.slice ? row(h, { label: "Scope", sub: g.slice }) : null,
        g?.warning ? note(h, g.warning) : null,
        g?.instructions ? goalPreviewEl(h, g.instructions) : null,
        p.all ? group(h, ...list().slice(0, 6).map((x) => row(h, { label: String(x.text || ""), value: x.status === "done" ? "done" : x.status === "doing" ? "doing" : "" }))) : null,
      ].filter(Boolean);
    },
    actions: () => {
      const g = goal();
      if (!g || (g.status !== "proposed" && g.status !== "active")) return [];
      const revision = g.revision;
      return [
        !revision || !g.instructions ? h("button", { class: "ghost sm", type: "button", onclick: () => ctx.command("/goal status") }, "Review goal") : null,
        g.status === "proposed" && revision && g.instructions ? h("button", { class: "primary sm", type: "button", onclick: () => ctx.command(`/goal accept @${revision}`) }, "Accept") : null,
        revision ? h("button", { class: "ghost sm", type: "button", title: "Clear the goal", onclick: () => ctx.command(`/goal abandon @${revision}`) }, "Clear") : null,
      ];
    },
    link: () => (list().length ? { label: "Open the plan", onClick: () => ctx.openView?.("plan") } : null),
  };
}
