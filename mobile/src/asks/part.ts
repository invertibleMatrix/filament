// An ask its machine's feed was too long for, with the rest of it read from its chat.
import { useEffect } from "react";
import { useAsked, useHere } from "../chat/here";
import { useMine } from "../machines/mine";
import { useStore, type Reads } from "../store/store";
import type { Rest } from "./AskBody";
import { isOffer, type Waits } from "./waiting";

const none: Reads<{ state: string }> = { get: () => ({ state: "off" }), subscribe: () => () => {} };
/** The ask itself where the feed had all of it; else with what its chat's own list has of it, once that is read. All else of it is as its feed says it now. */
export function useAskWhole(one: Waits): { one: Waits; rest?: Rest } {
  const { chat } = useHere();
  const { wire } = useMine();
  const part = isOffer(one) ? null : one.part;
  const { said, failed, again } = useAsked(part ? chat.behind.ask(one.id) : null);
  const live = useStore<{ state: string }, boolean>(wire.at(one.machine)?.standing ?? none, ({ state }) => state === "live");
  useEffect(() => { if (failed && live) again(); }, [failed, live]);
  return part ? { one: (said && part(said)) ?? one, rest: { failed, again } } : { one };
}
