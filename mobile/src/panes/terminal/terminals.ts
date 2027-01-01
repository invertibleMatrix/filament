// The terminals a machine holds, read while somebody looks: those the person opened at any of its screens.
import { useCallback, useEffect, useRef, useState } from "react";
import { placeName } from "../../../../src/ui/harness/lib/labels.js";
import { useMine } from "../../machines/mine";
import type { Row } from "./terminal";

/** As the desktop's pane reads them, for one begun elsewhere since. */
const LOOK_MS = 5000;

export function useTerminals(machine: string, looks: boolean) {
  const { send } = useMine();
  const [now, setNow] = useState<{ rows: readonly Row[] | null; why: string }>({ rows: null, why: "" });
  const round = useRef(0);
  const look = useCallback(async () => {
    const mine = ++round.current;
    try {
      const { said } = await send(machine, "/terminal", { again: {} });
      if (mine === round.current) setNow({ rows: said?.terminals ?? [], why: "" });
    } catch (why) {
      if (mine === round.current) setNow(({ rows }) => ({ rows, why: (why as Error).message }));
    }
  }, [machine, send]);
  useEffect(() => {
    if (!looks) return;
    void look();
    const each = setInterval(() => void look(), LOOK_MS);
    return () => {
      clearInterval(each);
      round.current++;
    };
  }, [look, looks]);
  return {
    ...now, look,
    open: async (cwd: string, size: { cols: number; rows: number }): Promise<Row> => {
      const { said } = await send(machine, "/terminal", { method: "POST", body: { cwd, ...size } });
      round.current++;
      setNow(({ rows }) => ({ rows: [...(rows ?? []), said.terminal], why: "" }));
      return said.terminal;
    },
    close: async (id: string) => {
      await send(machine, `/terminal/${encodeURIComponent(id)}/kill`, { method: "POST", body: {}, again: { been: () => ({}) } });
      round.current++;
      setNow(({ rows }) => ({ rows: rows?.filter((row) => row.id !== id) ?? null, why: "" }));
    },
  };
}

/** What each is called: its program's name or its folder's, and a number where several are called so. */
export function namesOf(rows: readonly Row[]): string[] {
  const names = rows.map((row) => row.title || placeName(row.cwd) || "Terminal");
  const met = new Map<string, number>();
  return names.map((name) => {
    const nth = (met.get(name) ?? 0) + 1;
    met.set(name, nth);
    return nth > 1 ? `${name} ${nth}` : name;
  });
}
/** What the Panes page says under "Terminal". */
export const terminalsSub = (rows: readonly Row[] | null) => {
  const live = rows?.filter(({ exited }) => !exited).length ?? 0;
  return live ? `${live} running` : rows ? "None open" : "";
};
