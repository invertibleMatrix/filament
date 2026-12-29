// The phone's database files on Node's own SQLite, in a folder of their own: what expo-sqlite does with them, asked of
// real files that a test can copy, spoil and open again.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Db, Files } from "../../src/store/disk";

const PARTS = ["", "-wal"];
/** `before`: told before each word to the disk. */
export type OnDisk = Files & { folder: string; before: (() => void) | null; fails: Error | null };

export function onDisk(folder = mkdtempSync(join(tmpdir(), "filament-store-"))): OnDisk {
  const all: OnDisk = {
    folder,
    before: null,
    fails: null,
    remove(name) { for (const part of [...PARTS, "-shm"]) rmSync(join(folder, name + part), { force: true }); },
    open(name) {
      const base = new DatabaseSync(join(folder, name));
      const said = () => {
        all.before?.();
        if (all.fails) throw all.fails;
      };
      const db: Db = {
        execSync: (sql) => base.exec(sql),
        getAllSync: (sql, ...given) => base.prepare(sql).all(...given) as any,
        getFirstAsync: async (sql, ...given) => (base.prepare(sql).get(...given) as any) ?? null,
        async runAsync(sql, ...given) {
          await null;
          said();
          return base.prepare(sql).run(...given);
        },
        // As expo-sqlite has it: a transaction of the file's, not of who asked for it.
        async withTransactionAsync(work) {
          try {
            base.exec("BEGIN");
            await work();
            said();
            base.exec("COMMIT");
          } catch (e) {
            base.exec("ROLLBACK");
            throw e;
          }
        },
        closeSync: () => base.close(),
      };
      return db;
    },
  };
  return all;
}

/** The files as the system leaves them where the app is killed this moment. */
export function killed({ folder }: OnDisk, at: string) {
  const to = join(folder, at);
  mkdirSync(to);
  for (const name of ["known.db", "written.db"]) for (const part of PARTS) if (existsSync(join(folder, name + part))) copyFileSync(join(folder, name + part), join(to, name + part));
  return onDisk(to);
}
