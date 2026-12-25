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
// - One that leaves by itself parts no two of the others: what it said of those it brought stands, and no more than that.
// - A machine removed by one that counts here keeps no one, and starts anew with keys of its own (index.js).
// - A rented machine's end is each one's own to keep: past it, it counts no more.
// A person's key speaks for the machine it signs for, as the two of them said (statements.js `bind`) and the word that
// led there names it: claimed for another machine, it says nothing there. Pure: no file, no clock, no network.
import { markOf } from "./keys.js";
import { GONE_MOST, MEMBERS_MOST, isSigned, shapeOf, textOf } from "./statements.js";

/** @typedef {import("./statements.js").Rights} Rights */
/** @typedef {import("./statements.js").Statement} Statement */
/** A key gone for good, by its mark: by whose key, whether it was lost; `left`: it went itself. @typedef {{ by: string, lost: boolean, left?: true }} Gone */
/** A machine that counts: what it is let, the keys that speak for it, by whose words, and on which machines it was added (their marks, `SELF` for this one). @typedef {{ key: string, mark: string, persons: string[], binds: Record<string, string>, role: import("./statements.js").Role, works: boolean, until: number | null, by: string[] }} Member  `binds`: each of `persons`' and that machine's word for each other */
/** @typedef {{ members: Map<string, Member>, gone: Map<string, Gone>, out: { by: string, lost: boolean } | null, heard: Statement[] }} Standing  `heard`: the words of those ever come to */
/** What this machine goes by: its key, its person's keys, every word heard. @typedef {{ self: string, persons: readonly string[], said: readonly Statement[] }} Known */
/** The most statements kept, in characters: ten machines a person had for years say less than a tenth of it. */
export const KEPT_MOST = 1_500_000;
/** How many of a list may be signed by no one before the rest of it is let be. */
const UNSIGNED_MOST = 8;
/** How many machines, one added by the next, a list is followed through at once: the rest is come to as it is told again. */
const STEPS_MOST = 32;

/** This machine itself, among those who vouch. */
export const SELF = "self";
/** A machine as one person's key speaks for it: its seat. @param {string} mark @param {string | null} person */
const seat = (mark, person) => `${mark} ${person ?? ""}`;

/** One word for a machine: the seat it leads to. `own`: its sayer's person added it there, or kept it as the one that brought it went; else no more than that it stays as another goes. `by`: its sayer's mark. @typedef {{ to: string, mark: string, by: string, rights: Rights, own: boolean }} Edge */

/** No machine. @type {ReadonlySet<string>} */
const NONE = new Set();

/** How far a way may be followed. `through`: whether on through a machine; `word`: whether by a word, by any that stands where it is left out; `self`: the seat whose own words are asked for, followed here or not. @typedef {{ through?: (mark: string) => boolean, word?: (e: Edge) => boolean, self?: string }} Way */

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
  /** @param {Exclude<Statement, { type: "leave" }>} s @param {Rights} r @param {boolean} own */
  const vouch = (s, r, own) => {
    const mark = markOf(r.key);
    if (mark === me || (r.until !== null && now >= r.until)) return;
    const by = saidFrom(s);
    const list = edges.get(by) ?? [];
    edges.set(by, list);
    list.push({ to: seat(mark, r.person), mark, by: by === SELF ? SELF : markOf(s.from), rights: r, own });
  };
  /** Whom each machine that left said it brought, in every word of its that it goes. @type {Map<string, Set<string>>} */
  const left = new Map();
  for (const s of said) {
    if (s.type === "member") vouch(s, s, true);
    else if (s.type === "removal") for (const r of s.stays) vouch(s, r, r.kept);
    else left.set(markOf(s.key), new Set(s.brought.filter((m) => left.get(markOf(s.key))?.has(m) ?? true)));
  }
  /** Whether a word stands: of one that left, only what it said of those it named as it went. @param {Edge} e */
  const stands = (e) => left.get(e.by)?.has(e.mark) ?? true;

  /** Whether a seat's words are followed. @param {string} by */
  const heeds = (by) => !deaf.size || !deaf.has(by.split(" ")[0]);
  /** @param {string} by */
  const wordsOf = (by) => (heeds(by) ? (edges.get(by) ?? []) : []);
  /** The seats come to from some others. @param {Iterable<string>} from @param {Way} [way] @returns {Map<string, Edge>} */
  const walk = (from, { through = () => true, word = stands, self: own = "" } = {}) => {
    /** @type {Map<string, Edge>} */
    const at = new Map();
    const next = [...new Set(from)];
    const asked = new Set(next);
    for (let by = next.pop(); by !== undefined; by = next.pop())
      for (const e of by === own ? (edges.get(by) ?? []) : wordsOf(by)) {
        if (at.has(e.to) || !word(e)) continue;
        at.set(e.to, e);
        if (asked.has(e.to) || !through(e.mark)) continue;
        asked.add(e.to);
        next.push(e.to);
      }
    return at;
  };
  return { me, saidFrom, heeds, stands, wordsOf, walk };
}

/**
 * Who counts. First those come to by words of their sayers' own; then those that no more than stay by a word, which says
 * nothing of whose they are: so what a stolen machine said of one goes with it, however often others passed it on.
 * @param {Known} known @param {number} now
 * @param {{ deaf?: ReadonlySet<string>, whose?: boolean }} [o]  `deaf`: machines whose word for others is not followed, by
 *   their marks: those shut out here, or that are about to go; `whose`: only those known to be someone's, by words of
 *   their sayers' own
 * @returns {Standing}
 */
export function standing(known, now, { deaf = NONE, whose = false } = {}) {
  const { said } = known;
  const { me, saidFrom, heeds, stands, wordsOf, walk } = vouching(known, now, deaf);

  // Everyone ever come to, whoever is gone since: whose words are heard at all.
  const ever = walk([SELF], { word: () => true });
  const met = new Set([...ever.values()].map((e) => e.mark));
  /** @type {Map<string, Gone>} */
  const gone = new Map();
  /** @type {Map<string, number>} */
  const levels = new Map();
  /**
   * What is kept of one gone is the most any word says of it, in whatever order they came: named as gone before (1), gone
   * by its own word, removed, removed as lost (4). @param {string} mark @param {number} most @param {Gone} g
   */
  const goes = (mark, most, g) => {
    if (most <= (levels.get(mark) ?? 0)) return;
    levels.set(mark, most);
    gone.set(mark, g);
  };
  /** Who removed each key, and whether by a removal of its own, or as one gone before. @type {Map<string, Map<string, boolean>>} */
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
      goes(mark, 2, { by: s.key, lost: false, left: true });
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
      const it = mark === markOf(s.key);
      goes(mark, it ? (s.lost ? 4 : 3) : 1, { by: s.by, lost: it && s.lost });
      const its = removers.get(mark) ?? new Map();
      removers.set(mark, its.set(by, it || its.get(by) === true));
      removed.set(by, (removed.get(by) ?? new Set()).add(mark));
    }
  }

  /** @param {Edge} e */
  const own = (e) => e.own && stands(e);
  /** The seats a remover comes to by ways that do not lead through the one it removed. @type {Map<string, Map<string, Edge>>} */
  const past = new Map();
  /**
   * Whether a seat may be come to through `mark`, a machine that is gone: it removed it, and so says everyone else who
   * did, by words of its own where it removed that one itself; one whose word is not followed has none on a machine it
   * only knew as gone. @param {string} mark @param {string} to
   */
  const excused = (mark, to) => {
    if (!removed.get(to)?.has(mark)) return false;
    for (const [by, itself] of removers.get(mark) ?? []) {
      if (by === to || (!itself && !heeds(by))) continue;
      const key = `${mark} ${by}`;
      const seats = past.get(key) ?? walk([by], { through: (m) => m !== mark, self: by, ...(itself ? { word: own } : {}) });
      past.set(key, seats);
      if (!seats.has(to)) return false;
    }
    return true;
  };

  /** Whether a way may lead on through a machine, whoever comes by it: one that left as well. @param {string} mark */
  const open = (mark) => !gone.has(mark) || !!gone.get(mark)?.left;
  /** Those whose words are followed: who counts, and who left. @type {Set<string>} */
  const from = new Set([SELF]);
  /** @type {Map<string, Edge>} */
  const live = new Map();
  /** @param {Map<string, Edge>} come @param {(to: string) => boolean} [which] */
  const counts = (come, which = () => true) => {
    let more = false;
    for (const [to, e] of come) {
      if (!open(e.mark) || from.has(to) || !which(to)) continue;
      if (!gone.has(e.mark)) live.set(to, e);
      from.add(to);
      more = true;
    }
    return more;
  };
  // Those come to through no one gone; then, till no more are, those that removed the ones they were come to by.
  for (let more = true; more; ) {
    more = counts(walk(from, { through: open, word: own }));
    for (const to of removed.keys()) if (ever.has(to) && !from.has(to)) more = counts(walk(from, { through: (m) => open(m) || excused(m, to), word: own }), (x) => x === to) || more;
  }
  const sure = new Set([...live.values()].map((e) => e.mark));
  /** @param {Edge} e */
  const heeded = (e) => stands(e) && (e.own || (!whose && !sure.has(e.mark)));
  // Those that no more than stay lead to no one past a machine that is gone.
  if (!whose) counts(walk(from, { through: (m) => !gone.has(m), word: heeded }));

  /** @type {Map<string, Member>} */
  const members = new Map();
  /** @param {Edge} e @param {string} by */
  const add = ({ mark, rights: r, own: brought }, by) => {
    const m = members.get(mark) ?? { key: r.key, mark, persons: [], binds: {}, role: "rented", works: false, until: 0, by: [] };
    members.set(mark, m);
    if (r.role === "own") m.role = "own";
    m.works ||= r.works;
    m.until = m.until === null || r.until === null ? null : Math.max(m.until, r.until);
    if (r.person !== null && !m.persons.includes(r.person)) {
      m.persons.push(r.person);
      m.binds[r.person] = String(r.bind);
    }
    if (brought && by && !gone.has(by) && !m.by.includes(by)) m.by.push(by);
  };
  for (const x of from) for (const e of wordsOf(x)) if (live.has(e.to) && heeded(e)) add(e, ever.get(x)?.mark ?? SELF);
  // One in the place of the one it was come to by has that one's word still.
  for (const e of live.values()) if (!members.has(e.mark) || (e.rights.person && !members.get(e.mark)?.persons.includes(e.rights.person))) add(e, "");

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
  for (let more = waits.size > 0, unsigned = 0, step = 0; more && unsigned < UNSIGNED_MOST && step < STEPS_MOST; step++) {
    more = false;
    const ever = vouching({ ...known, said: [...known.said, ...fresh] }, now, NONE).walk([SELF], { word: () => true });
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
  const said = keptOf(all, st.heard.filter((s) => s.type !== "member" || s.until === null || s.until > now));
  return { said, news: said.some((s) => !had.has(textOf(s))) };
}

/**
 * The statements kept where there are more than KEPT_MOST: a machine's thief may say as many as they like. This machine's
 * own person's first. Then each machine, gone since or not, has a room of its own, as large as the one that brought it
 * and those it brought share between them: one that says much, or brings a thousand that do, fills its own and leaves
 * the others' words theirs. In its room, who is gone comes before who belongs.
 * @param {Known} known @param {Statement[]} said @returns {Statement[]}
 */
function keptOf({ self }, said) {
  const sized = said.map((s, i) => ({ s, i, from: s.type === "leave" ? s.key : s.from, size: JSON.stringify(s).length, at: 0 }));
  if (sized.reduce((n, x) => n + x.size, 0) <= KEPT_MOST) return said;
  const parts = partsOf(self, said);
  /** What each said so far, in characters. @type {Map<string, number>} */
  const filled = new Map();
  for (const x of [...sized.filter(({ s }) => s.type !== "member"), ...sized.filter(({ s }) => s.type === "member")]) {
    const had = (filled.get(x.from) ?? 0) + x.size;
    filled.set(x.from, had);
    x.at = x.from === self ? 0 : had * parts(markOf(x.from));
  }
  let left = KEPT_MOST;
  const fits = sized.sort((a, b) => a.at - b.at || a.i - b.i).filter((x) => (left -= x.size) >= 0);
  return fits.sort((a, b) => a.i - b.i).map((x) => x.s);
}

/**
 * Into how many parts the whole room is by the time it comes to each machine, by the way that leaves it most: each shares
 * its own evenly with all it ever brought, whichever are gone since. One that no one brought comes last.
 * @param {string} self @param {readonly Statement[]} said @returns {(mark: string) => number}
 */
function partsOf(self, said) {
  /** @type {Map<string, Set<string>>} */
  const brought = new Map();
  for (const s of said) {
    if (s.type === "leave") continue;
    const by = s.from === self ? SELF : markOf(s.from);
    const its = brought.get(by) ?? new Set();
    brought.set(by, its);
    for (const r of s.type === "member" ? [s] : s.stays) if (s.type === "member" || /** @type {import("./statements.js").Stay} */ (r).kept) its.add(markOf(r.key));
  }
  const parts = new Map([[SELF, 1]]);
  for (let next = [SELF]; next.length; )
    next = next.flatMap((by) => {
      const its = brought.get(by) ?? new Set();
      const each = Number(parts.get(by)) * (1 + its.size);
      return [...its].filter((mark) => each < (parts.get(mark) ?? Infinity) && parts.set(mark, each));
    });
  const last = Math.max(...parts.values());
  return (mark) => parts.get(mark) ?? last;
}

/**
 * What a removal says of the rest. `stays`: every machine let in here but those that go, each key that speaks for it
 * named; what each is let is what the others say of it, and only one that came by those that go alone stays as they
 * said. `kept`: of those, one that no other that stays brought: what that one brought is still its own.
 * `gone`: the keys gone before, by their marks. Of more than a statement holds — those that go may have said as many as
 * they like — the ones the others vouch for, and removed, are named first.
 * @param {Known} known @param {readonly string[]} goes  their marks @param {number} now @param {ReadonlySet<string>} [deaf]  those shut out here
 * @returns {{ stays: import("./statements.js").Stay[], gone: string[] }}
 */
export function restWithout(known, goes, now, deaf = NONE) {
  const st = heeding(known, now, deaf);
  /** Those known to be someone's, with some more not followed. @param {readonly string[]} more */
  const without = (more) => standing(known, now, { deaf: new Set([...deaf, ...more]), whose: true }).members;
  const [strict, others] = [without([]), without(goes)];
  const rest = [...st.members.values()].filter((m) => !goes.includes(m.mark));
  const theirs = new Set(goes.flatMap((g) => st.members.get(g)?.persons ?? []));
  const alone = rest.flatMap((m) => (strict.has(m.mark) && !others.has(m.mark) ? m.mark : []));
  /** Whether one comes by those that go where the others that do are not heard at all. @param {string} mark */
  const itself = (mark) => {
    const quiet = new Set(alone.filter((x) => x !== mark));
    const heard = known.said.filter((s) => !quiet.has(markOf(s.type === "leave" ? s.key : s.from)));
    return standing({ ...known, said: heard }, now, { deaf, whose: true }).members.has(mark);
  };
  const kept = new Set(alone.filter(itself));
  /** @template T @param {readonly T[]} list @param {(x: T) => boolean} first @returns {T[]} */
  const sorted = (list, first) => [...list.filter(first), ...list.filter((x) => !first(x))];
  return {
    stays: sorted(rest, (m) => others.has(m.mark)).flatMap((m) => rightsIn(others.get(m.mark) ?? m).map((r) => ({ ...r, kept: kept.has(m.mark) }))).slice(0, MEMBERS_MOST),
    gone: sorted([...st.gone], ([, g]) => !g.left && !theirs.has(g.by)).map(([mark]) => mark).slice(0, GONE_MOST),
  };
}
/** A machine's rights as one word each, by each key that speaks for it. @param {Member} m @returns {Rights[]} */
export const rightsIn = (m) => (m.role === "own" && m.persons.length ? m.persons : [null]).map((person) => ({ key: m.key, person, bind: person === null ? null : m.binds[person], role: m.role, works: m.works, until: m.until }));

/**
 * Who counts where some machines are shut out: no word of theirs is followed, and those that are the person's by them
 * alone do not count, nor any that no more than stays by a word: whose that is, no one here knows. Those shut out do,
 * where another vouches for them.
 * @param {Known} known @param {number} now @param {ReadonlySet<string>} shut  their marks @returns {Standing}
 */
export function heeding(known, now, shut) {
  const all = standing(known, now);
  if (!shut.size) return all;
  const st = standing(known, now, { deaf: shut, whose: true });
  for (const mark of st.members.keys()) if (!all.members.has(mark)) st.members.delete(mark);
  return st;
}

/**
 * The machines that are the person's by some of them alone, so go with those, and any that no one here knows whose it
 * is: their marks. One of the person's that removed a machine is named as well where one of those that go only knew that
 * machine as gone: too many are named, never too few, and one so shut out can be let in again. @param {Known} known @param {number} now @param {ReadonlySet<string>} marks @returns {string[]}
 */
export function broughtBy(known, now, marks) {
  const still = standing(known, now, { deaf: marks, whose: true }).members;
  return [...standing(known, now).members.keys()].filter((mark) => !marks.has(mark) && !still.has(mark));
}
