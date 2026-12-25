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
import { sayMember } from "../src/services/group/statements.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

const clock = { t: 1_000_000 };
/** @param {string} name @param {{ dataDir?: string | null, app?: boolean | string }} [o]  `app`: the desktop app hands its person's key, that one or a new one */
const filament = (name, { dataDir = null, app = true } = {}) => {
  const group = createGroup({ dataDir, machine: () => ({ id: `id-${name.toLowerCase()}`, name }), kind: () => (app ? "desktop" : "server"), now: () => clock.t });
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

test("a machine whose app is closed as it is added is passed on once the app is open", () => {
  const [a, c] = ["PC", "Tablet"].map((n) => filament(n));
  const b = createGroup({ machine: () => ({ id: "id-mac", name: "Mac" }), now: () => clock.t });
  b.add(a.introduction());
  a.add(b.introduction());
  assert.equal(names(b), "PC", "this Filament believes its own person");
  b.add(c.introduction());
  tell(a, b);
  assert.equal(names(a), "Mac", "nothing signed yet");
  assert.ok(b.takePerson(makeKey().private));
  tell(a, b);
  assert.equal(names(a), "Mac", "a key the others do not know yet says nothing to them");
  // Added again where it is known, its key goes with it.
  a.add(b.introduction());
  tell(a, b);
  assert.equal(names(a), "Mac Tablet");
});

test("an app that comes to a machine without one takes over, and the others know its key", () => {
  const v = filament("Server", { app: false });
  assert.equal(v.introduction().person, null);
  v.filePerson();
  assert.equal(v.personAt(), "file");
  const [a, c] = ["PC", "Laptop"].map((n) => filament(n));
  join2(a, v);
  assert.ok(v.takePerson(makeKey().private));
  assert.equal(v.personAt(), "app");
  v.add(c.introduction());
  tell(a, v);
  assert.equal(names(a), "Laptop Server");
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

test("the app's key of a removed machine is taken up no more", () => {
  const person = makeKey();
  const [a, b] = [filament("PC"), filament("Mac", { app: person.private })];
  join2(a, b);
  a.remove(markOf(b.key()));
  b.hear(a.news(markOf(b.key())));
  assert.equal(b.takePerson(person.private), false);
  // Nor on another machine: its old words would count again.
  const c = filament("Laptop", { app: person.private });
  assert.throws(() => a.add(c.introduction()), /comes back with new keys/);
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
  for (const told of [{}, { statements: "x", cards: 5 }, { statements: [null, 1, {}, { type: "removal", stays: 1 }], cards: [null, {}] }, { statements: [sayMember({ key: stranger.machine, person: null, role: "rented", works: false, until: null }, stranger)] }])
    assert.equal(a.hear(/** @type {any} */ (told)), false);
  assert.equal(names(a), "Mac");
});
