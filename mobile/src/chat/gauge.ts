// What the turn that runs in a chat says of its figures as it goes, by the desktop's own rules (lib/live-gauge.js): the
// context it holds and the window it runs against, its newest call's prompt, and how fast it writes. They move with every
// word, so what is drawn of them hears of it once a second at most.
import { gaugeHeard, wroteNow } from "../../../src/ui/harness/lib/live-gauge.js";
import { createStore, type Reads } from "../store/store";

const EVERY_MS = 1000;
/** Named as the desktop's meter names them (lib/context-figures.js `windowFace`, lib/cache-words.js `cacheOf`). */
export type Gauge = {
  /** A turn runs. */
  streaming: boolean;
  /** When it began. */
  since: number;
  /** What runs it, once its machine said: Filament's own agent or a coding agent, and on which model. */
  kind: string; model: string; upstream: string;
  liveHeld: number; liveOut: number; liveOutBase: number; liveWindow: number | null; liveExact: boolean;
  runWindow: { window: number | null; source: string | null; usable: number | null } | null;
  /** Its newest call's prompt, which stands after the turn too. */
  call: any;
  /** When it last used its cache. */
  usedAt: number;
  /** Tokens a second, as its newest call wrote them; 0 before any did. */
  tps: number;
  /** How often an agent of its began, asked or ended. */
  agents: number;
};
const AGENTS = new Set(["subagent-start", "subagent-ask", "subagent-ask-end", "subagent-end"]);
const STILL = { streaming: false, since: 0, kind: "", liveHeld: 0, liveOut: 0, liveOutBase: 0, liveWindow: null, liveExact: true, runWindow: null, usedAt: 0, agents: 0 };

export function createGauge() {
  const now = createStore<Gauge>({ ...STILL, model: "", upstream: "", call: null, tps: 0 });
  /** The turn's own, as the desktop's rules keep it. */
  let live: any = {};
  let wait: ReturnType<typeof setTimeout> | undefined;
  let saidAt = -Infinity;
  const say = () => {
    clearTimeout(wait);
    wait = undefined;
    saidAt = Date.now();
    const { meter, window, call, out = 0, tps = 0, usedAt = 0, model = "", agents = 0 } = live;
    now.set((was) => ({
      liveOut: out, runWindow: window ?? null, usedAt, model, agents, tps: tps || was.tps, call: call ?? was.call,
      ...(meter ? { liveHeld: meter.tokens, liveOutBase: meter.base, liveWindow: meter.window ?? null, liveExact: meter.exact !== false } : {}),
    }));
  };
  const soon = () => { wait ??= setTimeout(say, Math.max(0, saidAt + EVERY_MS - Date.now())); };
  return {
    now: now as Reads<Gauge>,
    begin(since: number) {
      // What it sends as it begins is written to its cache.
      live = { usedAt: since };
      clearTimeout(wait);
      wait = undefined;
      now.set({ ...STILL, streaming: true, since, usedAt: since, model: "", upstream: "", tps: 0 });
    },
    /** What its machine calls the run. */
    met({ kind, meta }: { kind?: string; meta?: any }) {
      live.model ||= String(meta?.model ?? "");
      now.set({ kind: String(kind ?? ""), upstream: String(meta?.upstream ?? ""), model: live.model });
    },
    hears(event: any) {
      const moved = gaugeHeard(live, event);
      if (moved === "chars") wroteNow(live, live.blocks);
      const agents = AGENTS.has(event.type);
      if (agents) live.agents = (live.agents ?? 0) + 1;
      if (moved || agents) soon();
    },
    /** What it has written so far. `now`: some of that just came, and is not only told. */
    wrote(blocks: readonly any[], comes: boolean) {
      live.blocks = blocks;
      wroteNow(live, blocks);
      if (comes) live.usedAt = Date.now();
      soon();
    },
    over() {
      if (wait) say();
      live = {};
      now.set(STILL);
    },
    close: () => clearTimeout(wait),
  };
}
export type GaugeOf = ReturnType<typeof createGauge>;
