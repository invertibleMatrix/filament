// A machine to talk to, and the phone's connection to it, both played here. It answers as the real one does
// (src/http/admin/run-socket.js), and can be cut off after any word.
import type { Ask, Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";

export const PC: Machine = { id: "pc", device: "d1", scope: "full", name: "Main PC", origins: ["https://10.0.0.2:4888", "https://pc.tail.ts.net"], locked: false };
export const reply = (body: unknown = {}, status = 200, headers: Record<string, string> = {}): Reply => ({ status, headers, body: JSON.stringify(body), file: null });

type Way = "answers" | "silent" | "nobody" | { refuses: number };

export function played() {
  const listeners = new Set<(event: SocketEvent) => void>();
  const sockets = new Map<string, { machine: string; origin: string; open: boolean }>();
  const play = {
    /** How each address answers. */
    ways: {} as Record<string, Way>,
    /** Every word a line said, in order. */
    said: [] as any[],
    asked: [] as (Ask & { machine: string })[],
    cancelled: [] as string[],
    refreshed: 0,
    /** What a page was asked for, and how it is answered. */
    pages: [] as string[],
    shows: async (page: string): Promise<{ url: string | null; status: number }> => ({ url: page.replace(/\/$/, "/~pass/"), status: 302 }),
    /** Deaf: a word sent to it is lost, as over a link that is gone. */
    deaf: false,
    /** The socket takes no word. */
    full: false,
    hear: (message: any, _say: (words: object) => void) => { if (message.op === "here") play.say({ key: message.key, here: true }); },
    answer: (_ask: Ask): Reply | Promise<Reply> => reply(),
    open: () => [...sockets].filter(([, socket]) => socket.open).map(([id]) => id),
    trying: () => [...sockets.values()].filter((socket) => !socket.open).map((socket) => socket.origin),
    say(words: object) {
      for (const id of play.open()) tell({ id, text: JSON.stringify(words) });
    },
    cut(why: "cut" | "closed" = "cut") {
      for (const id of play.open()) end(id, why);
    },
    /** What a line said of one kind, since last asked. */
    took: (op: string) => {
      const mine = play.said.filter((message) => message.op === op);
      play.said = play.said.filter((message) => message.op !== op);
      return mine;
    },
  };
  const tell = (event: SocketEvent) => { for (const listener of [...listeners]) listener(event); };
  const end = (id: string, why: any, status = 0) => { if (sockets.delete(id)) tell({ id, end: why, status }); };
  const fault = (code: string) => Object.assign(new Error(code), { code });
  const elsewhere = () => Promise.reject(fault("invalid"));
  const transport: Transport = {
    phone: elsewhere,
    certificate: elsewhere,
    look: elsewhere,
    pair: elsewhere,
    machines: elsewhere,
    keep: elsewhere,
    forget: elsewhere,
    async connect(id, machine, origin) {
      sockets.set(id, { machine, origin, open: false });
      const way = play.ways[origin] ?? "answers";
      await null;
      if (way === "silent" || !sockets.has(id)) return;
      if (way === "nobody") return end(id, "unreachable");
      if (typeof way === "object") return end(id, "refused", way.refuses);
      sockets.get(id)!.open = true;
      tell({ id, open: true });
    },
    async send(id, text) {
      if (!sockets.get(id)?.open || play.full) throw fault("unreachable");
      if (play.deaf) return;
      const message = JSON.parse(text);
      play.said.push(message);
      play.hear(message, play.say);
    },
    async cancel(id) {
      play.cancelled.push(id);
      end(id, "cancelled");
    },
    async request(_id, machine, ask) {
      const way = play.ways[ask.origin] ?? "answers";
      if (way === "silent" || way === "nobody") throw fault("unreachable");
      play.asked.push({ ...ask, machine });
      return play.answer(ask);
    },
    async page(_id, _machine, _origin, page) {
      play.pages.push(page);
      return play.shows(page);
    },
    async refresh() { play.refreshed++; },
    addListener(_name, listener) {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
  };
  return { ...play, play, transport };
}
