// Made-up computers, for a browser, which has no connection of its own, and for a build that is tried without one: the
// three of the design, at work, and one more to pair with. For that one any address and any code do, and a code that
// begins with "no" is refused.
import type { Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";
import type { Row } from "../store/disk";
import { sampleAround, sampleLoad, samplePlatform, SPENT } from "./around";
import { sampleAnswer, sampleAsks, stopped } from "./asks";
import { MACHINES, sampleDone, sampleOutcome, sampleRows, sampleSpaces, stepped } from "./desk";
import { sampleRun, type SampleRun } from "./run";
import { samplePicture, sampleSaid } from "./said";

const PRINT = "4c1f9ae077b25d08a36ef129c48b10de53970abc621df845e9307ec1842b96af";
const LAN = "https://192.168.1.24:20343";
const TAILNET = "https://mac-studio.tail51c2.ts.net";
const STEP_MS = 1300;
const after = <T>(ms: number, what: T) => new Promise<T>((done) => setTimeout(done, ms, what));
const reply = (body: unknown, status = 200): Reply => ({ status, headers: {}, body: JSON.stringify(body), file: null });
const SAID: Record<string, unknown> = {
  "/api/remote/me": { desk: ["feed", "marks-unread"] },
  "/api/remote/lan?firewall=0": { listening: { port: 20343 }, addresses: [LAN], fingerprint: PRINT, hostOnly: null },
  "/api/remote/tailscale": { address: TAILNET },
};

/** @param paired whether the three are paired with as the app begins @param asks whether one chat waits for something of every kind */
export function sampleTransport(paired = true, asks = false): Transport {
  const heard = new Set<(event: SocketEvent) => void>();
  const tell = (event: SocketEvent) => { for (const hear of heard) hear(event); };
  /** Each open socket, with whose it is and the feed it follows. */
  const open = new Map<string, { machine: string; feed: string | null }>();
  const rows = sampleRows();
  for (const [id, done] of Object.entries(sampleDone())) rows[id]!.push(...done);
  for (const id of Object.keys(rows)) rows[id]!.push(sampleLoad(id));
  if (asks) rows.pc!.push(...sampleAsks("touch"));
  /** The turns that run in chats that were opened. */
  const runs = new Map<string, SampleRun>();
  function aroundOf(machine: string, method: string, path: string, body: any) {
    if (path === "/api/spaces") return sampleSpaces(machine);
    if (asks && machine === "srv" && path === "/api/agent-accounts") return { agents: SPENT };
    if (path.endsWith("/reset-credit")) return { outcome: "reset" };
    if (path === "/api/models?all=1") return { models: SPENT.map(({ upstream }: any) => ({ id: `${upstream}/sample`, upstream, codingAgent: true })) };
    return sampleAround(machine, method, path, body, rows[machine] ?? []);
  }
  function saidOf(machine: string, path: string) {
    const all = rows[machine] ?? [];
    const chain = /^\/api\/sessions\/([^/]+)\/transcript/.exec(path)?.[1] ?? "";
    const [now, chat] = [`now:chat:${chain}`, `chat:${chain}`].map((id) => all.find((row) => row.id === id));
    if (chat && now?.group === "works" && !runs.has(chain)) {
      const run = sampleRun(chain, String(chat.title), () => {
        const at = Date.now();
        told(machine, [{ ...chat, when: at }, { ...now, group: "done", fact: "finished", at }, { id: `end:${chain}`, chain, turn: run.n, at, text: run.said.answer }]);
      });
      runs.set(chain, run);
    }
    const said: any = sampleSaid(all, path, (id) => runs.get(id));
    return asks && chain === "crab" && said ? stopped(said) : said;
  }
  /** The rows that a chat's Clear took out of its machine's feed. */
  const cleared = new Map<string, Row[]>();
  let all: readonly Machine[] = paired ? MACHINES : [];
  let version = 1;
  const feed = (id: string, key: string, whole: boolean, said: unknown[]) => tell({ id, text: JSON.stringify({ key, feed: { version: `sample.${version}`, whole, rows: said, gone: [] } }) });
  /** A machine's rows as they are from here on: those that moved, and those that went. */
  function told(machine: string, moved: readonly Row[], gone: readonly string[] = []) {
    if (!moved.length && !gone.length) return;
    version++;
    const was = rows[machine]!.filter((row) => !gone.includes(row.id));
    rows[machine] = [...was.map((row) => moved.find((one) => one.id === row.id) ?? row), ...moved.filter((one) => !was.some((row) => row.id === one.id))];
    for (const [id, socket] of open) if (socket.machine === machine && socket.feed) tell({ id, text: JSON.stringify({ key: socket.feed, feed: { version: `sample.${version}`, whole: false, rows: moved, gone } }) });
  }
  setInterval(() => { for (const machine of Object.keys(rows)) told(machine, stepped(rows[machine]!)); }, STEP_MS);
  /** What a machine does with a call, and answers. */
  function done(machine: string, method: string, path: string, body: any): unknown {
    const chain = /^\/api\/(?:memory\/)?sessions\/([^/]+)/.exec(path)?.[1] ?? "";
    const row = (id: string) => rows[machine]?.find((one) => one.id === id);
    const goes = (): Row[] => (row(`now:chat:${chain}`) ? [{ ...row(`now:chat:${chain}`)!, group: "works", fact: "step 1", tone: "", at: Date.now() }] : []);
    const around = aroundOf(machine, method, path, body);
    if (around) return around;
    const answer = sampleAnswer(rows[machine] ?? [], method, path, body);
    if (answer?.gone) {
      const waits = rows[machine]!.some((one) => one.chain === chain && (one.ask || one.card) && one.id !== answer.gone);
      told(machine, waits ? [] : goes(), [answer.gone]);
    }
    if (answer) return answer.said;
    if (method === "POST" && path.endsWith("/turns")) return told(machine, goes(), [`end:${chain}`]);
    if (path.includes("/changes") && path.includes("&first=1")) return { totals: { files: sampleOutcome[chain]?.added ? 2 : 0, ...sampleOutcome[chain] } };
    if (path.endsWith("/made")) return { made: Array.from({ length: sampleOutcome[chain]?.made ?? 0 }, () => ({ turn: Number(row(`end:${chain}`)?.turn) })) };
    const said = method === "GET" ? saidOf(machine, path) : null;
    if (said) return said;
    const unread = body?.patch?.display?.unread;
    if (unread === false) {
      cleared.set(chain, [`now:chat:${chain}`, `end:${chain}`].flatMap((id) => row(id) ?? []));
      told(machine, [{ ...row(`chat:${chain}`)!, unread }], cleared.get(chain)!.map(({ id }) => id));
    } else if (unread) told(machine, [{ ...row(`chat:${chain}`)!, unread }, ...(cleared.get(chain) ?? [])]);
    else if (body?.patch?.display) told(machine, [{ ...row(`chat:${chain}`)!, ...body.patch.display }]);
    return {};
  }
  return {
    phone: async () => "Galaxy S22 Ultra",
    certificate: () => after(500, PRINT),
    look: () => after(500, reply({ id: "studio", name: "Mac Studio", protocol: 1, protocolLowest: 1 })),
    async pair(_id, { origin }, code) {
      await after(700, null);
      if (code.startsWith("NO")) return { machine: null, refused: reply({}, 403) };
      const machine: Machine = { id: "studio", device: "phone", scope: "full", name: "Mac Studio", origins: [origin], locked: false };
      all = [...all.filter((one) => one.id !== machine.id), machine];
      return { machine, refused: null };
    },
    machines: async () => [...all],
    async keep(id, origins) {
      all = all.map((one) => (one.id === id ? { ...one, origins } : one));
      return all.find((one) => one.id === id)!;
    },
    forget: async (id) => void (all = all.filter((one) => one.id !== id)),
    request: (_id, machine, { path, file }) => file ? after(300, { ...reply(null), body: "", file: samplePicture(path) }) : after(200, reply((sampleAnswer(rows[machine] ?? [], "GET", path, null)?.said ?? aroundOf(machine, "GET", path, null) ?? saidOf(machine, path)) ?? (machine === "studio" || path === "/api/remote/me" ? SAID[path] : path === "/api/remote/tailscale" ? { platform: samplePlatform[machine] } : undefined) ?? {})),
    async connect(id, machine) {
      open.set(id, { machine, feed: null });
      await after(300, null);
      if (open.has(id)) tell({ id, open: true });
    },
    async send(id, text) {
      const { op, key, method, path, body, run, since } = JSON.parse(text);
      const socket = open.get(id);
      if (op === "here") tell({ id, text: JSON.stringify({ key, here: true }) });
      if (op === "follow") {
        const followed = runs.get(String(run).split(".")[0]!);
        if (followed) followed.follow(key, since, (data) => tell({ id, text: JSON.stringify({ key, data }) }));
        else tell({ id, text: JSON.stringify({ key, missing: true }) });
      }
      if (op === "stop") for (const one of runs.values()) one.leave(key);
      if (op === "ask" && socket) {
        await after(250, null);
        const said = done(socket.machine, method, path, body && JSON.parse(body));
        for (const piece of [{ head: { status: 200, words: "OK", headers: {} } }, { text: JSON.stringify(said ?? {}) }, { end: true }]) tell({ id, text: JSON.stringify({ key, ...piece }) });
      }
      if (op !== "feed" || !socket) return;
      socket.feed = key;
      feed(id, key, true, rows[socket.machine] ?? []);
    },
    async cancel(id) { if (open.delete(id)) tell({ id, end: "cancelled", status: 0 }); },
    refresh: async () => {},
    addListener(_name, hear) {
      heard.add(hear);
      return { remove: () => void heard.delete(hear) };
    },
  };
}
