// @ts-check
// The tickets a website signs for its visitors and its own calls, and the visits they begin (src/services/embed.js):
// what is no ticket of this Filament's opens nothing, none is taken twice — a restart in between or not —, and a visit
// is kept by its secret's hash alone.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EMBED_PORT, EMBED_VAR, SKEW_MS, TicketRefused, UNREAD_VISITOR, VISIT_MS, VISITS_MOST, createVisits, embedSettings, readTicket, visitClaims, visitOpens, visitStands, visitorOf } from "../src/services/embed.js";
import { validateConfig } from "../src/services/config/store.js";
import { defaultConfig } from "../src/config.js";
import { SITE, website } from "./helpers/embed.js";
import { removeEmptyDirSync } from "../src/files/remove-tree.js";
import { scratchDir } from "./helpers/scratch.js";

const site = website();
const open = (/** @type {any} */ more = {}) => embedSettings({ embed: site.settings(more) }, {}).settings;
const settings = open();
const refusedAs = (/** @type {() => any} */ fn, /** @type {RegExp} */ words, status = 401) =>
  assert.throws(fn, (/** @type {any} */ e) => e instanceof TicketRefused && e.status === status && words.test(e.message));

describe("a ticket", () => {
  test("of the website's, made out to this Filament, is read", () => {
    const c = readTicket(site.visit({ name: "Ana" }), "visit", settings);
    assert.deepEqual([c.sub, c.name, c.site], ["ana", "Ana", SITE]);
  });

  const now = Math.floor(Date.now() / 1000);
  const stranger = generateKeyPairSync("ed25519").privateKey;
  const forged = (() => {
    const said = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${site.visit().split(".")[1]}`;
    return `${said}.${createHmac("sha256", site.key).update(said).digest("base64url")}`;
  })();
  for (const [what, ticket, words] of /** @type {[string, string, RegExp][]} */ ([
    ["nothing", "", /no ticket/],
    ["words that are no JWT", "hello", /no ticket/],
    ["one too long", `${"a".repeat(40_000)}.b.c`, /no ticket/],
    ["one signed by another key", site.ticket({ use: "visit", sub: "ana" }, { signer: stranger }), /not signed by/],
    ["one signed with the public key as a password", forged, /alg "EdDSA"/],
    ["one that says it is not signed", `${Buffer.from('{"alg":"none"}').toString("base64url")}.${site.visit().split(".")[1]}.`, /alg "EdDSA"/],
    ["one with a header Filament must understand", site.ticket({ use: "visit" }, { head: { alg: "EdDSA", crit: ["b64"] } }), /no crit/],
    ["one whose claims were changed after it was signed", site.visit().replace(/\.[^.]+\./, `.${Buffer.from(JSON.stringify({ sub: "bob" })).toString("base64url")}.`), /not signed by/],
    ["one for another Filament", site.visit({ aud: "other" }), /another Filament/],
    ["a call's ticket", site.ticket({ use: "call" }), /opens no visit/],
    ["one past its time", site.visit({ iat: now - 200, exp: now - 140 }), /ran out/],
    ["one from the future", site.visit({ iat: now + 200, exp: now + 240 }), /in the future/],
    ["one good for an hour", site.visit({ exp: now + 3600 }), /60 seconds later at most/],
    ["one that says no end", site.visit({ exp: undefined }), /when it was made/],
    ["one with no id of its own", site.visit({ jti: undefined }), /an id of its own/],
  ]))
    test(`${what} is refused`, () => refusedAs(() => readTicket(ticket, "visit", settings), words));

  test("is good a little past its end, for a clock that stands elsewhere", () => {
    const at = (now - 60) * 1000;
    const t = site.visit({ iat: now - 60, exp: now });
    assert.ok(readTicket(t, "visit", settings, at + 60_000 + SKEW_MS - 1000));
    assert.throws(() => readTicket(t, "visit", settings, at + 60_000 + SKEW_MS + 1000), /ran out/);
  });

  test("may be signed by either of two keys, as the website changes them", () => {
    const next = website();
    const both = open({ keys: [next.key, site.key] });
    assert.ok(readTicket(site.visit(), "visit", both));
    assert.ok(readTicket(next.visit(), "visit", both));
  });
});

describe("what a visit's ticket opens", () => {
  test("its visitor, website, view, chats and folder, the rest left out", () => {
    const got = visitClaims(readTicket(site.visit({ name: "Ana", chats: ["h1", "h2", "h1"], folder: "/work/a", approve: true, more: 1 }), "visit", settings), settings);
    assert.deepEqual(got, { visitor: "ana", name: "Ana", site: SITE, view: "chat", opens: "chat", chats: ["h1", "h2"], folder: "/work/a", approve: true, signer: got.signer });
    assert.match(got.signer, /^[\w-]{16}$/);
    assert.deepEqual(visitClaims(readTicket(site.visit(), "visit", settings), settings), { visitor: "ana", name: "", site: SITE, view: "chat", opens: "chat", chats: null, folder: null, approve: false, signer: got.signer });
    const all = { ...settings, full: true };
    const opens = (/** @type {any} */ claims) => visitClaims(readTicket(site.visit({ view: "full", ...claims }), "visit", all), all).opens;
    assert.deepEqual([opens({}), opens({ opens: "chat" })], ["full", "chat"], "a visit to the whole may open on its chat");
    assert.throws(() => opens({ opens: "panes" }), /opens/);
  });
  for (const [what, claims, words, status] of /** @type {[string, any, RegExp, number][]} */ ([
    ["no visitor", { sub: "" }, /no visitor/, 400],
    ["a visitor of two lines", { sub: "a\nb" }, /no visitor/, 400],
    ["the name Filament keeps for one it cannot read", { sub: UNREAD_VISITOR }, /no visitor/, 400],
    ["a website that is none of its own", { site: "https://other.example" }, /none of this Filament's websites/, 403],
    ["the whole of Filament, where that is off", { view: "full" }, /opens whole to no ticket/, 403],
    ["a view there is none of", { view: "admin" }, /"chat" or "full"/, 400],
    ["chats that are no ids", { chats: ["../x"] }, /list of chats' ids/, 400],
    ["chats as one word", { chats: "h1" }, /list of chats' ids/, 400],
  ]))
    test(`${what} is refused`, () => refusedAs(() => visitClaims(readTicket(site.visit(claims), "visit", settings), settings), words, status));
  test("a yes to permissions is the ticket's alone, said as true", () => {
    for (const approve of ["true", 1, null]) assert.equal(visitClaims(readTicket(site.visit({ approve }), "visit", settings), settings).approve, false);
  });
});

describe("the visits", () => {
  /** @param {any} [o] */
  const claims = (o = {}) => ({ visitor: "ana", name: "", site: SITE, view: /** @type {const} */ ("chat"), chats: /** @type {string[] | null} */ (null), folder: null, approve: false, ...o });
  const exp = () => Math.floor(Date.now() / 1000) + 60;

  test("a ticket is taken once, after a restart too, and forgotten once it could be taken no more", () => {
    const dataDir = scratchDir("filament-visits-");
    let at = Date.now();
    const visits = createVisits({ dataDir, now: () => at });
    const t = { jti: "ticket-0001", exp: exp() };
    visits.spend(t);
    refusedAs(() => visits.spend(t), /used already/);
    refusedAs(() => createVisits({ dataDir }).spend(t), /used already/);
    at += 60_000 + SKEW_MS + 5000;
    visits.sweep();
    assert.ok(JSON.parse(readFileSync(join(dataDir, "embed.json"), "utf8")).spent.length <= 1);
    visits.spend({ jti: "ticket-0002", exp: exp() });
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "embed.json"), "utf8")).spent.map((/** @type {any} */ x) => x[0]), ["ticket-0002"]);
  });

  test("a visit is opened by its secret alone, which is nowhere on the disk, and goes on after a restart", () => {
    const dataDir = scratchDir("filament-visits-");
    const { visit, secret } = createVisits({ dataDir }).begin(claims());
    const kept = readFileSync(join(dataDir, "embed.json"), "utf8");
    assert.ok(!kept.includes(secret) && !kept.includes(secret.slice(4)));
    const again = createVisits({ dataDir });
    assert.equal(again.of(secret)?.id, visit.id);
    assert.ok(!("hash" in /** @type {any} */ (again.of(secret))), "what opens it is said to nobody");
    for (const wrong of ["", null, visit.id, secret.slice(0, -1), JSON.parse(kept).visits[0].hash]) assert.equal(again.of(wrong), null);
  });

  test("it ends at its time, as its visitor leaves, or as the website lets them go, and says so once", () => {
    let at = 1_000_000;
    const visits = createVisits({ now: () => at });
    /** @type {string[]} */
    const over = [];
    visits.onEnd((id) => over.push(id));
    const [a, b, c] = [claims(), claims({ visitor: "bob" }), claims({ visitor: "bob" })].map((x) => visits.begin(x));
    visits.leave(a.visit.id);
    assert.deepEqual([visits.of(a.secret), over], [null, [a.visit.id]]);
    assert.equal(visits.leaveAll("bob"), 2);
    assert.equal(visits.leaveAll("bob"), 0);
    assert.deepEqual(over.slice(1).sort(), [b.visit.id, c.visit.id].sort());
    const d = visits.begin(claims());
    at += VISIT_MS;
    assert.equal(visits.of(d.secret), null, "past its time it opens nothing, swept or not");
    visits.sweep();
    assert.equal(over.at(-1), d.visit.id);
  });

  test("a second ticket of the same visitor's in one browser goes on with their visit, and opens both tickets' chats", () => {
    const visits = createVisits();
    const first = visits.begin(claims({ chats: ["h1"] }));
    visits.started(first.visit.id, "h9");
    const second = visits.begin(claims({ chats: ["h2"], approve: true }), first.secret);
    assert.deepEqual([second.secret, second.visit.id, second.visit.chats, second.visit.started, second.visit.approve], [first.secret, first.visit.id, ["h1", "h2"], ["h9"], true]);
    assert.equal(visits.begin(claims(), first.secret).visit.chats, null, "one that names none opens all of theirs");
  });

  test("another view of the same visitor's stands beside the first; another visitor's ticket ends both", () => {
    const visits = createVisits();
    const ana = visits.begin(claims({ chats: ["h1"] }));
    visits.started(ana.visit.id, "h9");
    const full = visits.begin(claims({ view: "full" }), null, ana.secret);
    assert.deepEqual([full.goesOn, full.alone, visits.of(ana.secret)?.started], [false, false, ["h9"]]);
    const bob = visits.begin(claims({ visitor: "bob", chats: ["h3"] }), ana.secret, full.secret);
    assert.deepEqual([bob.alone, visits.of(ana.secret), visits.of(full.secret)], [true, null, null]);
    assert.deepEqual([bob.visit.chats, bob.visit.started], [["h3"], []], "nothing of Ana's comes with it");
  });

  test("no more than so many are kept: the one nearest its end goes for a new one", () => {
    let at = 1_000_000;
    const visits = createVisits({ now: () => at++ });
    const first = visits.begin(claims());
    const second = visits.begin(claims({ visitor: "b" }));
    visits.begin(claims(), first.secret);
    for (let i = 2; i <= VISITS_MOST; i++) visits.begin(claims({ visitor: `v${i}` }));
    assert.ok(visits.of(first.secret), "gone on with since, it ends later");
    assert.equal(visits.of(second.secret), null);
  });

  test("it ends as its website, its key, the whole's switch or the door is taken from the settings, after a restart too", () => {
    const other = website();
    const both = { keys: [site.key, other.key], sites: [SITE, "https://two.example"], full: true };
    const begin = (/** @type {ReturnType<typeof createVisits>} */ visits, /** @type {any} */ by, /** @type {any} */ said) => visits.begin(visitClaims(readTicket(by.visit(said), "visit", now), now));
    let now = open(both);
    const dataDir = scratchDir("filament-visits-");
    const visits = createVisits({ dataDir, stands: (v) => visitStands(v, now) });
    /** @type {string[]} */
    const over = [];
    visits.onEnd((id) => over.push(id));
    const plain = begin(visits, site, {});
    const second = begin(visits, site, { sub: "bob", site: "https://two.example" });
    const signed = begin(visits, other, { sub: "cleo" });
    const whole = begin(visits, site, { sub: "dan", view: "full" });
    visits.sweep();
    assert.deepEqual(over, []);
    for (const [gone, embed] of /** @type {[any, any][]} */ ([[second, { ...both, sites: [SITE] }], [signed, { ...both, keys: [site.key] }], [whole, { ...both, full: false }], [plain, { ...both, enabled: false }]])) {
      now = open(embed);
      assert.equal(visits.of(gone.secret), null);
      assert.equal(createVisits({ dataDir, stands: (v) => visitStands(v, now) }).of(gone.secret), null);
      now = open(both);
      assert.ok(visits.of(gone.secret), "until it is swept, the settings may come back");
      now = open(embed);
      visits.sweep();
      assert.equal(over.at(-1), gone.visit.id);
      now = open(both);
      assert.equal(visits.of(gone.secret), null);
      assert.ok(gone === plain || visits.of(plain.secret));
    }
  });

  test("a visitor begins so many chats in an hour, whichever visit they are in, and another as many", () => {
    let at = 1_000_000;
    const visits = createVisits({ now: () => at });
    const [a, b, c] = [claims(), claims(), claims({ visitor: "bob" })].map((x) => visits.begin(x).visit);
    for (let i = 0; i < 60; i++) assert.equal(visits.mayStart(i % 2 ? a : b), true);
    assert.deepEqual([visits.mayStart(a), visits.mayStart(b), visits.mayStart(c)], [false, false, true]);
    at += 3_600_000;
    assert.equal(visits.mayStart(a), true);
  });

  test("a file that cannot be read signs the visitors out and is said, and stops nothing", () => {
    const dataDir = scratchDir("filament-visits-");
    writeFileSync(join(dataDir, "embed.json"), "{ not json");
    /** @type {string[]} */
    const said = [];
    const visits = createVisits({ dataDir, log: (_l, m) => said.push(m) });
    assert.match(said[0], /sign in again/);
    assert.ok(visits.of(visits.begin(claims()).secret));
  });

  test("a disk that takes no write loses no visit's end and throws at nobody but a ticket, and is written once it does", () => {
    const dataDir = scratchDir("filament-visits-");
    /** @type {string[]} */
    const said = [];
    const visits = createVisits({ dataDir, log: (_l, m) => said.push(m) });
    const [a, b] = [visits.begin(claims()), visits.begin(claims({ visitor: "bob" }))];
    const tmp = join(dataDir, "embed.json.tmp");
    mkdirSync(tmp);
    visits.leave(a.visit.id);
    visits.sweep();
    assert.equal(visits.of(a.secret), null);
    assert.ok(said.length >= 2 && said.every((m) => /could not be written/.test(m)), said.join("\n"));
    assert.throws(() => visits.spend({ jti: "ticket-0001", exp: exp() }));
    removeEmptyDirSync(tmp);
    visits.sweep();
    const after = createVisits({ dataDir });
    assert.equal(after.of(a.secret), null);
    assert.ok(after.of(b.secret));
    refusedAs(() => after.spend({ jti: "ticket-0001", exp: exp() }), /used already/);
  });

  test("a visit opens a chat made for its visitor, or one its ticket names, and never a chat of the person's", () => {
    const v = /** @type {any} */ ({ ...claims(), started: [] });
    assert.deepEqual([visitOpens(v, "h1", "ana"), visitOpens(v, "h1", "bob"), visitOpens(v, "h1", null), visitOpens(v, "h1", UNREAD_VISITOR)], [true, false, false, false]);
    const named = { ...v, chats: ["h1"], started: ["h2"] };
    assert.deepEqual([visitOpens(named, "h1", "bob"), visitOpens(named, "h2", "ana"), visitOpens(named, "h3", "ana"), visitOpens(named, "h1", null)], [true, true, false, false]);
  });

  test("a chat whose record cannot be read is taken for a visitor's, which opens it to nobody", () => {
    const broken = { metaOf: () => { throw new Error("no"); } };
    assert.equal(visitorOf(broken, "h1"), UNREAD_VISITOR);
    assert.deepEqual([visitorOf({ metaOf: () => ({ visitor: "ana" }) }, "h1"), visitorOf({ metaOf: () => ({}) }, "h1"), visitorOf(null, "h1"), visitorOf(broken, "")], ["ana", null, null, null]);
  });
});

describe("the door's settings", () => {
  test("off as they ship, and the start's own variable wins over the config's, on by being there", () => {
    const shipped = embedSettings(defaultConfig().server, {});
    assert.deepEqual([shipped.settings.enabled, shipped.settings.port, shipped.problem], [false, EMBED_PORT, ""]);
    const { enabled: _on, ...own } = site.settings({ port: 9000, host: "0.0.0.0" });
    const got = embedSettings({ embed: { enabled: false, name: "other" } }, { [EMBED_VAR]: JSON.stringify(own) });
    assert.deepEqual([got.problem, got.settings.enabled, got.settings.name, got.settings.host, got.settings.port], ["", true, "hosted", "0.0.0.0", 9000]);
    assert.equal(embedSettings({}, { [EMBED_VAR]: JSON.stringify({ ...own, enabled: false }) }).settings.enabled, false);
  });

  const pem = String(generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
  const rsa = String(generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" }));
  for (const [what, embed, words] of /** @type {[string, any, RegExp][]} */ ([
    ["no name", { name: " " }, /name is empty/],
    ["no key", { keys: [] }, /keys is empty/],
    ["the website's private key", { keys: [pem] }, /private key: it stays with the website/],
    ["a key of another kind", { keys: [rsa] }, /another kind/],
    ["what is no key", { keys: ["abc"] }, /keys\[0\] is not usable/],
    ["no website", { sites: [] }, /sites is empty/],
    ["a website over plain http", { sites: ["http://site.example"] }, /no website's address/],
    ["any website", { sites: ["*"] }, /no website's address/],
    ["a pattern of websites", { sites: ["https://*.site.example"] }, /with no \*/],
    ["a port there is none of", { port: 70000 }, /port must be/],
  ]))
    test(`${what}: it does not open, and says why`, () => assert.match(embedSettings({ embed: site.settings(embed) }, {}).problem, words));

  test("a variable that does not read opens nothing, whatever the config says", () => {
    const got = embedSettings({ embed: site.settings() }, { [EMBED_VAR]: "{ nope" });
    assert.match(got.problem, /FILAMENT_EMBED does not read as JSON/);
    assert.deepEqual([got.settings.enabled, got.settings.keys, got.settings.sites], [true, [], []]);
  });

  test("a key is taken as its PEM too, its lines broken or written with \\n; a website by its origin", () => {
    const pub = String(generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" }));
    const got = open({ keys: [pub, pub.replaceAll("\n", "\\n")], sites: ["https://site.example/page?x=1", "http://localhost:3000"] });
    assert.deepEqual([got.keys.length, got.sites], [2, [SITE, "http://localhost:3000"]]);
  });

  test("its port is no other listener's of Filament's", () => {
    const cfg = defaultConfig();
    cfg.server.embed = site.settings({ port: cfg.server.port });
    assert.match(validateConfig(cfg).errors.join("\n"), /server\.embed\.port \d+ is another of Filament's listeners'/);
    cfg.server.embed.enabled = false;
    assert.deepEqual(validateConfig(cfg).errors, []);
    cfg.server.embed = site.settings({ port: EMBED_PORT });
    assert.deepEqual(validateConfig(cfg).errors, []);
  });
});
