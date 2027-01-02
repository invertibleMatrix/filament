// The person's other machines, offered once the phone is paired with one of them: that one lets it in at each, on the
// person's yes, with no code typed (src/http/admin/group.js, POST /group/machines/:mark/phone).
import { useEffect, useRef, useState } from "react";
import { Tile } from "../look/Mark";
import { Item, Label, Well } from "../parts/Group";
import { useToast } from "../parts/Toast";
import type { Machines, Other } from "./machines";
import { useMine } from "./mine";
import { iconOf, Trouble } from "./words";

/** `at`: "" while it is offered; `words`: why it did not go. */
type Row = { other: Other; at: "" | "busy" | "paired"; words: string };

/** Those `from` knows, and the pairing with them, one after another. `phone`: what the person calls this phone. */
export function useOthers(from: string, ready: boolean, phone: string) {
  const { machines } = useMine();
  const say = useToast();
  const [rows, setRows] = useState<readonly Row[]>([]);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);

  const pair = async (others: readonly Other[]) => {
    const put = (mark: string, now: Partial<Row>) => setRows((all) => all.map((row) => (row.other.mark === mark ? { ...row, ...now } : row)));
    for (const { mark } of others) put(mark, { at: "busy", words: "" });
    for (const other of others) {
      const words = await pairOther(machines, from, other, phone);
      put(other.mark, { at: words ? "" : "paired", words });
      // Closed meanwhile, the sheet says it no more.
      if (!here.current) say(words || `${other.name} is paired`);
    }
  };
  useEffect(() => {
    if (!ready) return;
    void machines.others(from).then((all) => {
      if (!here.current) return;
      setRows(all.map((other) => ({ other, at: "", words: "" })));
      const again = all.filter((other) => other.renews);
      if (again.length) void pair(again);
    }, () => {});
  }, [machines, from, ready]);

  return { rows, left: rows.filter((row) => !row.at), busy: rows.some((row) => row.at === "busy"), pair: (some: readonly Row[]) => void pair(some.map((row) => row.other)) };
}

const pairOther = (machines: Machines, from: string, other: Other, phone: string) =>
  machines.pairOther(from, other, phone).then(() => "", (e) => (e instanceof Trouble ? e.message : "That did not work."));

export function Others({ rows, busy, pair }: ReturnType<typeof useOthers>) {
  if (!rows.length) return null;
  return (
    <>
      <Label>Your other machines</Label>
      <Well>
        {rows.map((row) => {
          const { other: { mark, name }, at, words } = row;
          return (
            <Item
              key={mark} lead={<Tile icon={iconOf(name)} tone="indigo" size={30} />} title={name}
              sub={words || (at === "busy" ? "Pairing…" : at ? "Paired" : "Needs no code of its own")}
              picked={at === "paired" || undefined} onPress={at || busy ? undefined : () => pair([row])}
            />
          );
        })}
      </Well>
    </>
  );
}
