// A machine to pair with, played: the lines' stand-in (../wire/machine.ts), and the book the connection keeps.
import type { Ask, Machine, Paired } from "../../modules/filament-transport";
import { PC, played, reply } from "../wire/machine";

export const PRINT = "ab".repeat(32);
export const LAN = "https://10.0.0.2:4888";
export const TAILNET = "https://pc.tail.ts.net";
export const HOME = "line://81.2.69.1:24518";
export const fault = (code: string) => Object.assign(new Error(code), { code });
export const stranger = () => reply({ error: "pair this device" }, 403, { "x-filament-stranger": "1" });

export function pairable() {
  const there = played();
  const book = {
    all: [] as Machine[],
    /** What the machine answers, by path. */
    says: {
      "/api/remote/me": { desk: ["feed", "marks-unread"] },
      "/api/remote/lan?firewall=0": { listening: { port: 4888 }, addresses: [LAN], fingerprint: PRINT, hostOnly: null },
      "/api/remote/tailscale": { address: TAILNET },
      "/api/remote/link?firewall=0": { on: false, line: null },
    } as Record<string, unknown>,
  };
  there.play.answer = ({ path }: Ask) => (path in book.says ? reply(book.says[path]) : reply({}, 404));
  const transport = Object.assign(there.transport, {
    lines: true as boolean | undefined,
    phone: jest.fn(async () => "Galaxy"),
    certificate: jest.fn(async (_id: string, _origin: string) => PRINT),
    look: jest.fn(async (_id: string) => reply({ id: "PC", name: "Main PC", protocol: 1, protocolLowest: 1 })),
    machines: jest.fn(async () => [...book.all]),
    pair: jest.fn(async (_id: string, { origin }: { origin: string }, _code: string, _name: string): Promise<Paired> => {
      const machine = { ...PC, device: `d${book.all.length + 1}`, origins: [origin] };
      book.all = [...book.all.filter((one) => one.id !== machine.id), machine];
      return { machine, refused: null };
    }),
    keep: jest.fn(async (id: string, origins: string[], _print: string | null) => {
      book.all = book.all.map((one) => (one.id === id ? { ...one, origins } : one));
      return book.all.find((one) => one.id === id)!;
    }),
    forget: jest.fn(async (id: string) => { book.all = book.all.filter((one) => one.id !== id); }),
  });
  return { play: there.play, book, transport };
}
