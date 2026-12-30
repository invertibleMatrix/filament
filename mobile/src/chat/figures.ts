// What the open chat holds, what its cache and its spending stand at, by the desktop's own rules for each
// (lib/context-figures.js, lib/cache-words.js, lib/cost.js): of its turns, its settings as its machine says them, and
// of the turn that runs. Pure.
import { factsAfterBoundary, factsHeld, windowFace } from "../../../src/ui/harness/lib/context-figures.js";
import { meterCompactionOf, meterTurnOf } from "../../../src/ui/harness/conversation/history.js";
import { cacheOf } from "../../../src/ui/harness/lib/cache-words.js";
import { spentOf } from "../../../src/ui/lib/cost.js";
import type { Book, Setup } from "../composer/setup";
import type { Gauge } from "./gauge";
import type { Turn } from "./reading";
import { moveKnown, stateOf, type Weighed } from "./weigh";

const NO_CACHE = { state: "none", leftMs: 0, ttlMs: 0 };
export type Figures = ReturnType<typeof figuresOf>;

/** @param cache what its machine keeps of the chat's cache, and when it said so */
export function figuresOf({ turns, setup, book, gauge, weighed, cache }: { turns: readonly Turn[]; setup: Setup; book: Book; gauge: Gauge; weighed: Weighed; cache: { said: any; at: number } | null }) {
  const { settings, family } = setup;
  const view = { settings };
  const { streaming } = gauge;
  const newest: Turn | null = meterTurnOf(turns as any[], (turn) => (turn.facts ? factsHeld(turn.facts) : null));
  const stands = weighed.state === stateOf(settings, turns);
  const unsure = !!newest && String(newest.settingsHash || "") !== String(settings?.hash || "");
  const move = streaming ? null : stands ? weighed.move : unsure ? { pending: true, ...moveKnown(weighed, turns.length) } : null;
  // The side whose count it is: what runs the turn, or answered last where the next message goes elsewhere.
  const agent = streaming && gauge.kind ? gauge.kind === "coding-agent" : typeof move?.fromAgent === "boolean" ? move.fromAgent : family ? !!family.codingAgent : !!settings?.engine?.coder;
  const after = (stands && !streaming ? weighed.after : null) ?? factsAfterBoundary(meterCompactionOf(turns as any[], newest), view);
  const facts = after ?? newest?.facts ?? null;
  const live = { ...gauge, rec: null, usage: null, facts, estimate: 0, agent, move };
  const login = book.accounts.find(({ upstream }) => upstream === ((streaming && gauge.upstream) || family?.upstream));
  const state = () => {
    if (!cache?.said) return NO_CACHE;
    const leftMs = Math.max(0, Number(cache.said.leftMs) - (Date.now() - cache.at));
    return { ...cache.said, leftMs, state: cache.said.state === "warm" && !leftMs ? "cold" : cache.said.state };
  };
  return {
    view, live, agent,
    /** The request that counted it last, "" for none, and where room was made since. */
    newest: after ? "" : String(newest?.requestIds.at(-1) ?? ""),
    /** The coding agent whose count it is, by its name. */
    who: (agent && login?.agentName) || "The agent",
    face: windowFace(view, live),
    cache: cacheOf({ usage: () => settings?.usage, setting: () => settings?.cache, live: () => live, turns: () => turns, state }),
    spent: spentOf(settings?.usage),
  };
}
