import { idOf } from "../../../../src/ui/rules/family.js";
import { fields, type Data } from "../../connection/replay/history";
import type { HostReader } from "../../connection/hosts";

const { callWords, turnStateWords }: {
  callWords(call: Data): string;
  turnStateWords(state: Data): string;
} = require("../../../../src/ui/harness/lib/labels.js");

type Host = Parameters<HostReader<unknown>>[0];
type Sample = {
  run: string; n: number; step: number; state: string; calls: Map<string, string>;
};
const limit = 64;
const label = (s: string) => s.slice(0, 160).replace(/[\p{Cc}\p{Cf}]/gu, " ").trim();

async function sample(host: Host, chain: string, run: string, events: number, previous?: Sample) {
  const since = Math.max(previous?.n ?? 0, events - limit);
  const page = await host.get(`/api/runs/${encodeURIComponent(run)}/events?since=${since}&limit=${limit}&graphs=last`, 600);
  if (page.status !== 200) throw new Error("Activity unavailable");
  const body = fields(JSON.parse(page.body));
  const current = fields(body.run);
  if (current.id !== run || fields(current.meta).chain !== chain || current.status !== "running" ||
      body.gap || !Array.isArray(body.events) || body.events.length > limit) return;
  const past = previous?.n === since ? previous : undefined;
  const calls = new Map(past?.calls);
  let n = since;
  let step = past?.step ?? 0;
  let state = past?.state ?? "";
  for (const item of body.events) {
    const e = fields(item);
    if ((e.runId != null && e.runId !== run) || e.n !== ++n) return;
    const round = typeof e.round === "number" && Number.isSafeInteger(e.round) ? e.round : 0;
    if (e.type === "round-start" || e.type === "tool-start") step = Math.max(step, round);
    if (e.type === "turn-state") state = label(turnStateWords(e));
    if (e.type === "tool-start" || e.type === "tool-end") {
      const id = String(e.id ?? "");
      if (!id || id.length > 256) return;
      const key = JSON.stringify([round, id]);
      if (e.type === "tool-end") calls.delete(key);
      else calls.set(key, label(callWords(e)));
      if (calls.size > limit) return;
    }
  }
  if (n >= events && n === current.events) return { run, n, step, state, calls };
}

// Keep only the words needed by Working. Rotate one changed turn alongside the normal request checks.
export class Working {
  private queue = new Map<string, { run: string; value?: Sample; retry?: number }>();

  async refresh(host: Host, turns: Map<string, Data>, chats: Map<string, { away?: unknown; runsOn?: unknown; shelved?: boolean }>) {
    for (const chain of this.queue.keys()) if (!turns.has(chain)) this.queue.delete(chain);
    for (const [chain, turn] of turns) {
      const run = idOf(turn.id);
      const chat = chats.get(chain);
      const count = turn.events;
      const prior = this.queue.get(chain);
      if (!chat || chat.away || chat.runsOn || chat.shelved || turn.status !== "running" || !run ||
          typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) {
        this.queue.delete(chain);
        continue;
      }
      if (!prior || prior.run !== run || (prior.value && prior.value.n > count)) {
        this.queue.delete(chain);
        this.queue.set(chain, { run });
      }
    }
    for (const [chain, entry] of this.queue) {
      const count = Number(turns.get(chain)?.events);
      if (entry.value?.n === count || (entry.retry && Date.now() < entry.retry)) continue;
      this.queue.delete(chain);
      this.queue.set(chain, entry);
      try {
        entry.value = await sample(host, chain, entry.run, count, entry.value);
        entry.retry = undefined;
      } catch {
        // Retain the verified cursor for the next delta. A stale label is never shown.
        entry.retry = Date.now() + 10000;
      }
      break;
    }
  }

  line(chain: string, events: unknown) {
    const value = this.queue.get(chain)?.value;
    if (!value || value.n < Number(events)) return;
    const { calls, step, state } = value;
    const what = calls.size > 1 ? `running ${calls.size} tool calls` : calls.values().next().value || state || "working";
    return step ? what + " · step " + step : what;
  }
}
