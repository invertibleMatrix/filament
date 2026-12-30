// What a machine says its chats can run on, worked out once for all that is drawn of it: its models, the accounts and
// providers they run on, and the person's agents.
import { useCallback, useEffect } from "react";
import { ACCOUNTS } from "../around/limits";
import { useSaid } from "../around/parts";
import { useMine, type Mine } from "../machines/mine";
import { once, useStore } from "../store/store";
import { bookOf, picksOf, type Book, type Picks } from "./setup";

export const BOOK = ["/models", ACCOUNTS, "/upstreams", "/agents"] as const;
type At = { book: Book; picks: Picks | null; /** Why its models are not here, "" where they are or were not asked yet. */ why: string };

const books = new WeakMap<Mine["said"], (machine: string) => At>();
function booksOf(said: Mine["said"]) {
  const made = new Map<string, ReturnType<typeof make>>();
  const make = () => once((...[models, accounts, upstreams, agents]: readonly any[]) => {
    const book = bookOf(models, accounts, upstreams, agents);
    return { book, picks: models ? picksOf(book) : null };
  });
  return (machine: string) => {
    const work = made.get(machine) ?? make();
    made.set(machine, work);
    const all = BOOK.map((path) => said.of(machine, path));
    return { ...work(...all.map(({ body }) => body)), why: all[0]!.body ? "" : all[0]!.why };
  };
}
export function bookAt(said: Mine["said"], machine: string): At {
  const of = books.get(said) ?? booksOf(said);
  books.set(said, of);
  return of(machine);
}

/**
 * A machine's, outside its open chat: its accounts are asked for anew, for what is chosen of them, and the rest where it
 * was not said yet. `book`: null until it said its models and accounts; `why`: why it did not. `look`: asks for all anew.
 */
export function useBook(machine: string): { book: Book | null; why: string; look: () => void } {
  const { said } = useMine();
  useSaid([machine], ACCOUNTS);
  const look = useCallback(() => { for (const path of BOOK) void said.ask(machine, path); }, [machine, said]);
  useEffect(() => { for (const path of BOOK) if (path !== ACCOUNTS && !said.of(machine, path).body) void said.ask(machine, path); }, [machine, said]);
  const needs = () => [BOOK[0], ACCOUNTS].map((path) => said.of(machine, path));
  const book = useStore(said.now, () => (needs().every(({ body }) => body) ? bookAt(said, machine).book : null));
  const why = useStore(said.now, () => needs().find(({ body, asking }) => !body && !asking)?.why ?? "");
  return { book, why, look };
}
