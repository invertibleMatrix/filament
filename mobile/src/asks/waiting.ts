// Everything that waits for the person on a machine, of its feed, and what of it waits in one chat.
import type { Place } from "../acts/changes";
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import { derive, type Reads } from "../store/store";
import { askOf, type Ask } from "./ask";
import { offerOf, type Offer } from "./offer";

export type Waits = Ask | Offer;
export const isOffer = (one: Waits): one is Offer => one.kind === "held" || one.kind === "side" || one.kind === "worker";
/** The row of its machine's feed that says it. */
export const rowOf = (one: Waits) => `${isOffer(one) ? "card" : "ask"}:${one.id}`;
/** The question of the chat's own that the person's next message would answer, by that row. */
export function ownAsk(waits: readonly Waits[]) {
  const one = waits.find((one) => !isOffer(one) && !one.agent);
  return one && rowOf(one);
}

/** A feed's rows are looked through once for what waits, however often another machine's move. */
const found = new WeakMap<Feed["rows"], Row[]>();
/** What each row says, read once: a card stays the one it is while others come and go. */
const read = new WeakMap<Row, Waits | null>();
function waitOf(machine: string, row: Row) {
  if (!read.has(row)) read.set(row, row.id.startsWith("card:") ? offerOf(machine, row) : askOf(machine, row));
  return read.get(row)!;
}
/**
 * What waits on a machine, with whether it was answered here a moment ago. Most offers answer themselves within a minute:
 * those of a machine that is not heard now are left out.
 */
export function waitsOn(machine: string, { rows, current }: Pick<Feed, "rows" | "current">): readonly { one: Waits; answered: boolean }[] {
  if (!found.has(rows)) found.set(rows, Object.values(rows).filter(({ id }) => id.startsWith("ask:") || id.startsWith("card:")));
  return found.get(rows)!.flatMap((row) => {
    const one = waitOf(machine, row);
    return one && (current || !isOffer(one)) ? [{ one, answered: !!row.answered }] : [];
  });
}

const NONE: readonly Waits[] = [];
/** What waits in a chat, the oldest first; what holds no turn up comes after what does. */
export const createWaits = (feeds: Reads<{ by: Readonly<Record<string, Feed>> }>) => ({ machine, chain }: Place) =>
  derive<readonly Waits[]>([feeds], (was = NONE) => {
    const feed = feeds.get().by[machine];
    if (!feed) return NONE;
    const now = waitsOn(machine, feed).filter(({ one, answered }) => one.chain === chain && !answered).map(({ one }) => one)
      .sort((a, b) => Number(isOffer(a)) - Number(isOffer(b)) || a.at - b.at);
    return now.length === was.length && now.every((one, i) => one === was[i]) ? was : now;
  });
