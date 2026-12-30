// What the open chat has cost, read of its cache and done so far, by the desktop's own rules (widgets/spend.js,
// lib/cost.js, lib/cache-words.js, lib/overview.js). Pure.
import { prettyModel } from "../../../src/ui/harness/lib/families.js";
import { activityOf } from "../../../src/ui/harness/lib/overview.js";
import { speedWords } from "../../../src/ui/harness/lib/speed.js";
import { byModelRows, listDiffers, spendSplit } from "../../../src/ui/lib/cost.js";
import { pct, spanWords, tok, usd } from "../../../src/ui/lib/figures.js";
import type { Tone } from "../look/colors";
import type { IconName } from "../look/shapes";
import type { Share } from "../parts/Shares";
import { toneIn } from "./context";
import type { Figures } from "./figures";
import type { Read } from "./reading";

const many = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
export type Tally = { icon: IconName; tone: Tone; label: string; figure: string; words: string };

export function farOf({ view: { settings }, cache, spent, live }: Pick<Figures, "view" | "cache" | "spent" | "live">, { turns, earlier }: Pick<Read, "turns" | "earlier">) {
  const usage = settings?.usage;
  const { covered, unknown, total, listTotal } = spent;
  const atList = !!usage && listDiffers(total, listTotal);
  const { turns: ran, calls, worked, failed } = activityOf(turns as any[]);
  const asks = Number(usage?.requests) || 0;
  const read = (Number(usage?.input) || 0) + (Number(usage?.cacheRead) || 0) + (Number(usage?.cacheWrite) || 0) + (Number(usage?.output) || 0);
  const warm = cache.coldNow() ? cache.coldWords() : cache.timed() ? cache.kept() : cache.untimed()?.short ?? "";
  const tallies: Tally[] = [
    { icon: "circleDollar", tone: "green", label: "Spent", figure: spent.words, words: covered ? "at list price: your plan covers it, you paid $0.00" : unknown && !usage?.missing ? "none of its models has a list price" : atList ? `${usd(Number(listTotal))} at list price` : asks ? "in this chat" : "nothing yet" },
    { icon: "zap", tone: cache.coldNow() ? "gray" : "teal", label: "Cache", figure: cache.average(), words: warm || (asks ? "read from the cache" : "the first request writes it") },
    { icon: "gauge", tone: "blue", label: "Speed", figure: live.tps ? speedWords(live.tps) : "—", words: live.tps ? "as its newest call wrote" : "said as a turn writes" },
    { icon: "timer", tone: "orange", label: "Time at work", figure: worked ? spanWords(worked) : "—", words: `${earlier ? "the newest " : ""}${many(ran, "turn")}, ${many(calls, "tool call")}${failed ? `, ${many(failed, "failed request")}` : ""}` },
  ];

  const parts = spendSplit(usage, settings?.price ?? null)?.filter(({ usd }) => usd > 0) ?? [];
  const sum = parts.reduce((n, { usd }) => n + usd, 0);
  const { rows } = byModelRows(usage);
  const agents = usage?.agents;
  const saved = Number(usage?.savedUsd) || 0;
  const share = (paid: unknown, list: unknown) => usd(Math.max(0, (atList ? Number(list) : Number(paid)) || 0));
  const unlisted = Number(usage?.listUnpriced) || Number(usage?.unpriced) || 0;
  return {
    sub: asks ? [many(Number(usage.turns) || ran, "turn"), many(asks, "request"), read ? `${tok(read)} tokens` : ""].filter(Boolean).join(" · ") : "",
    tallies,
    /** What its dollars bought. */
    went: { sum: usd(sum), parts: parts.map(({ label, usd: dollars, color }): Share => ({ label, words: usd(dollars), share: pct(dollars, sum), far: dollars / sum, tone: toneIn(color) })), guessed: !usage?.parts },
    models: rows.length > 1 || (rows.length && atList) ? rows.map((row) => ({
      name: prettyModel(row.model), sub: [many(row.requests, "request"), row.tokens ? `${tok(row.tokens)} tokens` : "", atList && row.usd ? `paid ${usd(row.usd)}` : ""].filter(Boolean).join(" · "),
      figure: row.unlisted >= row.requests && !(row.usd > 0) && !(row.listUsd > 0) ? "No list price" : usd(atList ? row.listUsd : row.usd),
    })) : [],
    /** Its own agent's share and its sub-agents'. */
    who: Number(agents?.requests) > 0 ? [
      { icon: "messageSquare" as const, tone: "blue" as const, name: "This chat’s agent", sub: "Its own turns", figure: share(Number(usage.usd) - Number(agents.usd), Number(usage.listUsd) - Number(agents.listUsd)) },
      { icon: "bot" as const, tone: "purple" as const, name: "Sub-agents", sub: many(Number(agents.requests), "request"), figure: share(agents.usd, agents.listUsd) },
    ] : [],
    /** What the cache saved, or cost while more was written to it than was read back. */
    saved: cache.saved() ? { good: saved >= 0, label: saved < 0 ? "Cost of the cache" : "Saved by the cache", words: usd(Math.abs(saved)) } : null,
    left: unlisted && !unknown ? `${many(unlisted, "request")} had no list price when ${unlisted === 1 ? "it" : "they"} ran, so the figures leave ${unlisted === 1 ? "it" : "them"} out.` : "",
  };
}
