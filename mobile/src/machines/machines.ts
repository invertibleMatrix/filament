// The computers this phone is paired with: how one is met and paired with, where it is reached, and how it is let go.
// The connection keeps them (modules/filament-transport); this says what its answers mean.
import type { Fault, Machine, Transport } from "../../modules/filament-transport";
import { createStore, type Reads } from "../store/store";
import { saysOut, type Line } from "../wire/line";
import type { Wire } from "../wire/wire";
import { fromAnywhere, onTailnet, type Link } from "./link";
import { refused, Trouble, unmet, unpaired } from "./words";

/** The wire this app speaks, and the oldest it still does: src/services/machine.js protocolGap. */
const PROTOCOL = 1;
/** What a Filament must do for this app, as it says of itself (src/http/admin/remote.js DESK). */
const NEEDS = ["feed", "marks-unread"];
/** Where a machine answers is asked anew once a line comes up, at most this often, and now and then while it stays up. */
const LEARN_MS = 60_000;
const AGAIN_MS = 10 * 60_000;
const CONFIRM_MS = 5_000;
const SIGN_OUT_MS = 5_000;
const ASK_MS = 8_000;
const NAME_MOST = 64;

export type Now = {
  /** Null until the phone has read them. */
  all: readonly Machine[] | null;
  /** What each said of itself since the app began, once it did. `old`: its Filament cannot do what this app needs. `platform`: the system it runs, as Node names it. */
  about: Readonly<Record<string, { old: boolean; platform?: string }>>;
  /** One that lets this phone in no more, let go of here too, until the person has read of it. */
  gone: Machine | null;
};
/** Who answered at an address. `had`: the phone is paired with it already. */
export type Who = { id: string; name: string; had: boolean };
/** Another of the person's machines, which one the phone is paired with lets it in at. `renews`: it did before, by a pairing another took the place of. */
export type Other = { mark: string; id: string; name: string; renews: boolean };

let names = 0;
const name = () => `machines-${++names}`;
const codeOf = (e: any): Fault => (typeof e?.code === "string" ? e.code : "unreachable") as Fault;
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function createMachines({ transport, wire }: { transport: Transport; wire: Wire }) {
  const now = createStore<Now>({ all: null, about: {}, gone: null });
  const heard = new Map<Line, { stop: () => void; learnedAt: number }>();
  /** Those the person is letting go of: that they let the phone in no more is no news. */
  const leaving = new Set<string>();

  function put(all: readonly Machine[]) {
    now.set({ all });
    wire.machines(all);
  }
  async function load() {
    put(await transport.machines());
  }
  async function drop(id: string) {
    await transport.forget(id);
    put((now.get().all ?? []).filter((machine) => machine.id !== id));
  }

  function hear() {
    const lines = wire.lines.get().all;
    for (const [line, { stop }] of heard) if (!lines.includes(line) && heard.delete(line)) stop();
    for (const line of lines) {
      if (heard.has(line)) continue;
      const mine = { stop: () => {}, learnedAt: 0 };
      const look = () => {
        const { state, out } = line.standing.get();
        if (out) void confirm(line);
        if (state !== "live" || Date.now() - mine.learnedAt < LEARN_MS) return;
        mine.learnedAt = Date.now();
        void learn(line).catch(() => { mine.learnedAt = 0; });
      };
      heard.set(line, mine);
      const again = setInterval(look, AGAIN_MS);
      const quiet = line.standing.subscribe(look);
      mine.stop = () => (clearInterval(again), quiet());
      look();
    }
  }

  /**
   * A machine was heard to let this phone in no more. It is asked once more, by the token the phone holds now: the word
   * may have been for a pairing that another is just replacing.
   */
  async function confirm(line: Line): Promise<void> {
    const gone = line.machine();
    while (heard.has(line) && !leaving.has(line.id)) {
      const reply = await line.request("/api/remote/me").catch(() => null);
      if (reply?.status === 200 || leaving.has(line.id)) return;
      // Where the phone cannot write it down, the machine stays, and is said to let it in no more.
      if (reply && saysOut(reply)) return drop(line.id).then(() => now.set({ gone }), () => {});
      await new Promise((done) => setTimeout(done, CONFIRM_MS));
    }
  }

  /** What a machine's Filament can do, and where else it answers, by its own word. One that only looks is not told where. */
  async function learn(line: Line) {
    const read = async (path: string) => {
      const reply = await line.request(path);
      return reply.status === 200 ? JSON.parse(reply.body) : null;
    };
    const me = await read("/api/remote/me");
    const platform = line.machine().scope === "full" ? await learnWays(line, read) : undefined;
    now.set(({ about }) => ({ about: { ...about, [line.id]: { old: !NEEDS.every((need) => me?.desk?.includes(need)), ...(platform ? { platform } : {}) } } }));
  }
  /** Where else it answers, kept; and the system it runs, which it says with that. */
  async function learnWays(line: Line, read: (path: string) => Promise<any>): Promise<string | undefined> {
    const [lan, tail, home] = await Promise.all([read("/api/remote/lan?firewall=0"), read("/api/remote/tailscale"), transport.lines ? read("/api/remote/link?firewall=0") : null]);
    const { id, origins } = line.machine();
    const opens = lan?.listening && !lan.hostOnly && lan.fingerprint;
    const near: string[] = lan ? (opens ? lan.addresses : []) : origins.filter((way) => !onTailnet(way) && !fromAnywhere(way));
    // A name on the tailnet is kept where Tailscale is off there for now: from afar it is the one way back.
    const far = tail?.address ? [tail.address] : origins.filter(onTailnet);
    const { address, name, port, print } = home?.line ?? {};
    // While its router has not answered yet, as just after a restart, what was known of it stands.
    const away: string[] = port ? [address, name].filter(Boolean).map((host) => `line://${host}:${port}`) : home && !home.on ? [] : origins.filter(fromAnywhere);
    const way = line.standing.get().way;
    const all = [...new Set([...near, ...far, ...(way ? [way] : []), ...away])];
    if (all.length && !same(all, origins)) {
      const machine = await transport.keep(id, all, opens ? lan.fingerprint : print ?? null);
      put((now.get().all ?? []).map((was) => (was.id === id ? machine : was)));
    }
    return (tail ?? lan)?.platform;
  }

  /** Runs one call of the connection's, which the person may leave. */
  async function ask<T>(run: (id: string) => Promise<T>, trouble: (code: Fault) => Trouble, signal?: AbortSignal): Promise<T> {
    const id = name();
    const stop = () => void transport.cancel(id).catch(() => {});
    signal?.addEventListener("abort", stop);
    try {
      return await run(id);
    } catch (e) {
      throw trouble(codeOf(e));
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }

  /** Who answers there. Nothing is paired, and the code is not said. */
  async function meet({ origin, print }: Link, signal?: AbortSignal): Promise<Who> {
    const reply = await ask((id) => transport.look(id, { origin, print }), (code) => unmet(code, origin), signal);
    let said: any = null;
    try {
      said = JSON.parse(reply.body);
    } catch {}
    if (reply.status !== 200 || typeof said?.id !== "string" || !said.id) throw new Trouble("What answers there is no Filament.");
    const who = String(said.name || said.id).slice(0, NAME_MOST);
    if ((Number(said.protocolLowest) || 1) > PROTOCOL) throw new Trouble(`${who} runs a newer Filament than this app knows. Update the app.`);
    if ((Number(said.protocol) || 1) < PROTOCOL) throw new Trouble(`${who} runs an older Filament than this app knows. Update it there.`);
    const id = said.id.toLowerCase();
    return { id, name: who, had: !!now.get().all?.some((machine) => machine.id === id) };
  }
  /** Pairs with it. The code works once, so what is lost on the way is not asked again. */
  async function pair({ origin, print, code }: Link, who: Who, phone: string): Promise<Machine> {
    const end = await ask((id) => transport.pair(id, { origin, print }, code, phone), (fault) => unpaired(fault, who.name, origin));
    if (!end.machine) throw refused(end.refused, who.name);
    const { machine } = end;
    const all = now.get().all ?? [];
    put(all.some((was) => was.id === machine.id) ? all.map((was) => (was.id === machine.id ? machine : was)) : [...all, machine]);
    return machine;
  }
  /** What a machine says at a path; null where it says nothing. */
  async function told(id: string, path: string) {
    const reply = await wire.at(id)?.request(path, { limit: ASK_MS }).catch(() => null);
    return reply?.status === 200 ? JSON.parse(reply.body) : null;
  }
  /** The first of a machine's addresses where it answers itself; the others are let be then. */
  function firstMet(ways: readonly { url: string; fingerprint?: string }[], { id, name }: Other, code: string): Promise<{ link: Link; who: Who }> {
    const rest = new AbortController();
    return new Promise((done, fail) => {
      let left = ways.length;
      const none = () => { if (!left--) fail(new Trouble(`${name} does not answer this phone here. Pair it where its network, or Tailscale, reaches it.`)); };
      for (const { url, fingerprint } of ways) {
        const link = { origin: url, ...(fingerprint ? { print: fingerprint.replace(/:/g, "").toLowerCase() } : {}), code };
        void meet(link, rest.signal).then((who) => (who.id === id ? (done({ link, who }), rest.abort()) : none()), none);
      }
      none();
    });
  }

  const stop = wire.lines.subscribe(hear);
  return {
    now: now as Reads<Now>,
    load,
    /** The person has read of it. */
    read: () => now.set({ gone: null }),
    /** What the person calls this phone. */
    phone: () => transport.phone().catch(() => ""),
    /** The certificate shown at an address that came without one, for the person to compare. */
    certificate: ({ origin }: Link, signal?: AbortSignal) => ask((id) => transport.certificate(id, origin), (code) => unmet(code, origin), signal),
    meet,
    pair,
    /** The person's other machines a machine lets this phone in at: those the phone has not, and those it has by that one's word. */
    async others(id: string): Promise<Other[]> {
      if (wire.at(id)?.machine().scope !== "full" || !(await told(id, "/api/remote/me"))?.desk?.includes("group-phones")) return [];
      const { mark: by, machines: all = [] } = (await told(id, "/api/group")) ?? {};
      const found = await Promise.all(all.map(async (one: any): Promise<Other[]> => {
        if (one.role !== "own" || one.blocked || !one.id) return [];
        const other = { mark: String(one.mark), id: String(one.id).toLowerCase(), name: String(one.name).slice(0, NAME_MOST) };
        if (!now.get().all?.some((machine) => machine.id === other.id)) return [{ ...other, renews: false }];
        const { device } = (await told(other.id, "/api/remote/me")) ?? {};
        return device?.phone && device.member === by ? [{ ...other, renews: true }] : [];
      }));
      return found.flat();
    },
    /** Pairs with one of them by the code `from` gets there for this phone. */
    async pairOther(from: string, other: Other, phone: string): Promise<Machine> {
      const name = now.get().all?.find((machine) => machine.id === from)?.name ?? "The computer";
      const reply = await wire.at(from)?.request(`/api/group/machines/${encodeURIComponent(other.mark)}/phone`, { method: "POST" }).catch(() => null);
      if (!reply) throw new Trouble(`${name} does not answer now.`);
      let said: any = null;
      try {
        said = JSON.parse(reply.body);
      } catch {}
      if (reply.status !== 200 || !Array.isArray(said?.ways)) throw new Trouble(`${name} could not let this phone in there: ${said?.error || `it answered ${reply.status}`}`);
      const { link, who } = await firstMet(said.ways, other, String(said.code));
      return pair(link, who, phone);
    },
    /** Lets a machine go. False where it could not be told, and keeps the phone in its list. */
    async forget(id: string) {
      leaving.add(id);
      try {
        const told = await wire.at(id)?.request("/api/remote/sign-out", { method: "POST", limit: SIGN_OUT_MS }).then(() => true, () => false);
        await drop(id).catch((e) => { throw new Trouble(codeOf(e) === "unsaved" ? "The phone could not write that down. Is it full?" : "The phone could not let it go"); });
        return !!told;
      } finally {
        leaving.delete(id);
      }
    },
    close() {
      stop();
      for (const { stop } of heard.values()) stop();
      heard.clear();
    },
  };
}

export type Machines = ReturnType<typeof createMachines>;
