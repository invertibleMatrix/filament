// Made-up computers, for a browser, which has no connection of its own, and for a build that is tried without one: the
// three of the design, at work, and one more to pair with. For that one any address and any code do, and a code that
// begins with "no" is refused.
import type { Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";
import type { Row } from "../store/disk";
import { sampleAround, sampleLoad, samplePlatform, SPENT } from "./around";
import { sampleAnswer, sampleAsks, stopped } from "./asks";
import { MACHINES, sampleDone, sampleOutcome, sampleRows, sampleSpaces, stepped } from "./desk";
import { createSampleAgents } from "./agents";
import { createBeside } from "./beside";
import { SAMPLE_WEIGHED, sampleHeld, sampleOffer } from "./held";
import { answerTo, RUNNING, sampleRun, type SampleRun } from "./run";
import { samplePicture, sampleSaid, turnsOf, type Said } from "./said";
import { createSeen } from "./seen";
import { createSwitches } from "./switch";
import { sampleTyped } from "./typed";

const PRINT = "4c1f9ae077b25d08a36ef129c48b10de53970abc621df845e9307ec1842b96af";
const LAN = "https://192.168.1.24:20343";
const TAILNET = "https://mac-studio.tail51c2.ts.net";
const STEP_MS = 1300;
const ROOM_MS = 6000;
const after = <T>(ms: number, what: T) => new Promise<T>((done) => setTimeout(done, ms, what));
const reply = (body: unknown, status = 200): Reply => ({ status, headers: {}, body: JSON.stringify(body), file: null });
/** An answer that is more than what it says. */
class Head {
  constructor(readonly body: unknown, readonly status: number, readonly headers: Record<string, string> = {}) {}
}
const SAID: Record<string, unknown> = {
  "/api/remote/me": { desk: ["feed", "marks-unread"] },
  "/api/remote/lan?firewall=0": { listening: { port: 20343 }, addresses: [LAN], fingerprint: PRINT, hostOnly: null },
  "/api/remote/tailscale": { address: TAILNET },
  "/api/remote/link?firewall=0": { line: { address: "203.0.113.7", name: "", port: 24518, print: PRINT } },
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
  const agents = createSampleAgents();
  const beside = createBeside(agents.of);
  const switches = createSwitches();
  const seen = createSeen();
  /** The turns that ran in each chat since the app began. The last may go on. */
  const runs = new Map<string, SampleRun[]>();
  const runsOf = (chain: string) => runs.get(chain) ?? [];
  const runOf = (id: string) => agents.run(id) ?? runsOf(id.split(".")[0]!).find((run) => run.id === id);
  function begin(machine: string, chat: Row, said: Said, send?: string) {
    const chain = String(chat.chain);
    const { title, project, ranOn } = chat;
    const now = { key: `chat:${chain}`, thread: null, tile: "model", tone: "", model: "", under: [], ...rows[machine]!.find((row) => row.id === `now:chat:${chain}`), id: `now:chat:${chain}`, chain, title, project, ranOn };
    const run = sampleRun(chain, turnsOf(chain, String(title)).length + runsOf(chain).length + 1, said, () => {
      const at = Date.now();
      told(machine, [{ ...chat, when: at }, { ...now, group: "done", fact: run.stopped() ? "stopped" : "finished", tone: "", at }, { id: `end:${chain}`, chain, turn: run.n, at, text: said.answer }]);
    }, send);
    runs.set(chain, [...runsOf(chain), run]);
    if (send) told(machine, [{ ...chat, when: run.startedAt }, { ...now, group: "works", fact: "step 1", tone: "", at: run.startedAt }], [`end:${chain}`]);
    return run;
  }
  function aroundOf(machine: string, method: string, path: string, body: any) {
    const its = agents.answer(method, path, body);
    if (its) return its.status ? new Head(its.said, its.status) : its.said;
    const typed = method === "GET" ? sampleTyped(path, rows[machine] ?? []) : undefined;
    if (typed) return typed;
    if (path === "/api/spaces") return sampleSpaces(machine);
    if (asks && machine === "srv" && path === "/api/agent-accounts") return { agents: SPENT };
    if (path.endsWith("/reset-credit")) return { outcome: "reset" };
    const [, chain, more = ""] = /^\/api\/sessions\/([^/]+)\/switch(\/\w+)?$/.exec(path) ?? [];
    if (chain) {
      const run = runsOf(chain).at(-1);
      return switches(chain, run && !run.over() ? run.id : "", sampleAround(machine, "GET", `/api/sessions/${chain}/settings`, null, rows[machine] ?? []), method, more, body);
    }
    const [, made] = /^\/api\/sessions\/([^/]+)\/made$/.exec(path) ?? [];
    if (made) return seen(made, Number(rows[machine]?.find(({ id }) => id === `end:${made}`)?.turn) || 1, sampleOutcome[made]?.made ?? 0, body ?? undefined);
    const [, ended] = /^\/api\/memory\/sessions\/([^/]+)\/changes\?.*&first=1/.exec(path) ?? [];
    if (ended) return { totals: { files: sampleOutcome[ended]?.added ? 2 : 0, ...sampleOutcome[ended] } };
    if (path.includes("/compose?")) return path.includes("compaction=1") ? SAMPLE_WEIGHED : {};
    const stands = beside(method, path, body, rows[machine] ?? []);
    if (stands) return stands;
    if (asks && path === "/api/models?all=1") return { models: SPENT.map(({ upstream }: any) => ({ id: `${upstream}/sample`, upstream, codingAgent: true })) };
    return sampleAround(machine, method, path, body, rows[machine] ?? []);
  }
  function saidOf(machine: string, path: string) {
    const all = rows[machine] ?? [];
    const chain = /^\/api\/sessions\/([^/]+)\/transcript/.exec(path)?.[1] ?? "";
    const [now, chat] = [`now:chat:${chain}`, `chat:${chain}`].map((id) => all.find((row) => row.id === id));
    if (chat && now?.group === "works" && !runs.has(chain)) begin(machine, chat, RUNNING);
    const said: any = sampleSaid(all, path, runsOf);
    return asks && chain === "crab" && said ? stopped(said) : said;
  }
  /** How many chats were begun here. */
  let made = 0;
  /** What stops the making of room in a chat. */
  const rooms = new Map<string, () => void>();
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
    if (method === "POST" && path === "/api/memory/projects/everything") return { project: "none", cwd: "/w/everything" };
    if (method === "POST" && path === "/api/sessions") {
      const id = `new${++made}`;
      const project = rows[machine]!.find((one) => one.id.startsWith("project:") && one.cwd === body.cwd);
      told(machine, [{ id: `chat:${id}`, chain: id, title: "New chat", project: project?.name ?? "No Project", projectId: project?.project ?? "none", cwd: body.cwd, remoteKey: project?.remoteKey ?? null, when: Date.now(), kind: "interactive", ranOn: { model: "claude-opus-5-6", upstream: "claude" } }]);
      return { id, cwd: body.cwd };
    }
    const last = runsOf(chain).at(-1);
    if (method === "POST" && path.endsWith("/turns") && body?.sendId) {
      const been = runsOf(chain).find((one) => one.send === body.sendId);
      if (been) return new Head({ sent: true, turn: been.n }, 409);
      if (last && !last.over()) return new Head({ holder: { window: "harness" }, error: "A turn runs in this chat" }, 409);
      const said = typeof body.content === "string" ? body.content : body.content.map((block: any) => (block.text?.startsWith("\n\nFile: ") ? "" : block.text ?? "")).join("");
      const asked = body.sendAsIs || body.carry || body.fallback ? undefined : sampleHeld(said);
      if (asked) return new Head(asked, 409);
      const run = begin(machine, row(`chat:${chain}`)!, { ...answerTo(said), ...sampleOffer(said) }, body.sendId);
      return new Head({}, 200, { "x-filament-turn": String(run.n), "x-filament-run": "1", "x-filament-request-id": run.id });
    }
    if (method === "POST" && path.endsWith("/turns")) return told(machine, goes(), [`end:${chain}`]);
    if (method === "POST" && path.endsWith("/compact")) return new Promise((made) => {
      const turn = turnsOf(chain, String(row(`chat:${chain}`)?.title)).length + runsOf(chain).length;
      const compaction = { id: 7, type: "compaction", method: body?.method ?? "summary", fromTurn: 1, toTurn: turn, afterTurn: turn, detail: { before: 131_000, after: 9_000, exact: false, ms: ROOM_MS, model: "claude-opus-5-6" } };
      const done = setTimeout(made, ROOM_MS, { compaction, boundary: { ...compaction, undoable: true } });
      rooms.set(chain, () => { clearTimeout(done); made(new Head({ stopped: true, error: "stopped before anything was written" }, 409)); });
    });
    if (method === "POST" && /\/compactions\/\d+\/undo$/.test(path)) return { undone: { fromTurn: 1, toTurn: 2 }, undoable: null };
    if (method === "POST" && path.endsWith("/compact/stop")) return void rooms.get(chain)?.();
    if (method === "POST" && path.endsWith("/stop")) return void after(900, null).then(() => last?.stop());
    const [, into, note] = /^\/api\/runs\/([^/]+)\/steer(?:\/(.+))?$/.exec(path) ?? [];
    if (into) {
      const run = runOf(into);
      if (method === "DELETE") return run?.drop(note!) ? { ok: true } : new Head({ error: "The agent has read this already" }, 409);
      return !run || run.over() ? new Head({ error: "no loop is running for this run" }, 409) : { ok: true, message: { id: run.note(body.text, body.sendId) } };
    }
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
    lines: true,
    pages: true,
    page: () => after(300, null).then(() => { throw Object.assign(new Error(), { code: "unreachable" }); }),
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
    request: async (_id, machine, { method = "GET", path, body, file }) => method !== "GET" ? after(250, null).then(() => done(machine, method, path, body && JSON.parse(body))).then((said) => (said instanceof Head ? { ...reply(said.body, said.status), headers: said.headers } : reply(said ?? {}))) : file ? after(300, { ...reply(null), body: "", file: samplePicture(path) }) : after(200, reply((sampleAnswer(rows[machine] ?? [], "GET", path, null)?.said ?? aroundOf(machine, "GET", path, null) ?? saidOf(machine, path)) ?? (machine === "studio" || path === "/api/remote/me" ? SAID[path] : path === "/api/remote/tailscale" ? { platform: samplePlatform[machine] } : undefined) ?? {})),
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
        const followed = runOf(String(run));
        if (followed) followed.follow(key, since, (data) => tell({ id, text: JSON.stringify({ key, data }) }));
        else tell({ id, text: JSON.stringify({ key, missing: true }) });
      }
      if (op === "stop") {
        for (const one of [...runs.values()].flat()) one.leave(key);
        agents.leave(key);
      }
      if (op === "ask" && socket) {
        await after(250, null);
        const said = await done(socket.machine, method, path, body && JSON.parse(body));
        const { status, headers, body: words } = said instanceof Head ? said : new Head(said, 200);
        for (const piece of [{ head: { status, words: "", headers } }, { text: JSON.stringify(words ?? {}) }, { end: true }]) tell({ id, text: JSON.stringify({ key, ...piece }) });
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
