// @ts-check
// What one Filament keeps of the person's machines (services/group/index.js): its keys sealed on disk, the person's key
// where the app keeps it, machines added, removed, shut out here, and what it passes on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGroup } from "../src/services/group/index.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { bindOf, sayCard, sayMember } from "../src/services/group/statements.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

const clock = { t: 1_000_000 };
/** @param {string} name @param {{ dataDir?: string | null, app?: boolean | string, id?: string }} [o]  `app`: the desktop app hands its person's key, that one or a new one; `id`: the one it says */
const filament = (name, { dataDir = null, app = true, id = `id-${name.toLowerCase()}` } = {}) => {
  const group = createGroup({ dataDir, machine: () => ({ id, name }), kind: () => (app ? "desktop" : "server"), now: () => clock.t });
  if (app) assert.ok(group.takePerson(app === true ? makeKey().private : app));
  return group;
};
/** @typedef {ReturnType<typeof filament>} Group */
/** Two machines joined: each takes the other's introduction. @param {Group} a @param {Group} b @param {Parameters<Group["add"]>[1]} [o] */
const join2 = (a, b, o) => {
  b.add(a.introduction(o?.role === "rented" ? { to: markOf(b.key()) } : {}));
  a.add(b.introduction(), o);
  tell(a, b);
};
/** @param {Group[]} all */
const tell = (...all) => {
  for (let more = true, n = 0; more; n++) {
    assert.ok(n < 20, "they tell each other the same without end");
    more = false;
    for (const from of all) for (const to of all) if (from !== to && to.member(markOf(from.key())) && from.member(markOf(to.key())) && to.hear(JSON.parse(JSON.stringify(from.news(markOf(to.key())))))) more = true;
  }
};
/** @param {Group} g */
const names = (g) => g.members().map((m) => m.card?.name ?? "?").sort().join(" ");
/** @param {(dir: string) => void} fn */
const inDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "filament-group-"));
  try {
    fn(dir);
  } finally {
    removeTreeSync(dir);
  }
};

test("a machine added on one is known to all, with its name and its addresses", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  c.card([{ url: "https://192.168.0.9:20343" }]);
  join2(b, c);
  tell(a, b, c);
  assert.deepEqual([names(a), names(b), names(c)], ["Laptop Mac", "Laptop PC", "Mac PC"]);
  assert.equal(a.member(markOf(c.key()))?.card?.ways[0].url, "https://192.168.0.9:20343");
  // The same told again is no news, and a newer card takes the place of the one before.
  assert.equal(a.hear(b.news(markOf(a.key()))), false);
  c.card([{ url: "https://192.168.0.10:20343" }]);
  tell(a, b, c);
  assert.equal(a.member(markOf(c.key()))?.card?.ways[0].url, "https://192.168.0.10:20343");
});

test("a rented server knows who may come in, by name, not where they are", () => {
  const [a, b] = ["PC", "Mac"].map((n) => filament(n));
  const v = filament("Server", { app: false });
  v.filePerson();
  join2(a, b);
  a.card([{ url: "https://192.168.0.4:20343" }]);
  join2(a, v, { role: "rented" });
  tell(a, b, v);
  assert.equal(v.members().length, 2);
  assert.equal(b.member(markOf(v.key()))?.role, "rented");
  assert.equal(b.member(markOf(v.key()))?.persons.length, 0, "no key of a person speaks for it");
  assert.equal(names(v), "Mac PC");
  assert.deepEqual(v.members().map((m) => m.card?.ways), [[], []]);
  // What it was told is its own: it passes none of it on, and none of the others takes it.
  assert.deepEqual(v.news(markOf(a.key())).cards.map((c) => c.name), ["Server"]);
  assert.equal(a.hear({ cards: b.news(markOf(v.key())).cards }), false);
  assert.equal(a.member(markOf(b.key()))?.card?.to, "");
});

test("the keys are sealed on disk, the app's person's key is not there, and all is there after a restart", () =>
  inDir((dir) => {
    const person = makeKey();
    const a = filament("PC", { dataDir: dir, app: person.private });
    const b = filament("Mac");
    join2(a, b);
    const text = readFileSync(join(dir, "group.json"), "utf8");
    assert.ok(!text.includes(a.machineKey().private) && !text.includes(person.private));
    const again = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }), now: () => clock.t });
    assert.equal(again.key(), a.key());
    assert.equal(names(again), "Mac");
    assert.equal(again.personAt(), "");
    assert.throws(() => again.remove(markOf(b.key())), /kept by the Filament app/);
    assert.ok(again.takePerson(person.private));
    assert.equal(again.personAt(), "app");
    again.remove(markOf(b.key()));
    assert.equal(names(again), "");
  }));

test("a list that cannot be read lets no one in, and is set aside", () =>
  inDir((dir) => {
    const a = filament("PC", { dataDir: dir });
    join2(a, filament("Mac"));
    writeFileSync(join(dir, "group.json"), "{ not whole");
    const again = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }) });
    assert.equal(again.members().length, 0);
    assert.notEqual(again.key(), a.key());
    assert.ok(readdirSync(dir).some((f) => f.startsWith("group.json.unreadable-")));
    // Sealed with a secret.key that is gone: the same.
    const other = readFileSync(join(dir, "group.json"), "utf8");
    assert.ok(existsSync(join(dir, "secret.key")));
    writeFileSync(join(dir, "secret.key"), `${Buffer.alloc(32, 7).toString("base64")}\n`);
    const third = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }) });
    assert.notEqual(third.key(), again.key());
    assert.ok(other);
  }));

test("a machine is added by the person's key alone: with none at hand on either, it is said and nothing is kept", () => {
  const [a, c] = ["PC", "Tablet"].map((n) => filament(n));
  const b = createGroup({ machine: () => ({ id: "id-mac", name: "Mac" }), now: () => clock.t });
  assert.throws(() => b.add(a.introduction()), /kept by the Filament app: open the app on this machine/);
  assert.throws(() => a.add(b.introduction()), /Mac has no key of yours at hand: open the Filament app on it/);
  assert.deepEqual([names(a), names(b)], ["", ""]);
  assert.ok(b.takePerson(makeKey().private));
  join2(a, b);
  b.add(c.introduction());
  tell(a, b);
  assert.equal(names(a), "Mac Tablet");
});

test("the file is any program's to write: it puts no key, no word and no machine in the person's name while the app keeps theirs", () =>
  inDir((dir) => {
    const person = makeKey();
    const a = filament("PC", { dataDir: dir, app: person.private });
    const [b, x] = ["Mac", "Thief"].map((n) => filament(n));
    join2(a, b);
    // A program here reads the machine's key, makes a person's key of its own, signs for a machine of its own, and writes it all in.
    const theirs = makeKey();
    const file = join(dir, "group.json");
    const j = JSON.parse(readFileSync(file, "utf8"));
    const them = x.introduction();
    const word = sayMember({ key: them.key, person: them.person, bind: them.bind, role: "own", works: true, until: null }, { machine: a.key(), person: theirs });
    const own = sayMember({ key: a.key(), person: theirs.public, bind: bindOf(a.machineKey(), theirs), role: "own", works: true, until: null }, { machine: a.key(), person: theirs });
    writeFileSync(file, JSON.stringify({ ...j, persons: [...j.persons, theirs.public], trusts: [[theirs.public, "A".repeat(86)]], said: [...j.said, own, word], words: [word] }));
    const again = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }), now: () => clock.t });
    assert.ok(again.takePerson(person.private));
    assert.equal(names(again), "Mac");
    again.card([{ url: "https://192.168.0.4:20343" }]);
    b.hear(again.news(markOf(b.key())));
    assert.equal(names(b), "PC");
    assert.ok(!b.member(markOf(a.key()))?.persons.includes(theirs.public));
    // The app's key taken out of it: the app is asked for another, which no other machine knows.
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), persons: [theirs.public], person: theirs.private }));
    const third = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }), now: () => clock.t });
    assert.equal(third.takePerson(person.private), false);
  }));

test("a key the app made anew is known to no other machine: that is said, nothing is removed by it, and one machine added again mends it", () =>
  inDir((dir) => {
    const a = filament("PC", { dataDir: dir });
    const [b, c] = ["Mac", "Laptop"].map((n) => filament(n));
    join2(a, b);
    join2(b, c);
    tell(a, b, c);
    const again = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }), now: () => clock.t });
    const fresh = makeKey();
    assert.equal(again.takePerson(fresh.private), false, "an older one this list never saw");
    assert.ok(again.takePerson(fresh.private, { fresh: true }));
    assert.equal(names(again), "Laptop Mac", "what the person said before stands here");
    assert.equal(again.personStrange(), true);
    assert.throws(() => again.remove(markOf(b.key())), /do not know your key here, which was made anew/);
    join2(again, b);
    tell(again, b, c);
    assert.equal(again.personStrange(), false);
    again.remove(markOf(c.key()));
    b.hear(again.news(markOf(b.key())));
    assert.equal(names(b), "PC");
  }));

test("an app that comes to a machine without one takes over, and the others know its key", () => {
  const v = filament("Server", { app: false });
  assert.equal(v.introduction().person, null);
  v.filePerson();
  assert.equal(v.personAt(), "file");
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, v);
  join2(v, b);
  assert.ok(v.takePerson(makeKey().private, { fresh: true }));
  assert.equal(names(v), "Mac PC", "what was said by the one before stands");
  assert.equal(v.personAt(), "app");
  v.add(c.introduction());
  tell(a, v, b);
  assert.equal(names(a), "Laptop Mac Server");
});

test("a machine removed on one is gone from all, and comes back with new keys alone", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  join2(a, c);
  tell(a, b, c);
  /** @type {any[]} */
  const heard = [];
  c.onChange((x) => heard.push(x));
  const old = b.introduction();
  a.remove(markOf(b.key()), { lost: true });
  c.hear(a.news(markOf(c.key())));
  assert.equal(names(c), "PC");
  assert.deepEqual(heard.map((x) => x.left.map((/** @type {any} */ m) => m.card.name)), [["Mac"]]);
  assert.throws(() => c.add(old), (/** @type {any} */ e) => e.gone === true);
  // It hears of it: it knows no one, has a new key, and wants a new one of its app.
  const was = b.key();
  b.hear(a.news(markOf(b.key())));
  assert.equal(b.members().length, 0);
  assert.notEqual(b.key(), was);
  assert.equal(b.personAt(), "");
  assert.equal(b.takePerson("not a key"), false);
  assert.ok(b.takePerson(makeKey().private));
  join2(c, b);
  tell(a, c, b);
  assert.equal(names(a), "Laptop Mac");
});

test("the app's key of a removed machine is taken up no more, and one of a machine that was lost nowhere", () => {
  const person = makeKey();
  const [a, b] = [filament("PC"), filament("Mac", { app: person.private })];
  join2(a, b);
  a.remove(markOf(b.key()), { lost: true });
  b.hear(a.news(markOf(b.key())));
  assert.equal(b.takePerson(person.private), false);
  // Whoever has it could speak for another machine by it.
  const c = filament("Laptop", { app: person.private });
  assert.throws(() => a.add(c.introduction()), /comes back with new keys/);
});

test("a machine that leaves, or was removed, asks for another key and is added again with it", () => {
  const [a, b] = ["PC", "Mac"].map((n) => filament(n));
  /** @type {boolean[]} */
  const keyless = [];
  b.onChange((c) => keyless.push(c.keyless));
  b.leave();
  assert.deepEqual(keyless, [true], "though it knew no one");
  assert.ok(b.takePerson(makeKey().private, { fresh: true }));
  join2(a, b);
  const old = b.key();
  const word = b.bye();
  b.leave();
  a.hear({ statements: [word] });
  assert.equal(names(a), "");
  assert.equal(b.personAt(), "");
  assert.throws(() => a.add(b.introduction()), /has no key of yours at hand/);
  assert.ok(b.takePerson(makeKey().private, { fresh: true }));
  assert.notEqual(b.key(), old);
  join2(a, b);
  assert.deepEqual([names(a), names(b)], ["Mac", "PC"]);
});

test("a key is kept in the file only where no app ever kept one", () =>
  inDir((dir) => {
    const v = filament("Server", { app: false, dataDir: dir });
    v.filePerson();
    v.filePerson();
    assert.equal(v.personAt(), "file");
    v.takePerson(makeKey().private, { fresh: true });
    const again = createGroup({ dataDir: dir, machine: () => ({ id: "id-server", name: "Server" }) });
    again.filePerson();
    assert.equal(again.personAt(), "", "its app's is not here now: another would speak for no one");
  }));

test("a card said to another machine, or another machine's card, adds no one; one of your own is not made a server you rent", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  assert.throws(() => a.add(b.introduction({ to: markOf(c.key()) })), /said who it is to another machine/);
  assert.throws(() => a.add({ ...b.introduction(), card: c.introduction().card }), /in a way this Filament reads/);
  assert.throws(() => a.add({ ...b.introduction(), person: c.introduction().person }), /in a way this Filament reads/);
  join2(a, b);
  assert.throws(() => a.add(b.introduction(), { role: "rented" }), /one of your own machines: remove it first/);
  assert.equal(a.member(markOf(b.key()))?.role, "own");
});

test("a machine whose list was lost takes the place of the one it was, where that is said to be it", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  join2(b, c);
  tell(a, b, c);
  const anew = filament("Mac");
  assert.throws(() => a.add(anew.introduction()), /goes by the id Mac says/);
  a.add(anew.introduction(), { instead: markOf(b.key()) });
  anew.add(a.introduction());
  tell(a, anew, c);
  assert.equal(names(a), "Laptop Mac");
  assert.deepEqual([a.member(markOf(b.key())), a.member(markOf(anew.key()))?.card?.name, names(c)], [null, "Mac", "Mac PC"]);
});

test("one shut out here brings no one in here, and what it alone brought is let in by a press of its own", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  a.block(markOf(b.key()), true);
  join2(b, c);
  // The laptop comes with the Mac's word for it.
  assert.ok(a.knownBy(b.news(markOf(c.key())).statements, c.key()));
  a.hear(c.news(markOf(a.key())));
  assert.equal(a.member(markOf(c.key()))?.blocked, true);
  a.block(markOf(c.key()), false);
  assert.deepEqual([a.member(markOf(c.key()))?.blocked, a.member(markOf(b.key()))?.blocked], [false, true]);
  // Removed while it is shut out, it takes along what it alone brought and no one let in here.
  const d = filament("Tablet");
  join2(b, d);
  a.hear(b.news(markOf(a.key())));
  assert.equal(a.member(markOf(d.key()))?.blocked, true);
  a.remove(markOf(b.key()), { lost: true });
  assert.equal(names(a), "Laptop");
});

test("a machine is named by whom it came, though the one between is gone, and those one that leaves brought stay together", () => {
  const [a, s, g, x] = ["PC", "Mac", "Mini", "Other"].map((n) => filament(n));
  join2(a, s);
  join2(s, g);
  join2(g, x);
  tell(a, s, g, x);
  x.remove(markOf(g.key()));
  tell(a, s, x);
  const names_ = (/** @type {Group} */ at, /** @type {Group} */ by) => at.broughtBy(markOf(by.key())).map((mark) => at.member(mark)?.card?.name);
  assert.deepEqual([names(a), names_(a, s), names_(a, x)], ["Mac Other", ["Other"], []]);
  const bye = JSON.parse(JSON.stringify(s.bye()));
  for (const n of [a, x]) assert.ok(n.hear({ statements: [bye] }));
  assert.deepEqual([names(a), names(x)], ["Other", "PC"]);
});

test("an id is said, not proved: one shut out here keeps no id from the machine whose it is", () => {
  const [a, b, c] = [filament("PC"), filament("Mac", { id: "id-laptop" }), filament("Laptop")];
  join2(a, b);
  const lies = (/** @type {number} */ seq) => sayCard({ id: "id-laptop", name: "Mac", kind: "desktop", seq, ways: [] }, b.machineKey());
  assert.ok(a.hear({ cards: [lies(50)] }));
  assert.throws(() => a.add(c.introduction()), /goes by the id Laptop says/);
  a.block(markOf(b.key()), true);
  join2(a, c);
  assert.equal(a.member(markOf(c.key()))?.card?.name, "Laptop");
  assert.equal(a.hear({ cards: [lies(51)] }), false);
});

test("a machine is known by the first id its key said: a thief shakes off nothing that was paired by it, and its removal says it to those that never heard", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  c.add(a.introduction());
  a.add(c.introduction());
  const other = sayCard({ id: "id-another", name: "Mac", kind: "desktop", seq: 50, ways: [] }, b.machineKey());
  assert.equal(a.hear({ cards: [other] }), false);
  assert.throws(() => a.add({ ...b.introduction(), card: other }), /says another id than it had/);
  // The laptop hears the thief's before it hears of the Mac from the PC.
  c.hear({ statements: a.news(markOf(c.key())).statements, cards: [other] });
  assert.equal(c.member(markOf(b.key()))?.card?.id, "id-another");
  a.remove(markOf(b.key()), { lost: true });
  tell(a, c);
  assert.deepEqual([names(c), c.idsRemoved(b.key())], ["PC", ["id-mac"]]);
});

test("a machine that finds itself with another id takes new keys, and says its list is lost till one of the person's own tells it", () =>
  inDir((dir) => {
    const [a, b, c, r] = [filament("PC", { dataDir: dir, app: false }), ...["Mac", "Laptop", "Server"].map((n) => filament(n))];
    a.filePerson();
    join2(a, b);
    join2(b, c);
    tell(a, b, c);
    const again = filament("PC", { dataDir: dir, app: false, id: "id-new" });
    assert.notEqual(again.key(), a.key());
    assert.deepEqual([names(again), again.unread()], ["", true]);
    assert.equal(filament("PC", { dataDir: dir, app: false, id: "id-new" }).key(), again.key(), "once");
    again.filePerson();
    join2(again, r, { role: "rented" });
    assert.equal(again.unread(), true, "a rented server knows no others");
    b.add(again.introduction());
    again.add(b.introduction());
    assert.equal(again.unread(), true, "not told yet: the others are not to be taken for gone");
    again.hear(b.news(markOf(again.key())), { by: markOf(b.key()) });
    assert.deepEqual([names(again), again.unread()], ["Laptop Mac PC Server", false]);
  }));

test("a rented server that says a machine's id first keeps it from no machine of the person's", () => {
  const [a, b, r] = [filament("PC"), filament("Mac"), filament("Server", { id: "id-mac" })];
  join2(a, r, { role: "rented" });
  assert.equal(a.member(markOf(r.key()))?.card?.id, "id-mac");
  join2(a, b);
  assert.deepEqual([a.member(markOf(b.key()))?.card?.id, a.member(markOf(r.key()))?.card], ["id-mac", null]);
  r.card([{ url: "https://192.168.0.66:20343" }]);
  assert.equal(a.hear(r.news(markOf(a.key()))), false, "nor takes it back");
  assert.equal(a.member(markOf(b.key()))?.card?.name, "Mac");
});

test("shut out here is this machine's own word: the others keep it, and it is let in again here", () => {
  const [a, b, c] = ["PC", "Mac", "Laptop"].map((n) => filament(n));
  join2(a, b);
  join2(a, c);
  tell(a, b, c);
  c.block(markOf(b.key()), true);
  assert.equal(c.member(markOf(b.key()))?.blocked, true);
  tell(a, b, c);
  assert.equal(c.member(markOf(b.key()))?.blocked, true, "no news from the others undoes it");
  assert.equal(a.member(markOf(b.key()))?.blocked, false);
  c.block(markOf(b.key()), false);
  assert.equal(c.member(markOf(b.key()))?.blocked, false);
});

test("a folder put back from a copy goes past the card it does not remember", () => {
  const [a, b] = ["PC", "Mac"].map((n) => filament(n));
  join2(a, b);
  for (const n of [1, 2, 3]) a.card([{ url: `https://192.168.0.${n}:20343` }]);
  tell(a, b);
  const seq = b.member(markOf(a.key()))?.card?.seq ?? 0;
  inDir((dir) => {
    // The same machine as an old copy has it: its key, no card.
    writeFileSync(join(dir, "group.json"), JSON.stringify({ version: 1, machine: a.machineKey().private, person: a.personKey()?.private, persons: [a.personKey()?.public], said: a.news(markOf(b.key())).statements, seq: 1 }));
    const back = createGroup({ dataDir: dir, machine: () => ({ id: "id-pc", name: "PC" }), now: () => clock.t });
    back.card([{ url: "https://10.0.0.5:20343" }]);
    back.hear(b.news(markOf(back.key())));
    back.card([{ url: "https://10.0.0.5:20343" }]);
    b.hear(back.news(markOf(b.key())));
    assert.equal(b.member(markOf(a.key()))?.card?.ways[0].url, "https://10.0.0.5:20343");
    assert.ok((b.member(markOf(a.key()))?.card?.seq ?? 0) > seq);
  });
});

test("words that are none, or a stranger's, change nothing", () => {
  const [a, b] = ["PC", "Mac"].map((n) => filament(n));
  join2(a, b);
  const stranger = { machine: makeKey().public, person: makeKey() };
  for (const told of [{}, { statements: "x", cards: 5 }, { statements: [null, 1, {}, { type: "removal", stays: 1 }], cards: [null, {}] }, { statements: [sayMember({ key: stranger.machine, person: null, bind: null, role: "rented", works: false, until: null }, stranger)] }])
    assert.equal(a.hear(/** @type {any} */ (told)), false);
  assert.equal(names(a), "Mac");
});
