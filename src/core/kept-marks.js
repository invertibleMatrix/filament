// @ts-check
// What Claude keeps whole outside the summary of a compaction of its own context, and where that begins in a turn of
// Filament's copy of the chat: read from its raw messages as a turn runs (adapters/agents/acp/updates.js, app/agent-run.js),
// and from its transcript as a chat of Claude Code's is imported (services/memory/import/claude-code.js).

/**
 * The messages a compaction's boundary says Claude kept whole outside its summary, by their uuids in order, from the
 * boundary's metadata as its raw stream says it (`compact_metadata`) or as its transcript writes it (`compactMetadata`,
 * the same in camelCase): `preserved_messages` (its newer word, the messages its transcript writes), else the first of
 * `preserved_segment`. None where it summarized everything.
 * @param {any} m  the boundary's metadata @returns {string[]}
 */
export const keptOfBoundary = (m) => {
  const listed = (m?.preserved_messages ?? m?.preservedMessages)?.uuids;
  if (Array.isArray(listed)) return listed.filter((u) => typeof u === "string" && u).map(String);
  const segment = m?.preserved_segment ?? m?.preservedSegment;
  const head = segment?.head_uuid ?? segment?.headUuid;
  return typeof head === "string" && head ? [head] : [];
};

/**
 * A turn's messages in Claude's own conversation, each by its uuid, grouped by the call its summary would stand for the
 * work up to were that message the first one Claude kept whole outside it (`after`: the newest call a model call before
 * the message's own made; null before any). A turn's record keeps its newest (`createKeptMarks` `ends`) for a compaction
 * made after the turn (app/sessions/compactor.js `own`).
 * @typedef {{ after: string | null, uuids: string[] }[]} KeptMarks
 */

/**
 * How many of a turn's newest messages its record keeps the marks of (`ends`): Claude keeps its newest answer whole as it
 * compacts between turns, a few messages; a kept tail that reaches further back places nothing, and the turn is kept
 * whole.
 */
export const KEPT_ENDS = 16;

/**
 * Where what Claude kept whole outside a compaction's summary begins (`kept`, its boundary's uuids in order) among a
 * turn's marks (`KeptMarks`): its summary stands for the work up to the results of the call `cutAfter` (null: none of
 * the turn's). A first message kept that the marks do not hold (one of an earlier turn, or older than they reach)
 * places nothing (`placed` false, `cutAfter` null): the turn is kept whole, so nothing Claude kept is dropped. Null
 * where it kept none.
 * @param {KeptMarks | null | undefined} marks @param {readonly string[] | null | undefined} kept
 * @returns {{ cutAfter: string | null, placed: boolean } | null}
 */
export function placeKept(marks, kept) {
  const first = kept?.[0];
  if (!first) return null;
  const at = (Array.isArray(marks) ? marks : []).find((g) => Array.isArray(g?.uuids) && g.uuids.includes(first));
  return at ? { cutAfter: at.after == null ? null : String(at.after), placed: true } : { cutAfter: null, placed: false };
}

/**
 * The same among the turns what Claude kept may begin in, the newest first (`turns`, each by its number with its marks,
 * none where its record holds none: another agent's turn): the first whose marks hold the first message kept, and the
 * call its summary stands for that turn's work up to. What it keeps reaches back past a turn's end: Claude compacting
 * at a turn's first request keeps the turn before's answer (the parity probe's `compaction.keptAtTurnStart`), and a short
 * turn's whole. Where none holds it, the newest turn given is kept whole (`placed` false). Null where it kept none, or
 * no turn is given.
 * @param {Iterable<{ n: number, marks: KeptMarks | null | undefined }>} turns  the newest first
 * @param {readonly string[] | null | undefined} kept
 * @returns {{ turn: number, cutAfter: string | null, placed: boolean } | null}
 */
export function placeKeptIn(turns, kept) {
  if (!kept?.[0]) return null;
  /** @type {number | null} */
  let newest = null;
  for (const t of turns) {
    newest ??= t.n;
    const at = placeKept(t.marks, kept);
    if (at?.placed) return { turn: t.n, ...at };
  }
  return newest == null ? null : { turn: newest, cutAfter: null, placed: false };
}

/**
 * The marks of one turn's messages in Claude's own conversation (`KeptMarks`), as its raw stream or its transcript says
 * them (`heard`): the main thread's, a message marked by the newest call of the model calls before the one it is of —
 * an assistant message's own, a result's or the person's words' the newest model call's — so a kept call, its results
 * and what follows stay in Filament's copy. A turn's alone: nothing of an earlier turn's places a cut in this one.
 * `cutOf` reads a compaction's `kept` (`placeKept`); `ends` gives the marks of the newest `KEPT_ENDS` messages, for the
 * turn's record; `all` every mark, for a reader that holds the turn's whole (an import's).
 */
export function createKeptMarks() {
  /** @type {KeptMarks} */
  const marks = [];
  /** The model call the newest assistant message is of, and the calls it made. */
  let model = { id: "", calls: /** @type {string[]} */ ([]) };
  /** @type {string | null} */
  let after = null;
  return {
    /** One of Claude's messages: a raw one, or a line of its transcript. @param {any} m */
    heard(m) {
      if ((m?.type !== "assistant" && m?.type !== "user") || m.parent_tool_use_id || typeof m.uuid !== "string" || !m.uuid) return;
      if (m.type === "assistant") {
        // Claude sends a model call's blocks one message each, under the call's id.
        const id = String(m.message?.id || m.uuid);
        if (id !== model.id) {
          after = model.calls.at(-1) ?? after;
          model = { id, calls: [] };
        }
        for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b?.type === "tool_use" && b.id) model.calls.push(String(b.id));
      }
      const newest = marks.at(-1);
      if (newest && newest.after === after) newest.uuids.push(m.uuid);
      else marks.push({ after, uuids: [m.uuid] });
    },
    /** @param {readonly string[] | null | undefined} kept */
    cutOf: (kept) => placeKept(marks, kept),
    /** @returns {KeptMarks} */
    all: () => marks,
    /** @returns {KeptMarks} */
    ends() {
      /** @type {KeptMarks} */
      const out = [];
      let room = KEPT_ENDS;
      for (let i = marks.length - 1; i >= 0 && room > 0; i--) {
        const uuids = marks[i].uuids.slice(-room);
        out.unshift({ after: marks[i].after, uuids });
        room -= uuids.length;
      }
      return out;
    },
  };
}
