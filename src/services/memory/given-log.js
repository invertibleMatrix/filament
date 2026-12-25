// @ts-check
// What Filament put into a coding agent's session, as it went in (`given_log`): the blocks its system channel took as
// it opened, those said with a prompt, the words said while it worked, and each time the agent compacted its own
// context, so what came back after it can be told from what was there. The words themselves stand once among the
// archive's messages, by their hash. It is for the person to look at: nothing a model is sent is made from it.

/** @typedef {import("node:sqlite").DatabaseSync} Db */
/**
 * How it went in: `system`, the agent's own system channel as its session opened; `prompt`, with a prompt; `turn`,
 * while it worked; `tail`, at the end of one of Filament's tool answers; `copy`, Filament's copy of the chat to a fresh
 * session; `compaction`, no words of Filament's: the agent compacted there.
 * @typedef {"system" | "prompt" | "turn" | "tail" | "copy" | "compaction"} Way
 * @typedef {{ way: Way, what: string, tokens: number, text?: string, detail?: Record<string, any> }} Given
 * @typedef {{ id: number, turn: number | null, turnId: number | null, at: number, session: string | null, upstream: string | null, way: Way, what: string, tokens: number, hash: string | null, detail: Record<string, any> | null }} GivenRow
 */

export const GIVEN_LOG = `
CREATE TABLE IF NOT EXISTS given_log (id INTEGER PRIMARY KEY, chain_id TEXT NOT NULL REFERENCES chains(id) ON DELETE CASCADE, turn_id INT, at INT NOT NULL, session TEXT, upstream TEXT, way TEXT NOT NULL, what TEXT NOT NULL, tokens INT NOT NULL, hash TEXT, detail_json TEXT);
CREATE INDEX IF NOT EXISTS given_log_chain ON given_log (chain_id, id);
`;
/** The rows a chat keeps: the oldest go past it, a few thousand at a time. */
const KEPT = 6000;
const CLEARED = 1000;

/** @param {any} r @returns {GivenRow} */
function rowOf(r) {
  let detail = null;
  try {
    detail = r.detail_json ? JSON.parse(r.detail_json) : null;
  } catch {}
  return { id: Number(r.id), turn: r.turn_n == null ? null : Number(r.turn_n), turnId: r.turn_id ?? null, at: Number(r.at), session: r.session ?? null, upstream: r.upstream ?? null, way: r.way, what: String(r.what), tokens: Number(r.tokens) || 0, hash: r.hash ?? null, detail };
}

/**
 * @param {Db} db
 * @param {{ now: () => number, tx: <T>(job: () => T) => T, put: (text: string) => string, words: (hash: string) => string | null }} o
 *   `put`, `words`: a text kept among the archive's messages, by its hash, and read back
 */
export function createGivenLog(db, { now, tx, put, words }) {
  const add = db.prepare("INSERT INTO given_log (chain_id, turn_id, at, session, upstream, way, what, tokens, hash, detail_json) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM chains WHERE id = ?)");
  const rows = "SELECT g.*, t.n AS turn_n FROM given_log g LEFT JOIN turns t ON t.id = g.turn_id WHERE g.chain_id = ?";
  return {
    /** @param {{ chain: string, turn?: number | null, session?: string | null, upstream?: string | null }} at @param {readonly Given[]} given @returns {number[]}  the rows written, to take back what did not go in after all (`drop`) */
    add(at, given) {
      if (!given.length) return [];
      return tx(() => given.map((g) => {
        const hash = g.text ? put(g.text) : null;
        const r = add.run(at.chain, at.turn ?? null, now(), at.session ?? null, at.upstream ?? null, g.way, g.what, Math.max(0, Math.round(g.tokens) || 0), hash, g.detail ? JSON.stringify(g.detail) : null, at.chain);
        return r.changes ? Number(r.lastInsertRowid) : 0;
      }).filter(Boolean));
    },
    /** @param {readonly number[]} ids */
    drop(ids) {
      if (ids.length) db.prepare("DELETE FROM given_log WHERE id IN (SELECT value FROM json_each(?))").run(JSON.stringify(ids));
    },
    /** A chat's oldest rows past what it keeps. @param {string} chain */
    trim(chain) {
      const n = Number(db.prepare("SELECT COUNT(*) AS n FROM given_log WHERE chain_id = ?").get(chain)?.n) || 0;
      if (n > KEPT + CLEARED) db.prepare("DELETE FROM given_log WHERE id IN (SELECT id FROM given_log WHERE chain_id = ? ORDER BY id LIMIT ?)").run(chain, n - KEPT);
    },
    /** A chat's rows, the oldest first. @param {string} chain @returns {GivenRow[]} */
    of: (chain) => db.prepare(`${rows} ORDER BY g.id`).all(chain).map(rowOf),
    /** The newest row that names the agent's session. @param {string} chain @returns {GivenRow | null} */
    newest(chain) {
      const r = db.prepare(`${rows} AND g.session IS NOT NULL ORDER BY g.id DESC LIMIT 1`).get(chain);
      return r ? rowOf(r) : null;
    },
    /** The number of the newest row: a reader of them reads them again once it moved. @param {string} chain */
    head: (chain) => Number(db.prepare("SELECT MAX(id) AS id FROM given_log WHERE chain_id = ?").get(chain)?.id) || 0,
    /** A row's words, null where it keeps none. @param {string} chain @param {number} id */
    words(chain, id) {
      const r = db.prepare("SELECT hash FROM given_log WHERE chain_id = ? AND id = ?").get(chain, id);
      return r?.hash ? words(String(r.hash)) : null;
    },
    /** @param {string} hash */
    text: words,
    /** When each of a chat's turns began, the oldest first. @param {string} chain @returns {{ n: number, at: number }[]} */
    turnTimes: (chain) => db.prepare("SELECT n, started_at FROM turns WHERE chain_id = ? ORDER BY n").all(chain).map((/** @type {any} */ t) => ({ n: Number(t.n), at: Number(t.started_at) || 0 })),
  };
}
