// The machines of the samples as the pages round the chats ask them: each answers by what a test says it does.
import type { Machine } from "../../modules/filament-transport";
import { Refused, type Send } from "../../src/acts/send";
import { createSaid } from "../../src/store/said";
import { createStore } from "../../src/store/store";
import type { Standing } from "../../src/wire/line";
import { given } from "../chats/given";

export const LIVE: Standing = { state: "live", since: 0, why: null, way: "https://10.0.0.2:4888", out: false };
export const AWAY: Standing = { ...LIVE, state: "off", way: null };
/** What answers: by `<machine> <method> <path>`, or by the longest beginning of it. A function is handed the body; an Error is thrown. */
export type Answers = Record<string, unknown>;

export function machinesOf(answers: Answers, o: Parameters<typeof given>[0] = {}) {
  const made = given(o);
  const asked: { machine: string; ask: string; body: any }[] = [];
  const answer = async (machine: string, ask: string, body?: unknown) => {
    asked.push({ machine, ask, body });
    const key = Object.keys(answers).filter((one) => `${machine} ${ask}`.startsWith(one)).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) throw new Refused(`Nothing answers ${machine} ${ask}`, 404);
    const said = answers[key];
    const is = await (typeof said === "function" ? said(body, ask) : said);
    if (is instanceof Error) throw is;
    return is;
  };
  const send: Send = async (machine, path, { method = "GET", body } = {}) => ({ at: machine, said: await answer(machine, `${method} ${path}`, body) });
  const lines = Object.fromEntries(made.machines.get().all!.map((machine) => [machine.id, {
    id: machine.id, standing: createStore<Standing>(LIVE), machine: () => made.machines.get().all!.find((one) => one.id === machine.id)!,
    request: (path: string) => answer(machine.id, `GET ${path.replace(/^\/api/, "")}`).then((said) => ({ status: 200, body: typeof said === "string" ? said : JSON.stringify(said) }), (why) => {
      if (!(why instanceof Refused)) throw why;
      return { status: why.status, body: "{}" };
    }),
  }]));
  return {
    made, asked, answers, send, said: createSaid(send), lines, wire: { at: (id: string) => lines[id] as any },
    stands: (id: string, standing: Standing) => lines[id]!.standing.set(standing),
    did: () => asked.filter(({ ask }) => !ask.startsWith("GET")),
  };
}
export const scoped = (all: readonly Machine[], scope: Machine["scope"], only?: string): Machine[] => all.map((machine) => (!only || machine.id === only ? { ...machine, scope } : machine));
export const refused = (status = 403) => new Refused("A view-only device reads no such list", status);
/** A chat as a machine's own search says it. */
export const session = (id: string, title: string, o: object = {}) => ({ id, title, kind: "interactive", project: "p", projectName: "filament", lastAt: Date.UTC(2026, 11, 1), ranOn: { model: "claude-opus-5-6" }, ...o });
