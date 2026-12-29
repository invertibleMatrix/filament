// One thing asked of a chat's machine: put to it where the chat is now, and said in words where it came to nothing.
import type { Machine } from "../../modules/filament-transport";
import type { Reads } from "../store/store";
import { Lost, type Line } from "../wire/line";
import type { Wire } from "../wire/wire";

/** It was not done, or nobody can say that it was: why, for the person. `body`: the machine's own answer, where it gave one. */
export class Refused extends Error {
  constructor(words: string, readonly status = 0, readonly body: any = null) {
    super(words);
  }
}
export type Ask = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: object;
  /**
   * Done twice it is as done once: where the line was cut before the answer came it is asked again. `been` reads a refusal
   * the second time as the first having done it, for its answer then.
   */
  again?: { been?: (refusal: Refused) => unknown };
  /** It begins a turn: the answer comes as the turn is taken, and the turn is the machine's from there. */
  begins?: boolean;
  headers?: Record<string, string>;
};

/** The answer did not come. The machine may have heard it. */
const MAYBE: ReadonlySet<string> = new Set(["cut", "late"]);

export function createSend({ wire, machines }: { wire: Pick<Wire, "at">; machines: Reads<{ all: readonly Machine[] | null }> }) {
  const nameOf = (id: string) => machines.get().all?.find((machine) => machine.id === id)?.name ?? "That computer";

  /** As the machine's own list writes: it takes the chat over from no window that writes in it. */
  async function once(line: Line, path: string, { method = "GET", body, begins, headers }: Ask) {
    const letGo = new AbortController();
    let taken = false;
    const { status, body: text } = await line.call(`/api${path}`, {
      method, headers: { "x-filament-tab": "", ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body && JSON.stringify(body), signal: letGo.signal,
    }, {
      head(status) {
        if (!begins || status < 200 || status >= 300) return;
        taken = true;
        letGo.abort();
      },
    }).catch((why) => {
      if (!taken) throw why;
      return { status: 200, body: "null" };
    });
    let said: any = null;
    try {
      said = JSON.parse(text);
    } catch {}
    if (status >= 200 && status < 300) return said;
    throw new Refused(typeof said?.error === "string" ? said.error : `${nameOf(line.id)} answered ${status}`, status, said);
  }

  async function asked(line: Line, path: string, ask: Ask) {
    try {
      return await once(line, path, ask);
    } catch (why) {
      if (!(why instanceof Lost) || !MAYBE.has(why.code) || !ask.again) throw why;
    }
    try {
      return await once(line, path, ask);
    } catch (why) {
      const been = why instanceof Refused ? ask.again.been?.(why) : undefined;
      if (been !== undefined) return been;
      if (why instanceof Lost) throw new Refused(`${nameOf(line.id)} was lost before it answered. Once it is back, its list says whether it was done.`);
      throw why;
    }
  }

  /** `at`: the machine that answered, where it was not the one asked. */
  return async function send(machine: string, path: string, ask: Ask = {}): Promise<{ at: string; said: any }> {
    const been = new Set<string>();
    for (let at = machine; ; ) {
      const line = wire.at(at);
      if (!line) throw new Refused("This phone is not paired with that computer any more.");
      been.add(at);
      try {
        return { at, said: await asked(line, path, ask) };
      } catch (why) {
        // It went on on another machine meanwhile: what the person meant is done there, where this phone has that one too.
        const to = why instanceof Refused && why.body?.away?.standing === "given" ? String(why.body.away.to?.id).toLowerCase() : "";
        if (to && !been.has(to) && wire.at(to)) at = to;
        else throw why instanceof Lost ? new Refused(lostWords(why, nameOf(at))) : why;
      }
    }
  };
}
export type Send = ReturnType<typeof createSend>;

function lostWords({ code }: Lost, name: string) {
  if (code === "unreachable") return `${name} does not answer. Nothing was changed.`;
  if (code === "trust") return `Another computer answers at ${name}'s address. Nothing was changed.`;
  if (code === "locked" || code === "unknown") return `This phone lost its key to ${name}: pair again.`;
  if (MAYBE.has(code)) return `${name} was lost before it answered. Look there before you ask again: it may be done.`;
  return `The phone could not ask ${name}.`;
}
