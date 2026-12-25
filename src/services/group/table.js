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
// A person's key speaks for the machine it signs for, as the two of them said (statements.js `bind`) and the word that
// led there names it: claimed for another machine, it says nothing there. Pure: no file, no clock, no network.
import { markOf } from "./keys.js";
import { GONE_MOST, MEMBERS_MOST, isSigned, shapeOf, textOf } from "./statements.js";

/** @typedef {import("./statements.js").Rights} Rights */
/** @typedef {import("./statements.js").Statement} Statement */
/** A key gone for good, by its mark: by whose key, whether it was lost; `left`: it went itself. @typedef {{ by: string, lost: boolean, left?: true }} Gone */
/** A machine that counts: what it is let, the keys that speak for it, and by whom it is vouched for (their marks, `SELF` for this one). @typedef {{ key: string, mark: string, persons: string[], binds: Record<string, string>, role: import("./statements.js").Role, works: boolean, until: number | null, by: string[] }} Member  `binds`: each of `persons`' and that machine's word for each other */
/** @typedef {{ members: Map<string, Member>, gone: Map<string, Gone>, out: { by: string, lost: boolean } | null, heard: Statement[] }} Standing  `heard`: the words of those ever come to */
/** What this machine goes by: its key, its person's keys, every word heard. @typedef {{ self: string, persons: readonly string[], said: readonly Statement[] }} Known */
/** The most statements kept, in characters: ten machines a person had for years say less than a tenth of it. */
export const KEPT_MOST = 1_500_000;
/** How many of a list may be signed by no one before the rest of it is let be. */
const UNSIGNED_MOST = 8;

/** This machine itself, among those who vouch. */
export const SELF = "self";
/** A machine as one person's key speaks for it: its seat. @param {string} mark @param {string | null} person */
const seat = (mark, person) => `${mark} ${person ?? ""}`;

/** One word for a machine: the seat it leads to. @typedef {{ to: string, mark: string, rights: Rights }} Edge */

/** No machine. @type {ReadonlySet<string>} */
const NONE = new Set();

/**
 * Who vouches for whom, and who is come to by it. `deaf`: the marks of machines whose word for others is not followed.
 * @param {Known} known @param {number} now @param {ReadonlySet<string>} deaf
 */
function vouching({ self, persons, said }, now, deaf) {
  const me = markOf(self);
  /** The seat a word is said from: this machine's own person's is this machine. @param {{ from: string, by: string }} s */
  const saidFrom = (s) => (s.from === self && persons.includes(s.by) ? SELF : seat(markOf(s.from), s.by));
  /** Each seat's words for others. @type {Map<string, Edge[]>} */
  const edges = new Map();
  /** @param {Exclude<Statement, { type: "leave" }>} s @param {Rights} r */
  const vouch = (s, r) => {
    const mark = markOf(r.key);
    if (mark === me || (r.until !== null && now >= r.until) || deaf.has(markOf(s.from))) return;
    const by = saidFrom(s);
    const list = edges.get(by) ?? [];
    edges.set(by, list);
    list.push({ to: seat(mark, r.person), mark, rights: r });
  };
  for (const s of said) {
    if (s.type === "member") vouch(s, s);
    else if (s.type === "removal") for (const r of s.stays) vouch(s, r);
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
  return { me, saidFrom, edges, walk };
}

/**
 * @param {Known} known @param {number} now
 * @param {{ deaf?: ReadonlySet<string> }} [o]  `deaf`: machines whose word for others is not followed, by their marks:
 *   those shut out here, or that are about to go
 * @returns {Standing}
 */
export function standing(known, now, { deaf = NONE } = {}) {
  const { said } = known;
  const { me, saidFrom, edges, walk } = vouching(known, now, deaf);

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
    const m = members.get(mark) ?? { key: r.key, mark, persons: [], binds: {}, role: "rented", works: false, until: 0, by: [] };
    members.set(mark, m);
    if (r.role === "own") m.role = "own";
    m.works ||= r.works;
    m.until = m.until === null || r.until === null ? null : Math.max(m.until, r.until);
    if (r.person !== null && !m.persons.includes(r.person)) {
      m.persons.push(r.person);
      m.binds[r.person] = String(r.bind);
    }
    if (by && !m.by.includes(by)) m.by.push(by);
  };
  for (const by of from) for (const e of edges.get(by) ?? []) if (live.has(e.to)) add(e.mark, e.rights, live.get(by)?.mark ?? SELF);
  // One in the place of the one it was come to by has that one's word still.
  for (const e of live.values()) if (!members.has(e.mark) || (e.rights.person && !members.get(e.mark)?.persons.includes(e.rights.person))) add(e.mark, e.rights, "");

  const by = mine.find((s) => live.has(saidFrom(s)));
  return by ? { members: new Map(), gone, out: { by: by.by, lost: by.lost }, heard } : { members, gone, out: null, heard };
}

/**
 * Words heard, as anyone gave them, kept with those kept before: each once, by all it says, and only the words of those
 * ever come to; the rest are heard again when a machine tells all it holds. A signature is looked at only once the one
 * said to have signed is come to, so a stranger's list costs no more than its reading; a list with too many no one signed
 * is let be from there. A rented machine's word goes with its end. → those kept, and whether any is new.
 * @param {Known} known @param {readonly unknown[]} list @param {number} now @returns {{ said: Statement[], news: boolean }}
 */
export function heardWith(known, list, now) {
  const had = new Set(known.said.map(textOf));
  /** By who is said to have said them. @type {Map<string, Map<string, Statement>>} */
  const waits = new Map();
  for (const raw of list) {
    const s = shapeOf(raw);
    if (!s) continue;
    const text = textOf(s);
    if (had.has(text)) continue;
    const by = s.type === "leave" ? markOf(s.key) : s.from === known.self && known.persons.includes(s.by) ? SELF : seat(markOf(s.from), s.by);
    waits.set(by, (waits.get(by) ?? new Map()).set(text, s));
  }
  /** @type {Statement[]} */
  const fresh = [];
  for (let more = waits.size > 0, unsigned = 0; more && unsigned < UNSIGNED_MOST; ) {
    more = false;
    const ever = vouching({ ...known, said: [...known.said, ...fresh] }, now, NONE).walk([SELF]);
    const met = new Set([SELF, ...ever.keys(), ...[...ever.values()].map((e) => e.mark)]);
    for (const [by, its] of waits) {
      if (!met.has(by)) continue;
      waits.delete(by);
      for (const s of its.values()) {
        if (isSigned(s)) fresh.push(s);
        else if (++unsigned >= UNSIGNED_MOST) break;
        more = true;
      }
      if (unsigned >= UNSIGNED_MOST) break;
    }
  }
  if (!fresh.length) return { said: [...known.said], news: false };
  const all = { ...known, said: [...known.said, ...fresh] };
  const st = standing(all, now);
  const said = keptOf(all, st.heard.filter((s) => s.type !== "member" || s.until === null || s.until > now), st.gone);
  return { said, news: said.some((s) => !had.has(textOf(s))) };
}

/**
 * The statements kept where there are more than KEPT_MOST: a machine's thief may say as many as they like. This machine's
 * own person's first, then who is gone, then who belongs, each before anything one that is gone said — whom the machine
 * that removed it named as gone before is gone by that word.
 * @param {Known} known @param {Statement[]} said @param {ReadonlyMap<string, Gone>} gone @returns {Statement[]}
 */
function keptOf({ self }, said, gone) {
  const sized = said.map((s, i) => ({ s, i, size: JSON.stringify(s).length }));
  if (sized.reduce((n, x) => n + x.size, 0) <= KEPT_MOST) return said;
  /** @param {Statement} s */
  const rank = (s) => (s.type === "leave" ? 1 : s.from === self ? 0 : gone.has(markOf(s.from)) ? 3 : s.type === "removal" ? 1 : 2);
  let left = KEPT_MOST;
  const fits = sized.sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).filter((x) => (left -= x.size) >= 0);
  return fits.sort((a, b) => a.i - b.i).map((x) => x.s);
}

/**
 * What a removal says of the rest. `stays`: every machine let in here but those that go, each key that speaks for it
 * named; what each is let is what the others say of it, and only one no other vouches for stays as those that go said.
 * `gone`: the keys gone before, by their marks. Of more than a statement holds — those that go may have said as many as
 * they like — the ones the others vouch for, and removed, are named first.
 * @param {Known} known @param {readonly string[]} goes  their marks @param {number} now @param {ReadonlySet<string>} [deaf]  those shut out here
 * @returns {{ stays: Rights[], gone: string[] }}
 */
export function restWithout(known, goes, now, deaf = NONE) {
  const st = standing(known, now, { deaf });
  const others = standing(known, now, { deaf: new Set([...deaf, ...goes]) }).members;
  const rest = [...st.members.values()].filter((m) => !goes.includes(m.mark));
  const theirs = new Set(goes.flatMap((g) => st.members.get(g)?.persons ?? []));
  /** @template T @param {readonly T[]} list @param {(x: T) => boolean} first @returns {T[]} */
  const sorted = (list, first) => [...list.filter(first), ...list.filter((x) => !first(x))];
  return {
    stays: sorted(rest, (m) => others.has(m.mark)).flatMap((m) => rightsIn(others.get(m.mark) ?? m)).slice(0, MEMBERS_MOST),
    gone: sorted([...st.gone], ([, g]) => !g.left && !theirs.has(g.by)).map(([mark]) => mark).slice(0, GONE_MOST),
  };
}
/** A machine's rights as one word each, by each key that speaks for it. @param {Member} m @returns {Rights[]} */
export const rightsIn = (m) => (m.role === "own" && m.persons.length ? m.persons : [null]).map((person) => ({ key: m.key, person, bind: person === null ? null : m.binds[person], role: m.role, works: m.works, until: m.until }));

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
