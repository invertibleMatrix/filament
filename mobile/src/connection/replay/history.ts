import {
  transcriptWhole,
  writtenSince,
  type ServedTurns,
} from "../../../../src/ui/rules/transcript-since.js";
import type { Message } from "../../model/types";
import type { Request } from "../../../modules/filament-transport";

export type Data = Record<string, unknown>;
export type Read = (path: Request["path"]) => Promise<Data>;
export type History = {
  messages: Message[];
  served: ServedTurns | null;
  partial: boolean;
  limit?: number;
  finished: Set<string>;
  result?: string;
  resultTurn?: number;
  liveRun?: string;
  pending?: { id: string; startedAt: number };
};

export function fields(value: unknown): Data {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid chat data");
  return value as Data;
}

function text(message: unknown, skip = 0, typed = false) {
  if (!message) return "";
  const content = fields(message).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.slice(skip).flatMap((b) => {
    if (b?.type === "text" && typeof b.text === "string") return [b.text];
    if (typed) return [];
    if (b?.type === "image") return ["[Image]"];
    if (b?.type === "document") return [typeof b.title === "string" ? "[" + b.title + "]" : "[Document]"];
    return [];
  }).join("\n");
}

export function person(t: Data, typed = false) {
  const skip = (Number(t.deliveries) || 0) + (t.record ? 1 : 0);
  if (t.by || t.opening || t.resumed || t.goalRound || t.brief || t.flowEnd || t.woke || t.watched || t.guided || t.synced || t.teamResult || t.flowDrive || t.handoff || t.flowSaid) return "";
  return text(t.user, skip, typed);
}

// Keep only the fields this screen displays between versioned reads, including for unchanged turns.
function turn(value: unknown) {
  const t = fields(value);
  if (!Number.isSafeInteger(t.turnId)) throw new Error("Invalid turn");
  const rewound = t.rewound ? fields(t.rewound) : undefined;
  return {
    turnId: Number(t.turnId),
    run: t.run === true,
    request: Array.isArray(t.requestIds) ? t.requestIds.at(-1) : null,
    user: person(t),
    rewound: rewound ? { line: String(rewound.line || t.turnId), n: Number(t.n) } : undefined,
    answer: text(t.final),
    done: !!t.final,
    open: t.open === true,
  };
}

const recentTurns = 250;

export async function history(read: Read, chain: string, previous?: History, knownTurns = 0): Promise<History> {
  const path = `/api/sessions/${encodeURIComponent(chain)}/transcript?work=held` as const;
  const held = previous?.served;
  let limit = previous ? previous.limit : knownTurns > recentTurns ? recentTurns : undefined;
  const since = writtenSince(held, chain);

  async function fetch(suffix: string) {
    const raw = await read(`${path}${suffix}`);
    if (raw.chainId !== chain || !Array.isArray(raw.turns)) throw new Error("Wrong transcript");
    if ("remote" in raw || raw.away) throw new Error("Chat is on another machine");
    return transcriptWhole({ ...raw, turns: raw.turns.map(turn) }, suffix === since ? held : null, chain);
  }

  let result;
  for (;;) {
    try {
      result = await fetch(limit ? `&limit=${limit}` : since);
      if (!result && since && !limit) result = await fetch("");
      break;
    } catch (error) {
      if (limit === 1 || !(error instanceof RangeError)) throw error;
      limit = !limit || limit > 40 ? 40 : limit > 5 ? 5 : 1;
    }
  }
  if (!result) throw new Error("Unusable transcript version");
  const turns: ReturnType<typeof turn>[] = result.tr.turns;
  if (new Set(turns.map((t) => t.turnId)).size !== turns.length) throw new Error("Duplicate turn");
  if (!limit && (turns.length > recentTurns || result.tr.total > turns.length)) limit = recentTurns;
  const messages: Message[] = [];
  const finished = new Set<string>();
  for (const t of turns.slice(-recentTurns)) {
    if (t.rewound) {
      const last = messages.at(-1);
      const entry = { n: t.rewound.n, user: t.user, answer: t.answer };
      if (last?.role === "rewound" && last.line === t.rewound.line) last.entries.push(entry);
      else messages.push({ role: "rewound", line: t.rewound.line, entries: [entry] });
      continue;
    }
    if (t.user) messages.push({ role: "user", text: t.user, sendId: String(t.turnId), delivery: "confirmed" });
    if (t.answer) messages.push({ role: "assistant", turn: String(t.turnId), text: t.answer });
    if (t.done && typeof t.request === "string") finished.add(t.request);
  }
  const request = result.tr.live?.requestId;
  const liveRun = typeof request === "string" ? request : undefined;
  const last = turns.at(-1);
  const startedAt = result.tr.live?.startedAt;
  const pending = last?.open && !last.done && last.run && typeof last.request === "string" &&
    last.request && Number.isFinite(startedAt) ? { id: last.request, startedAt } : undefined;
  const reply = !last?.rewound && last?.answer && typeof last.request === "string" ? last.request : undefined;
  return { messages, served: limit ? null : result.served, limit, partial: !!limit, finished, liveRun, pending, result: reply, resultTurn: reply ? last?.turnId : undefined };
}
