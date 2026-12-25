// @ts-check
// Who counts as the person's machine (services/group: keys.js, statements.js, table.js): signed statements taken in any
// order, a removal for good, and a stolen machine's tricks, each of which ends in fewer machines let in, never in more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isKey, makeKey, markOf, publicOf, signText, signedBy } from "../src/services/group/keys.js";
import { bindOf, readCard, readStatement, sayCard, sayLeave, sayMember, sayRemoval, textOf } from "../src/services/group/statements.js";
import { KEPT_MOST, broughtBy, heardWith, heeding, restWithout, standing } from "../src/services/group/table.js";

const NOW = 1_000_000;
/** @typedef {{ name: string, key: import("../src/services/group/keys.js").KeyPair, person: import("../src/services/group/keys.js").KeyPair, bind: string, known: import("../src/services/group/table.js").Known }} Node */
/** @type {Map<string, Node>} each made once: a key takes a moment. */
const made = new Map();
/** A machine by its name, its table as it was made. @param {string} name @returns {Node} */
const machine = (name) => {
  const [key, person] = [made.get(name)?.key ?? makeKey(), made.get(name)?.person ?? makeKey()];
  const n = { name, key, person, bind: made.get(name)?.bind ?? bindOf(key, person), known: { self: key.public, persons: [person.public], said: [] } };
  if (!made.has(name)) made.set(name, n);
  return n;
};
/** What a machine heard, taken. @param {Node} n @param {readonly import("../src/services/group/statements.js").Statement[]} list @param {number} [now] */
const take = (n, list, now = NOW) => {
  const { said, news } = heardWith(n.known, list, now);
  n.known = { ...n.known, said };
  return news;
};
/** @param {Node} n @param {number} [now] */
const at = (n, now = NOW) => standing(n.known, now);
/** @param {Node} n @param {Partial<import("../src/services/group/statements.js").Rights>} [o] */
const rights = (n, o = {}) => ({ key: n.key.public, person: n.person.public, bind: n.bind, role: /** @type {const} */ ("own"), works: true, until: null, ...o });
const rented = { role: /** @type {const} */ ("rented"), person: null, bind: null, works: false };
/** The person at a machine, who signs. @param {Node} n */
const hand = (n) => ({ machine: n.key.public, person: n.person });
/** `by` says `n` is theirs. @param {Node} by @param {Node} n @param {Partial<import("../src/services/group/statements.js").Rights>} [o] */
const adds = (by, n, o) => sayMember(rights(n, o), hand(by));
/** `by` removes `n`, naming who stays as its own table has them, or `stays`. @param {Node} by @param {Node} n @param {{ lost?: boolean, stays?: Node[] }} [o] */
const removes = (by, n, { lost = false, stays } = {}) => sayRemoval({ key: n.key.public, lost, ...restWithout(by.known, [markOf(n.key.public)], NOW), ...(stays ? { stays: stays.map((s) => rights(s)) } : {}) }, hand(by));
/** `n` goes, and names whom it brought. @param {Node} n @param {Node[]} brought */
const leaves = (n, brought) => sayLeave(n.key, brought.map((s) => markOf(s.key.public)));
/** Two machines joined by a person at both. @param {Node} a @param {Node} b */
const join = (a, b) => {
  const both = [adds(a, b), adds(b, a)];
  take(a, both);
  take(b, both);
  tell([a, b]);
};
/** Every machine tells every other that holds it all it holds, till nothing is new. @param {Node[]} all */
const tell = (all) => {
  for (let more = true; more; ) {
    more = false;
    for (const from of all) for (const to of all) if (from !== to && holds(from, to) && holds(to, from) && take(to, from.known.said)) more = true;
  }
};
/** @param {Node} n @param {Node} other */
const holds = (n, other) => at(n).members.has(markOf(other.key.public));
/** Whom a machine holds, by name. @param {Node} n @param {Node[]} [all] */
const names = (n, all = [...made.values()]) => [...at(n).members.values()].map((m) => all.find((x) => x.key.public === m.key)?.name).sort().join(" ");
/** Chance that is the same each run. @param {number} seed */
const chance = (seed) => {
  const rnd = (/** @type {number} */ n) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
  /** @template T @param {readonly T[]} list @returns {T[]} */
  const mixed = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = rnd(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { rnd, mixed };
};
/** @template T @param {readonly T[]} list @returns {T[][]} */
const orders = (list) => (list.length < 2 ? [[...list]] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));

test("a key signs and is known by its one text", () => {
  const { public: pub, private: kept } = makeKey();
  assert.ok(isKey(pub));
  assert.equal(publicOf(kept), pub);
  const sig = signText(kept, "for this");
  assert.ok(signedBy(pub, "for this", sig));
  assert.ok(!signedBy(pub, "for that", sig));
  assert.ok(!signedBy(makeKey().public, "for this", sig));
  for (const bad of ["", null, pub.slice(1), `${pub}A`, `${pub.slice(0, -1)}!`, "A".repeat(122), { toString: () => pub }]) assert.ok(!isKey(bad), String(bad));
  assert.equal(publicOf("nothing"), "");
});

test("a statement is taken whole and signed, or says nothing", () => {
  const [a, b] = [machine("A"), machine("B")];
  const s = adds(a, b);
  assert.deepEqual(readStatement(JSON.parse(JSON.stringify(s))), s);
  assert.equal(readStatement({ ...s, role: "rented", works: false, person: null, bind: null }), null, "a field changed");
  assert.equal(readStatement({ ...s, by: b.person.public }), null, "another signer");
  assert.equal(readStatement({ ...s, from: b.key.public }), null, "the same signer, at another machine");
  assert.equal(readStatement({ ...s, type: "removal" }), null);
  assert.equal(readStatement({ ...s, extra: 1 })?.type, "member");
  assert.ok(!("extra" in /** @type {any} */ (readStatement({ ...s, extra: 1 }))), "what it does not know is not passed on");
  assert.equal(readStatement(sayMember(rights(b, { role: "rented" }), hand(a))), null, "a rented machine with a person's key");
  assert.equal(readStatement(sayMember(rights(b, { until: 5 }), hand(a))), null, "one of your own that ends");
  assert.ok(readStatement(sayMember(rights(b, { ...rented, until: 5 }), hand(a))));
  const r = removes(a, b);
  assert.deepEqual(readStatement(JSON.parse(JSON.stringify(r))), r);
  assert.equal(readStatement({ ...r, lost: true }), null);
  assert.equal(readStatement(sayRemoval({ key: b.key.public, lost: false, stays: [rights(b)], gone: [] }, hand(a))), null, "the one that goes, staying");
  assert.ok(readStatement(sayLeave(b.key, [markOf(a.key.public)])));
  assert.equal(readStatement({ ...sayLeave(b.key, []), brought: [markOf(a.key.public)] }), null);
  // The word for one kind is no word for another: what is signed says what it is.
  assert.ok(textOf(s).startsWith("filament-group 1 member\n"));
});

test("a card is its machine's own, its addresses https alone", () => {
  const a = machine("A");
  const pin = Array(32).fill("AB").join(":");
  const card = sayCard({ id: "one", name: "Main PC", kind: "desktop", seq: 3, ways: [{ url: "https://192.168.0.4:20343", fingerprint: pin }, { url: "https://pc.example.ts.net" }] }, a.key);
  assert.deepEqual(readCard(JSON.parse(JSON.stringify(card))), card);
  assert.equal(readCard({ ...card, name: "Other" }), null);
  for (const ways of [[{ url: "http://192.168.0.4" }], [{ url: "https://u:p@192.168.0.4" }], [{ url: "https://192.168.0.4/x" }], [{ url: "https://192.168.0.4", fingerprint: "AB" }]])
    assert.equal(readCard(sayCard({ id: "one", name: "Main PC", kind: "desktop", seq: 3, ways }, a.key)), null, JSON.stringify(ways));
  for (const bad of [{ id: "local" }, { id: "One" }, { name: "" }, { name: "a\u202Eb" }, { kind: "toaster" }, { seq: 0 }, { seq: 1.5 }])
    assert.equal(readCard(sayCard(/** @type {any} */ ({ id: "one", name: "Main PC", kind: "desktop", seq: 3, ways: [], ...bad }), a.key)), null, JSON.stringify(bad));
});

test("a machine added on one is every other's, whichever hears first", () => {
  const [a, b, c, d] = ["A", "B", "C", "D"].map(machine);
  join(a, b);
  join(a, c);
  join(c, d);
  tell([a, b, c, d]);
  assert.deepEqual([a, b, c, d].map((n) => names(n)), ["B C D", "A C D", "A B D", "A B C"]);
  // One that was off all the while hears it from any of them, in any order.
  for (const said of orders(d.known.said).slice(0, 200)) {
    const late = machine("B");
    take(late, [adds(b, a)]);
    take(late, said);
    assert.equal(names(late), "A C D");
  }
});

test("a rented machine is opened, and opens and adds no one", () => {
  const [a, b, v, x] = ["A", "B", "V", "X"].map(machine);
  join(a, b);
  take(a, [adds(a, v, rented)]);
  take(v, [adds(v, a)]);
  tell([a, b, v]);
  assert.equal(names(v), "A B");
  assert.equal(names(b), "A V");
  assert.equal(at(b).members.get(markOf(v.key.public))?.role, "rented");
  take(b, [adds(v, x), removes(v, a)]);
  assert.equal(names(b), "A V", "its word counts for nothing");
});

test("a rented machine's end ends it everywhere, by each one's own clock", () => {
  const [a, v] = ["A", "V"].map(machine);
  take(a, [adds(a, v, { ...rented, until: NOW + 10 })]);
  assert.equal(at(a).members.size, 1);
  assert.equal(at(a, NOW + 10).members.size, 0);
});

test("a removal is for good, and what only the removed one vouched for goes unless it is named", () => {
  const [a, b, c, d] = ["A", "B", "C", "D"].map(machine);
  join(a, b);
  join(b, c);
  join(b, d);
  tell([a, b, c, d]);
  const word = [...a.known.said];
  take(a, [removes(a, b, { lost: true, stays: [c] })]);
  assert.equal(names(a), "C", "D was B's word alone, and not named");
  take(a, word);
  take(a, [adds(a, b), adds(b, d)]);
  assert.equal(names(a), "C", "never taken again, by anyone's word");
  // C, which knew A through B alone, holds with the remover.
  tell([a, c]);
  assert.equal(names(c), "A");
});

test("a machine that joins later knows who was removed before, though the remover is gone since", () => {
  const [a, b, c, n] = ["A", "B", "C", "N"].map(machine);
  join(a, b);
  join(a, c);
  tell([a, b, c]);
  const old = adds(a, b);
  take(c, [removes(a, b)]);
  take(c, [removes(c, a)]);
  assert.equal(names(c), "");
  join(c, n);
  assert.equal(names(n), "C");
  take(n, [adds(c, b), old]);
  assert.equal(names(n), "C", "B is no one's any more, by the word C passed on");
});

test("a stolen machine that adds one of its own, which then removes it, leaves neither", () => {
  // A and B are the person's; B is stolen, adds X, and has X remove B so that X stands clean.
  for (const order of orders([0, 1, 2])) {
    const [a, b, x, s] = ["A", "B", "X", "S"].map(machine);
    join(a, b);
    join(a, s);
    tell([a, b, s]);
    const theft = [adds(b, x), removes(x, b, { stays: [a, s] }), removes(a, b, { lost: true, stays: [s] })];
    for (const i of order) take(s, [theft[i]]);
    take(s, theft);
    assert.equal(names(s), "A", order.join(""));
  }
});

test("two that remove each other are both out, and so is whoever the first to act brought", () => {
  for (const order of orders([0, 1, 2, 3])) {
    const [a, b, x, s] = ["A", "B", "X", "S"].map(machine);
    join(a, b);
    join(a, s);
    tell([a, b, s]);
    const theft = [adds(b, x), removes(b, a, { stays: [x, s] }), removes(a, b, { stays: [s] }), removes(x, b, { stays: [s] })];
    for (const i of order) take(s, [theft[i]]);
    take(s, theft);
    assert.equal(names(s), "", order.join(""));
  }
});

test("two that vouch for each other alone are held by no one", () => {
  const [a, b, c, s] = ["A", "B", "C", "S"].map(machine);
  join(a, s);
  take(s, [adds(a, b), adds(a, c), adds(b, c), adds(c, b)]);
  assert.equal(names(s), "A B C");
  take(s, [adds(s, s), removes(s, a, { lost: true, stays: [] })]);
  assert.equal(names(s), "");
});

test("a machine that hears of its own removal keeps no one, and one that leaves is gone", () => {
  const [a, b, c] = ["A", "B", "C"].map(machine);
  join(a, b);
  join(a, c);
  tell([a, b, c]);
  take(b, [removes(a, b)]);
  assert.equal(names(b), "");
  assert.ok(at(b).out);
  take(b, [adds(b, a)]);
  assert.equal(names(b), "", "it starts anew with keys of its own (index.js)");
  take(a, [sayLeave(c.key, [])]);
  assert.equal(names(a), "B");
  assert.ok(at(a).gone.has(markOf(c.key.public)));
  assert.equal(names(c), "A B", "its own leave is no news to it");
});

test("one that leaves parts no two of those that stay, and its key brings no one in from then on", () => {
  const [a, m, l, x] = ["A", "M", "L", "X"].map(machine);
  join(a, m);
  join(m, l);
  tell([a, m, l]);
  const bye = leaves(m, [a, l]);
  for (const n of [a, l]) take(n, [bye]);
  assert.deepEqual([names(a), names(l)], ["L", "A"]);
  // Whoever has its key now: another machine, and one it says stays after all.
  take(a, [adds(m, x), leaves(m, [x, l])]);
  assert.equal(names(a), "L");
  // Removed as well, it is as any that was: what it alone brought goes, but whom the one that says so keeps.
  const later = removes(a, m, { stays: [] });
  take(l, [later]);
  assert.equal(names(l), "A", "the laptop came by it, and stays with the one that removed it");
  take(a, [later]);
  assert.equal(names(a), "");
});

test("whatever is said, in whatever order: a gone key stays gone, a stranger gets nowhere, honest news ends the same everywhere", () => {
  const { rnd, mixed } = chance(7);
  for (let round = 0; round < 50; round++) {
    const all = ["A", "B", "C", "D", "E", "F"].map(machine);
    join(all[0], all[1]);
    const inside = [all[0], all[1]];
    /** @type {import("../src/services/group/statements.js").Statement[]} */
    const said = [];
    /** @type {Set<Node>} */
    const out = new Set();
    // Honest news: one act at a time, by a machine that heard all before it.
    for (let step = 0; step < 6; step++) {
      const by = inside[rnd(inside.length)];
      const next = all.find((n) => !inside.includes(n) && !out.has(n));
      if (next && (inside.length < 3 || rnd(3))) {
        join(by, next);
        inside.push(next);
      } else if (inside.length > 2) {
        const goes = inside.filter((n) => n !== by)[rnd(inside.length - 1)];
        take(by, [rnd(3) ? removes(by, goes, { lost: !!rnd(2) }) : leaves(goes, all)]);
        inside.splice(inside.indexOf(goes), 1);
        out.add(goes);
      }
      tell(inside);
      for (const n of inside) for (const s of n.known.said) if (!said.some((x) => x.sig === s.sig)) said.push(s);
    }
    const want = inside.map((n) => n.name).sort();
    for (const n of inside) assert.equal(names(n), want.filter((x) => x !== n.name).join(" "), `round ${round}`);
    // One that comes in only now, and one that hears every word ever said in any order, end where they did.
    const late = machine("L");
    take(late, [adds(late, inside[0])]);
    for (const s of mixed(said)) {
      take(late, [s]);
      for (const n of out) if (at(late).gone.has(markOf(n.key.public))) assert.ok(!holds(late, n));
    }
    take(late, mixed(said));
    take(late, inside[0].known.said);
    assert.equal(names(late), want.join(" "), `round ${round}, late`);
    // A stranger's words move nothing.
    const stranger = machine("Z");
    const before = JSON.stringify(late.known);
    take(late, [adds(stranger, stranger), adds(stranger, late), ...inside.map((n) => removes(stranger, n))]);
    assert.equal(JSON.stringify(late.known), before);
  }
});

test("a thief with a stolen machine's keys signs whatever they like: once it is removed, none of theirs counts anywhere", () => {
  const { rnd, mixed } = chance(11);
  let closed = 0;
  for (let round = 0; round < 250; round++) {
    const [a, b, c, s] = ["A", "B", "C", "S"].map(machine);
    // The person's four, added in one of the ways four can be.
    const inside = [a];
    for (const n of mixed([b, c, s])) {
      join(inside[rnd(inside.length)], n);
      inside.push(n);
      tell(inside);
    }
    // B is stolen. The thief has its keys, and machines of their own.
    const [x, y] = ["X", "Y"].map(machine);
    const theirs = [b, x, y];
    const everyone = [a, b, c, s, x, y];
    const some = (/** @type {Node[]} */ list) => list.filter(() => rnd(2));
    const theft = Array.from({ length: 2 + rnd(7) }, () => {
      const by = theirs[rnd(3)];
      const other = everyone.filter((n) => n !== by);
      const n = other[rnd(other.length)];
      // Now and then for a machine that is not theirs, or with another machine's person's key.
      const at = rnd(4) ? hand(by) : { machine: everyone[rnd(6)].key.public, person: by.person };
      // And, for a machine of the person's, a key of the thief's own, signed for by the machines the thief has.
      return rnd(3) ? sayMember(rights(n, [{}, { person: everyone[rnd(6)].person.public }, { person: by.person.public, bind: bindOf(by.key, by.person) }][rnd(3)]), at) : removes(by, n, { lost: !!rnd(2), stays: some(other.filter((o) => o !== n)) });
    });
    // The person says so on one of the others, which knows only the person's own; they know no name of the thief's.
    const honest = [a, c, s];
    const by = honest[rnd(3)];
    const lost = removes(by, b, { lost: true });
    for (const n of honest) {
      const heard = mixed([...n.known.said, ...theft, lost]);
      const cut = rnd(heard.length);
      take(n, heard.slice(0, cut));
      take(n, heard.slice(cut));
      take(n, heard);
      const left = names(n).split(" ").filter(Boolean);
      assert.ok(!left.some((m) => "BXY".includes(m)), `round ${round}: ${n.name} holds ${left.join(" ")}`);
      if (left.length < 2) closed++;
    }
  }
  assert.ok(closed > 0 && closed < 750, `what a thief can do is part the person's machines (${closed} of 750), and these are added again`);
});

test("a stolen machine names no key of its own for another machine, nor makes one it was to rent the person's: a removal passes on neither", () => {
  // S is stolen: it says the thief's person's key speaks for M2, and that the server V is one of the person's own.
  const [m, m2, v, s, thief] = ["M", "M2", "V", "S", "T"].map(machine);
  join(m, s);
  join(m, m2);
  take(m, [adds(m, v, rented)]);
  tell([m, m2, s]);
  for (const bind of [m2.bind, bindOf(s.key, thief.person), bindOf(thief.key, thief.person), `${bindOf(m2.key, m2.person).split(".")[0]}.${bindOf(thief.key, thief.person).split(".")[1]}`, "", null])
    assert.equal(readStatement(sayMember(rights(m2, { person: thief.person.public, bind: /** @type {any} */ (bind) }), hand(s))), null, String(bind));
  // Nor does a machine say another's person's key is its own.
  assert.equal(readStatement(sayMember(rights(s, { person: m2.person.public, bind: `${bindOf(s.key, m2.person).split(".")[0]}.${s.bind.split(".")[1]}` }), hand(s))), null);
  take(m, [sayMember(rights(m2, { person: thief.person.public }), hand(s)), sayMember(rights(v), hand(s))]);
  assert.deepEqual(at(m).members.get(markOf(m2.key.public))?.persons, [m2.person.public]);
  assert.equal(at(m).members.get(markOf(v.key.public))?.role, "own", "while it stands, its word counts");
  const lost = removes(m, s, { lost: true });
  take(m, [lost]);
  assert.equal(names(m), "M2 V");
  assert.equal(at(m).members.get(markOf(v.key.public))?.role, "rented", "what it alone said of the server went with it");
  take(m2, [lost]);
  assert.deepEqual([names(m2), at(m2).members.get(markOf(v.key.public))?.role, at(m2).members.get(markOf(v.key.public))?.persons], ["M V", "rented", []]);
});

test("one shut out here vouches for no one here", () => {
  const [a, b, c, x] = ["A", "B", "C", "X"].map(machine);
  join(a, b);
  join(a, c);
  take(a, [adds(b, x), adds(b, c)]);
  const here = standing(a.known, NOW, { deaf: new Set([markOf(b.key.public)]) }).members;
  assert.deepEqual([here.has(markOf(x.key.public)), here.has(markOf(c.key.public)), here.has(markOf(b.key.public))], [false, true, true]);
  assert.equal(names(a), "B C X", "the others have it as it is");
});

test("a list as long as a thief likes jams nothing: what is kept is bounded, and the removal that ends it is heard", () => {
  const [a, b, s] = ["A", "B", "S"].map(machine);
  join(a, b);
  join(a, s);
  tell([a, b, s]);
  // A thief's keys are made once and named many times over: what fills the list is how much they say.
  const pads = Array.from({ length: 1024 }, (_, i) => markOf(String(i)));
  const spam = Array.from({ length: 90 }, (_, i) => sayRemoval({ key: made.get("X")?.key.public ?? machine("X").key.public, lost: false, stays: [], gone: [String(i).padStart(43, "0"), ...pads.slice(0, 1000)] }, hand(s)));
  take(b, spam);
  const size = () => b.known.said.reduce((n, x) => n + JSON.stringify(x).length, 0);
  assert.ok(size() <= KEPT_MOST && size() > KEPT_MOST / 2, String(size()));
  assert.equal(take(b, spam), false, "the same again is no news");
  const lost = removes(a, s, { lost: true });
  assert.ok(take(b, [lost]));
  assert.equal(names(b), "A");
  // And said the same way twice, a thing is one: a server that leaves a thousand times left once.
  const left = Array.from({ length: 50 }, () => sayLeave(machine("V").key, []));
  take(a, [adds(a, machine("V"), rented)]);
  take(a, left);
  assert.equal(a.known.said.filter((x) => x.type === "leave").length, 1);
});

test("a removal names what fits a statement, those the others hold first", () => {
  const [a, b, s] = ["A", "B", "S"].map(machine);
  join(a, b);
  join(a, s);
  const many = Array.from({ length: 70 }, () => makeKey());
  take(a, many.map((k) => sayMember({ key: k.public, ...rented, until: null }, hand(s))));
  assert.equal(at(a).members.size, 72);
  const lost = removes(a, s, { lost: true });
  assert.ok(readStatement(lost), "a removal that names more is none");
  assert.equal(/** @type {any} */ (lost).stays[0].key, b.key.public);
  take(a, [lost]);
  assert.ok(holds(a, b) && !holds(a, s));
});

test("whose a machine was stays known as others go: what a thief added is named as the stolen one goes, however often it was said to stay", () => {
  const [a, b, s, old, x, y] = ["A", "B", "S", "O", "X", "Y"].map(machine);
  for (const n of [b, s, old]) join(a, n);
  tell([a, b, s, old]);
  // The thief at S adds X, and X adds Y; the person removes an old machine meanwhile, and so says that both stay.
  take(a, [adds(s, x), adds(x, y)]);
  const brought = (/** @type {Node} */ at_, /** @type {Node} */ by) => broughtBy(at_.known, NOW, new Set([markOf(by.key.public)])).map((m) => [a, b, s, old, x, y].find((n) => markOf(n.key.public) === m)?.name).sort().join(" ");
  assert.equal(brought(a, s), "X Y");
  take(a, [removes(a, old)]);
  tell([a, b, s]);
  assert.deepEqual([brought(a, s), brought(b, s), brought(a, b)], ["X Y", "X Y", ""]);
  // Said to stay by a thief as well, in whoever's name.
  take(a, [removes(s, machine("Z"), { stays: [x] })]);
  assert.equal(brought(a, s), "X Y");
  // One the person kept as the machine that added it went is no other's.
  take(a, [removes(a, s)]);
  assert.deepEqual([names(a), brought(a, b)], ["B X Y", ""]);
});

test("what one machine alone brought is found through words that vouch for each other, and through one of them that went itself", () => {
  const [a, b, s, old, x, y, old2, z] = ["A", "B", "S", "O", "X", "Y", "O2", "Z"].map(machine);
  const all = [a, b, s, old, x, y, old2, z];
  const named = (/** @type {Iterable<string>} */ marks) => [...marks].map((m) => all.find((n) => markOf(n.key.public) === m)?.name).sort().join(" ");
  const brought = (/** @type {Node} */ at_, /** @type {Node} */ by) => named(broughtBy(at_.known, NOW, new Set([markOf(by.key.public)])));
  const here = (/** @type {Node} */ at_, /** @type {Node} */ shut) => named(heeding(at_.known, NOW, new Set([markOf(shut.key.public)])).members.keys());
  for (const n of [b, s, old]) join(a, n);
  take(a, [adds(s, x), adds(s, y), adds(x, y), adds(y, x)]);
  tell([a, b, s, old]);
  assert.deepEqual([brought(a, s), here(a, s)], ["X Y", "B O S"]);
  // Said to stay by the person here as an old machine went, they are the stolen one's still.
  take(a, [removes(a, old)]);
  tell([a, b, s]);
  assert.deepEqual([brought(a, s), here(a, s), brought(b, s), here(b, s)], ["X Y", "B S", "X Y", "A S"]);
  // Y was added on X as well as on S. X goes by its own word: Y is the stolen one's as before.
  take(a, [leaves(x, [a, s, y])]);
  assert.deepEqual([names(a), brought(a, s), here(a, s), brought(a, b)], ["B S Y", "Y", "B S", ""]);
  // Nor does it stand clean by two of the person's that each said it stays, or by removing the one that brought it.
  join(b, old2);
  tell([a, b, s]);
  take(b, [removes(b, old2)]);
  take(b, [adds(y, z), removes(z, y, { stays: [s] })]);
  tell([a, b, s]);
  assert.deepEqual([names(a), brought(a, s), brought(b, s)], ["B S Z", "Z", "Z"]);
  // Kept by the person as the stolen one went, it is theirs from then on.
  take(a, [removes(a, s)]);
  assert.deepEqual([names(a), brought(a, b), here(a, s)], ["B Z", "", "B Z"]);
});

test("what a stolen machine says of another goes with it: a server is rented again, and one of a second stolen one's is named", () => {
  const [a, b, s, v, old, x, y] = ["A", "B", "S", "V", "O", "X", "Y"].map(machine);
  const brought = (/** @type {Node} */ at_, /** @type {Node} */ by) => broughtBy(at_.known, NOW, new Set([markOf(by.key.public)])).map((m) => [a, b, s, v, old, x, y].find((n) => markOf(n.key.public) === m)?.name).sort().join(" ");
  for (const n of [b, s, old]) join(a, n);
  // A server is rented here; the thief has its key too, and says it is the person's own, which adds one of theirs.
  take(a, [adds(a, v, { ...rented, until: NOW + 50 }), adds(s, v), adds(v, y)]);
  const role = () => at(a).members.get(markOf(v.key.public));
  assert.deepEqual([names(a), role()?.role, role()?.until, brought(a, s)], ["B O S V Y", "own", null, "Y"]);
  // The person removes an old machine meanwhile, and then the stolen one.
  take(a, [removes(a, old, { lost: true })]);
  assert.equal(brought(a, s), "Y");
  // The old one was stolen as well: its key says X is theirs, which removes it to stand clean, and the other says so too.
  take(a, [adds(s, x), adds(old, x), removes(x, old, { stays: [a, s] })]);
  tell([a, b]);
  assert.deepEqual([brought(a, s), brought(b, s)], ["X Y", "X Y"]);
  take(a, [removes(b, machine("Z"))]);
  assert.deepEqual([brought(a, s), brought(b, s)], ["X Y", "X Y"]);
  const rest = restWithout(a.known, [s, x, y].map((n) => markOf(n.key.public)), NOW);
  take(a, [s, x, y].map((n) => sayRemoval({ key: n.key.public, lost: true, ...rest }, hand(a))));
  assert.deepEqual([names(a), role()?.role, role()?.persons, role()?.until], ["B V", "rented", [], NOW + 50]);
  tell([a, b]);
  assert.deepEqual([names(b), at(b).members.get(markOf(v.key.public))?.role], ["A V", "rented"]);
});

test("a machine retired keeps the person's what it brought, and the thief's the thief's, though those object to each other", () => {
  const [a, o, g, s, x, y] = ["A", "O", "G", "S", "X", "Y"].map(machine);
  const named = () => broughtBy(a.known, NOW, new Set([markOf(s.key.public)])).map((m) => [a, o, g, s, x, y].find((n) => markOf(n.key.public) === m)?.name).sort().join(" ");
  join(a, o);
  join(o, g);
  join(g, s);
  tell([a, o, g, s]);
  take(s, [removes(s, g)]);
  tell([a, o, s]);
  take(a, [adds(s, x), adds(x, y), adds(y, s), removes(x, g, { stays: [] })]);
  assert.equal(named(), "X Y");
  take(a, [removes(a, o)]);
  assert.deepEqual([names(a), named()], ["S X Y", "X Y"]);
});

test("a thief's machine that was said to stay brings no one in once it is gone, though the word that it stays still stands", () => {
  const [a, s, old, x, z] = ["A", "S", "O", "X", "Z"].map(machine);
  for (const n of [s, old]) join(a, n);
  take(a, [adds(s, x)]);
  take(a, [removes(a, old)]);
  take(a, [removes(s, x, { stays: [z] }), adds(x, z), removes(z, x)]);
  take(a, [removes(a, s, { lost: true, stays: [] })]);
  assert.equal(names(a), "");
  take(a, [adds(x, z), adds(z, x), adds(s, z)]);
  assert.equal(names(a), "");
});

test("whatever a thief says, in any order with what the person does, what the stolen machine brought is named and shut out as its own; and no machine of the person's is, while the thief removes none", () => {
  const [mine, theirs] = [["A", "B", "C", "D", "E", "F"], ["X", "Y", "Z"]].map((all) => all.map(machine));
  let named = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const { rnd, mixed } = chance(seed);
    const a = machine("A");
    const s = machine("S");
    /** @type {Node[]} */
    const own = [a];
    const removesMine = seed % 3 === 0;
    /** Told to every machine of the person's at once. @param {import("../src/services/group/statements.js").Statement[]} list */
    const say = (list) => void take(a, list);
    const as = (/** @type {Node} */ n) => ({ ...n, known: { ...n.known, said: a.known.said } });
    const any = (/** @type {Node[]} */ all) => all[rnd(all.length)];
    say([adds(a, s), adds(s, a)]);
    for (let step = 0; step < 14; step++) {
      const by = as(any(own.filter((n) => n.name === "A" || holds(a, n))));
      const thief = as(any([s, ...theirs]));
      const what = rnd(8);
      if (what < 2) {
        const n = any(mine);
        if (own.includes(n) || n.name === "A") continue;
        own.push(n);
        say([adds(by, n), adds(n, by)]);
      } else if (what === 2) {
        const n = any(own);
        if (n.name !== "A" && n.name !== by.name && holds(by, n)) say([rnd(2) ? leaves(n, mine) : removes(by, n, { lost: !rnd(2) })]);
      } else if (what === 3) say([leaves(any(theirs), mixed([a, s, ...theirs]).slice(rnd(5)))]);
      else if (what === 4) {
        const n = any(removesMine ? [...theirs, ...mine.slice(1)] : theirs);
        if (n.name !== thief.name) say([removes(thief, n, { stays: mixed([s, ...theirs, a]).slice(rnd(5)).filter((x) => x.name !== n.name) })]);
      } else say([adds(thief, any(theirs.filter((n) => n.name !== thief.name)))]);
      const stolen = markOf(s.key.public);
      for (const seen of [a, as(own[own.length - 1])]) {
        const st = at(seen);
        // One that is not theirs but by the thief's word, since one that led to it left, is as the thief's are.
        const clean = standing({ ...seen.known, said: seen.known.said.filter((x) => ![s, ...theirs].some((n) => n.key.public === (x.type === "leave" ? "" : x.from))) }, NOW).members;
        const [brought, here] = [broughtBy(seen.known, NOW, new Set([stolen])), heeding(seen.known, NOW, new Set([stolen])).members];
        for (const n of [...own, ...theirs]) {
          const mark = markOf(n.key.public);
          if (!st.members.has(mark) || (own.includes(n) && (removesMine || !clean.has(mark)))) continue;
          assert.deepEqual([n.name, brought.includes(mark), here.has(mark)], [n.name, theirs.includes(n), !theirs.includes(n)], `seed ${seed}, step ${step}, on ${seen.name}`);
          if (theirs.includes(n)) named++;
        }
      }
    }
    // Removed alone, what it brought is the person's own from then on.
    const kept = as(a);
    take(kept, [removes(kept, s)]);
    const stray = (/** @type {Node} */ n) => broughtBy(n.known, NOW, new Set());
    assert.deepEqual(stray(kept).filter((mark) => !stray(a).includes(mark)), [], `seed ${seed}`);
    // Removed with all it brought, nothing of the thief's is left, whatever they say then.
    const goes = [markOf(s.key.public), ...broughtBy(a.known, NOW, new Set([markOf(s.key.public)]))];
    const rest = restWithout(a.known, goes, NOW);
    say([s, ...theirs].filter((n) => goes.includes(markOf(n.key.public))).map((n) => sayRemoval({ key: n.key.public, lost: true, ...rest }, hand(a))));
    say(mixed([s, ...theirs].flatMap((n) => theirs.filter((x) => x.name !== n.name).map((x) => adds(n, x)))));
    assert.deepEqual([s, ...theirs].filter((n) => holds(a, n)).map((n) => n.name), [], `seed ${seed}`);
  }
  assert.ok(named > 200, String(named));
});

test("a flood of one machine's words fills its own room: another's removal is kept beside it, and so are theirs", () => {
  const [a, b, l, s, t] = ["A", "B", "L", "S", "T"].map(machine);
  for (const n of [b, l, s]) join(a, n);
  // Introduced to each other as well: what B says of S is its own word, which nothing pushes out.
  join(b, s);
  tell([a, b, l, s]);
  const pads = Array.from({ length: 1024 }, (_, i) => markOf(String(i)));
  let n = 0;
  const says = (/** @type {Node} */ by, /** @type {number} */ many) => sayRemoval({ key: machine("X").key.public, lost: false, stays: [], gone: [String(n++).padStart(43, "0"), ...pads.slice(0, many)] }, hand(by));
  /** As much as is kept, the last of it said in small words that leave no room for another. @param {Node} by */
  const flood = (by) => {
    /** @type {import("../src/services/group/statements.js").Statement[]} */
    const list = [];
    for (let left = KEPT_MOST; left > 0; left -= JSON.stringify(list.at(-1)).length) list.push(says(by, left > 60_000 ? 1000 : 1));
    return list;
  };
  // The thief at S says a machine of theirs stays as another goes, and has it say as much as they like.
  take(b, [removes(s, machine("Z"), { stays: [t] }), ...flood(t)]);
  // The PC, which never heard of T, removes S: heard at the next telling, whatever is told with it.
  const lost = removes(a, s, { lost: true });
  assert.ok(take(b, [lost]));
  assert.ok(b.known.said.some((x) => x.type === "removal" && x.sig === lost.sig));
  assert.ok(!holds(b, s));
  take(b, flood(t));
  assert.ok(!holds(b, s) && holds(b, a));
  // One that counts still has its own room, and no more: the PC's next word is kept beside all of it.
  const c = machine("C");
  join(a, c);
  tell([a, b]);
  take(b, flood(c));
  const next = removes(a, c, { lost: true });
  take(b, [next]);
  assert.ok(b.known.said.some((x) => x.type === "removal" && x.sig === next.sig));
  assert.equal(names(b), "A L");
  assert.ok(b.known.said.reduce((n, x) => n + JSON.stringify(x).length, 0) <= KEPT_MOST);
});

test("a flood of many machines a thief made leaves the words of those heard of before it", () => {
  const [a, b, s, old] = ["A", "B", "S", "O"].map(machine);
  join(a, b);
  join(a, old);
  join(b, s);
  tell([a, b, s, old]);
  take(a, [removes(a, old, { lost: true })]);
  tell([a, b, s]);
  const kept = b.known.said.find((x) => x.type === "removal");
  assert.ok(kept && !holds(b, old));
  // Each of theirs says a little less than that removal is long, all together more than is kept.
  const gone = Array.from({ length: 20 }, () => markOf(makeKey().public));
  for (let round = 0; round < 5; round++) {
    /** @type {import("../src/services/group/statements.js").Statement[]} */
    const said = [];
    for (let i = 0; i < 260; i++) {
      const n = { key: makeKey(), person: makeKey() };
      said.push(sayMember({ key: n.key.public, person: n.person.public, bind: bindOf(n.key, n.person), role: "own", works: true, until: null }, hand(s)));
      said.push(sayRemoval({ key: makeKey().public, lost: false, stays: [], gone }, { machine: n.key.public, person: n.person }));
    }
    take(b, said);
  }
  assert.ok(b.known.said.some((x) => x.sig === kept.sig));
  assert.ok(!holds(b, old));
  // Nor does it hush one whose bringer is gone, however long a chain the thief makes.
  const [mid, late] = ["Q", "R"].map(machine);
  join(a, mid);
  join(mid, late);
  tell([a, mid, late]);
  take(late, [removes(late, mid)]);
  tell([a, late]);
  tell([a, b]);
  const chain = Array.from({ length: 12 }, (_, i) => machine(`T${i}`));
  take(b, chain.map((n, i) => adds(i ? chain[i - 1] : s, n)));
  const word = removes(late, machine("U"));
  take(b, [word]);
  take(b, Array.from({ length: 1500 }, () => sayRemoval({ key: makeKey().public, lost: false, stays: [], gone }, hand(s))));
  assert.ok(holds(b, late) && b.known.said.some((x) => x.sig === word.sig));
  // Nor one the person adds only now.
  const c = machine("C");
  join(a, c);
  tell([a, b]);
  const its = removes(c, machine("W"));
  take(b, [its]);
  assert.ok(holds(b, c) && b.known.said.some((x) => x.sig === its.sig));
});

test("a stranger's list costs its reading alone: no signature of it is looked at", () => {
  const [a, z] = ["A", "Z"].map(machine);
  const one = adds(z, machine("X"));
  const list = Array.from({ length: 3000 }, (_, i) => ({ ...one, until: null, sig: `${String(i).padStart(86, "0")}`, key: `${one.key.slice(0, 110)}${String(i).padStart(12, "0")}` }));
  const t = performance.now();
  assert.equal(take(a, /** @type {any} */ (list)), false);
  assert.ok(performance.now() - t < 1000, "three thousand verified would take longer");
});
