// @ts-check
// The person's settings, saved agents and skills kept the same on all their own machines (Settings › Machines, "The same
// on your machines"), as their memories are (memory-sync.js). Each says to the others what its words come to
// (services/same-ledger.js); one that hears another sum asks for the words, then for the things whose word is newer
// there, and takes those. A deletion travels as a word too. Nothing that stood differently on each before they met is
// written over: it is listed, and the person picks (`use`), or changes it anywhere, which is the newer word.
//
// Where each kind is read and written is its source's (same-sources.js): settings, agents, skills.
import { hashOf, wordOf, THINGS_MOST } from "../services/same-ledger.js";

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

/** @typedef {import("../services/same-ledger.js").Word} Word */
/**
 * One kind of thing. `of`: whether a key is of it; `read`: each thing here by its key; `take`: those another machine has
 * otherwise written here (`value` undefined: deleted there), and why any could not be; `compare`: how two of one key
 * differ, in words; `emptied`: whether one that is not there was put back on purpose, rather than lost.
 * @typedef {{ of: (key: string) => boolean, read: () => Map<string, any> | Promise<Map<string, any>>,
 *   take: (list: { key: string, value: any }[], ask: (q: Record<string, unknown>) => Promise<any>) => Promise<Map<string, string>>,
 *   compare: (key: string, here: any, there: any) => { kind: string, name: string, here: string, there: string },
 *   emptied: (key: string) => boolean, answer?: (q: any) => any }} Source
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
  /** What each said its words come to, and what each has taken in of this one's. @type {Map<string, string>} */
  const heads = new Map(), took = new Map();
  /** What of each was gone through whole. @type {Map<string, string>} */
  const done = new Map();
  /** How each was asked last. @type {Map<string, { at: number, words: string, off?: boolean }>} */
  const last = new Map();
  /** What stands differently on each since before they met. @type {Map<string, Map<string, { word: Word, value: any }>>} */
  const differs = new Map();
  /** What of another's could not be taken here, and why. @type {Map<string, { h: string, why: string, at: number, mark: string }>} */
  const left = new Map();
  /** Those asked now. @type {Map<string, Promise<void>>} */
  const asking = new Map();
  /** Those of the sources looked at since Filament started. @type {Set<Source>} */
  const seen = new Set();
  let stopped = false, shares = false, was = on(), lookedAt = 0;
  // Switched off while Filament was not running.
  if (!was && ledger.begun()) ledger.end();
  /** @type {Promise<unknown>} */
  let turn = Promise.resolve();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let told = 0;

  /** One thing after another: a look at the things here never falls between their being taken and that being kept. @template T @param {() => Promise<T>} act @returns {Promise<T>} */
  const inTurn = (act) => {
    const p = turn.then(act);
    turn = p.catch(() => {});
    return p;
  };
  /** @param {string} key */
  const sourceOf = (key) => sources.find((s) => s.of(key));

  /** The things here now against what was agreed. @returns {Promise<boolean>} whether this machine says something new */
  const see = async () => {
    lookedAt = now();
    /** @type {Map<string, string>} */
    const things = new Map();
    /** @type {Set<Source>} */
    const read = new Set();
    for (const s of sources)
      try {
        for (const [key, v] of await s.read()) things.set(key, hashOf(v));
        read.add(s);
      } catch (/** @type {any} */ e) {
        log("warn", `the same on your machines: some of what is here could not be read (${e?.message || e})`);
      }
    // The first look after a start tells a change made meanwhile, but no choice in what is not there: the file may be another.
    const moved = ledger.see(things, { of: (key) => read.has(/** @type {Source} */ (sourceOf(key))), emptied: (key) => sources.some((s) => s.of(key) && seen.has(s) && s.emptied(key)) });
    for (const s of read) seen.add(s);
    return moved;
  };
  /** @type {Promise<unknown> | null} */
  let beginning = null;
  /** One of the person's machines is met: the first time, what stands here is taken down as it is. @param {string} mark */
  const meet = async (mark) => {
    if (!ledger.begun()) await (beginning ??= see().finally(() => (beginning = null)));
    ledger.meet(mark);
  };

  /** What another of the person's machines asks. @param {any} q @param {string} mark */
  const answer = async (q, mark) => {
    if (!on()) return { off: true, why: KEPT };
    if (typeof q?.took === "string") {
      took.set(mark, q.took.slice(0, 80));
      changed();
      return {};
    }
    if (q?.list) {
      await meet(mark);
      return { head: ledger.head(), words: ledger.words() };
    }
    if (Array.isArray(q?.get)) {
      /** @type {Record<string, any>} */
      const things = {};
      const keys = new Set(q.get.slice(0, GET_MOST).map(String));
      for (const s of sources) if ([...keys].some(s.of)) for (const [key, v] of await s.read()) if (keys.has(key)) things[key] = v;
      return { things };
    }
    const says = sources.map((s) => s.answer?.(q)).find((x) => x);
    return says ? await says : { why: "it was asked what this Filament does not know: update it" };
  };

  /** One of them asked, and what it answered. @param {string} mark @param {Record<string, unknown>} q */
  const asks = async (mark, q) => {
    const r = await ask(mark, q);
    if (r?.off) throw Object.assign(new Error(String(r.why || KEPT).slice(0, 200)), { off: true });
    if (!r || r.why) throw new Error(String(r?.why || "its Filament is older and shares no settings yet: update it").slice(0, 200));
    if (!on() || !peer(mark) || stopped) throw Object.assign(new Error("it was switched off meanwhile"), { off: true });
    return r;
  };

  /** What one machine has newer than this one, asked for and taken. @param {string} mark */
  const pull = async (mark) => {
    await meet(mark);
    if (await see()) moved();
    const list = await asks(mark, { list: true });
    /** @type {{ key: string, word: Word }[]} */
    const due = [], alike = [], other = [];
    for (const [key, w] of Object.entries(list.words && typeof list.words === "object" ? list.words : {}).slice(0, THINGS_MOST)) {
      const word = wordOf(w);
      if (!word || !sourceOf(key)) continue;
      const is = ledger.weigh(mark, key, word), not = left.get(key);
      if (is === "same") {
        if (word.h) alike.push({ key, word });
      } else if (is === "differs") other.push({ key, word });
      else if (is === "take" && !(not?.h === word.h && now() - not.at < LEFT_MS)) due.push({ key, word });
    }
    ledger.agree(alike);
    /** @type {Record<string, any>} */
    const things = {};
    const wanted = [...due, ...other].filter((x) => x.word.h).map((x) => x.key);
    for (let i = 0; i < wanted.length; i += GET_MOST) Object.assign(things, (await asks(mark, { get: wanted.slice(i, i + GET_MOST) })).things);
    // One changed there since it was listed is left for the word that follows.
    const came = (/** @type {{ key: string, word: Word }} */ x) => !x.word.h || (Object.hasOwn(things, x.key) && hashOf(things[x.key]) === x.word.h);
    differs.set(mark, new Map(other.filter(came).map((x) => [x.key, { word: x.word, value: things[x.key] }])));
    const ready = due.filter(came);
    let n = 0;
    for (const s of sources) {
      const its = ready.filter((x) => s.of(x.key));
      if (!its.length) continue;
      const not = await s.take(its.map((x) => ({ key: x.key, value: x.word.h ? things[x.key] : undefined })), (q) => asks(mark, q));
      const here = await s.read();
      const taken = its.filter((x) => !not.has(x.key));
      ledger.agree(taken.map((x) => ({ ...x, ...(x.word.h ? { as: here.has(x.key) ? hashOf(here.get(x.key)) : "" } : {}) })));
      for (const x of its) {
        const why = not.get(x.key);
        if (why === undefined) left.delete(x.key);
        else {
          if (left.get(x.key)?.why !== why) log("warn", `${peer(mark)}'s ${s.compare(x.key, null, null).name} was not taken here: ${why}`);
          left.set(x.key, { h: x.word.h, why, at: now(), mark });
        }
      }
      n += taken.length;
    }
    done.set(mark, String(list.head));
    if (n) {
      log("info", `${n} of ${peer(mark)}'s settings, agents and skills taken here`);
      moved();
    }
    await asks(mark, { took: String(list.head) });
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
          if (heads.get(mark) === said) heads.set(mark, String(done.get(mark)));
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
  /** The things here are looked at again, once those changing now are done: a person with one machine is never looked at. */
  let looking = false;
  const look = () => {
    if (stopped || looking || !on() || !ledger.begun()) return;
    looking = true;
    void inTurn(async () => {
      looking = false;
      if (!stopped && on() && ledger.begun() && (await see())) moved();
    }).catch((/** @type {any} */ e) => log("warn", `the same on your machines: ${e?.message || e}`));
  };

  /** What stands differently, a line for each thing: here, and on each machine. */
  const differing = async () => {
    /** @type {Map<string, any>} */
    const here = new Map();
    const keys = new Set([...differs].flatMap(([mark, m]) => (peer(mark) ? [...m.keys()] : [])));
    if (!keys.size) return [];
    for (const s of sources) if ([...keys].some(s.of)) for (const [k, v] of await s.read()) if (keys.has(k)) here.set(k, v);
    return [...keys].sort().flatMap((key) => {
      const s = sourceOf(key);
      const word = ledger.words()[key];
      const others = [...differs].flatMap(([mark, m]) => {
        const it = m.get(key);
        return it && peer(mark) && word?.h && word.h !== it.word.h && ledger.weigh(mark, key, it.word) === "differs" ? [{ mark, value: it.value }] : [];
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
      return { head: ledger.begun() ? ledger.head() : "", took: done.get(mark) ?? "" };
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
      if (typeof said.took === "string") took.set(mark, said.took.slice(0, 80));
      if (on() && done.get(mark) !== heads.get(mark)) void catchUp(mark);
    },
    answer,
    look,
    /** A thing was deleted here by the person: that is its word. @param {string} key */
    deleted(key) {
      if (!on() || !ledger.begun()) return;
      ledger.deleted(key);
      look();
    },
    /** The person's machines are others: one gone is heard from the start should it come again. */
    machines() {
      if (stopped) return;
      for (const mark of new Set([...heads.keys(), ...last.keys()])) if (!peer(mark)) for (const m of [heads, took, done, last, differs]) m.delete(mark);
      ledger.keepOnly((mark) => !!peer(mark));
    },
    /** Its switch moved: off, what was agreed is let go, and on again they meet anew; the others hear. */
    turned() {
      const is = on();
      if (is === was) return;
      was = is;
      if (!is) {
        ledger.end();
        for (const m of [done, took, differs, left]) m.clear();
      } else for (const mark of heads.keys()) void catchUp(mark);
      if (is || shares) moved();
    },
    /** How it stands with one. @param {string} mark */
    standing: (mark) => ({
      ...(last.get(mark) ?? {}),
      ...(asking.has(mark) ? { asking: true } : {}),
      ...(on() && ledger.begun() && heads.has(mark) && done.get(mark) === heads.get(mark) && took.get(mark) === ledger.head() ? { same: true } : {}),
    }),
    /** Why this machine keeps its own ("" while it shares), how many things stand differently, and what could not be taken. */
    here: () => ({
      kept: kept(),
      differs: new Set([...differs].flatMap(([mark, m]) => (peer(mark) ? [...m].filter(([key, it]) => ledger.words()[key]?.h && ledger.weigh(mark, key, it.word) === "differs").map(([key]) => key) : []))).size,
      left: [...left].filter(([, x]) => peer(x.mark)).map(([key, x]) => ({ name: sourceOf(key)?.compare(key, null, null).name ?? key, why: x.why, machine: peer(x.mark) ?? "" })),
    }),
    differing,
    /**
     * The person picked whose stands, for each of these things: this machine's (`mark` null) or another's. It is a word
     * of now, so every machine takes it. @param {string[]} keys @param {string | null} mark @returns {Promise<{ used: number, not: { key: string, why: string }[] }>}
     */
    use: (keys, mark) =>
      inTurn(async () => {
        /** @type {{ key: string, why: string }[]} */
        const not = [];
        const its = mark === null ? new Set([...differs.values()].flatMap((m) => [...m.keys()])) : differs.get(mark);
        const asked = keys.filter((key) => its?.has(key));
        if (mark === null) ledger.pick(asked);
        else {
          for (const s of sources) {
            const list = asked.filter(s.of).map((key) => ({ key, value: differs.get(mark)?.get(key)?.value }));
            if (list.length) for (const [key, why] of await s.take(list, (q) => asks(mark, q))) not.push({ key, why });
          }
          await see();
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
      await Promise.all(asking.values());
    },
  };
}
