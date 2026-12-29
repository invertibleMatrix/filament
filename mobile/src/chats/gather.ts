// The left bar's facts, made of what every machine's feed says (store/feeds.ts) by the desktop's own rules
// (src/ui/harness/lib/phone-bar.js, bar-rows.js, desk.js). A feed says something several times a second while its chats
// work: a machine's rows are read again only where they moved, the lists are laid out again only where one of theirs did,
// and what says the same as before is the same object, by which a row on screen knows that it stands.
import type { Machine as Paired } from "../../modules/filament-transport";
import { chipTone, machineNamed, runsOn } from "../../../src/ui/harness/lib/bar-rows.js";
import { readDesk, readDeskChats, shortNames, type Desk as DeskSaid, type DeskChat, type DeskMachineSaid, type DeskRow } from "../../../src/ui/harness/lib/desk.js";
import { possessive, projectFoldedWords, threadOfWords, threadsFolded } from "../../../src/ui/harness/lib/labels.js";
import { LIBRARY } from "../../../src/ui/harness/lib/library-rows.js";
import { ownRow } from "../../../src/ui/harness/lib/now.js";
import { NO_PLACES, phoneLists, phoneNow, projectKey, type ProjectSaid } from "../../../src/ui/harness/lib/phone-bar.js";
import { stateOf, type Marks, type Row as Listed } from "../../../src/ui/rules/lists.js";
import { foldedMarkOf, stackOf, STACK_MARKS } from "../../../src/ui/rules/marks.js";
import { THREAD_STEPS } from "../../../src/ui/rules/threads.js";
import type { Tone } from "../look/colors";
import type { Badge, RanOn } from "../look/Mark";
import { iconOf } from "../machines/words";
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import type { Known } from "../store/library";
import { createStore, derive, steady, type Reads } from "../store/store";
import type { Phone } from "../wire/phone";
import type { Chat, Desk, Family, Group, Machine, NowRow, Project, RunsOn, Space, Told, Under, View } from "./types";

/** A machine that stopped answering is given this long before its rows are greyed: a line that comes back is no news. */
const AWAY_MS = 6_000;
/** A machine's color, by its turn in the order they were paired in. */
const TONES: readonly Tone[] = ["blue", "purple", "teal", "orange", "green", "pink", "indigo", "yellow"];
const GROUPS: readonly Group[] = ["needs", "works", "done"];
const BADGE: Readonly<Record<string, Badge | undefined>> = { needs: "needs", failed: "err", unread: "unread" };
/** What no one said the model of. */
const NOTHING: RanOn = {};
const EMPTY: Desk = { chats: {}, told: {}, machines: null, unheard: [], now: [], needs: 0, earlier: 0, quiet: true, pinned: [], spaces: [], projects: [], library: [] };

type Look = { id: string; name: string; color: string; icon: string; status: string };
type Kinds = { chat: Row[]; now: Row[]; project: Row[] };
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const leaf = (name: string) => name.split(/[\\/]/).pop() || name || "No Project";

/** One machine's rows as the rules read them, each part read again only where it moved. */
function reader() {
  let kinds: Kinds = { chat: [], now: [], project: [] };
  let look = "";
  let as: DeskMachineSaid | null = null;
  /** The machine by itself, as its chats name it: they outlive the rows they were read among. */
  let alone: DeskMachineSaid;
  let read = new Map<Row, DeskChat | null>();
  let of: Feed["rows"] | null = null;
  return (at: Look, rows: Feed["rows"]) => {
    if (rows === of && JSON.stringify(at) === look) return { said: as!, projects: kinds.project as unknown as ProjectSaid[] };
    of = rows;
    const next: Kinds = { chat: [], now: [], project: [] };
    for (const row of Object.values(rows)) next[row.id.slice(0, row.id.indexOf(":")) as keyof Kinds]?.push(row);
    const looks = JSON.stringify(at);
    const other = looks !== look || !as;
    if (other) alone = readDesk({ here: {}, machines: [at] })!.machines[0]!;
    if (other || !same(kinds.now, next.now)) {
      const newest = [...next.now].sort((a, b) => b.at - a.at);
      const said = readDesk({ here: {}, machines: [{ ...at, rows: Object.fromEntries(GROUPS.map((g) => [g, newest.filter((row) => row.group === g)])) }] })!.machines[0]!;
      as = { ...said, recent: as?.recent ?? [] };
    } else next.now = kinds.now;
    if (other || !same(kinds.chat, next.chat)) {
      const was = other ? new Map<Row, DeskChat | null>() : read;
      read = new Map(next.chat.map((row) => [row, was.get(row) ?? readDeskChats([row], alone)[0] ?? null]));
      as = { ...as!, recent: [...read.values()].filter((c) => !!c) };
    } else next.chat = kinds.chat;
    if (same(kinds.project, next.project)) next.project = kinds.project;
    [kinds, look] = [next, looks];
    return { said: as!, projects: next.project as unknown as ProjectSaid[] };
  };
}

export type Given = {
  machines: Reads<{ all: readonly Paired[] | null }>;
  feeds: Reads<{ by: Readonly<Record<string, Feed>> }>;
  library: Reads<{ by: Readonly<Record<string, Known>> }>;
  view: Reads<View>;
  phone: Phone;
};

export function createDesk({ machines, feeds, library, view, phone }: Given) {
  /** Moved on where something is due by its age alone. */
  const clock = createStore({ at: 0 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lookAgain = (at: number, now: number) => {
    clearTimeout(timer);
    timer = Number.isFinite(at) ? setTimeout(() => clock.set({ at: Date.now() }), Math.max(0, at - now) + 50) : undefined;
  };

  /** Since when each machine's rows are not how things stand there. */
  const silent = new Map<string, number>();
  let hiddenAt = Infinity;
  const stop = phone.sight((shown) => {
    if (!shown) hiddenAt = Date.now();
    else if (hiddenAt < Infinity) {
      // The app let these lines go itself as it went out of sight, or had not given them up yet.
      for (const [id, since] of silent) if (since > hiddenAt - AWAY_MS) silent.delete(id);
      hiddenAt = Infinity;
      clock.set({ at: Date.now() });
    }
  });

  /** Each machine as its rows name it, and when one of them is next to be greyed. */
  function lookOf(paired: readonly Paired[], by: Readonly<Record<string, Feed>>, now: number) {
    let due = Infinity;
    const looks = paired.map(({ id, name }, i): Look => {
      if (by[id]?.current) silent.delete(id);
      else if (!silent.has(id)) silent.set(id, now);
      const awayAt = (silent.get(id) ?? Infinity) + AWAY_MS;
      if (awayAt > now) due = Math.min(due, awayAt);
      return { id, name, color: TONES[i % TONES.length]!, icon: iconOf(name), status: awayAt <= now ? "offline" : "online" };
    });
    return { looks, due };
  }

  const readers = new Map<string, ReturnType<typeof reader>>();
  /** Each chat as its row says it, made anew where it moved or a machine's name or look did. */
  let dressed: Dressed = { as: "", by: new WeakMap(), lone: new Map() };
  let places = NO_PLACES;
  let home: (Home & { of: readonly unknown[] }) | null = null;

  const desk = derive<Desk>([machines, feeds, library, view, clock], (was) => {
    const paired = machines.get().all;
    if (!paired) return was ?? EMPTY;
    const now = Date.now();
    const { by } = feeds.get();
    const { machine, chat: opened, nowOpen: open, earlier } = view.get();
    const { looks, due } = lookOf(paired, by, now);
    for (const all of [readers, silent]) for (const id of all.keys()) if (!looks.some((m) => m.id === id)) all.delete(id);
    const read = looks.map((m) => {
      if (!readers.has(m.id)) readers.set(m.id, reader());
      return readers.get(m.id)!(m, by[m.id]?.rows ?? {});
    });
    const all: DeskSaid = { here: { id: "", machine: "", name: "", color: "", icon: "" }, machines: read.map((m) => m.said) };
    // One chosen, and let go of since: all of them again.
    const only = looks.some((m) => m.id === machine) ? machine : "";
    const seen = looks.filter((m) => !only || m.id === only);
    const hidden = new Set(looks.filter((m) => !seen.includes(m)).map((m) => m.id));
    const names = shortNames(looks);

    const stands = phoneNow(all, { hidden, open, earlier, opened, places, now });
    places = stands.places;
    lookAgain(Math.min(due, stands.again ?? Infinity), now);
    const { marks, shown } = stands;
    const said = library.get().by;
    const spaces = seen.flatMap((m) => (said[m.id]?.spaces ?? []).map((space) => ({ ...space, machine: m.id })));
    const of = [...all.machines.map((m) => m.recent), ...read.map((m) => m.projects), JSON.stringify([looks, only, spaces, [...shown].sort(), [...marks].sort()])];
    if (!home || !same(home.of, of)) {
      const as = JSON.stringify([looks, only]);
      if (dressed.as !== as) dressed = { as, by: new WeakMap(), lone: new Map() };
      home = { of, ...steady<Home>(was, atHome({ desk: all, projects: new Map(read.map((m) => [m.said.id, m.projects])), hidden, inNow: shown, marks, names, spaces, dressed })) };
    }

    const { chats, told, rows } = nowRows(stands.rows, home.chats, (m) => wears(seen.length > 1 ? machineNamed(m, names, m.status !== "online") : null));
    return steady(was, {
      chats,
      told,
      machines: looks.map(({ id, icon, color, status }): Machine => ({ id, name: names.get(id)!, icon: icon as Machine["icon"], tone: color as Tone, away: status !== "online" })),
      unheard: seen.filter((m) => !by[m.id]?.version).map((m) => m.id),
      now: rows,
      needs: stands.needs,
      earlier: stands.earlier,
      quiet: !stands.needs && !stands.works && !stands.done,
      pinned: home.pinned,
      spaces: home.spaces,
      projects: home.projects,
      library: LIBRARY.map(({ id, label, icon }) => ({ id, name: label, icon, n: sum(seen.map((m) => said[m.id]?.counts[id])) })),
    });
  });

  return {
    desk: desk as Reads<Desk>,
    close() {
      stop();
      clearTimeout(timer);
    },
  };
}

/** Of those that said one; null where none did. */
const sum = (all: readonly (number | null | undefined)[]) => all.reduce<number | null>((n, x) => (x == null ? n : (n ?? 0) + x), null);

const wears = (on: ReturnType<typeof machineNamed> | null): RunsOn | null =>
  on && { name: on.name, icon: on.icon as RunsOn["icon"], tone: (on.color || "gray") as Tone, off: !!on.off, going: !!on.going };

/** The chats, and the lists under Now. */
type Home = Pick<Desk, "chats" | "pinned" | "spaces" | "projects">;
/** `lone`: the families of one chat alone, which most are, by its key. */
type Dressed = { as: string; by: WeakMap<DeskChat, { state: string; chat: Chat }>; lone: Map<string, Family> };
function atHome({ desk, projects, hidden, inNow, marks, names, spaces, dressed }: {
  desk: DeskSaid; projects: ReadonlyMap<string, readonly ProjectSaid[]>; hidden: ReadonlySet<string>; inNow: ReadonlySet<string>; marks: Marks;
  names: ReadonlyMap<string, string>; spaces: readonly { machine: string; project: string; name: string }[]; dressed: Dressed;
}): Home {
  const idOf = ({ machine, project }: (typeof spaces)[number]) => projectKey(machine, project);
  const made = phoneLists(desk, projects, { hidden, inNow, marks, spaces: new Set(spaces.map(idOf)) });
  const all = desk.machines.flatMap((m) => m.recent);
  const byKey = new Map(all.map((c) => [c.key, c]));
  const stateAt = (c: DeskChat) => stateOf(c, marks);
  const many = desk.machines.length - hidden.size > 1;

  const chats: Record<string, Chat> = {};
  for (const c of all) {
    const as = stateAt(c);
    const was = dressed.by.get(c);
    const chat: Chat = was?.state === as ? was.chat : {
      key: c.key, machine: c.machine.id, chain: c.there.chain, agent: null, title: c.title, project: c.project, on: c.ranOn ?? NOTHING, at: c.when,
      running: as === "works", badge: BADGE[as], where: c.where?.text ?? "", apart: c.apart,
      from: c.from ? `From ${possessive(c.from)} agents` : "", runs: many || hidden.has(c.machine.id) ? wears(runsOn(c, desk, names)) : null, thread: !!c.threadOf, pinned: c.pinned,
    };
    if (chat !== was?.chat) dressed.by.set(c, { state: as, chat });
    chats[c.key] = chat;
  }

  /** A chat's threads in the order they are drawn, each with whose it is where that is not the row it hangs from. */
  const flat = (rows: readonly Listed<DeskChat>[], step: number, over: DeskChat): Under[] =>
    rows.flatMap(({ chat, threads }) => {
      const apart = step > THREAD_STEPS || (chat.threadOf && chat.threadOf !== over.key);
      return [{ key: chat.key, step: Math.min(step, THREAD_STEPS), ...(apart ? { of: threadOfWords(chat, byKey) } : {}) }, ...flat(threads, step + 1, chat)];
    });
  const family = (r: Listed<DeskChat>): Family => {
    if (!r.threads.length && !r.finished.length && !r.chat.threadOf) {
      const { key } = r.chat;
      if (!dressed.lone.has(key)) dressed.lone.set(key, { key, of: "", threads: [], finished: [], stack: [], said: "" });
      return dressed.lone.get(key)!;
    }
    const [threads, finished] = [flat(r.threads, 1, r.chat), flat(r.finished, 1, r.chat)];
    const folded = threadsFolded([...threads, ...finished].map(({ key }) => ({ key, ...foldedMarkOf(stateAt(byKey.get(key)!)) })), STACK_MARKS);
    return { key: r.chat.key, of: r.chat.threadOf ? threadOfWords(r.chat, byKey) : "", threads, finished, stack: folded.shown.map((m) => m.key), said: threads.length + finished.length ? folded.said : "" };
  };
  const chatsIn = (rows: readonly Listed<DeskChat>[]): DeskChat[] => rows.flatMap((r) => [r.chat, ...chatsIn(r.threads), ...chatsIn(r.finished)]);
  const marked = (held: readonly DeskChat[]) => {
    const stack = stackOf(held, stateAt);
    return { stack: stack?.shown.map((c) => c.key) ?? [], more: stack?.more ?? 0, said: stack ? projectFoldedWords(stack) : "" };
  };

  const pinned = made.pinned.map(family);
  const apart = new Set([...inNow, ...pinned.flatMap((f) => [f.key, ...f.threads.map((t) => t.key), ...f.finished.map((t) => t.key)])]);
  const listed = made.projects.map((p) => ({ ...p, name: leaf(p.name) }));
  return {
    chats,
    pinned,
    spaces: spaces.map((space): Space => ({
      id: idOf(space), name: space.name, tone: chipTone(space.name) as Tone,
      ...marked(all.filter((c) => c.machine.id === space.machine && c.projectId === space.project && !apart.has(c.key))),
    })),
    projects: listed.map((p): Project => {
      const held = chatsIn(p.rows);
      return {
        id: p.key, name: p.name, tone: chipTone(p.name) as Tone, chats: held.length, rows: p.rows.map(family), ...marked(held),
        on: many && listed.some((x) => x !== p && x.name === p.name) ? p.machines.map((m) => m.id) : [],
      };
    }),
  };
}

/** Now's rows, what each of them says beside its chat, and the chats with those only Now knows of. */
function nowRows(groups: ReturnType<typeof phoneNow>["rows"], home: Readonly<Record<string, Chat>>, on: (machine: DeskRow["machine"]) => RunsOn | null) {
  let own: Record<string, Chat> | null = null;
  const told: Record<string, Told> = {};
  const add = (key: string, agent: string | null, title: string, ran: RanOn | null | undefined, r: DeskRow) => {
    own ??= { ...home };
    own[key] = {
      key, machine: r.machine.id, chain: r.there.chain, agent, title, project: r.project, on: ran ?? NOTHING, at: r.at, running: false,
      where: r.where?.text ?? "", apart: r.apart ?? null, from: "", runs: on(r.machine), thread: false, pinned: false,
    };
  };
  const row = (r: DeskRow) => {
    const key = ownRow(r, r.chain) ? r.chain : r.key;
    // A chat at work that is not among the newest its machine tells of has its row all the same. A flow of a chat's that
    // asks is a row beside its chat's own.
    if (key !== r.chain || !home[key]) add(key, r.thread, r.title, r.thread ? r.ranOn : r.ranOn ?? home[r.chain]?.on, r);
    const failed = r.tone === "error";
    told[key] = {
      fact: r.fact, tone: failed ? "err" : r.tone === "asks" ? "needs" : "", at: r.at, due: r.due, running: r.group === "works",
      badge: failed ? "err" : r.group === "needs" ? "needs" : r.group === "done" && !r.stay ? "unread" : undefined,
    };
    return key;
  };
  /** The agents at work under a chat. */
  const agents = (r: DeskRow, step: number): Under[] =>
    r.under.map((line) => {
      add(line.key, line.thread, line.name, line.ranOn, r);
      const badge = line.tone === "error" ? "err" : line.tone ? "needs" : undefined;
      told[line.key] = { fact: line.fact || (line.yours ? "yours" : ""), tone: badge ?? "", at: line.at, running: !badge, badge };
      return { key: line.key, step };
    });
  const threads = (r: DeskRow, behind: boolean): Under[] =>
    ((r.threads ?? []) as DeskRow[]).filter((t) => !!t.behind === behind).flatMap((t) => {
      const step = t.stepIn ?? 1;
      return [{ key: row(t), step, ...(t.ofWords ? { of: t.ofWords } : {}) }, ...agents(t, step + 1)];
    });
  const rows = GROUPS.flatMap((group) => groups[group].map((r): NowRow => ({ key: row(r), group, threads: [...agents(r, 1), ...threads(r, false)], finished: threads(r, true) })));
  return { chats: own ?? home, told, rows };
}
