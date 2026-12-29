// Made-up computers, for a browser, which has no connection of its own, and for a build that is tried without one: the
// three of the design, at work, and one more to pair with. For that one any address and any code do, and a code that
// begins with "no" is refused.
import type { Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";
import { MACHINES, sampleLists, sampleRows, stepped } from "./desk";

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

/** @param paired whether the three are paired with as the app begins */
export function sampleTransport(paired = true): Transport {
  const heard = new Set<(event: SocketEvent) => void>();
  const tell = (event: SocketEvent) => { for (const hear of heard) hear(event); };
  /** Each open socket, with whose it is and the feed it follows. */
  const open = new Map<string, { machine: string; feed: string | null }>();
  const rows = sampleRows();
  let all: readonly Machine[] = paired ? MACHINES : [];
  let version = 1;
  const feed = (id: string, key: string, whole: boolean, said: unknown[]) => tell({ id, text: JSON.stringify({ key, feed: { version: `sample.${version}`, whole, rows: said, gone: [] } }) });
  setInterval(() => {
    version++;
    for (const machine of Object.keys(rows)) {
      const moved = stepped(rows[machine]!);
      rows[machine] = rows[machine]!.map((row) => moved.find((one) => one.id === row.id) ?? row);
      if (moved.length) for (const [id, socket] of open) if (socket.machine === machine && socket.feed) feed(id, socket.feed, false, moved);
    }
  }, STEP_MS);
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
    request: (_id, machine, { path }) => after(200, reply(sampleLists(machine)[path] ?? (machine === "studio" || path === "/api/remote/me" ? SAID[path] : undefined) ?? {})),
    async connect(id, machine) {
      open.set(id, { machine, feed: null });
      await after(300, null);
      if (open.has(id)) tell({ id, open: true });
    },
    async send(id, text) {
      const { op, key } = JSON.parse(text);
      const socket = open.get(id);
      if (op === "here") tell({ id, text: JSON.stringify({ key, here: true }) });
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
