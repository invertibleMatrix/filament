// A computer to pair with where there is none: a browser has no connection of its own. Any address and any code do, and
// one that begins with "no" is refused.
import type { Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";

const PRINT = "4c1f9ae077b25d08a36ef129c48b10de53970abc621df845e9307ec1842b96af";
const LAN = "https://192.168.1.24:20343";
const TAILNET = "https://macbook-pro.tail51c2.ts.net";
const after = <T>(ms: number, what: T) => new Promise<T>((done) => setTimeout(done, ms, what));
const reply = (body: unknown, status = 200): Reply => ({ status, headers: {}, body: JSON.stringify(body), file: null });

export function sampleTransport(): Transport {
  const heard = new Set<(event: SocketEvent) => void>();
  const tell = (event: SocketEvent) => { for (const hear of heard) hear(event); };
  const open = new Set<string>();
  let all: Machine[] = [];
  const SAID: Record<string, unknown> = {
    "/api/remote/me": { desk: ["feed", "marks-unread"] },
    "/api/remote/lan?firewall=0": { listening: { port: 20343 }, addresses: [LAN], fingerprint: PRINT, hostOnly: null },
    "/api/remote/tailscale": { address: TAILNET },
  };
  return {
    phone: async () => "Galaxy S22 Ultra",
    certificate: () => after(500, PRINT),
    look: () => after(500, reply({ id: "macbook", name: "MacBook Pro", protocol: 1, protocolLowest: 1 })),
    async pair(_id, { origin }, code) {
      await after(700, null);
      if (code.startsWith("NO")) return { machine: null, refused: reply({}, 403) };
      const machine: Machine = { id: "macbook", device: "phone", scope: "full", name: "MacBook Pro", origins: [origin], locked: false };
      all = [machine];
      return { machine, refused: null };
    },
    machines: async () => all,
    keep: async (_id, origins) => (all = [{ ...all[0]!, origins }])[0]!,
    forget: async () => void (all = []),
    request: (_id, _machine, { path }) => after(200, reply(SAID[path] ?? {})),
    async connect(id) {
      open.add(id);
      await after(300, null);
      if (open.has(id)) tell({ id, open: true });
    },
    async send(id, text) {
      const { op, key } = JSON.parse(text);
      if (op === "here") tell({ id, text: JSON.stringify({ key, here: true }) });
    },
    async cancel(id) { if (open.delete(id)) tell({ id, end: "cancelled", status: 0 }); },
    refresh: async () => {},
    addListener(_name, hear) {
      heard.add(hear);
      return { remove: () => void heard.delete(hear) };
    },
  };
}
