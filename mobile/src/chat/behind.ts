// What stands behind a chat's rows and is asked of its machine once the person comes to see it: what an edit changed, a
// result whole, a picture. Each is asked for once while it is held; what came to nothing is asked again by the next look.
import { callChangePath, callChangeSaid, holdsRound, snapshotPath, snapshotSaid, type ChangeSaid } from "../../../src/ui/harness/lib/call-change.js";
import { ordersOf, rowNames, sameRow } from "../../../src/ui/harness/lib/fallback-words.js";
import { sessionKind } from "../../../src/ui/harness/lib/room-ways.js";
import type { SwitchWeightsView } from "../../../src/ui/harness/lib/switch-ask.js";
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import { Lost, type Line } from "../wire/line";
import type { Turn } from "./reading";
import type { Picture } from "./rows";

/** How many are asked for at a time, the newest first: a change can cost its machine a second of git. */
const AT_ONCE = 3;
/** How many answers are held. */
const HELD = 200;
/** The most of one result that is drawn: past it the phone would draw for seconds. */
const MOST = 40_000;

export type { ChangeSaid };
/** A result as its machine kept it, up to what can be drawn; `words`: what is left out, or why there is none. */
export type Whole = { text: string; words: string };
/** `uri` "": there is none to show, and `why`. */
export type Shown = { uri: string; why: string };
/** Why there is no picture, where there never will be one. */
export const GONE = "No longer kept";
/** Something that can be asked for: the name it is held by, and how it is read. `kept`: it will say no other thing. */
export type Asked<T> = { key: string; read: () => Promise<{ said: T; kept: boolean }> };

/** `agent`: the one of the chat's whose calls these are. */
export function createBehind({ at, chain, agent }: { at: () => Pick<Line, "request"> | undefined; chain: string; agent?: string }) {
  /** Those looked at last come last. */
  const held = new Map<string, unknown>();
  /** Of them, what may be another thing by now. */
  const stale = new Set<string>();
  const going = new Map<string, Promise<void>>();
  /** How many rows wait for each, of those not read yet. */
  const wanted = new Map<string, number>();
  const waiting: (() => void)[] = [];
  let busy = 0;
  function next() {
    while (busy < AT_ONCE && waiting.length) {
      busy++;
      waiting.pop()!();
    }
  }
  const line = () => {
    const one = at();
    if (!one) throw new Lost("unreachable");
    return one;
  };
  async function ask(path: string) {
    const { status, body } = await line().request(path);
    let json: any = null;
    try {
      json = JSON.parse(body);
    } catch { /* what is no JSON says nothing */ }
    return { ok: status === 200, status, json };
  }

  return {
    /** What was read of it, undefined until something was. */
    get: <T,>({ key }: Asked<T>) => held.get(key) as T | undefined,
    /** Reads it, where it is not held; over once it is, or came to nothing. One that is left before it was its turn is not read. */
    want<T>({ key, read }: Asked<T>): Promise<void> {
      if (held.has(key) && !stale.has(key)) {
        const said = held.get(key);
        held.delete(key);
        held.set(key, said);
        return Promise.resolve();
      }
      wanted.set(key, (wanted.get(key) ?? 0) + 1);
      const on = going.get(key) ?? new Promise<void>((done) => {
        waiting.push(() => {
          void (wanted.get(key) ? read() : Promise.reject(new Lost("cancelled"))).then(({ said, kept }) => {
            held.set(key, said);
            if (kept) stale.delete(key);
            else stale.add(key);
            while (held.size > HELD) held.delete(held.keys().next().value!);
          }, () => {}).finally(() => {
            busy--;
            going.delete(key);
            wanted.delete(key);
            done();
            next();
          });
        });
      });
      going.set(key, on);
      next();
      return on;
    },
    /** The row that wanted it is gone. */
    leave(key: string) {
      if (wanted.has(key)) wanted.set(key, wanted.get(key)! - 1);
    },
    /** A write's or an edit's change: from its run's snapshots, else as the call made it. */
    change: (turn: Turn, id: string, path: string, round: number | null): Asked<ChangeSaid> => ({
      key: `change ${turn.turnId} ${id}`,
      async read() {
        if (turn.runId) {
          const narrow = round ? await ask(snapshotPath(turn.runId, path, round)) : null;
          const { json } = round && holdsRound(narrow?.json, round) ? narrow! : await ask(snapshotPath(turn.runId, path));
          const said = snapshotSaid(json, path, round);
          if (said.patch || said.words.length) return { said, kept: said.kept };
        }
        const said = callChangeSaid(await ask(callChangePath({ chain, n: turn.n, id, agent })), !!agent);
        return { said, kept: said.kept };
      },
    }),
    /** What a call returned, where the chat's own record sent the head of it alone. */
    result: (turn: Turn, id: string): Asked<Whole> => ({
      key: `result ${turn.turnId} ${id}`,
      async read() {
        const { ok, status, json } = await ask(`/api/sessions/${encodeURIComponent(chain)}/turns/${turn.n}/calls/${encodeURIComponent(id)}/result`);
        if (!ok && status !== 404) throw new Error(`It answered ${status}`);
        if (typeof json?.result !== "string") return { said: { text: "", words: json?.why === "later" ? "The rest is not in the turn's record yet." : "The rest is not in the turn's record: only its head was kept." }, kept: json?.why !== "later" };
        const chars = Number(json.chars) || json.result.length;
        return { said: { text: json.result.slice(0, MOST), words: chars > MOST ? `The first ${MOST.toLocaleString("en-US")} of ${chars.toLocaleString("en-US")} characters. The rest is on its computer.` : "" }, kept: true };
      },
    }),
    /** What waits here, as the chat's own list says it: a machine's feed leaves out what is long. */
    ask: (id: string): Asked<{ form?: unknown; judged?: unknown }> => ({
      key: `ask ${id}`,
      async read() {
        const { ok, status, json } = await ask(`/api/sessions/${encodeURIComponent(chain)}/asks`);
        const one = json?.asks?.find((waits: { id: string }) => waits.id === id);
        if (!ok || !one) throw new Error(`It answered ${status}`);
        return { said: one, kept: true };
      },
    }),
    /** The accounts its machine's coding agents are signed in to, and how much room each has. */
    accounts: (): Asked<AgentRow[]> => ({
      key: "accounts",
      async read() {
        const { ok, status, json } = await ask("/api/agent-accounts");
        if (!ok) throw new Error(`It answered ${status}`);
        return { said: json?.agents ?? [], kept: false };
      },
    }),
    /** What its machine's connections are called: the accounts of its coding agents, and its providers. */
    names: (): Asked<Pick<Parameters<typeof rowNames>[0], "accounts" | "models">> => ({
      key: "names",
      async read() {
        const [agents, providers] = await Promise.all([ask("/api/agent-accounts"), ask("/api/upstreams")]);
        if (!agents.ok) throw new Error(`It answered ${agents.status}`);
        return { said: { accounts: agents.json?.agents ?? [], models: (providers.json?.upstreams ?? []).map(({ id, name }: any) => ({ id, upstream: id, upstreamName: name })) }, kept: false };
      },
    }),
    /** What the chat holds and every way to make room in it, weighed, with the kind it chose. `writer`: the side model that would write for this once, "" for the chat's own. */
    room: (writer = ""): Asked<{ preview: any; chosen: ReturnType<typeof sessionKind> }> => ({
      key: `room ${writer}`,
      async read() {
        const of = `/api/sessions/${encodeURIComponent(chain)}`;
        const [preview, settings] = await Promise.all([ask(`${of}/compose?dry=1&compaction=1${writer ? `&onceModel=${encodeURIComponent(writer)}` : ""}`), ask(`${of}/settings`)]);
        if (!preview.ok) throw new Error(`It answered ${preview.status}`);
        return { said: { preview: preview.json, chosen: sessionKind({ settings: settings.json }) }, kept: false };
      },
    }),
    /** What fills its coding agent's window, null where nothing of it was read. */
    window: (): Asked<any> => ({
      key: "window",
      async read() {
        const { ok, status, json } = await ask(`/api/sessions/${encodeURIComponent(chain)}/window`);
        if (!ok) throw new Error(`It answered ${status}`);
        return { said: json?.window ?? null, kept: false };
      },
    }),
    /** What a change of its model costs the turn that runs, null where its machine weighed a newer one. */
    weights: (id: number): Asked<SwitchWeightsView | null> => ({
      key: `weights ${id}`,
      async read() {
        const { ok, status, json } = await ask(`/api/sessions/${encodeURIComponent(chain)}/switch/weights`);
        if (!ok) throw new Error(`It answered ${status}`);
        return { said: json?.weights && Number(json.weights.id) === id ? json.weights : null, kept: false };
      },
    }),
    /** What a request was made of, null for one whose machine keeps no record of it any more. */
    record: (id: string): Asked<any> => ({
      key: `record ${id}`,
      async read() {
        const { ok, status, json } = await ask(`/api/requests/${encodeURIComponent(id)}?bodies=0`);
        if (!ok && status !== 404) throw new Error(`It answered ${status}`);
        return { said: ok ? json : null, kept: true };
      },
    }),
    /** What its machine says of the connection a message would go on with, by its Fallback order as it stands now. */
    paid: (row: { upstream: string; model?: string | null }): Asked<any> => ({
      key: `paid ${row.upstream} ${row.model ?? ""}`,
      async read() {
        const { ok, status, json } = await ask("/api/fallback-order");
        if (!ok) throw new Error(`It answered ${status}`);
        return { said: ordersOf(json).flatMap(({ rows }) => rows).find((one) => sameRow(one, row))?.payment ?? null, kept: false };
      },
    }),
    /** A picture as a file on this phone. One that stands in a folder there is read as any file is, and may be another by now. */
    picture(picture: Picture): Asked<Shown> {
      if ("file" in picture) return {
        key: `picture ${picture.cwd} ${picture.file}`,
        async read() {
          const { ok, status, json } = await ask(`/api/files/read?cwd=${encodeURIComponent(picture.cwd)}&path=${encodeURIComponent(picture.file)}`);
          const uri = ok && json?.kind === "image" ? String(json.dataUrl ?? "") : "";
          return { said: { uri, why: uri ? "" : status === 404 ? GONE : json?.note || json?.error || "It could not be read" }, kept: !!uri };
        },
      };
      const path = "ref" in picture ? `/api/runs/images/${encodeURIComponent(picture.ref)}` : "path" in picture ? picture.path : "";
      return {
        key: `picture ${path || ("data" in picture ? picture.data : "")}`,
        async read() {
          if ("data" in picture) return { said: { uri: picture.data, why: "" }, kept: true };
          const { status, file } = await line().request(path, { file: true });
          return file && status === 200 ? { said: { uri: file, why: "" }, kept: true } : { said: { uri: "", why: status === 404 ? GONE : "It could not be read" }, kept: status === 404 };
        },
      };
    },
  };
}
export type Behind = ReturnType<typeof createBehind>;
