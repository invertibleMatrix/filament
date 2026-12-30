// How the open chat stands, of all that is known of it: what it holds and has cost, and what goes on for it. The strip
// under the box and the sheets it opens say it.
import { lastReplySpeed } from "../../../src/ui/harness/conversation/history.js";
import type { StatusModel } from "../../../src/ui/harness/lib/status-words.js";
import type { Facts } from "../composer/types";
import { derive, steady, type Reads } from "../store/store";
import { figuresOf, type Figures } from "./figures";
import type { OpenChat } from "./open";
import { besideTurn, capsuleOf, runsOf } from "./runs";
import type { Talk } from "./talk";

export type State = Figures & { runs: StatusModel; /** Its folder in git, null outside one. */ place: any };

export const stateFrom = (talk: Reads<Talk>, { now, gauge, weighing, beside, folder }: Pick<OpenChat, "now" | "gauge" | "weighing" | "beside" | "folder">): Reads<State> =>
  derive<State>([talk, now, gauge, weighing.now, beside.now], () => {
    const [{ setup, book }, read, around] = [talk.get(), now.get(), beside.now.get()];
    const figures = figuresOf({ turns: read.turns, setup, book, gauge: gauge.get(), weighed: weighing.now.get(), cache: around.agents ? { said: around.agents.cache, at: around.agentsAt } : null });
    return { ...figures, runs: runsOf(read, around, figures, folder()), place: around.place?.ok ? around.place : null };
  });

/** What the strip and the box have room for of it. */
export function factsFrom(talk: Reads<Talk>, state: Reads<State>, chat: Pick<OpenChat, "now">, clock: Reads<number>): Reads<Facts> {
  return derive<Facts>([talk, state, clock], (was) => {
    const { face, cache, spent, live, runs, place, view } = state.get();
    const { state: says, lead, more, title } = capsuleOf(runs, Date.now());
    const busy = besideTurn(runs);
    const { files = 0, added = 0, removed = 0 } = place?.sinceBase ?? {};
    const requests = Number(view.settings?.usage?.requests) || 0;
    const warm = view.settings ? cache.kept() : "";
    return steady(was, {
      status: { state: says, words: says === "working" ? (busy ? `${busy} running` : lead) : says === "stopped" || says === "asks" ? lead : [lead, more].filter(Boolean).join(" "), title },
      ...(face.text ? { ring: { text: face.text, fill: face.fill, tone: face.tone, line: face.next ? null : face.line?.f ?? null } } : {}),
      ...(place?.branch ? { branch: String(place.branch), files, added, removed } : {}),
      ...(warm ? { cache: warm, cold: !cache.warmth().warm || cache.lapsed() } : {}),
      ...(requests && !spent.unknown ? { cost: spent.words, listed: spent.covered } : {}),
      codexSpeed: live.streaming ? null : lastReplySpeed(chat.now.get().turns as any[], talk.get().setup.family?.upstream ?? ""),
    });
  });
}
