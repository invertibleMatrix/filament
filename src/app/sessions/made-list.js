// @ts-check
// What a chat made and what its agent looked at, over all of its turns: the line over the message box and the two lists
// it opens (ui/harness/conversation/seen-line.js), and `filament chats made`. Made: every artifact the chat's agents
// published, by the artifact store, and every picture they drew, by the turn that lists it. Looked at: the pictures
// their calls handed them, by the logs of the runs that answered each turn (services/run-seen.js), grouped under the
// message the person sent — so what a turn Filament began looked at stands with the message it goes on from.
//
// What the person closed goes off the list, never out of Filament: the chat keeps, for each thing closed, how far it had
// come (`at`), so one that changes after stands in the list again, as news — and, in `seen`, the newest thing made as the
// list was last looked at: both in its meta, under `madeList`. Every time is the thing's own, as Filament kept it, and
// none is a page's clock.

/**
 * A thing the chat made. `key` names it in the marks; `turn`: the turn it was made in, null where none of the chat's holds
 * it now; `helper` and `exchange`: the helper that made it; `call`: its agent's call; `visual`: the picture of the chat
 * the person kept as it, whose card is where it was made.
 * @typedef {{ kind: "artifact", key: string, name: string, title: string, icon: string, type: string, v: number, at: number,
 *   turn: number | null, call: string | null, visual: string | null, helper: string | null, exchange: number | null, closed?: true, fresh?: true }} MadeArtifact
 * @typedef {{ kind: "picture", key: string, id: string, title: string, at: number, turn: number | null, own: boolean,
 *   helper: string | null, exchange: number | null, closed?: true, fresh?: true }} MadePicture  `own`: the chat itself lists it, no turn
 * @typedef {{ key: string, turn: number, at: number, pictures: import("../../services/run-seen.js").Seen[], gone: number, closed?: true }} LookedAt
 *   the pictures looked at for one message, in the order they were: each once, where it was looked at last. `gone`: how
 *   many more Filament no longer keeps
 */

/**
 * @param {{ archive: () => any, artifacts: import("../../services/artifacts.js").ArtifactStore | null,
 *   runs: { seenIn: (runId: string) => Promise<import("../../services/run-seen.js").Seen[]>, imagesKept: (refs: readonly string[]) => Promise<Set<string>> } | null,
 *   told: (chainId: string) => void }} o  `told`: a chat's marks were written, for its other windows
 */
export function createMadeList({ archive, artifacts, runs, told }) {
  /**
   * Every picture the chat's agents drew, by the turn that lists it, null for one the chat itself lists.
   * @param {string} id @param {any[]} turns  @returns {{ v: any, turn: any }[]}
   */
  const drawnIn = (id, turns) => [
    ...turns.flatMap((t) => t.visuals.map((/** @type {any} */ v) => ({ v, turn: t }))),
    ...(archive().metaOf(id, ["visuals"])?.visuals ?? []).map((/** @type {any} */ v) => ({ v, turn: null })),
  ].filter((d) => d.v?.id);
  /** The helper a version or a picture is by, and which of its exchanges. @param {any} by @param {any} exchange */
  const helperOf = (by, exchange) => (by ? { helper: String(by), exchange: Number(exchange) || 0 } : { helper: null, exchange: null });
  /** @param {any} v */
  const pictureKey = (v) => `picture:${v.by ? `${v.by}:${Number(v.exchange) || 0}:` : ""}${v.id}`;

  /** @param {string} id @param {any[]} turns @returns {(MadeArtifact | MadePicture)[]} */
  const madeBy = (id, turns) => {
    const drawn = drawnIn(id, turns);
    /** A turn's number, null where it was rewound or is none. @param {any} t */
    const numberOf = (t) => (t && !t.rewound ? t.n : null);
    /** The turn a version was published in: a version kept before it said so, the turn its time falls in. @param {import("../../services/artifacts.js").Version} v */
    const turnOf = (v) => numberOf(v.by.turn ? turns.find((t) => t.n === v.by.turn) : turns.findLast((t) => t.startedAt <= v.at));
    /** The pictures the person kept as an artifact: one thing, listed as that. @type {Set<string>} */
    const keptAs = new Set();
    /** @type {(MadeArtifact | MadePicture)[]} */
    const made = [];
    for (const a of artifacts?.madeBy(id) ?? []) {
      const last = /** @type {import("../../services/artifacts.js").Version} */ (a.made.at(-1));
      for (const v of a.made) if (v.by.visual) keptAs.add(String(v.by.visual));
      const from = last.by.visual ? drawn.find((d) => String(d.v.id) === last.by.visual) : null;
      made.push({
        kind: "artifact", key: `artifact:${a.name}`, name: a.name, title: a.title, icon: a.icon, type: a.type, v: a.v, at: last.at,
        turn: last.by.visual ? numberOf(from?.turn) : turnOf(last), call: last.by.call ? String(last.by.call) : null, visual: last.by.visual ? String(last.by.visual) : null,
        ...(from ? helperOf(from.v.by, from.v.exchange) : helperOf(last.by.helper, last.by.exchange)),
      });
    }
    for (const { v, turn } of drawn) {
      if (turn?.rewound || keptAs.has(String(v.id))) continue;
      made.push({ kind: "picture", key: pictureKey(v), id: String(v.id), title: String(v.title || "A picture"), at: Number(v.at) || 0, turn: numberOf(turn), own: !turn, ...helperOf(v.by, v.exchange) });
    }
    return made.sort((x, y) => y.at - x.at);
  };

  /**
   * The keys the marks may name: whatever the chat still has, shown now or not — a turn rewound may come back, and the
   * pictures looked at for one stay on the machine that kept them while the chat is on another.
   * @param {string} id @param {any[]} turns
   */
  const keysOf = (id, turns) => new Set([
    ...turns.map((t) => `turn:${t.n}`),
    ...drawnIn(id, turns).map((d) => pictureKey(d.v)),
    ...(artifacts?.madeBy(id) ?? []).map((a) => `artifact:${a.name}`),
  ]);

  /** @param {any[]} turns @returns {Promise<LookedAt[]>} */
  const lookedAt = async (turns) => {
    if (!runs) return [];
    /** @type {Map<number, import("../../services/run-seen.js").Seen[]>} */
    const groups = new Map();
    let under = null;
    for (const t of turns) {
      if (t.rewound) continue;
      if (t.person || under === null) under = t.n;
      for (const run of t.runs) {
        const seen = await runs.seenIn(run);
        if (seen.length) groups.set(under, [...(groups.get(under) ?? []), ...seen]);
      }
    }
    const kept = await runs.imagesKept([...groups.values()].flat().map((p) => p.ref));
    return [...groups]
      .map(([turn, all]) => {
        /** Each once, where it was looked at last. @type {Map<string, import("../../services/run-seen.js").Seen>} */
        const once = new Map();
        for (const p of all) {
          once.delete(p.ref);
          once.set(p.ref, p);
        }
        const pictures = [...once.values()].filter((p) => kept.has(p.ref));
        return { key: `turn:${turn}`, turn, at: Math.max(...all.map((p) => p.at)), pictures, gone: once.size - pictures.length };
      })
      .filter((g) => g.pictures.length)
      .reverse();
  };

  /** @param {string} id @returns {any[]} */
  const turnsOf = (id) => {
    if (!archive()?.chainHead(id)) throw Object.assign(new Error("no such session"), { status: 404 });
    return archive().turnsMade(id);
  };

  /**
   * The chat's two lists, newest first, what the person closed among them (`closed`); `fresh`: made by its agents since
   * the list was last looked at — where it never was, by the newest message on.
   * @param {string} chainId
   * @returns {Promise<{ made: (MadeArtifact | MadePicture)[], looked: LookedAt[] }>}
   */
  const read = async (chainId) => {
    const id = String(chainId);
    const turns = turnsOf(id);
    const looked = await lookedAt(turns);
    // The marks and what was made read together, after the last wait: what one write changed is all here or not at all.
    const marks = archive().metaOf(id, ["madeList"])?.madeList ?? {};
    const seen = typeof marks.seen === "number" ? marks.seen : (turns.findLast((/** @type {any} */ t) => t.person && !t.rewound)?.startedAt ?? 0) - 1;
    /** @template {{ key: string, at: number }} T @param {T} x @returns {T} */
    const marked = (x) => (x.at <= (marks.closed?.[x.key] ?? -1) ? { ...x, closed: true } : x);
    return { made: madeBy(id, turns).map((x) => marked(x.at > seen && !(x.kind === "artifact" && x.visual) ? { ...x, fresh: true } : x)), looked: looked.map(marked) };
  };

  /**
   * The person's marks on the lists: things closed, each as far as the page had it (`at`); things put back; and the list
   * of what was made looked at, up to the newest thing in it (`seen`). → the lists as they stand then.
   * @param {string} chainId @param {{ close?: unknown, open?: unknown, seen?: unknown }} change
   */
  const mark = async (chainId, change) => {
    const id = String(chainId);
    /** @type {{ key: string, at: number }[]} */
    const close = [];
    for (const c of Array.isArray(change?.close) ? change.close : [])
      if (typeof c?.key === "string" && Number.isFinite(c.at)) close.push({ key: c.key, at: c.at });
      else throw Object.assign(new Error("close takes a list of { key, at }, each a thing of the list as it was read"), { status: 400 });
    if (change?.open !== undefined && !(Array.isArray(change.open) && change.open.every((k) => typeof k === "string"))) throw Object.assign(new Error("open takes a list of keys"), { status: 400 });
    if (change?.seen !== undefined && !Number.isFinite(change.seen)) throw Object.assign(new Error("seen takes a time"), { status: 400 });
    const open = /** @type {string[]} */ (change?.open ?? []);
    const there = keysOf(id, turnsOf(id));
    /** Whether a mark kept is still one of something the chat has: an artifact that cannot be read now is there. @param {string} k */
    const stands = (k) => there.has(k) || (k.startsWith("artifact:") && (!artifacts || artifacts.broken(k.slice("artifact:".length))));
    let wrote = false;
    archive().updateMeta(id, (/** @type {any} */ meta) => {
      const was = meta.madeList ?? {};
      // Only what the chat has is kept a mark of: one whose artifact was deleted goes.
      const closed = Object.fromEntries(Object.entries(was.closed ?? {}).filter(([k]) => stands(k) && !open.includes(k)));
      for (const c of close) if (there.has(c.key)) closed[c.key] = Math.max(c.at, closed[c.key] ?? 0);
      const seen = change.seen === undefined ? was.seen : Math.max(Number(change.seen), was.seen ?? 0);
      const next = { ...(Object.keys(closed).length ? { closed } : {}), ...(seen === undefined ? {} : { seen }) };
      if (JSON.stringify(next) === JSON.stringify(was)) return;
      meta.madeList = next;
      wrote = true;
    }, ["madeList"]);
    if (wrote) told(id);
    return read(id);
  };

  return { read, mark };
}
