// @ts-check
// Who counts as the person's machine, as one Filament works it out by itself (one group of machines, 12-25). There is no
// server that decides and no first machine that must stay: each starts from what its own person said and follows what the
// machines it so comes to have signed (statements.js). Every word said is kept, and who counts is worked out from all of
// them at once, so the order they were heard in never matters. The rules, each made so that a stolen machine ends in
// fewer machines let in, never in more:
// - A machine counts while this one comes to it from its own person's word, by one that counts vouching for the next. A
//   rented one vouches for no one.
// - A removal is for good, by any machine that was ever come to, one since removed too: two that remove each other are
//   both out. What the removed one alone vouched for goes with it, but whom the remover names as staying.
// - A machine may have removed the very one this one came to it by. It counts still, where everyone else who removed that
//   one vouches for it, in some way that does not lead through the one removed: a thief's machine adds a machine, which
//   then removes the thief's, and would stand clean else.
// - A machine removed by one that counts here keeps no one, and starts anew with keys of its own (index.js).
// - A rented machine's end is each one's own to keep: past it, it counts no more.
// A person's key speaks for the machine it signs for, as the word that led to that machine names it: claimed for another
// machine, it says nothing there. Pure: no file, no clock, no network.
import { markOf } from "./keys.js";
import { textOf } from "./statements.js";

/** @typedef {import("./statements.js").Rights} Rights */
/** @typedef {import("./statements.js").Statement} Statement */
/** A key gone for good, by its mark: by whose key, whether it was lost; `left`: it went itself. @typedef {{ by: string, lost: boolean, left?: true }} Gone */
/** A machine that counts: what it is let, the keys that speak for it, and by whom it is vouched for (their marks, `SELF` for this one). @typedef {{ key: string, mark: string, persons: string[], role: import("./statements.js").Role, works: boolean, until: number | null, by: string[] }} Member */
/** @typedef {{ members: Map<string, Member>, gone: Map<string, Gone>, out: { by: string, lost: boolean } | null, heard: Statement[] }} Standing  `heard`: the words of those ever come to */
/** What this machine goes by: its key, its person's keys, what its person said and could not sign yet, every word heard. @typedef {{ self: string, persons: readonly string[], words: readonly Rights[], said: readonly Statement[] }} Known */

/** This machine itself, among those who vouch. */
export const SELF = "self";
/** A machine as one person's key speaks for it: its seat. @param {string} mark @param {string | null} person */
const seat = (mark, person) => `${mark} ${person ?? ""}`;

/** One word for a machine: the seat it leads to. @typedef {{ to: string, mark: string, rights: Rights }} Edge */

/** @param {Known} known @param {number} now @returns {Standing} */
export function standing({ self, persons, words, said }, now) {
  const me = markOf(self);
  /** The seat a word is said from: this machine's own person's is this machine. @param {{ from: string, by: string }} s */
  const saidFrom = (s) => (s.from === self && persons.includes(s.by) ? SELF : seat(markOf(s.from), s.by));
  /** Each seat's words for others. @type {Map<string, Edge[]>} */
  const edges = new Map();
  /** @param {string} by @param {Rights} r */
  const vouch = (by, r) => {
    const mark = markOf(r.key);
    if (mark === me || (r.until !== null && now >= r.until)) return;
    const list = edges.get(by) ?? [];
    edges.set(by, list);
    list.push({ to: seat(mark, r.person), mark, rights: r });
  };
  for (const r of words) vouch(SELF, r);
  for (const s of said) {
    if (s.type === "member") vouch(saidFrom(s), s);
    else if (s.type === "removal") for (const r of s.stays) vouch(saidFrom(s), r);
  }

  /**
   * The seats come to from some others. `through`: whether the way may go on through a machine.
   * @param {Iterable<string>} from @param {(mark: string) => boolean} [through] @returns {Map<string, Edge>}
   */
  const walk = (from, through = () => true) => {
    /** @type {Map<string, Edge>} */
    const at = new Map();
    const next = [...new Set(from)];
    const asked = new Set(next);
    for (let by = next.pop(); by !== undefined; by = next.pop())
      for (const e of edges.get(by) ?? []) {
        if (at.has(e.to)) continue;
        at.set(e.to, e);
        if (asked.has(e.to) || !through(e.mark)) continue;
        asked.add(e.to);
        next.push(e.to);
      }
    return at;
  };

  // Everyone ever come to, whoever is gone since: whose words are heard at all.
  const ever = walk([SELF]);
  const met = new Set([...ever.values()].map((e) => e.mark));
  /** @type {Map<string, Gone>} */
  const gone = new Map();
  /** Who removed each key. @type {Map<string, Set<string>>} */
  const removers = new Map();
  /** What each seat removed. @type {Map<string, Set<string>>} */
  const removed = new Map();
  /** @type {Extract<Statement, { type: "removal" }>[]} */
  const mine = [];
  /** @type {Statement[]} */
  const heard = [];
  for (const s of said) {
    if (s.type === "leave") {
      const mark = markOf(s.key);
      if (mark === me || !met.has(mark)) continue;
      heard.push(s);
      if (!gone.has(mark)) gone.set(mark, { by: s.key, lost: false, left: true });
      continue;
    }
    const by = saidFrom(s);
    if (by !== SELF && !ever.has(by)) continue;
    heard.push(s);
    if (s.type !== "removal") continue;
    // The keys gone before it are gone by the same word, for a machine that never heard of them.
    for (const mark of [markOf(s.key), ...s.gone]) {
      if (mark === me) {
        if (by !== SELF) mine.push(s);
        continue;
      }
      const g = gone.get(mark);
      if (!g || g.left || (s.lost && mark === markOf(s.key))) gone.set(mark, { by: s.by, lost: s.lost && mark === markOf(s.key) });
      removers.set(mark, (removers.get(mark) ?? new Set()).add(by));
      removed.set(by, (removed.get(by) ?? new Set()).add(mark));
    }
  }

  /** The seats a remover comes to by ways that do not lead through the one it removed. @type {Map<string, Map<string, Edge>>} */
  const past = new Map();
  /** Whether a seat may be come to through `mark`, a machine that is gone: it removed it, and so says everyone else who did. @param {string} mark @param {string} to */
  const excused = (mark, to) => {
    if (!removed.get(to)?.has(mark)) return false;
    for (const by of removers.get(mark) ?? []) {
      if (by === to) continue;
      const key = `${mark} ${by}`;
      const seats = past.get(key) ?? walk([by], (m) => m !== mark);
      past.set(key, seats);
      if (!seats.has(to)) return false;
    }
    return true;
  };

  // Those come to through no one gone; then, till no more are, those that removed the ones they were come to by.
  /** @type {Set<string>} */
  const from = new Set([SELF]);
  /** @type {Map<string, Edge>} */
  const live = new Map();
  for (let more = true; more; ) {
    more = false;
    /** @param {string} to @param {Edge} e */
    const counts = (to, e) => {
      live.set(to, e);
      from.add(to);
      more = true;
    };
    for (const [to, e] of walk(from, (m) => !gone.has(m))) if (!gone.has(e.mark) && !live.has(to)) counts(to, e);
    for (const [to, e] of ever)
      if (removed.has(to) && !live.has(to) && !gone.has(e.mark) && walk(from, (m) => !gone.has(m) || excused(m, to)).has(to)) counts(to, e);
  }

  /** @type {Map<string, Member>} */
  const members = new Map();
  /** @param {string} mark @param {Rights} r @param {string} by */
  const add = (mark, r, by) => {
    const m = members.get(mark) ?? { key: r.key, mark, persons: [], role: "rented", works: false, until: 0, by: [] };
    members.set(mark, m);
    if (r.role === "own") m.role = "own";
    m.works ||= r.works;
    m.until = m.until === null || r.until === null ? null : Math.max(m.until, r.until);
    if (r.person !== null && !m.persons.includes(r.person)) m.persons.push(r.person);
    if (by && !m.by.includes(by)) m.by.push(by);
  };
  for (const by of from) for (const e of edges.get(by) ?? []) if (live.has(e.to)) add(e.mark, e.rights, live.get(by)?.mark ?? SELF);
  // One in the place of the one it was come to by has that one's word still.
  for (const e of live.values()) if (!members.has(e.mark) || (e.rights.person && !members.get(e.mark)?.persons.includes(e.rights.person))) add(e.mark, e.rights, "");

  const by = mine.find((s) => live.has(saidFrom(s)));
  return by ? { members: new Map(), gone, out: { by: by.by, lost: by.lost }, heard } : { members, gone, out: null, heard };
}

/**
 * Words heard kept with those kept before: each once, by all it says — never by its once alone, which another may have
 * put in a statement of their own —, and only the words of those ever come to; the rest are heard again when a machine
 * tells all it holds. A rented machine's word goes with its end. → those kept, and whether any is new.
 * @param {Known} known @param {readonly Statement[]} list @param {number} now @returns {{ said: Statement[], news: boolean }}
 */
export function heardWith(known, list, now) {
  const had = new Map(known.said.map((s) => [textOf(s), s]));
  const all = new Map(had);
  for (const s of list) if (!all.has(textOf(s))) all.set(textOf(s), s);
  const said = standing({ ...known, said: [...all.values()] }, now).heard.filter((s) => s.type !== "member" || s.until === null || s.until > now);
  return { said, news: said.some((s) => !had.has(textOf(s))) };
}

/** What a removal says of who stays: every machine that counts but those that go, each key that speaks for it named. @param {Iterable<Member>} members @param {readonly string[]} goes  their marks @returns {Rights[]} */
export const staysWithout = (members, goes) =>
  [...members]
    .filter((m) => !goes.includes(m.mark))
    .flatMap((m) => (m.role === "own" && m.persons.length ? m.persons : [null]).map((person) => ({ key: m.key, person, role: m.role, works: m.works, until: m.until })));

/**
 * The machines that are the person's by one of them alone, so go with it where they go no other way: their marks.
 * @param {Iterable<Member>} members @param {string} mark @returns {string[]}
 */
export function broughtBy(members, mark) {
  const all = [...members];
  const alone = new Set([mark]);
  for (let n = 0; n !== alone.size; ) {
    n = alone.size;
    for (const m of all) if (m.by.length && m.by.every((b) => alone.has(b))) alone.add(m.mark);
  }
  alone.delete(mark);
  return [...alone];
}
