// @ts-check
// The person's settings, saved agents and skills kept the same on all their own machines (Settings › Machines, "The same
// on your machines"), as their memories are (memory-sync.js). Each says to the others what its words come to
// (services/same-ledger.js); one that hears another sum asks for the words, then for the things whose word is newer
// there, and takes those. A deletion travels as a word too. Nothing that stood differently on each before they met is
// written over: it is listed, and the person picks (`use`), or changes it anywhere, which is the newer word.
//
// Where each kind is read and written is its source's (same-sources.js): settings, agents, skills.
import { hashOf, livesOf, wordOf, THINGS_MOST } from "../services/same-ledger.js";

/** How long a change here waits for the ones that follow it, and how often the others are told at most. */
const QUIET_MS = 3000;
const TELL_MS = 15_000;
/** How often things a program may change behind Filament's back (a skill's files) are looked at again, at most. */
const AGAIN_MS = 10 * 60_000;
/** A thing that could not be taken here is asked for again after this long, or once its word is another. */
const LEFT_MS = 60 * 60_000;
/** How many things are asked for at once. */
const GET_MOST = 40;
const KEPT = "it keeps its own";

/** The most of one answer: what is left of it is asked for again (a machine's answer is cut at services/group/entry.js `ANSWER_MOST`). */
const SAID_MOST = 1024 * 1024;

/** @typedef {import("../services/same-ledger.js").Word} Word */
/** One that is here, and cannot be told of or written over now: why. */
export class Held {
  /** @param {string} why */
  constructor(why) {
    this.why = why;
  }
}
/**
 * What came of taking: why any could not be (`not`); what each now is here, as a hash ("" for one not there); and those
 * changed here as they came (`again`), which are weighed anew.
 * @typedef {{ not: Map<string, string>, as: Map<string, string>, again?: Set<string> }} Taken
 */
/**
 * One kind of thing. `of`: whether a key is of it; `parts`, `part`: what it looks at, and which of those a key is of;
 * `read`: each thing here by its key, or those named alone; `take`: those another machine has otherwise written here
 * (`value` undefined: deleted there), `here` what `read` last said; `slow`: each is taken by itself, as its files are
 * brought; `compare`: how two of one key differ, in words; `emptied`: whether one that is not there was put back on
 * purpose, rather than lost, and for which machines (same-ledger.js `see`); `at`: when one was changed, where its files say.
 * @typedef {{ name: string, of: (key: string) => boolean, parts: readonly string[], part: (key: string) => string, slow?: boolean,
 *   read: (keys?: Set<string>) => Map<string, any> | Promise<Map<string, any>>,
 *   take: (list: { key: string, value: any }[], ask: (q: Record<string, unknown>) => Promise<any>, here: Map<string, any>) => Promise<Taken>,
 *   compare: (key: string, here: any, there: any) => { kind: string, name: string, here: string, there: string },
 *   emptied: (key: string) => "" | "here" | "all", at?: (key: string) => number | undefined, answer?: (q: any) => any }} Source
 */

/**
 * @param {{
 *   ledger: ReturnType<typeof import("../services/same-ledger.js").createSameLedger>, sources: Source[], kept: () => string,
 *   peer: (mark: string) => string | null, ask: (mark: string, q: Record<string, unknown>) => Promise<any>, tell: () => void,
 *   changed?: () => void, log?: (level: string, msg: string) => void, now?: () => number, quietMs?: number, tellMs?: number }} o
 *   `kept`: why this machine keeps its own, "" while it shares; `peer`: the name of one of the person's own machines by its
 *   mark, null for any other; `ask`: one of them asked now; `tell`: the others are told where this one stands; `changed`:
 *   how it stands with one is another now
 */
export function createSameSync({ ledger, sources, kept, peer, ask, tell, changed = () => {}, log = () => {}, now = Date.now, quietMs = QUIET_MS, tellMs = TELL_MS }) {
  const on = () => kept() === "";
  /** What each said its words come to; what each has taken in of this one's, and how many things it could not. @type {Map<string, string>} */
  const heads = new Map(), took = new Map();
  /** @type {Map<string, number>} */
  const refused = new Map();
  /** What of each was gone through whole. @type {Map<string, string>} */
  const done = new Map();
  /** How each was asked last. @type {Map<string, { at: number, words: string, off?: boolean }>} */
  const last = new Map();
  /** What stands differently on each since before they met. @type {Map<string, Map<string, { word: Word, value: any }>>} */
  const differs = new Map();
  /** What of another's could not be taken here, and why, by its mark and key; `gone`: it was another there as it was asked for. @type {Map<string, { key: string, h: string, why: string, at: number, mark: string, gone?: boolean }>} */
  const left = new Map();
  const leftKey = (/** @type {string} */ mark, /** @type {string} */ key) => `${mark}\n${key}`;
  /** What is here and cannot be told of, and why. @type {Map<string, string>} */
  const holds = new Map();
  /** Those asked now. @type {Map<string, Promise<void>>} */
  const asking = new Map();
  /** Those of the sources looked at since Filament started, and those to be looked at again. @type {Set<Source>} */
  const seen = new Set(), pending = new Set();
  /** What was deleted or taken since each read now under way began: its answer on those is old. @type {Set<Set<string>>} */
  const reads = new Set();
  /** What is deleted here now as another machine says. @type {Set<string>} */
  const taking = new Set();
  let stopped = false, shares = false, was = on(), lookedAt = 0;
  // Switched off while Filament was not running.
  if (!was && ledger.begun()) ledger.end();
  /** @type {Promise<unknown>} */
  let turn = Promise.resolve();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let told = 0;

  /** One machine asked after another; the looks at what is here, and what the person picks, wait for none of it. @template T @param {() => Promise<T>} act @returns {Promise<T>} */
  const inTurn = (act) => {
    const p = turn.then(act);
    turn = p.catch(() => {});
    return p;
  };
  /** @param {string} key */
  const moves = (key) => {
    for (const since of reads) since.add(key);
  };
  /** @param {string} key */
  const sourceOf = (key) => sources.find((s) => s.of(key));
  /** @param {string} mark */
  const leftOf = (mark) => [...left.values()].filter((x) => x.mark === mark);

  /**
   * What a source has here now, whole or those named, noted against what was agreed. Read at once where it can be:
   * then nothing runs between the look and what its caller does next. @param {Source} s @param {Set<string>} [keys]
   * @returns {{ here: Map<string, any>, moved: boolean } | Promise<{ here: Map<string, any>, moved: boolean }>}
   */
  const looks = (s, keys) => {
    /** @type {Set<string>} */
    const since = new Set();
    const read = s.read(keys);
    if (!(read instanceof Promise)) return { here: read, moved: note(s, read, since, keys) };
    reads.add(since);
    return read.finally(() => reads.delete(since)).then((here) => ({ here, moved: note(s, here, since, keys) }));
  };
  /** @param {Source} s @param {Map<string, any>} here @param {Set<string>} since  those moved as it was read @param {Set<string>} [keys] */
  const note = (s, here, since, keys) => {
    /** @type {Map<string, string>} */
    const things = new Map();
    const held = new Set();
    const of = (/** @type {string} */ key) => s.of(key) && !since.has(key) && (!keys || keys.has(key));
    for (const key of [...holds.keys()]) if (of(key) && !(here.get(key) instanceof Held)) holds.delete(key);
    for (const [key, v] of here)
      if (!of(key)) continue;
      else if (v instanceof Held) held.add(key), holds.set(key, v.why);
      else things.set(key, hashOf(v));
    if (!on()) return false;
    // The first look after a start tells a change made meanwhile, but no choice in what is not there: the file may be another.
    const { moved, lost } = ledger.see(things, { held, of, part: s.part, parts: keys ? [] : s.parts, emptied: (key) => (seen.has(s) ? s.emptied(key) : ""), at: s.at });
    if (!keys) seen.add(s);
    // What went missing here is heard again from whoever has it, though they say nothing new.
    if (lost) done.clear();
    if (moved) openTo();
    return moved;
  };
  /** One that stood differently and is gone here now, deleted or put back: the other's is taken, though it says nothing new. */
  const openTo = () => {
    for (const [mark, m] of differs) if ([...m].some(([key, it]) => ledger.weigh(key, it.word) === "take")) done.delete(mark);
  };
  /** The things here now against what was agreed. @param {Iterable<Source>} [which] @returns {Promise<boolean>} whether this machine says something new */
  const see = async (which) => {
    if (!which) lookedAt = now();
    let moved = false;
    for (const s of which ?? sources)
      try {
        if ((await looks(s)).moved) moved = true;
      } catch (/** @type {any} */ e) {
        log("warn", `the same on your machines: some of what is here could not be read (${e?.message || e})`);
      }
    return moved;
  };
  /** @type {Promise<unknown> | null} */
  let beginning = null;
  /** One of the person's machines is met: the first time, what stands here is taken down as it is. @param {string} mark */
  const meet = async (mark) => {
    if (!ledger.begun()) await (beginning ??= see().finally(() => (beginning = null)));
    if (on()) ledger.meet(mark);
  };

  /** What another of the person's machines asks. @param {any} q @param {string} mark */
  const answer = async (q, mark) => {
    if (!on()) return { off: true, why: KEPT };
    if (typeof q?.took === "string") {
      hearsTook(mark, q);
      changed();
      return {};
    }
    if (q?.list) {
      await meet(mark);
      return on() ? { head: ledger.head(), lives: ledger.lives(), words: ledger.told() } : { off: true, why: KEPT };
    }
    if (Array.isArray(q?.get)) {
      /** @type {Record<string, any>} */
      const things = {};
      const keys = new Set(q.get.slice(0, GET_MOST).map(String));
      let size = 0;
      for (const s of sources) {
        const its = new Set([...keys].filter(s.of));
        if (its.size)
          for (const [key, v] of await s.read(its)) {
            if (!keys.has(key) || v instanceof Held) continue;
            const more = JSON.stringify(v).length + key.length;
            if (size && size + more > SAID_MOST) return { things, more: true };
            size += more;
            things[key] = v;
          }
      }
      return { things };
    }
    const says = sources.map((s) => s.answer?.(q)).find((x) => x);
    return says ? await says : { why: "it was asked what this Filament does not know: update it" };
  };
  /** How far one has taken in this machine's things. @param {string} mark @param {any} said */
  const hearsTook = (mark, said) => {
    took.set(mark, said.took.slice(0, 80));
    refused.set(mark, Number.isSafeInteger(said.left) && said.left > 0 ? said.left : 0);
  };

  /** One of them asked, and what it answered. @param {string} mark @param {Record<string, unknown>} q */
  const asks = async (mark, q) => {
    const era = ledger.era();
    const r = await ask(mark, q);
    if (r?.off) throw Object.assign(new Error(String(r.why || KEPT).slice(0, 200)), { off: true });
    if (!r || r.why) throw new Error(String(r?.why || "its Filament is older and shares no settings yet: update it").slice(0, 200));
    still(mark, era);
    return r;
  };
  /** Nothing is taken once this machine keeps its own, or began anew since it asked. @param {string} mark @param {number} era */
  const still = (mark, era) => {
    if (!on() || !peer(mark) || stopped || ledger.era() !== era) throw Object.assign(new Error("it was switched off meanwhile"), { off: true });
  };

  /**
   * Things of another machine's written here. What the person changed here as they came is this machine's word, and is
   * weighed again first; `picked`, theirs stands whatever is here. Whether any are to be weighed anew.
   * @param {string} mark @param {Source} s @param {{ key: string, word: Word, value: any }[]} list @param {{ picked?: boolean, not?: (key: string, why: string) => void }} [o]
   */
  const take = async (mark, s, list, { picked = false, not = () => {} } = {}) => {
    const era = ledger.era();
    let again = false;
    /** @param {{ key: string, word: Word }} x @param {string} why */
    const leave = (x, why) => {
      not(x.key, why);
      if (picked) return;
      const at = leftKey(mark, x.key);
      if (left.get(at)?.why !== why) log("warn", `${peer(mark)}'s ${s.compare(x.key, null, null).name} was not taken here: ${why}`);
      left.set(at, { key: x.key, h: x.word.h, why, at: now(), mark });
    };
    for (const some of s.slow ? list.map((x) => [x]) : [list]) {
      const keys = new Set(some.map((x) => x.key));
      const look = looks(s, keys);
      // Between a look that needs no wait and the writing nothing else runs.
      const { here, moved: is } = look instanceof Promise ? await look : look;
      still(mark, era);
      if (is) moved();
      const due = some.filter((x) => {
        const v = here.get(x.key);
        if (v instanceof Held) return leave(x, v.why), false;
        if (picked || ledger.weigh(x.key, x.word) === "take") return true;
        return !(again = true);
      });
      if (!due.length) continue;
      ledger.expect(due);
      /** @type {{ e: any } | null} */
      let broke = null;
      for (const x of due) if (!x.word.h) taking.add(x.key);
      /** @type {Taken} */
      let got;
      try {
        got = await s.take(due.map(({ key, value }) => ({ key, value })), (q) => asks(mark, q).catch((e) => {
          broke = { e };
          throw e;
        }), here);
      } finally {
        // Its own alone: what the person picked is taken beside what another machine says.
        for (const x of due) taking.delete(x.key);
      }
      if (ledger.era() !== era) still(mark, era);
      const taken = due.filter((x) => !got.not.has(x.key) && !got.again?.has(x.key));
      ledger.agree(taken.map((x) => ({ key: x.key, word: x.word, as: got.as.get(x.key) })), { picked });
      for (const x of taken) moves(x.key);
      for (const [at, x] of left) if (taken.some((t) => t.key === x.key)) left.delete(at);
      if (taken.length) moved();
      if (taken.length && !picked) log("info", `taken from ${peer(mark)}: ${taken.length === 1 ? s.compare(taken[0].key, null, null).name : `${taken.length} ${s.name}`}`);
      if (got.again?.size) again = true;
      for (const x of due) {
        const why = got.not.get(x.key);
        if (why !== undefined && (picked || !broke)) leave(x, why);
      }
      // It could not be asked for the rest: that is no fault of the things.
      if (broke && !picked) throw /** @type {any} */ (broke).e;
    }
    return again;
  };

  /** What one machine has newer than this one, asked for and taken. @param {string} mark */
  const pull = async (mark) => {
    await meet(mark);
    if (await see()) moved();
    const era = ledger.era();
    const list = await asks(mark, { list: true });
    /** @type {{ key: string, word: Word }[]} */
    const due = [], alike = [], other = [], all = [];
    for (const [key, w] of Object.entries(list.words && typeof list.words === "object" ? list.words : {}).slice(0, THINGS_MOST)) {
      const word = wordOf(w);
      if (!word || !sourceOf(key)) continue;
      all.push({ key, word });
      const is = ledger.weigh(key, word), not = left.get(leftKey(mark, key));
      if (is !== "take") left.delete(leftKey(mark, key));
      if (is === "same") alike.push({ key, word });
      else if (is === "differs") other.push({ key, word });
      else if (is === "take" && !(not?.h === word.h && now() - not.at < LEFT_MS)) due.push({ key, word });
    }
    const says = new Set(all.map((x) => x.key));
    for (const [at, x] of left) if (x.mark === mark && !says.has(x.key)) left.delete(at);
    if (ledger.agree(alike)) moved();
    ledger.learn(all.map((x) => x.word), livesOf(list.lives));
    /** @type {Record<string, any>} */
    const things = {};
    for (let rest = [...due, ...other].filter((x) => x.word.h).map((x) => x.key); rest.length; ) {
      const some = rest.slice(0, GET_MOST), r = await asks(mark, { get: some });
      const came = some.filter((key) => Object.hasOwn(Object(r.things), key));
      for (const key of came) things[key] = r.things[key];
      // What an answer had no room for is asked for again, after those it had.
      rest = r.more && came.length ? rest.filter((key) => !came.includes(key)) : rest.slice(some.length);
    }
    still(mark, era);
    /** @param {{ key: string, word: Word }} x */
    const came = (x) => !x.word.h || (Object.hasOwn(things, x.key) && hashOf(things[x.key]) === x.word.h);
    differs.set(mark, new Map(other.filter(came).map((x) => [x.key, { word: x.word, value: things[x.key] }])));
    // One changed there since it was listed waits for the word that follows, or for the next hour.
    for (const x of due) if (!came(x)) left.set(leftKey(mark, x.key), { key: x.key, h: x.word.h, why: "it was another there as it was asked for", at: now(), mark, gone: true });
    let again = false;
    for (const s of sources) {
      const its = due.filter((x) => s.of(x.key) && came(x)).map((x) => ({ ...x, value: x.word.h ? things[x.key] : undefined }));
      if (its.length && (await take(mark, s, its))) again = true;
    }
    // What was changed here meanwhile is weighed against its words once more.
    if (again) return void done.delete(mark);
    done.set(mark, String(list.head));
    await asks(mark, { took: String(list.head), left: leftOf(mark).length });
  };

  /** One asked until nothing it says is new. @param {string} mark @returns {Promise<void>} */
  const catchUp = (mark) => {
    const had = asking.get(mark);
    if (had) return had;
    const p = inTurn(async () => {
      try {
        for (let i = 0; i < 5 && !stopped && on() && peer(mark) && heads.has(mark) && done.get(mark) !== heads.get(mark); i++) {
          const said = heads.get(mark);
          await pull(mark);
          // Its words moved on as they were read: heard again as it tells of them.
          if (done.has(mark) && heads.get(mark) === said) heads.set(mark, String(done.get(mark)));
        }
        if (heads.has(mark) && on()) last.set(mark, { at: now(), words: "" });
      } catch (/** @type {any} */ e) {
        const words = String(e?.message || e);
        if (!stopped && last.get(mark)?.words !== words && !e?.off) log("warn", `the same on your machines: ${peer(mark) ?? "another machine"}'s could not be read: ${words}`);
        last.set(mark, { at: now(), words, ...(e?.off && { off: true }) });
      } finally {
        asking.delete(mark);
        if (!stopped) changed();
      }
    });
    asking.set(mark, p);
    changed();
    return p;
  };

  /** Something here changed, or this machine shares no more: the others are told, once it is quiet. */
  const moved = () => {
    if (stopped || timer || (!on() && !shares)) return;
    timer = setTimeout(() => {
      timer = null;
      told = now();
      tell();
    }, Math.max(quietMs, told + tellMs - now()));
    timer.unref?.();
  };
  /** The things of a kind, or all, are looked at again, once those changing now are done: a person with one machine is never looked at. @param {string} [name]  a source's */
  const look = (name) => {
    if (stopped || !on() || !ledger.begun()) return;
    const waits = pending.size > 0;
    for (const s of sources) if (!name || s.name === name) pending.add(s);
    if (!waits) looking = looking.then(lookNow).catch((/** @type {any} */ e) => log("warn", `the same on your machines: ${e?.message || e}`));
  };
  /** @type {Promise<void>} */
  let looking = Promise.resolve();
  const lookNow = async () => {
    const which = [...pending];
    pending.clear();
    if (!which.length || !on() || !ledger.begun()) return;
    if (await see(which.length === sources.length ? undefined : which)) moved();
  };

  /** What stands differently, a line for each thing: here, and on each machine. */
  const differing = async () => {
    /** @type {Map<string, any>} */
    const here = new Map();
    const keys = new Set([...differs].flatMap(([mark, m]) => (peer(mark) ? [...m.keys()] : [])));
    if (!keys.size) return [];
    for (const s of sources) if ([...keys].some(s.of)) for (const [k, v] of await s.read(keys)) if (keys.has(k) && !(v instanceof Held)) here.set(k, v);
    return [...keys].sort().flatMap((key) => {
      const s = sourceOf(key);
      const word = ledger.words()[key];
      const others = [...differs].flatMap(([mark, m]) => {
        const it = m.get(key);
        return it && peer(mark) && word?.h && ledger.weigh(key, it.word) === "differs" ? [{ mark, value: it.value }] : [];
      });
      if (!s || !others.length || !here.has(key)) return [];
      const lines = others.map((o) => ({ ...s.compare(key, here.get(key), o.value), mark: o.mark }));
      return [{ key, kind: lines[0].kind, name: lines[0].name, here: lines[0].here, there: lines.map((l) => ({ mark: l.mark, machine: peer(l.mark) ?? "", words: l.there })) }];
    });
  };

  return {
    /** What this machine's words come to, for one of the person's own, and how far that one's were taken; null while it keeps its own. @param {string} mark */
    said: (mark) => {
      shares = on();
      if (!shares) return null;
      if (ledger.begun() && now() - lookedAt > AGAIN_MS) look();
      const n = leftOf(mark).length;
      return { head: ledger.begun() ? ledger.head() : "", took: done.get(mark) ?? "", ...(n ? { left: n } : {}) };
    },
    /** One of the person's own machines says what its words come to. @param {string} mark @param {any} said */
    heard(mark, said) {
      if (stopped) return;
      if (typeof said?.head !== "string") {
        heads.delete(mark);
        differs.delete(mark);
        last.set(mark, { at: now(), words: KEPT, off: true });
        return changed();
      }
      heads.set(mark, said.head.slice(0, 80));
      if (typeof said.took === "string") hearsTook(mark, said);
      // What could not be taken is tried again by and by, with nothing new said.
      if (leftOf(mark).some((x) => now() - x.at >= LEFT_MS)) done.delete(mark);
      if (on() && done.get(mark) !== heads.get(mark)) void catchUp(mark);
    },
    answer,
    look,
    /** A thing was deleted here by the person: that is its word, kept at once. @param {string} key */
    deleted(key) {
      moves(key);
      if (taking.has(key) || !on() || !ledger.begun() || !ledger.deleted(key)) return;
      openTo();
      moved();
    },
    /** The person's machines are others: one gone is heard from the start should it come again. */
    machines() {
      if (stopped) return;
      for (const mark of new Set([...heads.keys(), ...last.keys()])) if (!peer(mark)) for (const m of [heads, took, refused, done, last, differs]) m.delete(mark);
      ledger.keepOnly((mark) => !!peer(mark));
    },
    /** Its switch moved: off, what was agreed is let go, and on again they meet anew; the others hear. */
    turned() {
      const is = on();
      if (is === was) return;
      was = is;
      if (!is) {
        ledger.end();
        for (const m of [done, took, refused, differs, left]) m.clear();
      } else for (const mark of heads.keys()) void catchUp(mark);
      if (is || shares) moved();
    },
    /** How it stands with one. @param {string} mark */
    standing: (mark) => ({
      ...(last.get(mark) ?? {}),
      ...(asking.has(mark) ? { asking: true } : {}),
      ...(on() && ledger.begun() && heads.has(mark) && done.get(mark) === heads.get(mark) && took.get(mark) === ledger.head() && !refused.get(mark) ? { same: true } : {}),
      ...(refused.get(mark) ? { left: refused.get(mark) } : {}),
    }),
    /** Why this machine keeps its own ("" while it shares), how many things stand differently, and what could not be taken. */
    here: () => ({
      kept: kept(),
      differs: new Set([...differs].flatMap(([mark, m]) => (peer(mark) ? [...m].filter(([key, it]) => ledger.weigh(key, it.word) === "differs").map(([key]) => key) : []))).size,
      left: [...left.values()].filter((x) => !x.gone && peer(x.mark)).map((x) => ({ name: sourceOf(x.key)?.compare(x.key, null, null).name ?? x.key, why: x.why, machine: peer(x.mark) ?? "" })),
      held: ledger.begun() ? [...holds].map(([key, why]) => ({ name: sourceOf(key)?.compare(key, null, null).name ?? key, why })) : [],
    }),
    differing,
    /**
     * The person picked whose stands, for each of these things: this machine's (`mark` null) or another's. It is a word
     * of now, so every machine takes it. @param {string[]} keys @param {string | null} mark @returns {Promise<{ used: number, not: { key: string, why: string }[] }>}
     */
    use: (keys, mark) =>
      looking.then(async () => {
        /** @type {{ key: string, why: string }[]} */
        const not = [];
        const its = mark === null ? new Set([...differs.values()].flatMap((m) => [...m.keys()])) : differs.get(mark);
        const asked = keys.filter((key) => its?.has(key));
        if (mark === null) ledger.pick(asked);
        else
          for (const s of sources) {
            const list = asked.filter(s.of).flatMap((key) => {
              const it = differs.get(mark)?.get(key);
              return it ? [{ key, ...it }] : [];
            });
            if (list.length) await take(mark, s, list, { picked: true, not: (key, why) => void not.push({ key, why }) });
          }
        const gone = asked.filter((key) => !not.some((x) => x.key === key));
        for (const m of differs.values()) for (const key of gone) m.delete(key);
        if (gone.length) moved();
        changed();
        return { used: gone.length, not };
      }),
    /** Every one asked for what it has now, as far as it said. */
    catchUp: () => Promise.all([...heads.keys()].map(catchUp)).then(() => {}),
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      // A setting put back a moment ago is told of by what was looked at: the file alone would not say it.
      await lookNow();
      await Promise.all(asking.values());
    },
  };
}
