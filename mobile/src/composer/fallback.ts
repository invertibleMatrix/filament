// The machine's Fallback order as the open chat stands in it, read for the sheets that say it and change it. The rules
// and the words are the desktop's (lib/fallback-chat.js, lib/fallback-edit.js).
import { useEffect, useMemo, useState } from "react";
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import { whereNext, type AccountChoice, type Call } from "../../../src/ui/harness/lib/fallback-chat.js";
import type { Ask, Send } from "../acts/send";
import { settingsAt } from "../acts/settings";
import { useSaid } from "../around/parts";
import { useTalk, useTalks } from "../chat/talk";
import { useMine } from "../machines/mine";
import { choiceOf } from "./setup";

export const ORDER = "/fallback-order";
export type Where = Awaited<ReturnType<typeof whereNext>>;

/** The machine asked as the desktop's page asks its own. None of what is asked so changes anything there. */
export const callOf = (send: Send, machine: string): Call => (path, ask) => send(machine, path, { ...ask, again: {} } as Ask).then(({ said }) => said);

/** Where the chat's next turn goes, read anew as its place, the accounts or the order move; undefined until it was once. `each`: with how every row would take the chat over. */
export function useWhere(call: Call, accounts: readonly AgentRow[], choice: AccountChoice | null, view: any, each = false) {
  const [read, setRead] = useState<{ where?: Where; why: string }>({ why: "" });
  useEffect(() => {
    if (!choice?.onOrder) return setRead({ why: "" });
    let left = false;
    void whereNext(accounts, choice, call, each).then((where) => { if (!left) setRead({ where, why: "" }); }, (why: Error) => { if (!left) setRead({ where: null, why: why.message }); });
    return () => { left = true; };
  }, [accounts, call, choice, each, view]);
  return read;
}

/** The open chat's place in the order of the machine it is on; its `choice` is null where it has none. */
export function useFallback() {
  const { place: { machine, chain } } = useTalk();
  const { docs, send } = useMine();
  const setup = useTalks((now) => now.setup);
  const book = useTalks((now) => now.book);
  const [said] = useSaid([machine], ORDER);
  const call = useMemo(() => callOf(send, machine), [machine, send]);
  const choice = useMemo(() => choiceOf(setup, book, said!.body, chain, docs(machine, settingsAt(chain)).write), [book, chain, docs, machine, said, setup]);
  return { machine, book, call, choice, view: said!.body, ...useWhere(call, book.accounts, choice, said!.body) };
}
