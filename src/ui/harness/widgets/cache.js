// @ts-check
// The Cache pill shows the share of reported session prompt tokens read from the provider's cache.
// The popover shows the last request's rate as a ring beside how long the cache
// stays warm; the last request split into read / written / new input; the hit rate turn by turn; what the cache saved
// this session; and the prediction for the next turn. Every figure is the server's — the
// session's usage ledger (`settings.usage`), each model call of a running turn as its run says it (`round-cache`), the
// turns' facts, the main agent's cache state — and the prediction is arithmetic on the compose preview. It never fetches.
// A change to the markers can start on the next request or wait until the prefix needs writing again.
// A request with no cache numbers leaves a gap in the chart and contributes nothing to the average.
// The clock and prediction apply when the latest request has a known lifetime and the next one uses the same cache.
// A coding agent's cache whose lifetime nothing says (a request an older Filament booked, an agent that says none) has no clock
// either, and one thing is known of it all the same: past the longest any provider keeps a cache (the settings'
// `cache.atMost`, the hour the cold question asks by) it is gone, so the pill dims and says so (the owner's of 11-12:
// after an upgrade a chat hours idle stood lit at "Cache 100%"). The card can also set the cache lifetime
// before the first request where Filament's own agent adds markers.
import { h, morphChildren } from "../../lib/dom.js";
import { cacheSaid, hitOf, carriedOf } from "../../lib/cache-facts.js";
import { ownTokensOf } from "../lib/overview.js";
import { FIVE_MIN_MS, HOUR_MS, cacheOf, predictNextRead, sessionPercent } from "../lib/cache-words.js";
import { head, ringSvg, stackBar, legend, barStrip, group, row, note, link, segmented, tok, usd, pct, clock, kids, chartTurns, spanWords } from "./kit.js";

/** The lifetimes the popover offers, as `model.cacheTtl` names them. */
const LIFETIMES = Object.freeze([
  { id: "5m", label: "5 min", title: "Cheaper for a short session: writes cost 1.25× the input price" },
  { id: "1h", label: "1 hour", title: "Outlasts a long session's pauses: writes cost 2× the input price" },
]);

// The share of a prompt read from the cache, and the share the cache holds once it ran: the one rule's (lib/cache-facts.js).
export { hitOf, carriedOf };

/**
 * @param {import("./registry.js").WidgetContext} ctx
 * @param {import("./frame.js").WidgetIO} [io]
 * @returns {import("./frame.js").WidgetSpec}
 */
export function cacheWidget(ctx, io = {}) {
  const mk = io.h || h;
  // The open popover is drawn again at every frame of a reply: in place, its lifetime's two choices and its figures
  // the elements they were under the pointer (the owner's of 11-01: buttons blinking under a resting pointer, clicks lost).
  const drawIn = io.drawIn || morphChildren;
  const usage = () => ctx.view()?.settings?.usage || null;
  /** The chat's cache lifetime as its settings say it (`model.cacheTtl`, else the route's rules), and whether it can choose. */
  const setting = () => ctx.view()?.settings?.cache || null;
  const state = () => ctx.subagents?.cache?.() || { state: "none", leftMs: 0, ttlMs: 0, tokens: 0 };
  const { last, lastAt, said, ever, lastHit, sessionHit, whole, saved, agent, ahead, callTtl, writtenTtl, stale, timed, lapsed, untimed, warmth, coldNow, coldWords, poor, average, kept } =
    cacheOf({ usage, setting, live: () => ctx.live(), turns: () => ctx.turns?.() || [], state });
  /** @type {any} */
  let preview = null;
  /** @type {null | ((first?: boolean) => void)} */
  let painter = null;

  /** The header's quiet line: the cache's lifetime where it has a clock, and that the newest request gave no numbers. */
  let choosingTime = false;
  const pending = () => {
    const s = setting();
    if (!s?.settable || !timed()) return "";
    const w = warmth();
    const target = s.pending || s.ttl;
    if ((w.ttlMs >= HOUR_MS) === (target === "1h")) return "";
    return s.pending && w.warm ? "1 hour when the cache expires or earlier turns are replaced" : (target === "1h" ? "1 hour" : "5 minutes") + " on the next request";
  };
  const headSub = () => {
    if (!said() && !ahead()) return ever() ? "No cache numbers for the newest request" : "No cache numbers";
    if (said() && !timed()) return "Prompt cache";
    const ms = said() ? warmth().ttlMs : 0;
    if (ms === 12 * HOUR_MS) return "12-hour prompt cache";
    if (ms === HOUR_MS / 2) return "30-minute prompt cache";
    const hour = said() ? ms >= HOUR_MS : setting().ttl === "1h";
    return [hour ? "One-hour prompt cache" : "Five-minute prompt cache", pending()].filter(Boolean).join(" · ");
  };

  /** @param {typeof h} m @param {() => void} close */
  const panel = (m, close) => {
    choosingTime = false;
    const subBox = m("span", {});
    const ringBox = m("span", { class: "inst-ring-svg" });
    const ringCenter = m("div", { class: "inst-ring-center" });
    const side = m("div", { class: "inst-cache-side" });
    const duo = m("div", { class: "inst-duo" }, m("div", { class: "inst-ring", style: "width:96px;height:96px" }, ringBox, ringCenter), side);
    const whyBox = m("div", {});
    const earlierBox = m("div", { class: "inst-card" });
    const lastBox = m("div", { class: "inst-card" });
    const turnsBox = m("div", { class: "inst-card" });
    const predictBox = m("div", {});
    const lifeBox = m("div", {});
    const warmthBox = m("div", { class: "inst-cache-warmth" });
    let wasWarm = false;
    let wasTimed = false;
    let wasLapsed = false;
    const paintWarmth = () => {
      // With no clock, the one thing known: it is cold, and for how long it has been idle.
      const w = lapsed() ? { warm: false, leftMs: 0, ttlMs: 0, words: coldWords() } : warmth();
      drawIn(warmthBox, kids([
        m("div", { class: `inst-warmth${w.warm ? " is-warm" : ""}` }, m("span", { class: "inst-warmth-dot" }), m("span", { class: "inst-warmth-text" }, w.words)),
        w.warm ? m("div", { class: "inst-drain" }, m("span", { style: `width:${Math.round(Math.max(0, Math.min(1, w.leftMs / w.ttlMs)) * 100)}%` })) : null,
      ]));
    };
    /** A figure beside its name. @param {string} label @param {string} value @param {boolean} [good] */
    const kv = (label, value, good = false) => m("div", { class: "inst-kv" }, m("span", {}, label), m("b", good ? { class: "is-good" } : {}, value));
    painter = (first = false) => {
      const t = last();
      // The ring, the split and the lifetime are the newest request's where it said its numbers; the clock and the
      // prediction where its cache has them (`timed`).
      const known = cacheSaid(t);
      const clocked = timed();
      // No clock, and cold all the same: longer idle than any cache is kept (`lapsed`).
      const gone = lapsed();
      wasLapsed = gone;
      const hit = lastHit();
      const earlier = !known && ever();
      const next = !known && ahead();
      drawIn(subBox, [headSub()]);
      duo.classList.toggle("hidden", !known);
      drawIn(ringBox, known ? [m("span", { class: "inst-ring-svg", html: ringSvg({ size: 96, width: 10, parts: hit != null ? [{ f: Math.max(0.005, hit), color: poor(hit) ? "var(--color-sys-orange)" : "var(--color-sys-green)" }] : [], draw: first }) })] : []);
      drawIn(ringCenter, known
        ? [
            m("div", { class: "inst-ring-num" }, hit != null ? String(Math.round(hit * 100)) : "—", hit != null ? m("small", {}, "%") : null),
            m("div", { class: "inst-ring-cap" }, "last request")]
        : []);
      if (clocked || gone) paintWarmth();
      drawIn(lifeBox, kids([known || next ? lifetimeRow(m) : null]));
      drawIn(side, known
        ? kids([
            clocked || gone ? warmthBox : null,
            kv(whole() ? "Session average" : "Average where reported", average()),
            saved() != null ? kv("Saved so far", /** @type {string} */ (saved()), true) : null])
        : []);
      // Where there is no clock, why — and, where the newest request gave no numbers, that what follows is earlier;
      // before the first request where the next one goes, what that one does.
      const why = known ? untimed()?.words || "" : next ? "No request has gone to this model yet. Its first one writes the cache; reads start with the next." : earlier ? "The newest request gave no cache numbers. What follows is from the earlier turns that did." : "No request of this chat has given cache numbers.";
      whyBox.classList.toggle("hidden", !why);
      drawIn(whyBox, why ? [note(m, why)] : []);
      earlierBox.classList.toggle("hidden", !earlier);
      drawIn(earlierBox, earlier
        ? kids([
            m("div", { class: "inst-card-head" }, m("span", { class: "inst-card-title" }, "Earlier turns")),
            kv("Average where reported", average()),
            saved() != null ? kv("Saved by the cache", /** @type {string} */ (saved()), true) : null])
        : []);
      // The last request, read / written / new.
      const read = Number(t?.cacheRead) || 0;
      const wrote = Number(t?.cacheWrite) || 0;
      const fresh = Number(t?.input) || 0;
      const all = read + wrote + fresh;
      lastBox.classList.toggle("hidden", !known);
      drawIn(lastBox, known
        ? [
            m("div", { class: "inst-card-head" }, m("span", { class: "inst-card-title" }, "Last request"), m("span", { class: "inst-card-fig" }, all ? `${tok(all)} tokens` : "—")),
            stackBar(m, [
              { value: read, color: "var(--color-sys-green)", label: "Read from cache" },
              { value: wrote, color: "var(--color-sys-teal)", label: "Written to cache" },
              { value: fresh, color: "var(--color-sys-blue)", label: "New input" },
            ], { tall: true }),
            legend(m, [
              { color: "var(--color-sys-green)", label: "Read from cache", value: tok(read), share: pct(read, all) },
              { color: "var(--color-sys-teal)", label: "Written to cache", value: tok(wrote), share: pct(wrote, all) },
              { color: "var(--color-sys-blue)", label: "New input", value: tok(fresh), share: pct(fresh, all) },
            ])]
        : []);
      if (first) lastBox.querySelector?.(".inst-stack")?.classList.add("is-draw");
      // The hit rate turn by turn: a turn whose usage said no cache numbers is a gap, never a column at 0%.
      const shown = chartTurns(ctx.turns?.() || []).slice(-24);
      drawIn(turnsBox, [
        m("div", { class: "inst-card-head" }, m("span", { class: "inst-card-title" }, "Hit rate by turn"), m("span", { class: "inst-card-fig" }, shown.length ? `${shown.length} turn${shown.length === 1 ? "" : "s"}` : "")),
        shown.length
          ? barStrip(m, shown.map((x, i) => {
              const r = x.command ? null : hitOf(x.facts?.tokens);
              return { value: r ?? 0, gap: !x.command && r == null, label: x.command ? `Turn ${x.n}: a command — no request` : r == null ? `Turn ${x.n}: no cache numbers` : `Turn ${x.n}: ${Math.round(r * 100)}% from cache`, mark: i === shown.length - 1 };
            }), { ariaLabel: "the share read from cache, turn by turn", max: 1, slots: 12, height: 44, draw: first })
          : note(m, "Each finished turn adds a column.")]);
      // The prediction — and the cache's warmth now, which overrules it.
      wasTimed = clocked;
      predictBox.classList.toggle("hidden", !clocked);
      if (!clocked) {
        wasWarm = false;
        drawIn(predictBox, []);
        return;
      }
      const cur = preview?.current;
      const w = warmth();
      wasWarm = w.warm;
      const p = predictNextRead({
        carried: carriedOf(t),
        // An agent's session is past its line by what the agent holds, not by Filament's composition (AC5-3).
        wouldCompact: agent() ? !!preview?.compaction?.agent?.over : !!cur?.wouldCompact,
        cold: !w.warm && (lastAt() != null || state().state === "cold"),
        uncached: state().state === "uncached",
        ttlMin: Math.round(w.ttlMs / 60_000),
        agent: agent(),
        changed: Array.isArray(cur?.printChanged) ? cur.printChanged : [],
      });
      const predictTone = p.share == null ? " is-none" : p.share < 0.5 ? " is-warn" : "";
      drawIn(predictBox, [m("div", { class: `inst-predict${predictTone}` },
        m("div", { class: "inst-predict-head" }, m("span", {}, "Next turn"), m("b", {}, p.share == null ? "—" : `~${Math.round(p.share * 100)}%`), m("span", { class: "inst-predict-unit" }, "from cache")),
        m("div", { class: "inst-predict-words" }, p.words))]);
    };
    painter(true);
    // The compose preview answers async; its arrival repaints the prediction.
    ctx.preview?.().then((pv) => { preview = pv; painter?.(false); }).catch(() => {});
    const root = m("div", { class: "inst inst-cache" },
      head(m, { icon: "zap", title: "Cache", sub: subBox }),
      duo,
      lifeBox,
      whyBox,
      predictBox,
      earlierBox,
      lastBox,
      turnsBox,
      m("div", { class: "inst-foot" }, m("span", { class: "inst-foot-note" }, readPriceWords()), link(m, "Next request", () => { close(); ctx.openPane?.("next-request"); })));
    // The countdown ticks while the popover is open (the timer ends itself once the popover is gone); the moment the
    // cache goes cold — by its clock, or with none by the longest any is kept —, or gains or loses its clock, the card
    // is drawn again.
    const tick = setInterval(() => {
      if (root.isConnected === false || root.isConnected === undefined) clearInterval(tick);
      else if (timed() !== wasTimed || lapsed() !== wasLapsed || (wasTimed && warmth().warm !== wasWarm)) painter?.(false);
      else if (wasTimed || wasLapsed) paintWarmth();
    }, 1000);
    /** @type {any} */ (tick)?.unref?.();
    return root;
  };

  /**
   * A warm five-minute prefix needs a new write to last an hour. Coding agents set their own markers.
   * @param {typeof h} m
   */
  const lifetimeRow = (m) => {
    const s = setting();
    if (agent() || !s?.settable) {
      const t = callTtl() || writtenTtl();
      if (!agent() && t !== HOUR_MS / 2 && t !== 12 * HOUR_MS) return null;
      return t ? group(m, row(m, { label: "Cache lifetime", sub: agent() ? "Set by the agent's own requests" : "Reported by the provider", value: t === HOUR_MS ? "1 hour" : t > HOUR_MS ? (t / HOUR_MS) + " hours" : (t / 60_000) + " min" })) : null;
    }
    const canExtend = () => timed() && warmth().warm && warmth().ttlMs === FIVE_MIN_MS;
    const confirm = canExtend() && (choosingTime || s.pending);
    const choose = (/** @type {string} */ id) => {
      choosingTime = false;
      ctx.write({ patch: { model: { cacheTtl: id } } });
    };
    const tokens = (Number(last()?.cacheRead) || 0) + (Number(last()?.cacheWrite) || 0);
    const input = Number(ctx.view()?.settings?.price?.input);
    const price = input > 0 ? " for about " + usd(tokens * input * 2 / 1e6) : " at twice the input rate";
    const sub = confirm ? "Waiting avoids writing cached history again. The switch happens when the cache expires or earlier turns are replaced."
      : s.ttl === "1h" ? "Writes cost 2× the input price. Reads cost the same." : "Writes cost 1.25× the input price. Reads cost the same.";
    return group(m, row(m, {
      label: "Cache lifetime",
      sub,
      trailing: segmented(m, {
        options: LIFETIMES,
        value: () => String(setting()?.pending || setting()?.ttl || "5m"),
        ariaLabel: "How long the provider keeps this chat's prompt cache",
        onChange: (id) => {
          if (id === "1h" && canExtend() && s.ttl !== id) {
            choosingTime = true;
            painter?.(false);
          } else if (s.pending || id !== s.ttl || s.from !== "chat") choose(id);
          else if (choosingTime) { choosingTime = false; painter?.(false); }
        },
      }).el,
    }),
    confirm ? row(m, { label: "Switch to one hour", sub: "Switching now rewrites about " + tokens.toLocaleString("en-US") + " tokens" + price + " on the next request." }) : null,
    confirm && !s.pending ? row(m, { label: "At next rewrite", onClick: () => choose("1h-after") }) : null,
    confirm ? row(m, { label: "Now", onClick: () => choose("1h") }) : null);
  };

  /** What a cached token costs against a new one, from the model's price card when the server sent it. */
  const readPriceWords = () => {
    const p = ctx.view()?.settings?.price;
    const input = Number(p?.input);
    const read = Number(p?.cacheRead);
    return input > 0 && read >= 0 ? `A cached token costs ${Math.round((read / input) * 100)}% of a new one` : "";
  };

  /**
   * The turns whose request read less than half its prompt from the cache, the first turn aside (it writes it): of
   * the turns that said their cache numbers — one that said none missed nothing anyone counted. The chat's own agent's
   * requests alone: one on the side starts cold by its nature; a command asked for nothing, so it is no first turn.
   */
  const busts = () => chartTurns(ctx.turns?.() || []).filter((x) => !x.command).filter((x, i) => i > 0 && (hitOf(ownTokensOf(x.facts)) ?? 1) < 0.5).length;

  return {
    id: "cache",
    label: "Cache",
    icon: "zap",
    width: 348,
    liveNow: true,
    ledger: true,
    visible: () => ctx.hasSession() && (cacheSaid(usage()) || said() || ahead()),
    // Overview keeps the tile while some request of the chat said its numbers: the record of those turns.
    empty: () => !ever() && !ahead(),
    // The tile on Overview (proposal_ux §4.6, S): the last request's share from the cache as a ring, how warm it is now
    // where its cache has a clock, and the turns that read it cold; where the newest request gave no numbers, that, and
    // the earlier turns' share.
    tile: (m) => {
      if (!said()) {
        const avg = sessionHit();
        if (ahead())
          return [
            m("div", { class: "ov-cache" },
              m("span", { class: "ov-ring" },
                m("span", { class: "ov-ring-svg", html: ringSvg({ size: 64, width: 7, parts: [] }) }),
                m("span", { class: "ov-ring-num" }, "—")),
              m("div", { class: "ov-lines" }, m("b", {}, "No request yet"), m("span", {}, "on this model"))),
            m("p", { class: "ov-quiet" }, "The first one writes the cache"),
          ];
        return [
          m("div", { class: "ov-cache" },
            m("span", { class: "ov-ring" },
              m("span", { class: "ov-ring-svg", html: ringSvg({ size: 64, width: 7, parts: [] }) }),
              m("span", { class: "ov-ring-num" }, "—")),
            m("div", { class: "ov-lines" }, m("b", {}, "No cache numbers"), m("span", {}, "for the newest request"))),
          m("p", { class: "ov-quiet" }, avg != null ? `Earlier turns: ${Math.round(avg * 100)}% from cache` : "Earlier turns gave theirs"),
        ];
      }
      const hit = lastHit();
      const clocked = timed();
      const gone = lapsed();
      const w = warmth();
      const n = busts();
      return [
        m("div", { class: "ov-cache" },
          m("span", { class: "ov-ring" },
            m("span", { class: "ov-ring-svg", html: ringSvg({ size: 64, width: 7, parts: hit != null ? [{ f: Math.max(0.005, hit), color: poor(hit) ? "var(--color-sys-orange)" : "var(--color-sys-green)" }] : [] }) }),
            m("span", { class: "ov-ring-num" }, hit == null ? "—" : `${Math.round(hit * 100)}%`)),
          m("div", { class: "ov-lines" },
            ...(clocked
              ? [m("b", { class: w.warm ? "is-good" : "" }, w.warm ? "Warm" : "Cold"), m("span", {}, w.warm ? `${clock(w.leftMs)} left` : w.words.replace(/^Cold — /, ""))]
              : gone
                ? [m("b", {}, "Cold"), m("span", {}, untimed()?.short || "")]
                : [m("b", {}, "No countdown"), m("span", {}, untimed()?.short || "")]),
            // The turns that read it cold, in plain words (the Designer's review of 10-24: "busts" is the builder's).
            m("span", { title: "Turns after the first whose request read less than half its prompt from the cache: each paid for most of it anew" }, n ? `${n} turn${n === 1 ? "" : "s"} missed it` : "No turn missed it"))),
        m("p", { class: "ov-quiet" }, hit != null ? "from cache on the last request" : "no request yet"),
      ];
    },
    state: average,
    // The clock still describes the newest request's cache.
    named: true,
    more: kept,
    tone: () => (poor(sessionHit()) ? "warn" : ""),
    // Dim when the next turn can no longer use the newest request's cache.
    marks: () => ({ cold: coldNow() || (said() && stale()) }),
    title: () => {
      const avg = sessionHit();
      const prefix = avg == null ? "Cache" : `Cache: ${whole() ? "session average" : "average where reported"} ${sessionPercent.format(avg)}`;
      const x = lastHit();
      if (x == null) {
        const asked = (Number(usage()?.requests) || 0) > 0;
        const why = asked && ahead() ? "no request yet on the model this chat moved to" : asked ? "no cache numbers for the newest request" : "no request yet";
        return avg == null ? `Cache: ${why}` : `${prefix} — ${why}`;
      }
      const read = `the last request read ${Math.round(x * 100)}% of its prompt from the provider's cache`;
      if (stale()) return `${prefix} — ${read}. The chat has moved to another model since.`;
      return coldNow() ? `${prefix} — ${coldWords().toLowerCase()} — ${read}. The next turn writes it again.` : `${prefix} — ${read}`;
    },
    panel,
    repaint: () => painter?.(false),
  };
}
