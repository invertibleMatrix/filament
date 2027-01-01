// What the phone keeps on its disk, in two files: `known`, what its machines said, which they can be asked again, and
// `written`, what the person wrote and set here, which nobody can. So the first is thrown away as soon as it is of no use, and never
// takes the second along.
import type { News } from "../wire/line";

export type Row = News["rows"][number];
/** A machine's feed as it was written down. `at`: when its rows were last known to be how things stand there. */
export type Known = { machine: string; version: string; at: number; rows: Row[] };
export type Words = { machine: string; chat: string; kind: string; value: unknown };
/** What a machine said of a thing that is no row of its feed. */
export type Fact = { machine: string; name: string; value: unknown };

type Given = string | number;
/** What is used of a database (expo-sqlite's own shape). */
export type Db = {
  execSync(sql: string): void;
  getAllSync<T>(sql: string, ...given: Given[]): T[];
  getFirstAsync<T>(sql: string, ...given: Given[]): Promise<T | null>;
  runAsync(sql: string, ...given: Given[]): Promise<unknown>;
  withTransactionAsync(work: () => Promise<void>): Promise<void>;
  closeSync(): void;
};
export type Files = { open: (name: string) => Db; remove: (name: string) => void };

/** Of `known`, to be raised as its tables change or what a row says does: one of another shape is made anew. */
const SHAPE = 2;
/** The chats whose newest page is kept: those opened last. */
const PAGES = 50;

const KNOWN = `
  create table feeds (machine text primary key, version text not null, at integer not null);
  create table rows (machine text not null, id text not null, row text not null, primary key (machine, id));
  create table facts (machine text not null, name text not null, value text not null, primary key (machine, name));
  create table pages (machine text not null, chat text not null, at integer not null, page text not null, primary key (machine, chat));`;
const WRITTEN = `
  create table if not exists words (machine text not null, chat text not null, kind text not null, value text not null, primary key (machine, chat, kind));
  create table if not exists settings (name text primary key, value text not null);`;

/** Keeps nothing: where there is no disk to write on, the app runs on what it holds in memory. */
const nowhere: Db = {
  execSync() {},
  getAllSync: () => [],
  getFirstAsync: async () => null,
  runAsync: async () => {},
  withTransactionAsync: (work) => work(),
  closeSync() {},
};
export const noFiles: Files = { open: () => nowhere, remove() {} };

/** SQLite's own words for a file that is none of its, or is one no more. */
const RUINED = /not a database|malformed/i;

/** Opens a file and reads it, last whether it is on the disk. One that does not open is thrown away and made anew where `anew` says so of its fault. */
function opened<T>(files: Files, name: string, read: (db: Db) => T, anew: (fault: unknown) => boolean): [Db, T, boolean] {
  const open = (): [Db, T, boolean] => {
    const db = files.open(name);
    try {
      return [db, read(db), db !== nowhere];
    } catch (e) {
      db.closeSync();
      throw e;
    }
  };
  try {
    return open();
  } catch (fault) {
    try {
      if (anew(fault)) {
        files.remove(name);
        return open();
      }
    } catch {}
    return [nowhere, read(nowhere), false];
  }
}

/** One call after another: a transaction is the file's, and takes in whatever is asked of it meanwhile. */
function inTurn() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const mine = last.then(work);
    last = mine.catch(() => {});
    return mine;
  };
}

export function openDisk(files: Files) {
  const [known, { feeds, facts }] = opened(files, "known.db", (db): { feeds: Known[]; facts: Fact[] } => {
    db.execSync("pragma journal_mode = wal; pragma synchronous = normal;");
    const shape = db.getAllSync<{ user_version: number }>("pragma user_version")[0]?.user_version;
    if (shape && shape !== SHAPE) throw new Error("It is of another shape");
    if (!shape) db.execSync(`begin;${KNOWN} pragma user_version = ${SHAPE}; commit;`);
    // One text a machine: a thousand rows handed over one by one take far longer.
    const rows = new Map(db.getAllSync<{ machine: string; rows: string }>("select machine, '[' || group_concat(row, ',') || ']' as rows from rows group by machine").map((all) => [all.machine, JSON.parse(all.rows) as Row[]]));
    return {
      feeds: db.getAllSync<Omit<Known, "rows">>("select machine, version, at from feeds").map((feed) => ({ ...feed, rows: rows.get(feed.machine) ?? [] })),
      facts: db.getAllSync<Fact & { value: string }>("select machine, name, value from facts").map((one) => ({ ...one, value: JSON.parse(one.value) })),
    };
  }, () => true);
  const [written, { words, settings }, whole] = opened(files, "written.db", (db): { words: Words[]; settings: Record<string, unknown> } => {
    // What it took is on the disk by the time it says so: a message goes out once it is written down.
    db.execSync(`pragma journal_mode = wal; pragma synchronous = full;${WRITTEN}`);
    return {
      words: db.getAllSync<Words & { value: string }>("select machine, chat, kind, value from words").map((one) => ({ ...one, value: JSON.parse(one.value) })),
      settings: Object.fromEntries(db.getAllSync<{ name: string; value: string }>("select name, value from settings").map((one) => [one.name, JSON.parse(one.value)])),
    };
  }, (fault) => RUINED.test(String((fault as Error)?.message)));
  const ofKnown = inTurn();
  const ofWritten = inTurn();
  const only = (db: Db, table: string, machines: readonly string[]) => db.runAsync(`delete from ${table} where machine <> '' and machine not in (select value from json_each(?))`, JSON.stringify(machines));

  return {
    /** As they stood when the app began. */
    feeds,
    facts,
    words,
    settings,
    /** `words` is all that was written: false where the disk did not say. */
    whole,
    /** Writes down how a machine's rows moved, with the version they are of now: all of it or nothing. */
    feed: ({ machine, version, at, rows, gone }: Known & { gone: readonly string[] | "all" }) =>
      ofKnown(() => known.withTransactionAsync(async () => {
        if (gone === "all") await known.runAsync("delete from rows where machine = ?", machine);
        else if (gone.length) await known.runAsync("delete from rows where machine = ? and id in (select value from json_each(?))", machine, JSON.stringify(gone));
        if (rows.length) await known.runAsync("insert or replace into rows select ?, json_extract(value, '$.id'), value from json_each(?)", machine, JSON.stringify(rows));
        await known.runAsync("insert or replace into feeds values (?, ?, ?)", machine, version, at);
      })),
    fact: (machine: string, name: string, value: unknown) => ofKnown(() => known.runAsync("insert or replace into facts values (?, ?, ?)", machine, name, JSON.stringify(value))),
    /** What the person set on this phone. */
    set: (name: string, value: unknown) => ofWritten(() => written.runAsync("insert or replace into settings values (?, ?)", name, JSON.stringify(value))),
    /** A chat's newest page as it was kept last, null where none is. */
    page: async (machine: string, chat: string): Promise<unknown> => {
      const kept = await ofKnown(() => known.getFirstAsync<{ page: string }>("select page from pages where machine = ? and chat = ?", machine, chat)).catch(() => null);
      return kept && JSON.parse(kept.page);
    },
    keepPage: (machine: string, chat: string, page: unknown, at = Date.now()) =>
      ofKnown(() => known.withTransactionAsync(async () => {
        await known.runAsync("insert or replace into pages values (?, ?, ?, ?)", machine, chat, at, JSON.stringify(page));
        await known.runAsync("delete from pages where rowid not in (select rowid from pages order by at desc limit ?)", PAGES);
      })),
    /** Writes the person's words down, all of them or none; those whose value is undefined are gone. */
    write: (all: readonly Words[]) =>
      ofWritten(() => written.withTransactionAsync(async () => {
        for (const { machine, chat, kind, value } of all)
          if (value === undefined) await written.runAsync("delete from words where machine = ? and chat = ? and kind = ?", machine, chat, kind);
          else await written.runAsync("insert or replace into words values (?, ?, ?, ?)", machine, chat, kind, JSON.stringify(value));
      })),
    /** Forgets every machine but these, and nothing that is of none. */
    async only(machines: readonly string[]) {
      await Promise.all([
        ofKnown(() => known.withTransactionAsync(async () => { for (const table of ["rows", "feeds", "facts", "pages"]) await only(known, table, machines); })),
        ofWritten(() => only(written, "words", machines)),
      ]);
    },
    /** Once what is under way is written. */
    async close() {
      await Promise.all([ofKnown(async () => known.closeSync()), ofWritten(async () => written.closeSync())]);
    },
  };
}

export type Disk = ReturnType<typeof openDisk>;
