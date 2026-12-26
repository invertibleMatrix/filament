// @ts-check
// The admin API's traffic area: the records feed, the operation log, usage rollups,
// replay/cancel, and the health board's reset.
import { sendJson } from "../../app/pipeline/respond.js";
import { OP_KIND_KEYS, WIRED_OP_KINDS } from "../../services/oplog.js";
import { briefOf, localDay } from "../../services/records.js";
import { compositionReport } from "../../app/sessions/composition.js";
import { usageBreakdown, usageTools } from "../../app/usage-breakdown.js";
import { csvName, spanAsked } from "./usage-query.js";
import { ownTurnChat, stopRuns } from "../../app/sessions/turn-stop.js";

// Whose calls a dashboard query wants: `client` (the default — your tools), `memory` (Filament's own model calls) or
// `all` (one feed). Every usage endpoint defaults to `client` so nothing that meant "your traffic" — the Usage page,
// the Home charts, the budget alert — silently changes meaning; the Traffic tabs ask for
// `all` explicitly. Anything unrecognised falls back to `client` rather than widening the view by accident.
function scopeParam(searchParams) {
  const s = String(searchParams?.get?.("scope") || "").trim();
  return s === "all" || s === "memory" ? s : "client";
}

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function trafficRoutes(a) {
  const { config, usage, ops, memory, health, liveAborts, afterStop = () => {} } = a;
  const usageDays = async (r) => {
    const { url, path, res } = r;
    const q = spanAsked(url.searchParams);
    if (q.error) return sendJson(res, 400, { error: q.error });
    const { store, span, whole } = await usage.over("calls", q);
    if (path.endsWith(".csv")) {
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": csvName("filament-usage", q) });
      return res.end(store.csv(span));
    }
    return sendJson(res, 200, {
      today: localDay(),
      days: store.list({ ...span, limit: Number(url.searchParams.get("limit")) || 0 }),
      total: store.aggregate(span),
      whole,
      file: usage.dailyStore.persist ? usage.dailyStore.path : null,
    });
  };
  return [
    // The Traffic feed. `scope` decides whose calls are listed — `client` (default, your tools), `memory`
    // (Filament's own), or `all` (one feed, which is what the app's All tab asks for). `source` and `purpose`
    // narrow within it. Filtering happens over the whole ring and only then is cut to `limit`, so a filtered page is
    // a page long rather than the newest N narrowed to two rows. `brief=1`: each as a list says it (`briefOf`).
    [
      "GET",
      "/requests",
      (r) => {
        const { url, res } = r;
        const q = url.searchParams;
        const want = Number(q.get("limit")) || 100;
        const source = (q.get("source") || "").trim();
        const purpose = (q.get("purpose") || "").trim();
        // A `source`/`purpose` filter widens the scope unless the caller stated one. `purpose` only exists on memory's
        // own calls, and `source=memory` inside the default client scope would silently return zero rows — which reads as
        // "there were no memory calls" rather than "you asked for two contradictory things". An explicit scope wins.
        const scope = q.get("scope") ? scopeParam(q) : source || purpose ? "all" : scopeParam(q);
        const filtering = !!(source || purpose);
        let list = usage.list(filtering ? 1e9 : want, { scope });
        if (source) list = list.filter((x) => x.source === source);
        if (purpose) list = list.filter((x) => String(x.memoryFor?.purpose || "") === purpose);
        // `matched` counts rows after the source/purpose filters but BEFORE the `limit` cut, so a caller can tell
        // "nothing matched" from "more matched than you asked for". Unfiltered, it equals the number returned.
        const sent = list.slice(0, want);
        return sendJson(res, 200, {
          requests: q.get("brief") === "1" ? sent.map(briefOf) : sent,
          scope,
          source: source || undefined,
          purpose: purpose || undefined,
          matched: list.length,
        });
      },
    ],
    // The operation log: everything Filament did that was not a model call. `kinds` is a comma-separated list; omit it
    // for the configured default view (the significant kinds), or pass `kinds=all` for literally everything including
    // the firehose kinds. `counts` comes back unfiltered by kind so a chip can say "health (4)" even while hidden.
    [
      "GET",
      "/ops",
      (r) => {
        const { url, res } = r;
        const q = url.searchParams;
        const raw = (q.get("kinds") || "").trim();
        // An explicit list that names no real kind falls back to the configured default rather than returning nothing:
        // an empty table reads as "Filament did nothing", which is the exact misreading this log exists to prevent.
        const parsed = raw
          .split(",")
          .map((k) => k.trim())
          .filter((k) => OP_KIND_KEYS.includes(k));
        const kinds = !raw ? ops.shownKinds : raw === "all" ? null : parsed.length ? parsed : ops.shownKinds;
        const since = Number(q.get("since")) || 0;
        return sendJson(res, 200, {
          ops: ops.list({
            kinds,
            since,
            limit: Math.min(1000, Math.max(1, Number(q.get("limit")) || 200)),
            q: q.get("q") || "",
            before: q.get("before") || null,
          }),
          counts: ops.counts({ since }),
          shownKinds: ops.shownKinds,
          enabled: ops.enabled,
          inMemory: ops.ops.length,
          // `kinds` is what was actually applied (null internally means "everything"), echoed back so the UI can label
          // the view it is looking at instead of guessing from the config; `counts` always covers every kind, so a chip
          // can show a count for a kind that is currently switched off.
          kinds: kinds || OP_KIND_KEYS,
          countsAllKinds: kinds === null,
          // Which kinds actually have a producer. The UI greys the others out and says so, rather than showing a chip
          // that can never fill — an audit trail advertising coverage it does not have is worse than one that admits gaps.
          wired: WIRED_OP_KINDS,
        });
      },
    ],
    [
      "POST",
      "/requests/:id/cancel",
      (r) => {
        const { res, params } = r;
        const id = decodeURIComponent(params.id);
        const c = liveAborts.get(id);
        if (!c)
          return sendJson(res, 404, {
            error:
              id === usage.byId.get(id)?.id ? "that request already finished" : "no such in-flight request",
          });
        // A chat's turn the agent loop runs stops as the page's Stop stops it (sessions/turn-stop.js): ended stopped, its
        // work kept. Any other request is cancelled: a coding agent's turn, an outside client's, a call inside a turn. A
        // chat's own turn, whatever runs it, is the person's stop of it, and what follows that follows (`afterStop`).
        const own = usage.byId.get(id)?.api === "session";
        const chat = own ? ownTurnChat(id, { runs: a.runs, archive: memory?.archive }) : "";
        if (chat) afterStop(chat, "harness");
        if (!own || !stopRuns([id], a.runs, { loops: true }).length) c.abort();
        return sendJson(res, 200, { ok: true });
      },
    ],
    [
      // "Explain this request" (HarnessV2 §10.5): how the outbound body was composed, read off the record; the archive
      // names the session's kind.
      "GET",
      "/requests/:id/composition",
      (r) => {
        const d = usage.detail(r.params.id);
        if (!d) return sendJson(r.res, 404, { error: "not found" });
        const archive = memory?.archive || null;
        let chainKind = null;
        try {
          chainKind = d.memory?.chain && archive?.chainHead ? archive.chainHead(d.memory.chain)?.kind || null : null;
        } catch {}
        return sendJson(r.res, 200, compositionReport(d, { chainKind }));
      },
    ],
    [
      "GET",
      "/requests/:id*",
      (r) => {
        const d = usage.detail(r.params.id);
        return d ? sendJson(r.res, 200, d) : sendJson(r.res, 404, { error: "not found" });
      },
    ],
    [
      "GET",
      "/usage/summary",
      (r) =>
        sendJson(
          r.res,
          200,
          usage.summary((Number(r.url.searchParams.get("hours")) || 24) * 3600 * 1000, {
            scope: scopeParam(r.url.searchParams),
            // By project in words (LD-D8): memory's archive names each folder, so the page shows `shop-api`, not its id.
            projectNamed: (id) => memory?.projectNamed?.(id) ?? null,
          }),
        ),
    ],
    // Durable per-day history (daily-usage.json): every day on record, newest first, plus one combined bucket for the span.
    ["GET", "/usage/days", usageDays],
    ["GET", "/usage/days.csv", usageDays],
    // The same days as Settings › Usage stats reads them (app/usage-breakdown.js): the last `days` up to today, or
    // `from`/`to`, each a day or a minute, or a `range` in words; none is every day on record. Worked out as it is read,
    // nothing of it kept.
    [
      "GET",
      "/usage/breakdown",
      async (r) => {
        const q = spanAsked(r.url.searchParams);
        if (q.error) return sendJson(r.res, 400, { error: q.error });
        return sendJson(r.res, 200, await usageBreakdown({ usage, config, memory }, { ...q, days: Number(r.url.searchParams.get("days")) || 0 }));
      },
    ],
    // The tools called in a span, from the runs' own events.
    [
      "GET",
      "/usage/tools",
      async (r) => {
        const q = spanAsked(r.url.searchParams);
        if (q.error) return sendJson(r.res, 400, { error: q.error });
        return sendJson(r.res, 200, await usageTools({ runs: a.runs }, q));
      },
    ],
    [
      "GET",
      "/usage/upstreams",
      (r) =>
        sendJson(r.res, 200, {
          since: (Number(r.url.searchParams.get("hours")) || 24) + "h",
          upstreams: usage.upstreamStats((Number(r.url.searchParams.get("hours")) || 24) * 3600 * 1000, {
            scope: scopeParam(r.url.searchParams),
          }),
          health: health.snapshot(),
          scope: scopeParam(r.url.searchParams),
        }),
    ],
    [
      "POST",
      "/health/:id*/reset",
      (r) => {
        const id = decodeURIComponent(r.params.id);
        health.reset(id);
        return sendJson(r.res, 200, { ok: true });
      },
    ],
  ];
}
