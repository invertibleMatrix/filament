// What the left bar says of a machine that is no row of its feed: the Spaces its person made there, and how many things
// each page of its Library holds. Asked as its line comes up, and kept, so that the bar opens with them.
import { LIBRARY_COUNTS } from "../../../src/ui/harness/lib/library-rows.js";
import { Lost, type Line } from "../wire/line";
import type { Phone } from "../wire/phone";
import type { Wire } from "../wire/wire";
import type { Disk } from "./disk";
import type { Feed } from "./feeds";
import { createStore, type Reads } from "./store";

/** A count is null where the machine does not say it to this phone. */
export type Known = {
  /** The Spaces of the person's own. `spaced`: every project that has a Space, `back`: those whose deleted one waits; what an earlier app kept has neither. */
  spaces: readonly { project: string; name: string }[]; spaced?: readonly string[]; back?: readonly string[];
  counts: Readonly<Record<string, number | null>>; countedAt: number;
};

const NAME = "library";
const NONE: Known = { spaces: [], counts: {}, countedAt: 0 };
/** The counts are read again after this long, and so is what could not be read. */
const AGAIN_MS = 10 * 60_000;

export function createLibrary({ disk, wire, feeds, phone }: { disk: Disk; wire: Wire; feeds: Reads<{ by: Readonly<Record<string, Feed>> }>; phone: Phone }) {
  const now = createStore<{ by: Readonly<Record<string, Known>> }>({ by: Object.fromEntries(disk.facts.filter((one) => one.name === NAME).map((one) => [one.machine, one.value as Known])) });
  const put = (line: Line, change: Partial<Known>) => {
    if (!held.has(line)) return;
    const next = { ...(now.get().by[line.id] ?? NONE), ...change };
    now.set(({ by }) => ({ by: { ...by, [line.id]: next } }));
    void disk.fact(line.id, NAME, next).catch(() => {});
  };

  /** A list of the machine's, null where it does not let this phone read it. Thrown is that it could not be read. */
  async function read(line: Line, path: string) {
    const { status, body } = await line.request(`/api${path}`);
    if (status === 403) return null;
    if (status !== 200) throw new Error(`${path} answered ${status}`);
    return JSON.parse(body);
  }
  async function readSpaces(line: Line): Promise<Partial<Known>> {
    const said = await read(line, "/spaces");
    return {
      spaces: (said?.own ?? []).map(({ project, name }: Record<string, unknown>) => ({ project: String(project), name: String(name) })),
      spaced: Object.keys(said?.open ?? {}), back: Object.keys(said?.back ?? {}).filter((id) => said.back[id] > 0),
    };
  }
  /** Each count by itself: one that could not be read stays as it was. */
  async function readCounts(line: Line): Promise<Partial<Known>> {
    const counts = { ...now.get().by[line.id]?.counts };
    let cut = false;
    await Promise.all(Object.entries(LIBRARY_COUNTS).map(async ([id, { reads, count }]) => {
      try {
        counts[id] = count(...(await Promise.all(reads.map((path) => read(line, path)))));
      } catch (why) {
        cut ||= why instanceof Lost;
      }
    }));
    // Where the line went meanwhile they are read again as it comes back.
    return cut ? { counts } : { counts, countedAt: Date.now() };
  }

  function follow(line: Line) {
    let live = false;
    let moved: unknown;
    /** When each is read again though nothing says it moved, and which reading of it is the newest: an older one's answer is late. */
    const due = { spaces: 0, counts: 0 };
    const turn = { spaces: 0, counts: 0 };
    const ask = (what: keyof typeof due, reading: Promise<Partial<Known>>, then: number) => {
      const mine = ++turn[what];
      const over = (after: number, said?: Partial<Known>) => {
        if (mine !== turn[what]) return;
        due[what] = Date.now() + after;
        if (said) put(line, said);
      };
      due[what] = Infinity;
      reading.then((said) => over(then, said), () => over(AGAIN_MS));
    };
    const look = () => {
      const was = live;
      live = line.standing.get().state === "live";
      if (!live) return;
      if (!was) Object.assign(due, { spaces: 0, counts: (now.get().by[line.id]?.countedAt ?? 0) + AGAIN_MS });
      const spaces = feeds.get().by[line.id]?.rows.spaces?.moved;
      if (spaces !== moved || Date.now() >= due.spaces) {
        moved = spaces;
        ask("spaces", readSpaces(line), Infinity);
      }
      if (Date.now() >= due.counts) ask("counts", readCounts(line), AGAIN_MS);
    };
    const stops = [line.standing.subscribe(look), feeds.subscribe(look)];
    return { look, stop: () => stops.forEach((stop) => stop()) };
  }
  const held = new Map<Line, ReturnType<typeof follow>>();
  function followAll() {
    const lines = wire.lines.get().all;
    for (const [line, { stop }] of held) if (!lines.includes(line) && held.delete(line)) stop();
    for (const line of lines) {
      if (held.has(line)) continue;
      held.set(line, follow(line));
      held.get(line)!.look();
    }
  }
  const stops = [wire.lines.subscribe(followAll), phone.sight((shown) => { if (shown) for (const { look } of held.values()) look(); })];
  followAll();

  return {
    now: now as Reads<{ by: Readonly<Record<string, Known>> }>,
    /** Forgets every machine but these. The disk is told of it by itself. */
    only(machines: readonly string[]) {
      now.set(({ by }) => (Object.keys(by).every((id) => machines.includes(id)) ? { by } : { by: Object.fromEntries(Object.entries(by).filter(([id]) => machines.includes(id))) }));
    },
    close() {
      for (const stop of stops) stop();
      for (const { stop } of held.values()) stop();
      held.clear();
    },
  };
}
