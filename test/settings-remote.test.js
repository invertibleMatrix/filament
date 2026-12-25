// @ts-check
// Settings › Machines as this computer is reached and shared, and the pairing page (the owner's remote Filament of
// 11-06, Part 1; one page in place of Remote access since 12-25): this computer picked, with its network, its tailnet
// and what a program here needs; a code made here from Add — counted down, a link for each address another machine
// reaches this one at, the tailnet's first, with a QR code for a phone, everything or only look — closed by the device
// that claims it, by its time or with its sheet; the devices paired, with when each was last here, Sign it out and
// Forget; read from another machine, a code is that machine's to make and the device it is signs itself out. The
// pairing page's words and link; and the harness, opened by a browser no one paired, sends it to the pairing page.
// DOM-free: the fake `h`, a scripted `api`, a clock and a timer the test turns.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { textOf } from "./helpers/fake-dom.js";
import { byClass, detailOf, entryAt, every, flip, groupsIn, isOn, isStill, listed, openMachines, pick, press, pressAt, rowAt, sectionOf, settle, stateIn, subOf, switchOf, unfold, unfoldThere } from "./helpers/machines-page.js";
import { leftWords, deviceWords, expiryWords, NEW_KEY_WORDS, linksOf, RAN_OUT_UNREAD_WORDS, SEARCH_ROWS, onTailnet, qrSvg, QR_MODULE, QR_TAILNET_WORDS, QR_LAN_WORDS } from "../src/ui/harness/settings/machine-words.js";
import { qrcode } from "../src/ui/harness/vendor/qr/qrcode.mjs";
import { pairLinks } from "../src/http/admin/remote.js";
import { MOVED, SECTIONS, PAGE_ROWS } from "../src/ui/harness/settings/page.js";
import { readFileSync } from "node:fs";
import { codeOf, deviceName, claimWords, clearWords, givenName, goesTo, inTheClear, mountPair, LOOK_PATH, NO_NAME_WORDS, SLOW_NAME_WORDS, opensAt, pageMove, pageNameOf, printOf, printWords } from "../src/ui/pair.js";
import { startApp } from "./helpers/app.js";
import { mockTimers } from "./helpers/clock.js";

const T0 = Date.parse("2026-11-06T12:00:00Z");
/** A pairing's link as the network's listener makes it: https, the code and the certificate's fingerprint. */
const LINK = `https://192.168.1.20:20343/ui/pair.html#code=ABCD-EFGH&fp=${"AB".repeat(32)}`;

/** What Add offers, as its sheet says each. */
const COMPUTER = "A computer with Filament";
const DEVICE = "A phone or a browser";
const SERVER = "A server without Filament";
/** The Add sheet over the page, none where it is closed. @param {any} body */
const sheetOf = (body) => byClass(byClass(body, "mch-over")[0], "mch-sheet")[0] ?? null;
/** What Add offers, by its words, none where it offers no such thing. @param {any} body @param {string} label */
const choiceAt = (body, label) => byClass(sheetOf(body), "is-go").find((n) => textOf(byClass(n, "mch-l")[0]) === label) ?? null;
/** Add opened. @param {any} body */
const openAdd = (body) => press(body, "Add a machine or a device");
/** Add opened and one of what it offers pressed: for a computer, a phone or a browser, a code is made at once. @param {any} body @param {string} [label] */
const add = async (body, label = DEVICE) => {
  await openAdd(body);
  const c = choiceAt(body, label);
  assert.ok(c, `"${label}" in: ${textOf(sheetOf(body))}`);
  c.attrs.onclick();
  await settle();
};
/** The code the sheet shows, "" where it shows none. @param {any} body */
const codeIn = (body) => textOf(byClass(sheetOf(body), "mch-code")[0]);
/** The line under the code: how long it is good, a timer that no screen reader reads out each second, or that it is over, which one does. @param {any} body */
const statusIn = (body) => every(sheetOf(body), (n) => n.attrs?.role === "timer" || n.attrs?.role === "status")[0];
/** The time the code has left, as the sheet says it now: drawn, then moved in its place. @param {any} body */
const leftIn = (body) => {
  const at = statusIn(body)?.kids[1];
  return at?.textContent ?? textOf(at);
};
/** The texts with a Copy that says it copies `what`, in the page's order. @param {any} el @param {string} what */
const copies = (el, what) => byClass(el, "mch-copy").filter((n) => pressAt(n, `Copy ${what}`)).map((n) => textOf(n));
/** The code's links in the sheet. @param {any} body */
const linksIn = (body) => copies(sheetOf(body), "the link");
/** The QR codes in sight. @param {any} body */
const qrsIn = (body) => byClass(body, "mch-qr");
/** Every word under a node, what shows on hover among them. @param {any} el */
const saidIn = (el) => [textOf(el), ...every(el, (n) => n.attrs?.title).map((n) => String(n.attrs.title))].join("|");
/** A row of the one picked, that must be there. @param {any} body @param {string} label */
const rowOf = (body, label) => {
  const r = rowAt(detailOf(body), label);
  assert.ok(r, `a row "${label}" in: ${textOf(detailOf(body))}`);
  return r;
};
/** What the sheet says where nothing brings another machine here yet. */
const UNREACHED = /Nothing on your network reaches this computer yet\. Turn it on/;

/**
 * The page over scripted routes: a Filament that pairs, lists and revokes devices as the server does — its open codes
 * each with an id, said to this computer alone, on a clock of its own `skew` ms from the page's.
 * `lan`: the network's listener, as GET /remote/lan says it for server.lan as kept (`state`), and what Allow on Windows
 * Firewall answers (`allow`); none: a schema without it.
 * `devicesFail`: whether the list's read fails now, as a restart or a dropped connection fails it. `devicesHold`: a
 * promise the list's answer, made as it is asked, waits for before it lands (none: at once); `pairHold`, a code's.
 * `pairFail`: whether a code is refused now.
 * @param {{ state?: Record<string, any>, devices?: any[], devicesRefused?: boolean, devicesFail?: () => boolean, devicesHold?: () => Promise<unknown> | null, pairHold?: () => Promise<unknown> | null, pairFail?: () => boolean, links?: string[], confirm?: boolean, skew?: number, codes?: { id: string, scope: string, leftMs: number }[],
 *   lan?: { enabled?: boolean, state: (cfg: { enabled: boolean, port: number }, fresh: boolean) => any, allow?: () => any, newKey?: () => any },
 *   tailnet?: { serve?: boolean, trustOwnLogin?: boolean, state: (cfg: { serve: boolean, trustOwnLogin: boolean, port: number }, fresh: boolean) => any, retry?: (cfg: any) => any }, app?: any, qr?: () => Promise<any>,
 *   sshSetup?: (o: any) => unknown, start?: string }} [o]
 *   `app`: the desktop app's bridge, where the page runs in it. `qr`: the QR encoder's load (none: the vendored one, at once).
 *   `sshSetup`: the setup sheet's opening, recorded. `start`: what the page opens on
 */
async function open(o = {}) {
  /** server.lan as kept. */
  const lan = { enabled: o.lan?.enabled ?? false, port: 20343 };
  /** server.tailscale as kept. */
  const tailscale = { serve: o.tailnet?.serve ?? false, trustOwnLogin: o.tailnet?.trustOwnLogin ?? false, port: 20345 };
  let t = T0;
  /** The server's clock. */
  const st = () => t + (o.skew || 0);
  /** @type {any[]} */
  let devices = structuredClone(o.devices || []);
  /** @type {{ id: string, code: string, scope: string, expiresAt: number }[]} */
  let codes = (o.codes || []).map((c) => ({ id: c.id, code: `OPEN-${c.id}`, scope: c.scope, expiresAt: st() + c.leftMs }));
  let made = 0;
  const local = (o.state?.viewer ?? "local") === "local";
  const sweep = () => void (codes = codes.filter((c) => c.expiresAt > st()));
  /** A device claims an open code — the newest, or the one named — as the server adds it. @param {string} name @param {string} [id] */
  const claimCode = (name, id) => {
    const c = id ? codes.find((x) => x.id === id) : codes[codes.length - 1];
    assert.ok(c, "a code open to claim");
    codes = codes.filter((x) => x !== c);
    devices.push({ id: `d-${name}`, name, scope: c.scope, kind: "browser", createdAt: st(), lastSeenAt: null, lastSeenFrom: null, revokedAt: null, pairing: c.id });
  };
  /** @type {[string, string, any][]} */
  const calls = [];
  /** @type {string[]} */
  const copied = [];
  /** @type {[string, any][]} */
  const copiedAs = [];
  /** @type {(() => void)[]} */
  const timers = [];
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    calls.push([method, path, init.body]);
    if (path === "/schema")
      return {
        config: {
          ...(o.lan || o.tailnet
            ? {
                server: {
                  ...(o.lan ? { lan: { enabled: { type: "boolean", default: false, description: "Listen on this machine's network addresses, over https." }, port: { type: "number", default: 20343, description: "Port for the network listener." } } } : {}),
                  ...(o.tailnet ? { tailscale: { serve: { type: "boolean", default: false, description: "Serve this Filament on your tailnet with tailscale serve." }, trustOwnLogin: { type: "boolean", default: false, description: "Let in a machine signed in to Tailscale as you, without pairing." }, port: { type: "number", default: 20345, description: "Port of the tailnet's door, on loopback." } } } : {}),
                },
              }
            : {}),
        },
      };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-1", name: "Workstation" }, viewer: "local", device: null, config: o.lan || o.tailnet ? { server: { ...(o.lan ? { lan: { ...lan } } : {}), ...(o.tailnet ? { tailscale: { ...tailscale } } : {}) } } : {}, ...(o.state || {}) };
    if (path === "/config/fields" && method === "PATCH") {
      for (const [k, v] of Object.entries(init.body.set || {}))
        if (k.startsWith("server.tailscale.")) /** @type {any} */ (tailscale)[k.slice("server.tailscale.".length)] = v;
        else /** @type {any} */ (lan)[k.replace(/^server\.lan\./, "")] = v;
      return { changes: Object.keys(init.body.set || {}), values: init.body.set };
    }
    if (o.lan && (path === "/remote/lan" || path === "/remote/lan?fresh=1")) return o.lan.state({ ...lan }, path.endsWith("fresh=1"));
    if (o.tailnet && (path === "/remote/tailscale" || path === "/remote/tailscale?fresh=1")) return o.tailnet.state({ ...tailscale }, path.endsWith("fresh=1"));
    if (o.tailnet?.retry && path === "/remote/tailscale/retry" && method === "POST") return o.tailnet.retry({ ...tailscale });
    if (o.lan?.allow && path === "/remote/lan/firewall" && method === "POST") return o.lan.allow();
    if (o.lan?.newKey && path === "/remote/lan/new-key" && method === "POST") return o.lan.newKey();
    if (path === "/remote/devices") {
      if (o.devicesRefused) throw Object.assign(new Error("refused"), { status: 403, body: { error: "a view-only device manages no devices" } });
      if (o.devicesFail?.()) {
        const held = o.devicesHold?.();
        if (held) await held;
        throw Object.assign(new Error("Filament is restarting"), { status: 503, body: { error: "Filament is restarting" } });
      }
      sweep();
      const answer = structuredClone({ devices, ...(local ? { pending: codes.map((c) => ({ id: c.id, scope: c.scope, expiresAt: c.expiresAt, leftMs: c.expiresAt - st() })) } : {}) });
      const held = o.devicesHold?.();
      if (held) await held;
      return answer;
    }
    if (path === "/remote/pair" && method === "POST") {
      const held = o.pairHold?.();
      if (held) await held;
      if (o.pairFail?.()) throw Object.assign(new Error("refused"), { status: 503, body: { error: "Filament is restarting" } });
      const links = o.links ?? [LINK];
      const c = { id: `c${++made}`, code: made === 1 ? "ABCD-EFGH" : `WXYZ-000${made}`, scope: init.body.scope, expiresAt: st() + 300_000 };
      // The server keeps five codes open: a sixth lets the oldest go (services/devices.js OPEN_CODES).
      codes = [...codes, c].slice(-5);
      return { ...c, leftMs: 300_000, machine: { id: "m-1", name: "Workstation" }, addresses: links.map((l) => l.split("/ui/")[0]), links };
    }
    const cancel = /^\/remote\/pair(?:\?id=(.+))?$/.exec(path);
    if (cancel && method === "DELETE") {
      const before = codes.length;
      codes = cancel[1] ? codes.filter((c) => c.id !== decodeURIComponent(cancel[1])) : [];
      return { ok: true, closed: codes.length < before };
    }
    const one = /^\/remote\/devices\/([^?]+)(\?forget=1)?$/.exec(path);
    if (one && method === "PATCH") {
      const d = devices.find((d) => d.id === one[1]);
      assert.ok(d);
      d.grants = { ...d.grants, ...init.body.grants };
      return { device: structuredClone(d) };
    }
    if (one && method === "DELETE") {
      const id = decodeURIComponent(one[1]);
      if (one[2]) devices = devices.filter((d) => d.id !== id);
      else devices = devices.map((d) => (d.id === id ? { ...d, revokedAt: t } : d));
      return { ok: true };
    }
    if (path === "/remote/sign-out") return { ok: true };
    throw Object.assign(new Error(`no route ${method} ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const { body, toasts, went } = await openMachines({
    api,
    // The page's copy (lib/clipboard.js, pinned by clipboard.test.js) says each: here, what it names and the button pressed.
    copy: async (/** @type {string} */ s, /** @type {any} */ how) => {
      copied.push(s);
      copiedAs.push([how.what, how.el]);
    },
    confirm: async () => o.confirm ?? true,
    now: () => t,
    every: (/** @type {() => void} */ fn) => {
      timers.push(fn);
      return () => {
        const i = timers.indexOf(fn);
        if (i >= 0) timers.splice(i, 1);
      };
    },
    app: o.app ?? null,
    qr: o.qr ?? (async () => qrcode),
    ...(o.sshSetup ? { sshSetup: o.sshSetup } : {}),
  }, o.start ? { start: o.start } : {});
  return {
    body,
    calls,
    toasts,
    copied,
    copiedAs,
    went,
    /** Time goes on by `ms`, a second's tick at a time. @param {number} ms */
    async pass(ms) {
      for (let i = 0; i < ms / 1000; i++) {
        t += 1000;
        for (const fn of [...timers]) fn();
        await settle();
      }
    },
    /** A device claims a code, as the server would add it: the newest, or the one named. */
    claim: claimCode,
    /** A code made elsewhere — another window, `filament pair` — open on the server; its id. */
    openElsewhere: () => {
      const c = { id: `c${++made}`, code: `ELSE-000${made}`, scope: "full", expiresAt: st() + 300_000 };
      codes.push(c);
      return c.id;
    },
    /** Every code open closed by another window. */
    closeElsewhere: () => void (codes = []),
    /** The codes the server holds open now. */
    openIds: () => (sweep(), codes.map((c) => c.id)),
    timers,
  };
}

test("Machines is one page, under Filament after Connect other apps, and Remote access's address leads to it", () => {
  const ids = SECTIONS.map((s) => s.id);
  assert.equal(ids.indexOf("machines"), ids.indexOf("connect") + 1);
  assert.deepEqual(SECTIONS.find((s) => s.id === "machines"), { id: "machines", group: "Filament", label: "Machines", icon: "monitor" });
  assert.ok(!ids.includes("remote"), "one page, not two");
  assert.equal(MOVED.remote, "machines", "a link to #/settings/remote opens it");
  assert.equal(PAGE_ROWS.machines, SEARCH_ROWS);
});

test("this computer's read says the calls that came without the owner key, and from which programs; a read without it says nothing", async () => {
  const p = await open({ state: { ownerless: { count: 3, refused: true, programs: [{ agent: "curl/8.4.0", count: 2, lastAt: T0 }, { agent: "python-requests/2.32", count: 1, lastAt: T0 }] } } });
  const row = rowOf(p.body, "Programs on this computer");
  assert.match(subOf(row), / · 3 calls without it refused$/);
  assert.match(row.attrs.title, /3 calls since Filament started came from a program here without its owner key, refused: curl\/8\.4\.0 \(2\), python-requests\/2\.32 \(1\)/);
  assert.match(row.attrs.title, /owner\.key/);
  assert.match(row.attrs.title, /a browser pairs with filament open/);
  const legacy = rowOf((await open({ state: { ownerless: { count: 1, refused: false, programs: [{ agent: "curl/8.4.0", count: 1, lastAt: T0 }] } } })).body, "Programs on this computer");
  assert.match(subOf(legacy), / · 1 call without it answered$/);
  assert.match(legacy.attrs.title, /without its owner key, answered all the same: curl/);
  const none = rowOf((await open({ state: { ownerless: { count: 0, programs: [] } } })).body, "Programs on this computer");
  assert.doesNotMatch(subOf(none), /call/);
  assert.match(none.attrs.title, /No program on this computer reached Filament's admin API, run socket, terminal or browser's host without its owner key or a pairing/);
  const elsewhere = await open({ state: { viewer: "remote" } });
  assert.equal(rowAt(detailOf(elsewhere.body), "Programs on this computer"), null, "another machine's read carries none, nor what a program here needs");
});

test("Programs on this computer: Owner key by default, said in words; Any sets server.loopbackTrust legacy, said as every account's", async () => {
  const p = await open({ state: { ownerless: { count: 0, programs: [] } } });
  const trust = rowOf(p.body, "Programs on this computer");
  assert.equal(subOf(trust), "Need your owner key to use Filament");
  assert.match(trust.attrs.title, /any other program here is refused/);
  assert.equal(pressAt(trust, "Owner key").attrs["aria-checked"], "true", "the schema's own, where the config names none");
  await press(trust, "Any");
  assert.deepEqual(p.calls.find(([m, path]) => m === "PATCH" && path === "/config/fields")?.[2]?.set, { "server.loopbackTrust": "legacy" });
  const open2 = await open({ state: { ownerless: { count: 0, programs: [] }, config: { server: { loopbackTrust: "legacy" } } } });
  const said = rowOf(open2.body, "Programs on this computer");
  assert.equal(pressAt(said, "Any").attrs["aria-checked"], "true");
  assert.equal(subOf(said), "Any program here uses Filament as you, with no key");
  assert.match(said.attrs.title, /every other account on this computer/);
});

test("a code made here: everything or only look, its link and a command line's with Copy, counted down; the device that claims it closes it, and is the one picked", async () => {
  const p = await open();
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]]]);
  assert.match(textOf(p.body), /No other machine or device yet\. Add one, and you open this computer from it\./);
  await add(p.body);
  await press(sheetOf(p.body), "Only look");
  assert.equal(pressAt(sheetOf(p.body), "Only look").attrs["aria-checked"], "true", "the scope picked shows");
  const asked = p.calls.filter(([m, path]) => m === "POST" && path === "/remote/pair").map(([, , b]) => b);
  assert.deepEqual(asked, [{ scope: "full" }, { scope: "view" }], "a code is of one scope: another picked makes another");
  assert.deepEqual(p.openIds(), ["c2"], "and ends the one before");
  assert.equal(codeIn(p.body), "WXYZ-0002");
  await press(sheetOf(p.body), "Copy the code");
  assert.deepEqual([p.copied.pop(), p.copiedAs.pop()?.[0]], ["WXYZ-0002", "the code"]);
  assert.ok(textOf(sheetOf(p.body)).includes("or open the link there"));
  assert.equal(leftIn(p.body), "5:00");
  assert.deepEqual(copies(sheetOf(p.body), "the command"), [`filament connect ${LINK}`]);
  assert.doesNotMatch(textOf(sheetOf(p.body)), UNREACHED, "said only where nothing reaches this computer");
  const toLink = pressAt(sheetOf(p.body), "Copy the link");
  await press(sheetOf(p.body), "Copy the link");
  assert.deepEqual(p.copied, [LINK]);
  assert.deepEqual(p.copiedAs, [["the link", toLink]], "said by the page's copy, as the check on the icon pressed");
  await p.pass(3000);
  assert.equal(leftIn(p.body), "4:57", "counted down each second");
  p.claim("MacBook");
  await p.pass(2000);
  assert.ok(p.toasts.some(([m]) => m === "MacBook is paired"), JSON.stringify(p.toasts));
  assert.equal(sheetOf(p.body), null, "the sheet closed with its code");
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]], ["Browsers and command lines", ["MacBook"]]], "the device listed");
  assert.deepEqual(stateIn(p.body, "MacBook"), ["Not used yet · view-only", ""]);
  assert.equal(entryAt(p.body, "MacBook").attrs["aria-current"], "true", "and picked, to look at next");
  assert.match(textOf(rowOf(p.body, "May do")), /View-only: reads, changes nothing/);
  assert.equal(p.timers.length, 0, "no timer left running");
});

test("a code nobody claims runs out at 0:00, and another is made from there; Cancel ends it; with no address another machine reaches, the sheet says how to share", async () => {
  const p = await open({ links: [] });
  await add(p.body, COMPUTER);
  assert.equal(codeIn(p.body), "ABCD-EFGH");
  assert.deepEqual(linksIn(p.body), []);
  assert.doesNotMatch(textOf(sheetOf(p.body)), /this link/, "no link to open");
  assert.match(textOf(sheetOf(p.body)), UNREACHED);
  await p.pass(300_000);
  assert.equal(codeIn(p.body), "");
  assert.equal(textOf(statusIn(p.body)), "The code ran out.");
  assert.equal(p.timers.length, 0);
  await press(sheetOf(p.body), "Make a new code");
  assert.equal(codeIn(p.body), "WXYZ-0002");
  await press(sheetOf(p.body), "Cancel");
  assert.ok(p.calls.some(([m, path]) => m === "DELETE" && path === "/remote/pair?id=c2"), "its own code, by its id");
  assert.deepEqual(p.openIds(), []);
  assert.equal(sheetOf(p.body), null);
  assert.doesNotMatch(textOf(p.body), /made earlier/, "no code it showed is said as open elsewhere");
  assert.equal(p.timers.length, 0);
});

test("the page knows its own code: another code's claim leaves it open, closing its sheet ends it alone, codes open elsewhere are said and closed, one press one code", async () => {
  const p = await open();
  await add(p.body);
  const a = p.openElsewhere();
  const b = p.openElsewhere();
  await p.pass(2000);
  assert.equal(codeIn(p.body), "ABCD-EFGH");
  assert.match(textOf(sheetOf(p.body)), /2 codes made earlier are still open/);
  p.claim("Phone", a);
  await p.pass(2000);
  assert.ok(!p.toasts.some(([m]) => /Phone is paired/.test(m)), "another code's claim is not this one's");
  assert.equal(codeIn(p.body), "ABCD-EFGH", "its code stays");
  assert.deepEqual(listed(p.body), ["Workstation", "Phone"], "the device is listed");
  assert.equal(entryAt(p.body, "Phone").attrs["aria-current"], null, "and not picked: nobody waits for it here");
  assert.match(textOf(sheetOf(p.body)), /A code made earlier is still open/);
  await press(sheetOf(p.body), "Close");
  assert.deepEqual(p.openIds(), [b], "closing the sheet ends this page's code alone");
  await add(p.body);
  assert.match(textOf(sheetOf(p.body)), /A code made earlier is still open/);
  await press(sheetOf(p.body), "Close it");
  assert.deepEqual(p.openIds(), ["c4"], "the one made elsewhere closed, this sheet's own left open");
  assert.doesNotMatch(textOf(sheetOf(p.body)), /made earlier/);
  assert.equal(codeIn(p.body), "WXYZ-0004");

  // A press takes what it pressed away at once, so a double press finds nothing to press again; and one that lands
  // twice all the same leaves one code open.
  const again = await open();
  await openAdd(again.body);
  const make = choiceAt(again.body, DEVICE);
  make.attrs.onclick();
  assert.equal(choiceAt(again.body, DEVICE), null);
  await settle();
  assert.equal(again.calls.filter(([m, path]) => m === "POST" && path === "/remote/pair").length, 1, "one press, one code");
  const twice = await open();
  await openAdd(twice.body);
  const both = choiceAt(twice.body, DEVICE);
  both.attrs.onclick();
  both.attrs.onclick();
  await settle();
  assert.equal(twice.openIds().length, 1, "one code open");
  const remote = await open({ state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } }, codes: [{ id: "x", scope: "full", leftMs: 60_000 }] });
  assert.doesNotMatch(textOf(remote.body), /made earlier/, "another machine is told of no code");
});

// A code this page does not show is still a way in: the page said so as it opened, before the person asked for one more.
test("a code left open is said on coming back, before another is made, and closed from there", async () => {
  const p = await open({ codes: [{ id: "left", scope: "full", leftMs: 120_000 }] });
  assert.match(textOf(p.body), /A code made earlier is still open/);
  await press(p.body, "Close it");
  assert.deepEqual(p.openIds(), []);
  const five = await open({ codes: ["a", "b", "c", "d", "e"].map((id) => ({ id, scope: "full", leftMs: 200_000 })) });
  assert.match(textOf(five.body), /5 codes made earlier are still open/);
});

test("the countdown and the claim follow the server's own time, whatever the page's clock says", async () => {
  for (const skew of [-10 * 60_000, 10 * 60_000]) {
    const p = await open({ skew });
    await add(p.body);
    assert.equal(leftIn(p.body), "5:00", `skew ${skew}`);
    await p.pass(3000);
    assert.equal(leftIn(p.body), "4:57", `skew ${skew}`);
    assert.equal(codeIn(p.body), "ABCD-EFGH", `skew ${skew}: not run out`);
    p.claim("MacBook");
    await p.pass(2000);
    assert.ok(p.toasts.some(([m]) => m === "MacBook is paired"), `skew ${skew}: ${JSON.stringify(p.toasts)}`);
    assert.equal(p.timers.length, 0);
  }
});

test("a claim in the code's last seconds is said as paired, its device listed; a sixth code reads the open codes again; a list that fails ends no code", async () => {
  const p = await open();
  await add(p.body);
  await p.pass(298_000);
  p.claim("MacBook");
  await p.pass(2000);
  assert.ok(p.toasts.some(([m]) => m === "MacBook is paired"), JSON.stringify(p.toasts));
  assert.equal(sheetOf(p.body), null, "not run out");
  assert.deepEqual(listed(p.body), ["Workstation", "MacBook"], "the device listed");
  assert.equal(entryAt(p.body, "MacBook").attrs["aria-current"], "true");
  assert.equal(p.timers.length, 0);

  const five = await open({ codes: ["a", "b", "c", "d", "e"].map((id) => ({ id, scope: "full", leftMs: 200_000 })) });
  await add(five.body);
  assert.deepEqual(five.openIds(), ["b", "c", "d", "e", "c1"], "the server keeps five");
  assert.match(textOf(sheetOf(five.body)), /4 codes made earlier are still open/, "the one it let go is not said as open");

  // The list failing from the code's making on, its read just after it too: still no news of the code.
  let failing = false;
  const flaky = await open({ devicesFail: () => failing });
  failing = true;
  await add(flaky.body);
  await flaky.pass(4000);
  assert.ok(!flaky.toasts.some(([m]) => /no longer open/.test(m)), JSON.stringify(flaky.toasts));
  assert.equal(codeIn(flaky.body), "ABCD-EFGH", "its code still shows");
  failing = false;
  flaky.claim("Phone");
  await flaky.pass(2000);
  assert.ok(flaky.toasts.some(([m]) => m === "Phone is paired"), JSON.stringify(flaky.toasts));
});

test("an older read of the list, answered after a newer one, stands for nothing", async () => {
  let hold = false;
  let release = () => {};
  let making = false;
  const once = () => (hold ? ((hold = false), new Promise((r) => (release = () => r(undefined)))) : null);
  const p = await open({ devicesHold: once, pairHold: () => (making ? new Promise(() => {}) : null) });
  await add(p.body);
  hold = true;
  await p.pass(2000);
  p.claim("Phone");
  await p.pass(2000);
  assert.ok(p.toasts.some(([m]) => m === "Phone is paired"), JSON.stringify(p.toasts));
  release();
  await settle();
  // Drawn again by presses that read nothing — an entry picked, a code asked for and not made yet: the list as the
  // newer read said it.
  await pick(p.body, "Workstation");
  assert.deepEqual(listed(p.body), ["Workstation", "Phone"]);
  making = true;
  await add(p.body);
  assert.match(textOf(sheetOf(p.body)), /Making a code…/);
  assert.doesNotMatch(textOf(sheetOf(p.body)), /made earlier/, "the code it took is not said as open");

  // One that failed, landing after a newer one that read the list, says nothing of the list either.
  let failNext = false;
  const q = await open({ devicesFail: () => failNext && !(failNext = false), devicesHold: once });
  await add(q.body);
  [failNext, hold] = [true, true];
  await q.pass(2000);
  q.claim("Tablet");
  await q.pass(2000);
  assert.ok(q.toasts.some(([m]) => m === "Tablet is paired"), JSON.stringify(q.toasts));
  release();
  await settle();
  await pick(q.body, "Workstation");
  assert.deepEqual(listed(q.body), ["Workstation", "Tablet"]);
  assert.doesNotMatch(saidIn(q.body), /as last read|Filament is restarting/, "no failure said of a list read since");
});

test("reads slower than the look still land; a code is drawn before its list read answers, with its own links; an unread end says it cannot tell", async () => {
  // Every read of the list answers 3 s after it is asked; the look asks every 2.
  /** @type {{ r: (v?: unknown) => void, at: number }[]} */
  let queue = [];
  let clock = 0;
  let slowOn = false;
  const slow = await open({ devicesHold: () => (slowOn ? new Promise((r) => queue.push({ r, at: clock + 3000 })) : null) });
  await add(slow.body);
  slowOn = true;
  slow.claim("Phone");
  for (let i = 0; i < 10 && !slow.toasts.some(([m]) => m === "Phone is paired"); i++) {
    clock += 1000;
    await slow.pass(1000);
    for (const q of queue.filter((q) => q.at <= clock)) q.r();
    queue = queue.filter((q) => q.at > clock);
    await settle();
  }
  assert.ok(slow.toasts.some(([m]) => m === "Phone is paired"), JSON.stringify(slow.toasts));
  assert.ok(clock <= 6000, `seen within a look and a read: ${clock} ms`);
  for (const q of queue) q.r();

  // The code drawn while the list read after its making has not answered.
  let hold = false;
  let release = () => {};
  let pairGo = () => {};
  const drawn = await open({ devicesHold: () => (hold ? ((hold = false), new Promise((r) => (release = () => r(undefined)))) : null), pairHold: () => new Promise((r) => (pairGo = () => r(undefined))) });
  hold = true;
  await add(drawn.body);
  assert.equal(codeIn(drawn.body), "", "asked, not made yet");
  assert.match(textOf(sheetOf(drawn.body)), /Making a code…/);
  pairGo();
  await settle();
  assert.equal(codeIn(drawn.body), "ABCD-EFGH");
  release();
  await settle();

  // The machine moved to another address since the page read the listener: the code's links are where it is now.
  // The code's own links, as the server made them with it, stand until the page reads the listener after it.
  let addr = "192.168.1.20";
  const FP = `${"AB:".repeat(31)}AB`;
  const NEW_LINK = `https://10.0.0.7:20343/ui/pair.html#code=ABCD-EFGH&fp=${"AB".repeat(32)}`;
  const lan = {
    enabled: true,
    state: async (/** @type {{ enabled: boolean, port: number }} */ cfg) => ({ on: true, port: cfg.port, listening: { port: cfg.port }, error: null, fingerprint: FP, addresses: [`https://${addr}:${cfg.port}`], platform: "linux", firewall: null }),
  };
  const moved = await open({ lan, links: [NEW_LINK] });
  assert.match(subOf(rowOf(moved.body, "On my network")), /192\.168\.1\.20/, "read before the code");
  addr = "10.0.0.7";
  await add(moved.body);
  assert.deepEqual(linksIn(moved.body), [NEW_LINK], "the code's own, not the read before it");

  // The list read at the code's end could not be read: that it cannot tell whether a device took it is said.
  let failing = false;
  const unread = await open({ devicesFail: () => failing });
  await add(unread.body);
  await unread.pass(298_000);
  failing = true;
  await unread.pass(2000);
  assert.ok(unread.toasts.some(([m]) => m === RAN_OUT_UNREAD_WORDS), JSON.stringify(unread.toasts));

  // A page left while the end's read was on its way says nothing, of a device that took the code either.
  let endHold = false;
  let endGo = () => {};
  const left = await open({ devicesHold: () => (endHold ? ((endHold = false), new Promise((r) => (endGo = () => r(undefined)))) : null) });
  await add(left.body);
  await left.pass(299_000);
  left.claim("Phone");
  endHold = true;
  await left.pass(1000);
  const before = left.toasts.length;
  /** @type {any} */ (left.body).isConnected = false;
  endGo();
  await settle();
  assert.equal(left.toasts.length, before, JSON.stringify(left.toasts.slice(before)));
});

test("a code is said as run out only where it ran out unclaimed: not where its end could not be read, nor closed in another window, nor refused in its making", async () => {
  /** What the sheet says under the place of the code, for each way it shows none. @type {Record<string, string>} */
  const said = {};
  let failing = false;
  const unread = await open({ devicesFail: () => failing });
  await add(unread.body);
  await unread.pass(298_000);
  failing = true;
  await unread.pass(2000);
  said.unread = textOf(statusIn(unread.body));

  const closed = await open();
  await add(closed.body);
  closed.closeElsewhere();
  await closed.pass(2000);
  assert.ok(closed.toasts.some(([m]) => m === "The code is no longer open: it was used, or closed in another window"), JSON.stringify(closed.toasts));
  said.closed = textOf(statusIn(closed.body));

  const refused = await open({ pairFail: () => true });
  await add(refused.body);
  assert.deepEqual(refused.toasts, [["No code: Filament is restarting", "err"]]);
  said.refused = textOf(statusIn(refused.body));

  assert.deepEqual(Object.entries(said).filter(([, words]) => /ran out/.test(words)).map(([way]) => way), [], JSON.stringify(said));
});

// (fails before: yes — linksOf was not; pinned to the server's own pairLinks)
test("a code's links on the page are the server's: each address, the code and the fingerprint as the server writes them", () => {
  const net = { listening: { port: 20343 }, fingerprint: `ab:cd:${"ef:".repeat(29)}01`, addresses: ["https://192.168.1.20:20343", "https://10.0.0.5:20343"] };
  for (const code of ["ABCD-EFGH", "a b&c=d#e"]) assert.deepEqual(linksOf(net, code), pairLinks(net, code), code);
  assert.equal(linksOf(net, "a b&c")[1], `https://10.0.0.5:20343/ui/pair.html#code=a%20b%26c&fp=ABCD${"EF".repeat(29)}01`);
  assert.deepEqual(linksOf({ ...net, listening: null }, "X"), [], "not listening: none");
  assert.deepEqual(linksOf({ ...net, fingerprint: null }, "X"), [], "no certificate: none");
});

test("the network turned on while a code shows brings the code's links, as the server makes them; turned off takes them", async () => {
  const FP = `${"AB:".repeat(31)}AB`;
  const lan = {
    state: async (/** @type {{ enabled: boolean, port: number }} */ cfg) =>
      cfg.enabled
        ? { on: true, port: cfg.port, listening: { port: cfg.port }, error: null, fingerprint: FP, addresses: [`https://192.168.1.20:${cfg.port}`], platform: "linux", firewall: null }
        : { on: false, port: cfg.port, listening: null, error: null, fingerprint: null, addresses: [], platform: "linux", firewall: null },
  };
  const p = await open({ lan, links: [] });
  await add(p.body);
  assert.deepEqual(linksIn(p.body), []);
  assert.match(textOf(sheetOf(p.body)), UNREACHED);
  await flip(detailOf(p.body), "On my network");
  assert.deepEqual(linksIn(p.body), [LINK]);
  assert.deepEqual(copies(sheetOf(p.body), "the command"), [`filament connect ${LINK}`]);
  assert.doesNotMatch(textOf(sheetOf(p.body)), UNREACHED);
  await flip(detailOf(p.body), "On my network");
  assert.deepEqual(linksIn(p.body), [], "off: none");
  assert.match(textOf(sheetOf(p.body)), UNREACHED);
});

test("On my network: off until turned on; on, its port, its addresses and the certificate's fingerprint with Copy, and Windows Firewall with Allow, asked here alone; a port in use is said", async () => {
  const FP = `${"AB:".repeat(31)}AB`;
  const NEW_FP = `${"CD:".repeat(31)}EF`;
  let fw = { open: false, fix: true, words: "Windows Firewall lets no other machine reach port 20343 yet." };
  let busy = false;
  /** @type {boolean[]} */
  const fresh = [];
  /** A read held until the test lets it go. @type {{ promise: Promise<void>, go: () => void } | null} */
  let held = null;
  const lan = {
    state: async (/** @type {{ enabled: boolean, port: number }} */ cfg, /** @type {boolean} */ again) => {
      if (held) await held.promise;
      fresh.push(again);
      if (!cfg.enabled) return { on: false, port: cfg.port, listening: null, error: null, fingerprint: null, addresses: [], platform: "win32", firewall: null };
      if (busy) return { on: true, port: cfg.port, listening: null, error: `port ${cfg.port} is in use by another program: choose another port`, fingerprint: null, addresses: [], platform: "win32", firewall: null };
      return { on: true, port: cfg.port, listening: { port: cfg.port }, error: null, fingerprint: FP, addresses: [`https://192.168.1.20:${cfg.port}`, `https://10.0.0.7:${cfg.port}`], platform: "win32", firewall: fw };
    },
    allow: () => ((fw = { open: true, fix: false, words: "Windows Firewall lets the machines on this network reach port 20343." }), { ok: true, firewall: fw }),
    newKey: () => ({ fingerprint: NEW_FP }),
  };
  const p = await open({ lan });
  const net = () => rowOf(p.body, "On my network");
  assert.equal(subOf(net()), "Off: nothing on your network reaches this computer");
  assert.deepEqual([isOn(switchOf(net(), "On my network")), byClass(detailOf(p.body), "mch-more").length], [false, 0], "off: the switch alone");
  /** @type {() => void} */
  let go = () => {};
  held = { promise: new Promise((r) => (go = r)), go };
  await flip(detailOf(p.body), "On my network");
  assert.deepEqual(p.calls.find(([m, path]) => m === "PATCH" && path === "/config/fields")?.[2].set, { "server.lan.enabled": true });
  assert.equal(subOf(net()), "Reading where it listens…", "what was read of it off is not what it is now");
  held = null;
  go();
  await settle();
  assert.equal(isOn(switchOf(net(), "On my network")), true);
  assert.equal(subOf(net()), "Windows Firewall lets no other machine reach port 20343 yet.", "what stands in the way, on the row itself");
  await unfold(p.body, "On my network");
  assert.deepEqual(copies(detailOf(p.body), "the address"), ["https://192.168.1.20:20343", "https://10.0.0.7:20343"]);
  assert.equal(every(rowOf(p.body, "Port"), (n) => n.tag === "input")[0].value, "20343");
  assert.deepEqual(copies(rowOf(p.body, "Certificate"), "the fingerprint"), [FP]);
  await press(rowOf(p.body, "Certificate"), "Copy the fingerprint");
  assert.deepEqual(p.copied, [FP]);
  assert.match(textOf(rowOf(p.body, "Windows Firewall")), /lets no other machine reach port 20343 yet/);
  await press(net(), "Allow");
  assert.ok(p.calls.some(([m, path]) => m === "POST" && path === "/remote/lan/firewall"));
  assert.ok(p.toasts.some(([m]) => m === "Windows Firewall lets this network reach Filament"), JSON.stringify(p.toasts));
  assert.match(textOf(rowOf(p.body, "Windows Firewall")), /lets the machines on this network reach port 20343/);
  assert.deepEqual([subOf(net()), pressAt(net(), "Allow")], ["192.168.1.20:20343 · the firewall lets it through", null]);
  await press(rowOf(p.body, "Windows Firewall"), "Check again");
  assert.equal(fresh.at(-1), true, "Check again reads the firewall afresh");
  // New key, on this computer, once the person said so.
  assert.match(pressAt(rowOf(p.body, "Certificate"), "New key…").attrs.title, /renewing the certificate keeps it, a new one has every device pair again/);
  await press(rowOf(p.body, "Certificate"), "New key…");
  assert.ok(p.calls.some(([m, path]) => m === "POST" && path === "/remote/lan/new-key"));
  assert.deepEqual(copies(rowOf(p.body, "Certificate"), "the fingerprint"), [NEW_FP], "the new certificate's fingerprint");
  assert.ok(p.toasts.some(([m]) => m === "A new key and certificate: pair each device again"), JSON.stringify(p.toasts));
  assert.match(NEW_KEY_WORDS, /Every machine and command line paired over the network pinned the old one: each stops reaching this machine there until it pairs again with a new code\./);
  const kept = await open({ lan: { ...lan, enabled: true }, confirm: false });
  await unfold(kept.body, "On my network");
  await press(rowOf(kept.body, "Certificate"), "New key…");
  assert.ok(!kept.calls.some(([, path]) => path === "/remote/lan/new-key"), "said no: nothing asked");
  // A port another program holds: said, and the port to change with it; no address nor certificate of one that does not listen.
  busy = true;
  await flip(detailOf(p.body), "On my network");
  await flip(detailOf(p.body), "On my network");
  assert.equal(subOf(net()), "It does not listen: port 20343 is in use by another program: choose another port");
  assert.ok(rowAt(detailOf(p.body), "Port"));
  assert.deepEqual(["Address", "Addresses", "Certificate"].filter((l) => rowAt(detailOf(p.body), l)), []);

  // Read from a full device on another machine: no Allow — Windows asks the person at this machine.
  busy = false;
  fw = { open: false, fix: true, words: "Windows Firewall lets no other machine reach port 20343 yet." };
  const far = await open({ lan: { ...lan, enabled: true }, state: { viewer: "remote", device: { id: "d1", name: "Laptop", scope: "full" } } });
  await unfold(far.body, "On my network");
  assert.match(textOf(rowOf(far.body, "Windows Firewall")), /Allow it on Workstation itself: Windows asks the person there to confirm\./);
  assert.equal(pressAt(far.body, "Allow"), null);
  assert.deepEqual(copies(rowOf(far.body, "Certificate"), "the fingerprint"), [FP]);
  assert.equal(pressAt(far.body, "New key…"), null, "a new key is made on this computer alone");
  // A view-only device sees none of it.
  const view = await open({ lan: { ...lan, enabled: true }, devicesRefused: true, state: { viewer: "remote", device: { id: "d2", name: "Phone", scope: "view" } } });
  assert.equal(rowAt(detailOf(view.body), "On my network"), null);
  assert.ok(!view.calls.some(([, path]) => path.startsWith("/remote/lan")), "nor asks for it");
});

// The server reads the firewall only while it listens (GET /remote/lan): off, or its port taken, no read is on its way.
test("a network listener that is off, or did not start, is not said to be reading Windows Firewall", async () => {
  const lan = { state: async (/** @type {{ enabled: boolean, port: number }} */ cfg) => ({ on: cfg.enabled, port: cfg.port, listening: null, error: cfg.enabled ? `port ${cfg.port} is in use by another program: choose another port` : null, fingerprint: null, addresses: [], platform: "win32", firewall: null }) };
  /** @type {string[]} */
  const reading = [];
  for (const enabled of [false, true]) {
    const p = await open({ lan: { ...lan, enabled } });
    await unfold(p.body, "On my network");
    if (/Reading what it lets through/.test(textOf(detailOf(p.body)))) reading.push(enabled ? "its port taken" : "off");
  }
  assert.deepEqual(reading, []);
});

const TS_NAME = "desktop-1.tail5e6f7a.ts.net";
/** Tailscale here, as GET /remote/tailscale answers: served as server.tailscale says. @param {any} cfg @param {Record<string, any>} [more] */
const tsState = (cfg, more = {}) => ({
  on: cfg.serve, trustOwnLogin: cfg.trustOwnLogin, installed: true, state: "Running", stateSaid: "running", running: true, name: TS_NAME, login: "owner@example.com", tailnet: "owner@example.com", https: true,
  listening: cfg.serve ? { port: 20345, artPort: 20346 } : null, address: cfg.serve ? `https://${TS_NAME}` : null, artifacts: cfg.serve ? `https://${TS_NAME}:8443` : null,
  funnel: false, error: null, enable: null, unread: null, platform: "win32", ...more,
});

test("a machine picked joins the two directions by its id: what it may do here changes here alone, what this one may do there is changed there", async () => {
  let reads = 0, adds = 0;
  /** @type {string[][]} */
  const opened = [];
  /** @type {[string, boolean][]} */
  const browser = [];
  const p = await open({ devices: [
    { id: "d1", name: "Studio", kind: "browser", machine: "studio", scope: "full" },
    { id: "a1", name: "Studio agents", from: "Studio", scope: "agent", of: "d1", grants: { agents: true } },
  ], app: {
    agentMachines: async () => ({ machines: [{ id: "studio", name: "Studio", ready: true }] }),
    machineMap: async () => ({ at: T0 + ++reads, here: { name: "Workstation" }, nodes: [
      { id: "studio", name: "Studio", outgoing: { state: "online", access: "full", grants: ["agents", "codingAgents"] } },
      { id: "other", name: "Portable", outgoing: { state: "offline" } },
    ] }),
    addMachine: () => adds++,
    browserOn: async (/** @type {string} */ id, /** @type {boolean} */ on) => {
      browser.push([id, on]);
      return { id, browser: on };
    },
    openOn: (.../** @type {string[]} */ args) => opened.push(args),
  } });
  assert.equal(reads, 1);
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]], ["Only in this window", ["Studio", "Portable"]]]);
  assert.deepEqual([stateIn(p.body, "Studio"), stateIn(p.body, "Portable")], [["Online", "up"], ["No answer", "warn"]]);
  await press(p.body, "Map");
  assert.equal(byClass(p.body, "mnet-node").length, 2);
  assert.deepEqual(["List", "Map"].map((l) => pressAt(p.body, l).attrs["aria-checked"]), ["false", "true"]);
  await press(p.body, "List");
  assert.equal(byClass(p.body, "mnet-node").length, 0);
  assert.deepEqual(["List", "Map"].map((l) => pressAt(p.body, l).attrs["aria-checked"]), ["true", "false"]);
  await pick(p.body, "Studio");
  const here = () => sectionOf(p.body, "On Workstation, Studio may");
  const there = await unfoldThere(p.body, "Studio", "Workstation");
  assert.ok(rowAt(there, "Run chats, use its coding agents"), `what it lets this one do, and nothing else: ${textOf(there)}`);
  assert.equal(subOf(rowAt(there, "Set on Studio")), "Use its coding agents: yes · act without asking: no");
  assert.deepEqual(["Run its chats here (Studio)", "Act without asking (Studio)"].map((l) => isOn(switchOf(here(), l))), [true, false]);
  await flip(here(), "Use my models and keys (Studio)");
  assert.deepEqual(p.calls.filter(([m]) => m === "PATCH"), [["PATCH", "/remote/devices/a1", { grants: { models: true } }]]);
  assert.equal(isOn(switchOf(here(), "Use my models and keys (Studio)")), true);
  await flip(here(), "Use my browser (Studio)");
  assert.deepEqual(browser, [["studio", true]]);
  assert.equal(isOn(switchOf(here(), "Use my browser (Studio)")), true);
  assert.equal(p.calls.filter(([m]) => m === "PATCH").length, 1, "the browser belongs to the app, separate from agent grants");
  await press(p.body, "Change on Studio");
  assert.deepEqual(opened, [["studio", "#/settings/machines"]]);
  const narrow = () => byClass(p.body, "is-picked").length;
  assert.equal(narrow(), 1);
  await press(p.body, "All machines");
  assert.equal(narrow(), 0, "a narrow page goes back to its list");
  await press(p.body, "Ask your machines again");
  assert.equal(reads, 2);
  await add(p.body, COMPUTER);
  assert.deepEqual(p.calls.filter(([m]) => m === "POST").map(([, path]) => path), ["/remote/pair"], "the sheet opens with its code");
  assert.equal(codeIn(p.body), "ABCD-EFGH");
  await press(sheetOf(p.body), "Enter a code…");
  assert.equal(adds, 1);
  assert.equal(sheetOf(p.body), null);
  assert.equal(p.calls.filter(([m]) => m === "DELETE").length, 1, "and its code goes with it");
  await add(p.body, COMPUTER);
  await press(sheetOf(p.body), "Cancel");
  assert.equal(sheetOf(p.body), null);
  assert.equal(p.calls.filter(([m]) => m === "DELETE").length, 2);
});

test("Add a computer on one nothing reaches yet: the network turned on and Windows Firewall opened from the sheet, its code and its link in sight", async () => {
  let fw = { open: false, fix: true, words: "Windows Firewall lets no other machine reach port 20343 yet." };
  const print = `${"AB:".repeat(31)}CD`;
  const lan = {
    state: async (/** @type {{ enabled: boolean, port: number }} */ cfg) =>
      cfg.enabled
        ? { on: true, port: cfg.port, listening: { port: cfg.port }, error: null, fingerprint: print, addresses: [`https://192.168.1.20:${cfg.port}`], platform: "win32", firewall: fw }
        : { on: false, port: cfg.port, listening: null, error: null, fingerprint: null, addresses: [], platform: "win32", firewall: null },
    allow: () => ((fw = { open: true, fix: false, words: "Windows Firewall lets the machines on this network reach port 20343." }), { ok: true, firewall: fw }),
  };
  const p = await open({ lan, links: [], devices: [], app: { addMachine: () => {}, machineMap: async () => ({ at: T0, nodes: [] }) } });
  await add(p.body, COMPUTER);
  const sheet = () => sheetOf(p.body);
  assert.match(textOf(sheet()), UNREACHED);
  await press(sheet(), "Turn on");
  assert.deepEqual(p.calls.find(([m, path]) => m === "PATCH" && path === "/config/fields")?.[2].set, { "server.lan.enabled": true });
  assert.equal(codeIn(p.body), "ABCD-EFGH", "the same code");
  assert.match(linksIn(p.body).join(" "), /^https:\/\/192\.168\.1\.20:20343\/ui\/pair\.html#code=ABCD-EFGH&fp=\w+$/);
  assert.match(textOf(sheet()), /lets no other machine reach port 20343 yet/);
  await press(sheet(), "Allow");
  assert.doesNotMatch(textOf(sheet()), /Firewall|reaches this computer yet/);
});

test("the machine a page is read from is said as this device, and what it may do as the read machine's to let", async () => {
  const device = { id: "d", name: "Laptop", scope: "full", machine: "laptop", kind: "browser" };
  const p = await open({ state: { viewer: "remote", device }, devices: [device] });
  assert.deepEqual(groupsIn(p.body), [["The machine you view", ["Workstation"]], ["They open this one", ["Laptop (this device)"]]]);
  const el = await pick(p.body, "Laptop (this device)");
  assert.equal(textOf(byClass(el, "mch-hd")[0].kids[1].kids[0]), "Laptop (this device)");
  assert.ok(sectionOf(p.body, "On Workstation, Laptop may"));
});

test("a page read by a device never probes the desktop or offers a code here", async () => {
  for (const viewer of ["remote", "local"]) {
    let probes = 0;
    const p = await open({ devicesRefused: true, start: "add", state: { viewer, device: { id: "d", name: "Phone", scope: "view" } },
      app: { machineMap: async () => probes++, agentMachines: async () => probes++, machineLoads: async () => probes++, addMachine: () => probes++ } });
    assert.equal(isStill(pressAt(p.body, "Add a machine or a device")), true);
    assert.equal(sheetOf(p.body), null, "nor where its address asks for Add");
    assert.deepEqual(listed(p.body), ["Workstation", "Phone (this device)"], "it reads no other");
    await press(p.body, "Map");
    assert.deepEqual([byClass(p.body, "mnet-node").length, byClass(p.body, "mnet-add").length], [0, 0]);
    assert.ok(!p.calls.some(([, path]) => path.startsWith("/remote/pair")));
    assert.equal(probes, 0, viewer);
  }
});

test("this computer's details and a code's sheet hide tailnet identities, addresses and pairing links until shown", async () => {
  for (const kind of [DEVICE, COMPUTER]) {
    const p = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg) }, links: [`https://${TS_NAME}/ui/pair.html#code=ABCD-EFGH`] });
    await unfold(p.body, "Over Tailscale");
    await add(p.body, kind);
    assert.doesNotMatch(saidIn(p.body), /tail5e6f7a|owner@example/);
    assert.equal(qrsIn(p.body).length, 0);
    await press(sheetOf(p.body), "Show tailnet");
    assert.ok(textOf(sheetOf(p.body)).includes(TS_NAME));
    assert.ok(textOf(detailOf(p.body)).includes(TS_NAME));
    assert.equal(qrsIn(p.body).length, kind === DEVICE ? 1 : 0, "a picture for a phone, where the code is for one");
    await press(sheetOf(p.body), "Hide tailnet");
    assert.doesNotMatch(saidIn(p.body), /tail5e6f7a|owner@example/);
    assert.equal(qrsIn(p.body).length, 0);
    await p.pass(1000);
  }
});

test("tailnet lookup and retry errors keep private addresses hidden", async () => {
  const p = await open({ tailnet: {
    serve: true,
    state: (cfg) => tsState(cfg, { name: "", address: null, artifacts: null, error: `Cannot reach ${TS_NAME}` }),
    retry: () => { throw new Error(`Cannot reach ${TS_NAME}`); },
  } });
  await unfold(p.body, "Over Tailscale");
  assert.match(subOf(rowOf(p.body, "Over Tailscale")), /^Cannot reach …$/);
  assert.ok(!saidIn(p.body).includes(TS_NAME));
  await press(rowOf(p.body, "Over Tailscale"), "Try again");
  assert.ok(p.toasts.length && !p.toasts[0][0].includes(TS_NAME));
  await press(detailOf(p.body), "Show tailnet");
  assert.ok(textOf(p.body).includes(TS_NAME));
});

test("Over Tailscale: off, Show reveals the address to be; on, its address with Copy, where its artifacts are, and My own login; a code's links carry it", async () => {
  const p = await open({ tailnet: { state: (cfg) => tsState(cfg) }, links: [] });
  const tail = () => rowOf(p.body, "Over Tailscale");
  assert.match(subOf(tail()), /^Off: turn on to reach it from anywhere you are signed in to Tailscale$/);
  assert.deepEqual([isOn(switchOf(tail(), "Over Tailscale")), byClass(detailOf(p.body), "mch-more").length], [false, 0], "off: the switch alone");
  await unfold(p.body, "Over Tailscale");
  assert.ok(!saidIn(p.body).includes(TS_NAME));
  assert.match(textOf(rowOf(p.body, "Address")), /Hidden/);
  await press(rowOf(p.body, "Address"), "Show tailnet");
  assert.match(textOf(rowOf(p.body, "Address")), /https:\/\/desktop-1\.tail5e6f7a\.ts\.net/);
  await flip(detailOf(p.body), "Over Tailscale");
  assert.deepEqual(p.calls.find(([m, path]) => m === "PATCH" && path === "/config/fields")?.[2].set, { "server.tailscale.serve": true });
  assert.equal(subOf(tail()), TS_NAME);
  assert.equal(rowOf(p.body, "Address").attrs.title, `Artifacts are at https://${TS_NAME}:8443.`);
  await press(rowOf(p.body, "Address"), "Copy the address");
  assert.deepEqual(p.copied, [`https://${TS_NAME}`]);
  const own = "My own login comes in without a code";
  assert.match(rowOf(p.body, "My own login").attrs.title, /signed in to Tailscale as owner@example\.com drives this Filament without pairing; while the Filament app runs, a browser there answers asks once it is paired with a code/);
  assert.equal(isOn(switchOf(detailOf(p.body), own)), false);
  await flip(detailOf(p.body), own);
  assert.deepEqual(p.calls.filter(([m, path]) => m === "PATCH" && path === "/config/fields").at(-1)?.[2].set, { "server.tailscale.trustOwnLogin": true });
  assert.equal(isOn(switchOf(detailOf(p.body), own)), true);
  // A code made now links the tailnet, with no fingerprint; the terminal's line names it.
  await add(p.body);
  const link = `https://${TS_NAME}/ui/pair.html#code=ABCD-EFGH`;
  assert.deepEqual(linksIn(p.body), [link]);
  assert.deepEqual(copies(sheetOf(p.body), "the command"), [`filament connect ${link}`]);
  // Off: its link goes.
  await flip(detailOf(p.body), "Over Tailscale");
  assert.deepEqual(linksIn(p.body), []);
  assert.match(textOf(sheetOf(p.body)), UNREACHED);
  await p.pass(1000);
});

// (fails before: yes — a pairing link was words alone: a phone typed it, or had it sent)
test("a link's QR code: every dark module the encoder made, inside a quiet zone of four, dark on white; none with no encoder or words no code holds", () => {
  const svg = qrSvg(qrcode, LINK);
  const size = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);
  const q = qrcode(0, "M");
  q.addData(LINK, "Byte");
  q.make();
  const n = q.getModuleCount();
  assert.equal(size, n + 8, "four modules of quiet zone round it");
  assert.match(svg, new RegExp(`<rect width="${size}" height="${size}" fill="#fff"/><path d="[^"]+" fill="#000"/></svg>$`), "dark on white, whatever the page's look");
  assert.ok(!/<script|on\w+=/i.test(svg), "numbers alone");
  // The path's runs, read back, are the encoder's dark modules, each once.
  const d = /<path d="([^"]+)"/.exec(svg)?.[1] || "";
  const runs = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)];
  assert.equal(runs.map((r) => r[0]).join(""), d, "the path is runs alone");
  const dark = new Set();
  for (const [, x, y, w] of runs)
    for (let i = 0; i < Number(w); i++) {
      const at = `${Number(y) - 4},${Number(x) - 4 + i}`;
      assert.ok(!dark.has(at), `${at} drawn once`);
      dark.add(at);
    }
  let want = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (q.isDark(r, c)) {
        want++;
        assert.ok(dark.has(`${r},${c}`), `module ${r},${c} drawn`);
      }
  assert.equal(dark.size, want, "no module drawn the encoder left light");
  assert.equal(qrSvg(null, LINK), "", "no encoder: no code");
  assert.equal(qrSvg(() => { throw new Error("broken"); }, LINK), "");
  assert.equal(qrSvg(qrcode, "x".repeat(4000)), "", "words no code holds: no code, nothing thrown");
  assert.equal(onTailnet(LINK), false, "a link on the network carries its fingerprint");
  assert.equal(onTailnet(`https://${TS_NAME}/ui/pair.html#code=ABCD-EFGH`), true);
});

test("a code's links: the tailnet's first, with its QR code and what a phone says of it, and the network's its own where that one is hidden; an encoder that will not load leaves them words", async () => {
  // The page loads the vendored encoder by its own address, as the served page does.
  const loaded = await import(new URL(QR_MODULE, new URL("../src/ui/harness/settings/machine-code.js", import.meta.url)).href);
  assert.equal(loaded.qrcode, qrcode);
  const tail = `https://${TS_NAME}/ui/pair.html#code=ABCD-EFGH`;
  /** @type {(() => void)[]} */
  const comes = [];
  const p = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg) }, links: [LINK], qr: () => new Promise((r) => comes.push(() => r(qrcode))) });
  await unfold(p.body, "Over Tailscale");
  await press(detailOf(p.body), "Show tailnet");
  await add(p.body);
  assert.deepEqual(linksIn(p.body), [tail, LINK], "the tailnet's first: a phone opens it with no warning");
  assert.deepEqual(copies(sheetOf(p.body), "the command"), [`filament connect ${tail}`]);
  assert.equal(qrsIn(p.body).length, 0, "words alone while the encoder loads");
  assert.equal(comes.length, 1, "the encoder asked for once");
  comes[0]();
  await settle();
  /** The one QR code in sight: what it is said to be, what it draws, and the words beside it. */
  const qr = () => {
    const at = qrsIn(p.body);
    assert.equal(at.length, 1);
    return [at[0].attrs["aria-label"], at[0].attrs.html, [QR_TAILNET_WORDS, QR_LAN_WORDS].filter((w) => textOf(sheetOf(p.body)).includes(w))];
  };
  assert.deepEqual(qr(), ["QR code of the link on your tailnet", qrSvg(qrcode, tail), [QR_TAILNET_WORDS]], "the first link's own code");
  await press(sheetOf(p.body), "Hide tailnet");
  assert.deepEqual(linksIn(p.body), [LINK]);
  assert.deepEqual(qr(), ["QR code of the link on your network", qrSvg(qrcode, LINK), [QR_LAN_WORDS]]);
  // Closed and made again: the encoder already here, the code drawn at once, not asked for again.
  await press(sheetOf(p.body), "Close");
  await add(p.body);
  assert.equal(qrsIn(p.body).length, 1);
  assert.equal(comes.length, 1);
  await p.pass(1000);

  const broken = await open({ links: [LINK], qr: async () => { throw new Error("no module"); } });
  await add(broken.body);
  assert.deepEqual(linksIn(broken.body), [LINK], "the link still there to copy");
  assert.equal(qrsIn(broken.body).length, 0);
  assert.equal(broken.toasts.length, 0, "nothing said: the link's words are enough");
  await broken.pass(1000);
});

test("Over Tailscale: not installed, signed out, or what Tailscale asks for, said — its address to open, and Try again", async () => {
  const lineOf = (/** @type {any} */ p) => subOf(rowOf(p.body, "Over Tailscale"));
  const none = await open({ tailnet: { state: () => ({ installed: false, on: false, name: "", running: false }) } });
  assert.equal(lineOf(none), "Tailscale is not installed on this computer");
  await unfold(none.body, "Over Tailscale");
  assert.deepEqual(copies(rowOf(none.body, "Tailscale"), "the address"), ["https://tailscale.com/download"]);
  assert.equal(rowOf(none.body, "Tailscale").attrs.title, "Install it, sign in, then turn this on.");
  const out = await open({ tailnet: { state: (cfg) => tsState(cfg, { running: false, state: "NeedsLogin", stateSaid: "signed out", name: "" }) } });
  assert.equal(lineOf(out), "Tailscale is signed out here: sign in from its icon");
  const ASK = "https://login.tailscale.com/f/serve?node=nT3st";
  let enabled = false;
  const asks = (/** @type {any} */ cfg) => (enabled ? tsState(cfg) : tsState(cfg, { address: null, artifacts: null, listening: null, enable: ASK, error: `Tailscale asks for it to be turned on for your tailnet first: open ${ASK}, turn it on, then turn this on again` }));
  const p = await open({ tailnet: { serve: true, state: asks, retry: asks } });
  await unfold(p.body, "Over Tailscale");
  assert.match(lineOf(p), /^Tailscale asks for it to be turned on for your tailnet first/);
  assert.ok(!saidIn(p.body).includes(ASK), "its address names the machine: hidden with the rest");
  await press(detailOf(p.body), "Show tailnet");
  await press(rowOf(p.body, "Turn it on"), "Copy the address");
  assert.deepEqual(p.copied, [ASK]);
  enabled = true;
  await press(rowOf(p.body, "Over Tailscale"), "Try again");
  assert.ok(p.calls.some(([m, path]) => m === "POST" && path === "/remote/tailscale/retry"));
  assert.ok(p.toasts.some(([m]) => m === `Shared on your tailnet at https://${TS_NAME}`), JSON.stringify(p.toasts));
  assert.deepEqual([lineOf(p), copies(rowOf(p.body, "Address"), "the address")], [TS_NAME, [`https://${TS_NAME}`]]);
  assert.equal(rowAt(detailOf(p.body), "Turn it on"), null);
  assert.equal(pressAt(p.body, "Try again"), null);
  // HTTPS off for the tailnet, or Funnel on for it: said.
  const plain = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg, { https: false }) } });
  assert.equal(lineOf(plain), "HTTPS certificates are off for your tailnet");
  const warn = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg, { https: false, funnel: true }) } });
  assert.match(lineOf(warn), /^Funnel is on: anyone on the internet reaches its address/);
  await unfold(warn.body, "Over Tailscale");
  assert.deepEqual(copies(rowOf(warn.body, "Certificates"), "the address"), ["https://login.tailscale.com/admin/dns"]);
  assert.match(rowOf(warn.body, "Certificates").attrs.title, /Turn HTTPS certificates on in your tailnet's admin console/);
  // A view-only device sees none of it, nor asks.
  const view = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg) }, devicesRefused: true, state: { viewer: "remote", device: { id: "d2", name: "Phone", scope: "view" } } });
  assert.equal(rowAt(detailOf(view.body), "Over Tailscale"), null);
  assert.ok(!view.calls.some(([, path]) => path.startsWith("/remote/tailscale")));
});

test("read from another machine, a Tailscale signed out there is said as that machine's", async () => {
  const p = await open({ tailnet: { state: (cfg) => tsState(cfg, { running: false, state: "NeedsLogin", stateSaid: "signed out", name: "" }) }, state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.match(subOf(rowOf(p.body, "Over Tailscale")), /^Tailscale is signed out on Workstation/);
});

test("Over Tailscale: a read that failed is said once where the share's own read failed alike; a look that failed apart, said beside it", async () => {
  const WHY = "Tailscale does not answer here: The Tailscale GUI failed to start";
  const alike = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg, { address: null, artifacts: null, listening: null, error: WHY, unread: WHY }) } });
  await unfold(alike.body, "Over Tailscale");
  assert.equal(textOf(alike.body).split(WHY).length - 1, 1, textOf(alike.body));
  // Shared, and its last look failed: the look's why is the row's line, its address still there.
  const apart = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg, { unread: "it did not answer" }) } });
  await unfold(apart.body, "Over Tailscale");
  await press(detailOf(apart.body), "Show tailnet");
  assert.equal(subOf(rowOf(apart.body, "Over Tailscale")), "it did not answer");
  assert.deepEqual(copies(rowOf(apart.body, "Address"), "the address"), [`https://${TS_NAME}`]);
  // Each failed of its own: the share's is the line, the look's said under it.
  const both = await open({ tailnet: { serve: true, state: (cfg) => tsState(cfg, { address: null, artifacts: null, listening: null, error: WHY, unread: "it did not answer" }) } });
  await unfold(both.body, "Over Tailscale");
  assert.equal(subOf(rowOf(both.body, "Over Tailscale")), WHY);
  assert.match(textOf(detailOf(both.body)), /Tailscale could not be read: it did not answer/);
});

test("the devices: last here and from where; Sign it out asks, then ends it; one signed out is forgotten", async () => {
  const p = await open({ devices: [{ id: "d1", name: "Phone", scope: "view", kind: "browser", createdAt: T0 - 86_400_000, lastSeenAt: T0 - 5 * 60_000, lastSeenFrom: "100.88.1.2", revokedAt: null }] });
  assert.deepEqual(stateIn(p.body, "Phone"), ["5 min ago · view-only", ""]);
  assert.match(textOf(await pick(p.body, "Phone")), /Last here 5 min ago from 100\.88\.1\.2/);
  assert.match(textOf(rowOf(p.body, "May do")), /View-only: reads, changes nothing/);
  await press(detailOf(p.body), "Sign Phone out…");
  assert.ok(p.calls.some(([m, path]) => m === "DELETE" && path === "/remote/devices/d1"));
  assert.ok(p.toasts.some(([m]) => m === "Phone is signed out"));
  assert.match(textOf(detailOf(p.body)), /Signed out just now/);
  assert.match(textOf(rowOf(p.body, "May do")), /Nothing any more/);
  await press(detailOf(p.body), "Forget");
  assert.ok(p.calls.some(([m, path]) => m === "DELETE" && path === "/remote/devices/d1?forget=1"));
  assert.deepEqual(listed(p.body), ["Workstation"]);
  assert.match(textOf(p.body), /No other machine or device yet\./);
  const kept = await open({ confirm: false, devices: [{ id: "d2", name: "Tablet", scope: "full", kind: "cli", createdAt: T0, lastSeenAt: null, revokedAt: null }] });
  await press(await pick(kept.body, "Tablet"), "Sign Tablet out…");
  assert.ok(!kept.calls.some(([m]) => m === "DELETE"), "asked, and declined: nothing ended");
});

test("read from another machine: a code is that machine's to make, this device signs itself out", async () => {
  const me = { id: "d9", name: "Laptop", scope: "full" };
  const p = await open({ state: { viewer: "remote", device: me }, devices: [{ ...me, kind: "browser", createdAt: T0, lastSeenAt: T0, lastSeenFrom: "100.88.1.2", revokedAt: null }] });
  assert.deepEqual(groupsIn(p.body), [["The machine you view", ["Workstation"]], ["Browsers and command lines", ["Laptop (this device)"]]]);
  const adds = pressAt(p.body, "Add a machine or a device");
  assert.equal(isStill(adds), true, "no code from here");
  assert.match(adds.attrs.title, /A code is made on Workstation itself: open Filament there/);
  assert.equal(subOf(rowOf(p.body, "This device")), "You reach Workstation as Laptop. It does everything you can.");
  await press(rowOf(p.body, "This device"), "Sign out…");
  assert.ok(p.calls.some(([m, path]) => m === "POST" && path === "/remote/sign-out"));
  assert.deepEqual(p.went, ["/ui/pair.html"]);
  const view = await open({ state: { viewer: "remote", device: { id: "d8", name: "Phone", scope: "view" } }, devicesRefused: true });
  assert.equal(subOf(rowOf(view.body, "This device")), "You reach Workstation as Phone. It only looks.");
});

// Its own line comes from /state, which says no time it was last here.
test("a view-only device, whose list holds itself alone, is told that it sees no other, and is not said as never used", async () => {
  const p = await open({ state: { viewer: "remote", device: { id: "d8", name: "Phone", scope: "view" } }, devicesRefused: true });
  assert.deepEqual(listed(p.body), ["Workstation", "Phone (this device)"]);
  assert.deepEqual({ told: /A view-only device sees no list of machines or devices\./.test(textOf(p.body)), unused: /Not used yet/.test(textOf(p.body)) }, { told: true, unused: false });
});

test("the words: time left, a device's line in the list, when it ends", () => {
  assert.deepEqual([leftWords(300_000), leftWords(61_500), leftWords(999), leftWords(-5)], ["5:00", "1:02", "0:01", "0:00"]);
  assert.equal(deviceWords({ scope: "full", lastSeenAt: T0 - 3 * 3_600_000 }, T0), "3 h ago");
  assert.equal(deviceWords({ scope: "view", lastSeenAt: null }, T0), "Not used yet · view-only");
  const at = Date.UTC(2027, 1, 21, 12);
  const day = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  assert.equal(expiryWords(at, at - 1), `${day}, if unused`);
  assert.equal(expiryWords(at, at), "Ran out: it went unused, pair it again");
  assert.equal(deviceWords({ scope: "full", lastSeenAt: at - 3_600_000, expiresAt: at }, at - 60_000), "59 min ago", "not ended yet: when it does is its details' to say");
  assert.equal(deviceWords({ scope: "view", lastSeenAt: null, expiresAt: at }, at), "Ran out unused");
  assert.equal(deviceWords({ scope: "full", lastSeenAt: null, revokedAt: at - 60_000, expiresAt: null }, at), "Signed out 1 min ago", "signed out: nothing lapses");
  assert.deepEqual([expiryWords(null, at), expiryWords(undefined, at)], ["", ""], "an agents' device, or a Filament from before");
});

test("a device's details say from where it came, what it may do and when it ends unused; one that ran out says so", async () => {
  const at = Date.UTC(2027, 1, 21, 12);
  const day = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const of = (/** @type {any} */ d) => ({ kind: "browser", scope: "full", createdAt: T0, lastSeenAt: T0 - 59 * 60_000, lastSeenFrom: "192.0.2.4", revokedAt: null, ...d });
  const p = await open({ devices: [of({ id: "d1", name: "Phone", expiresAt: at }), of({ id: "d2", name: "Terminal", kind: "cli", scope: "view", lastSeenAt: null, expiresAt: T0 })] });
  assert.match(textOf(await pick(p.body, "Phone")), /Last here 59 min ago from 192\.0\.2\.4/);
  assert.match(textOf(rowOf(p.body, "May do")), /Full: does everything you can/);
  assert.ok(textOf(rowOf(p.body, "Ends")).includes(`${day}, if unused`));
  await pick(p.body, "Terminal");
  assert.match(textOf(rowOf(p.body, "Ends")), /Ran out: it went unused, pair it again/);
});

test("the pairing page: the code a link's fragment carries, this device's name from its browser, a refusal in words", () => {
  assert.equal(codeOf("#code=ABCD-EFGH"), "ABCD-EFGH");
  assert.equal(codeOf(""), "");
  assert.equal(codeOf("#other=1"), "");
  assert.equal(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"), "Chrome on macOS");
  assert.equal(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"), "Safari on iOS");
  assert.equal(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0"), "Edge on Windows");
  assert.equal(deviceName(""), "A browser");
  assert.match(claimWords(403, { error: "x" }, "Workstation"), /^That code is wrong or has run out\. Make a new one on Workstation/);
  assert.equal(claimWords(429, { retryAt: T0 + 42_000 }, "W", T0), "Too many wrong codes: try again in 42 s.");
  assert.equal(claimWords(429, { retryAt: T0 + 290_000 }, "W", T0), "Too many wrong codes: try again in 5 min.");
  assert.equal(claimWords(500, { error: "boom" }, "W"), "Not paired: boom");
});

// (fails before: yes — an IDE's page paired as "Chrome on Windows", its embedded browser's name)
test("the pairing page takes the name a program that opens it gives its device (an IDE's), which the person may change; an unfit one is none", async () => {
  assert.equal(givenName("#code=ABCD-EFGH&device=Rider"), "Rider");
  assert.equal(givenName("#device=%20IntelliJ%20IDEA%20"), "IntelliJ IDEA");
  for (const bad of ["", "#code=ABCD-EFGH", `#device=${"x".repeat(65)}`, "#device=Rider%0Aon%20Windows"]) assert.equal(givenName(bad), "", bad);
  const p = await pairPage({ hash: "#to=%2Fui%2Fharness.html&device=Rider" });
  assert.equal(p.loc.hash, "", "off the address with the rest");
  assert.equal(p.el("pair-name").value, "Rider");
  p.el("pair-code").value = "ABCD-EFGH";
  await p.submit();
  assert.deepEqual(p.posted.map((b) => b.name), ["Rider"]);
  assert.equal((await pairPage()).el("pair-name").value, "Chrome on macOS", "none given: its browser's");
});

/**
 * The pairing page over a fake document: its elements by id, the address, its history and the window's events, and a
 * server that answers who it is, who the caller is, and the claim.
 * @param {{ hash?: string, me?: any, refused?: any, claim?: { status: number, body: any }, protocol?: string, hostname?: string, port?: string, opensName?: boolean, opens?: (url: string) => Promise<boolean | null> }} [o]  `hostname`: localhost (this machine, an SSH tunnel) unless said;
 *   `refused`: the admin gate's refusal of a caller it does not know, as it says it; `opensName`: false where the browser
 *   cannot open a name under localhost (Safari); `opens`: the look itself, answered as the test says
 */
const pairPage = async (o = {}) => {
  /** @type {Record<string, any>} */
  const els = {};
  const el = (/** @type {string} */ id) =>
    (els[id] ??= { id, value: "", textContent: "", hidden: id === "pair-open", disabled: false, focused: false, err: false, classList: { toggle: (/** @type {string} */ _c, /** @type {boolean} */ on) => (els[id].err = on) }, focus: () => (els[id].focused = true) });
  const doc = /** @type {any} */ ({ title: "", getElementById: el });
  const loc = /** @type {any} */ ({ protocol: o.protocol ?? "http:", hostname: o.hostname ?? "localhost", port: o.port ?? "", hash: o.hash ?? "", pathname: "/ui/pair.html", search: "", went: /** @type {string[]} */ ([]), assign: (/** @type {string} */ p) => loc.went.push(p), replaced: /** @type {string[]} */ ([]), replace: (/** @type {string} */ p) => loc.replaced.push(p) });
  const hist = /** @type {any} */ ({ replaceState: (/** @type {any} */ _s, /** @type {string} */ _t, /** @type {string} */ url) => (loc.hash = new URL(url, "http://x").hash) });
  /** @type {Record<string, () => void>} */
  const heard = {};
  const win = { addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => (heard[type] = fn) };
  /** @type {any[]} */
  const posted = [];
  /** The addresses the page looked at (src/ui/pair.js `opensAt`): a picture at a name under localhost, which a browser that cannot open it fails. @type {string[]} */
  const looked = [];
  const opens = async (/** @type {string} */ url) => (looked.push(url), o.opens ? o.opens(url) : o.opensName !== false);
  const fetchImpl = /** @type {any} */ (async (/** @type {string} */ path, /** @type {any} */ init) => {
    const reply = (/** @type {number} */ status, /** @type {any} */ body) => ({ ok: status < 400, status, json: async () => body });
    if (path === "/.well-known/filament") return reply(200, { name: "Workstation" });
    if (path === "/api/remote/me") return o.me ? reply(200, o.me) : reply(403, o.refused ?? { error: "admin API answers…", pair: "/ui/pair.html" });
    if (path === "/api/remote/claim") {
      posted.push(JSON.parse(init.body));
      const c = o.claim ?? { status: 200, body: { device: { name: "Chrome on macOS" } } };
      return reply(c.status, c.body);
    }
    throw new Error(`unexpected ${path}`);
  });
  const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  await mountPair({ doc, fetchImpl, loc, hist, ua, win, opens });
  const submit = async () => {
    await el("pair-form").onsubmit({ preventDefault() {} });
  };
  return { el, loc, heard, posted, submit, doc, looked };
};

// (fails before: yes — the pairing page said nothing of the certificate, and a link carried no fingerprint)
test("the pairing page over https: the person compares the browser's certificate details with the fingerprint the machine shows — the link's, where it carries one; over http nothing is said", async () => {
  const hex = `${"AB".repeat(31)}CD`;
  const fp = `${"AB:".repeat(31)}CD`;
  assert.equal(printOf(`#code=ABCD-EFGH&fp=${hex}`), fp);
  assert.equal(printOf(`#code=ABCD-EFGH&fp=${hex.toLowerCase()}`), fp);
  assert.equal(printOf("#code=ABCD-EFGH&fp=ABCD"), "", "a part of one is none");
  assert.equal(printOf("#code=ABCD-EFGH"), "");
  assert.equal(printWords("http:", fp, "Workstation"), "", "no certificate over plain http (this machine, an SSH tunnel)");
  assert.match(printWords("https:", fp, "Workstation"), /^Check the certificate first: your browser's certificate details for this page \(the warning sign or padlock in the address bar › Certificate\) must show this SHA-256 fingerprint, which Settings › Machines shows on Workstation and the link carries\. Another means something else answered: close the page\.$/);
  assert.match(printWords("https:", "", "Workstation"), /must show the SHA-256 fingerprint Settings › Machines shows on Workstation\./);

  const p = await pairPage({ protocol: "https:", hash: `#code=ABCD-EFGH&fp=${hex}` });
  assert.equal(p.loc.hash, "", "the code and the fingerprint are off the address");
  assert.equal(p.el("pair-print").hidden, false);
  assert.match(p.el("pair-print-words").textContent, /on Workstation and the link carries/);
  assert.deepEqual([p.el("pair-print-fp").textContent, p.el("pair-print-fp").hidden], [fp, false]);
  const typed = await pairPage({ protocol: "https:" });
  assert.match(typed.el("pair-print-words").textContent, /must show the SHA-256 fingerprint Settings › Machines shows on Workstation/);
  assert.equal(typed.el("pair-print-fp").hidden, true, "no link, no fingerprint of its own to show");
  typed.loc.hash = `#code=WXYZ-2345&fp=${hex}`;
  typed.heard.hashchange();
  assert.deepEqual([typed.el("pair-print-fp").textContent, typed.el("pair-print-fp").hidden], [fp, false], "a link opened on the page brings its fingerprint");
  const plain = await pairPage({ hash: `#code=ABCD-EFGH&fp=${hex}` });
  assert.equal(plain.el("pair-print").hidden, true, "over http: nothing to compare");
});

// (fails before: yes — over the network's plain http the page sent the code in the clear, and the refusal read as a
// wrong code, the review of p2-lan)
test("the pairing page over plain http from another machine sends no code: it says to open the https address; this machine and an SSH tunnel pair as before", async () => {
  assert.deepEqual(
    [
      inTheClear({ protocol: "http:", hostname: "192.168.1.20" }),
      inTheClear({ protocol: "http:", hostname: "workstation.local" }),
      inTheClear({ protocol: "https:", hostname: "192.168.1.20" }),
      inTheClear({ protocol: "http:", hostname: "localhost" }),
      inTheClear({ protocol: "http:", hostname: "127.0.0.1" }),
      inTheClear({ protocol: "http:", hostname: "[::1]" }),
    ],
    [true, true, false, false, false, false],
  );
  assert.equal(claimWords(403, { error: "pairing goes over https", https: true }, "Workstation"), clearWords("Workstation"), "the server's refusal over plain http is said as that, not as a wrong code");
  assert.match(clearWords("Workstation"), /^This page came over plain http, which anyone on the network can read: a code typed here would be theirs too\. On Workstation, turn on Settings › Machines › On my network, and open the https address it shows/);
  const far = await pairPage({ hostname: "192.168.1.20", hash: "#code=ABCD-EFGH" });
  assert.equal(far.loc.hash, "", "the link's code is off the address all the same");
  assert.deepEqual([far.el("pair-form").hidden, far.el("pair-said").textContent, far.el("pair-said").err], [true, clearWords("Workstation"), true]);
  assert.equal(far.el("pair-form").onsubmit, undefined, "no form to send");
  assert.deepEqual(far.posted, [], "the code never went");
  const tunnel = await pairPage({ hash: "#code=ABCD-EFGH" });
  await tunnel.submit();
  assert.deepEqual(tunnel.posted.map((b) => b.code), ["ABCD-EFGH"], "localhost — this machine, an SSH tunnel — pairs");
});

// (fails before: yes — the link opened at the name itself, which Safari cannot open: the person met the browser's own
// error page, the hunt on s0f)
test("a browser here's link lands at 127.0.0.1 and moves on to this Filament's name where the browser opens it; one that cannot is told so, and claims nothing", async () => {
  const NAME = "filament-0123456789ab";
  assert.equal(pageNameOf(`#code=ABCD-EFGH&name=${NAME}`), `${NAME}.localhost`);
  assert.equal(pageNameOf(`#code=ABCD-EFGH&name=${NAME.toUpperCase()}`), `${NAME}.localhost`);
  for (const bad of ["", "#code=ABCD-EFGH", "#name=filament-0123", "#name=evil.example", `#name=${NAME}.localhost`, "#name=filament-0123456789ag"]) assert.equal(pageNameOf(bad), "", bad);
  const at127 = { protocol: "http:", hostname: "127.0.0.1", port: "7777", pathname: "/ui/pair.html", hash: `#code=ABCD-EFGH&name=${NAME}&to=console` };
  assert.equal(pageMove(at127), `http://${NAME}.localhost:7777/ui/pair.html#code=ABCD-EFGH&name=${NAME}&to=console`, "the port and the fragment kept");
  assert.equal(pageMove({ ...at127, hostname: `${NAME}.localhost` }), null, "there already");
  assert.equal(pageMove({ ...at127, hash: "#code=ABCD-EFGH" }), null, "no name: the page stays");
  assert.equal(pageMove({ ...at127, protocol: "https:" }), null, "the network's listener is no browser here");

  const opens = await pairPage({ hostname: "127.0.0.1", port: "7777", hash: `#code=ABCD-EFGH&name=${NAME}` });
  assert.deepEqual(opens.loc.replaced, [`http://${NAME}.localhost:7777/ui/pair.html#code=ABCD-EFGH&name=${NAME}`]);
  assert.deepEqual(opens.posted, [], "the claim waits for the name");
  // (fails before: yes — the hunt on x38: the look read /health's JSON with no-cors, which Firefox's opaque-response
  // blocking may refuse, telling a browser that opens the name it cannot)
  assert.equal(opens.looked.length, 1);
  assert.match(opens.looked[0], new RegExp(`^http://${NAME}\\.localhost:7777/ui/filament-icon\\.png\\?look=\\d+$`), "a picture of Filament's own, at the name");

  const safari = await pairPage({ hostname: "127.0.0.1", port: "7777", hash: `#code=ABCD-EFGH&name=${NAME}`, opensName: false, me: { who: "local" } });
  assert.deepEqual(safari.loc.replaced, []);
  assert.equal(safari.loc.hash, "", "the code is off the address");
  assert.deepEqual([safari.el("pair-form").hidden, safari.el("pair-said").textContent, safari.el("pair-said").err], [true, NO_NAME_WORDS("Workstation"), true]);
  assert.match(NO_NAME_WORDS("Workstation"), /Safari cannot\. Open this link in Chrome, Firefox or Edge, or use the Filament app\.$/);
  assert.deepEqual(safari.posted, [], "a cookie at 127.0.0.1 is never made");
  // (fails before: yes — the hunt on x38: a second link opened on this page kept its code in the address)
  safari.loc.hash = "#code=WXYZ-2345";
  safari.heard.hashchange();
  assert.deepEqual([safari.loc.hash, safari.el("pair-code").value, safari.posted], ["", "", []], "a later code off the address too, and claimed nowhere");

  // (fails before: yes — the hunt on x38: a link opened on a pairing page already open at 127.0.0.1 changed its
  // fragment alone, and its code waited at 127.0.0.1)
  const typedHere = await pairPage({ hostname: "127.0.0.1", port: "7777" });
  typedHere.loc.hash = `#code=ABCD-EFGH&name=${NAME}`;
  typedHere.heard.hashchange();
  await settle();
  assert.deepEqual(typedHere.loc.replaced, [`http://${NAME}.localhost:7777/ui/pair.html#code=ABCD-EFGH&name=${NAME}`], "moved on as a link opened afresh");
  assert.deepEqual([typedHere.el("pair-code").value, typedHere.posted], ["", []]);

  const there = await pairPage({ hostname: `${NAME}.localhost`, port: "7777", hash: `#code=ABCD-EFGH&name=${NAME}`, me: { who: "local" } });
  assert.deepEqual(there.loc.replaced, []);
  assert.deepEqual(there.posted.map((b) => b.code), ["ABCD-EFGH"], "at the name: claimed at once");
  // (fails before: yes — s0c: a browser here is no one's until it pairs, and its link's code waited for a press)
  const owned = await pairPage({ hostname: `${NAME}.localhost`, port: "7777", hash: `#code=ABCD-EFGH&name=${NAME}`, refused: { error: "Filament answers a program on this computer by its owner key…", ownerKey: true, pair: "/ui/pair.html" } });
  assert.deepEqual(owned.posted.map((b) => b.code), ["ABCD-EFGH"], "refused as no one, at the name: claimed at once");
  assert.match(owned.el("pair-lead").textContent, /^Paired as|^Pairing this browser with Workstation/);
  const typed = await pairPage({ hostname: `${NAME}.localhost`, port: "7777", hash: "#code=ABCD-EFGH" });
  assert.deepEqual(typed.posted, [], "a link with no name, a code from another machine's Settings: typed, not claimed unasked");

  // (fails before: yes — the hunt on x39: a look under way was never let go, so an older link's look that ended last
  // sent the browser on with its old code)
  /** @type {((ok: boolean | null) => void)[]} */
  const answers = [];
  const two = await pairPage({ hostname: "127.0.0.1", port: "7777", opens: () => new Promise((r) => void answers.push(r)) });
  two.loc.hash = `#code=AAAA-AAAA&name=${NAME}`;
  two.heard.hashchange();
  two.loc.hash = `#code=BBBB-BBBB&name=${NAME}`;
  two.heard.hashchange();
  await settle();
  answers[1](true);
  await settle();
  answers[0](true);
  await settle();
  assert.deepEqual(two.loc.replaced, [`http://${NAME}.localhost:7777/ui/pair.html#code=BBBB-BBBB&name=${NAME}`], "the newest link's code alone");
  // (fails before: yes — the hunt on x39: a name that did not answer in time was told as a browser that cannot open it,
  // Safari blamed, and no later link looked again)
  /** @type {boolean | null} */
  let answer = null;
  const slow = await pairPage({ hostname: "127.0.0.1", port: "7777", hash: `#code=ABCD-EFGH&name=${NAME}`, opens: async () => answer });
  assert.deepEqual([slow.loc.replaced, slow.loc.hash, slow.posted], [[], "", []], "not moved, the code off the address, claimed nowhere");
  assert.deepEqual([slow.el("pair-form").hidden, slow.el("pair-said").textContent, slow.el("pair-said").err], [true, SLOW_NAME_WORDS("Workstation"), true]);
  assert.doesNotMatch(SLOW_NAME_WORDS("Workstation"), /Safari/);
  answer = true;
  slow.loc.hash = `#code=WXYZ-2345&name=${NAME}`;
  slow.heard.hashchange();
  await settle();
  assert.deepEqual(slow.loc.replaced, [`http://${NAME}.localhost:7777/ui/pair.html#code=WXYZ-2345&name=${NAME}`], "the link opened again looks again, and moves on");
});

// (fails before: yes — the hunt on x38: the look's clock was AbortSignal.timeout, which Safari before 16 lacks: the page
// threw there before it said a word)
test("the look at the name: a picture that loads, one that fails, one that never answers within its own clock", async (t) => {
  const g = /** @type {any} */ (globalThis);
  const was = g.Image;
  /** @type {any[]} */
  const made = [];
  g.Image = class {
    constructor() {
      made.push(this);
    }
  };
  mockTimers(t.mock.timers, { apis: ["setTimeout"] });
  try {
    const loads = opensAt(`http://filament-0123456789ab.localhost:7777${LOOK_PATH}`);
    assert.equal(made[0].src, `http://filament-0123456789ab.localhost:7777${LOOK_PATH}`);
    made[0].onload();
    assert.equal(await loads, true);
    const fails = opensAt("http://filament-0123456789ab.localhost:7777/x.png");
    made[1].onerror();
    assert.equal(await fails, false);
    const silent = opensAt("http://filament-0123456789ab.localhost:7777/y.png");
    t.mock.timers.tick(5000);
    assert.equal(await silent, null, "no answer in its time: said as that, not as a name it cannot open");
  } finally {
    g.Image = was;
  }
  assert.doesNotMatch(readFileSync(new URL("../src/ui/pair.js", import.meta.url), "utf8"), /AbortSignal\.timeout\(/, "called nowhere on the page");
});

// (fails before: yes — a link opened on the pairing page changed its fragment alone, and the code was neither read nor taken off the address)
test("the pairing page: a link's code read and taken off the address, a link opened on the page read too; a claim refused in words, paired opens the harness", async () => {
  const p = await pairPage({ hash: "#code=ABCD-EFGH" });
  assert.equal(p.el("pair-code").value, "ABCD-EFGH");
  assert.equal(p.loc.hash, "", "the code is off the address");
  assert.equal(p.el("pair-name").value, "Chrome on macOS");
  assert.equal(p.el("pair-machine").textContent, "Workstation");
  assert.equal(p.doc.title, "Pair with Workstation — Filament");
  assert.equal(p.el("pair-name").focused, true, "a link's code given: the name is next");
  p.loc.hash = "#code=WXYZ-2345";
  p.heard.hashchange();
  assert.equal(p.el("pair-code").value, "WXYZ-2345", "a link opened on the page");
  assert.equal(p.loc.hash, "");
  await p.submit();
  assert.deepEqual(p.posted, [{ code: "WXYZ-2345", name: "Chrome on macOS" }]);
  assert.deepEqual(p.loc.went, ["/ui/harness.html"]);

  const wrong = await pairPage({ claim: { status: 403, body: { error: "no" } } });
  assert.equal(wrong.el("pair-code").focused, true, "no code given: the code first");
  await wrong.submit();
  assert.match(wrong.el("pair-said").textContent, /^Type the code first\./);
  wrong.el("pair-code").value = "AAAA-BBBB";
  await wrong.submit();
  assert.match(wrong.el("pair-said").textContent, /^That code is wrong or has run out\. Make a new one on Workstation/);
  assert.equal(wrong.el("pair-said").err, true);
  assert.equal(wrong.el("pair-go").disabled, false, "it may be tried again");
  assert.deepEqual(wrong.loc.went, []);

  const here = await pairPage({ me: { who: "device", device: { name: "Laptop" } } });
  assert.equal(here.el("pair-form").hidden, true);
  assert.equal(here.el("pair-open").hidden, false);
  assert.equal(here.el("pair-lead").textContent, "This browser is paired with Workstation as Laptop: opening Filament…");
  // (fails before: yes — a paired browser a link from another site sent here was offered a button, not taken on)
  assert.deepEqual(here.loc.went, ["/ui/harness.html"], "a paired browser goes on to Filament");
  const self = await pairPage({ me: { who: "local" } });
  assert.equal(self.el("pair-lead").textContent, "This is Workstation itself: its Filament needs no pairing here.");
  assert.deepEqual(self.loc.went, [], "this computer is offered Open Filament");
  // (fails before: yes — s0b: `filament open`'s link opened here offered Open Filament, the browser riding on being
  // this computer, never paired)
  const opened = await pairPage({ me: { who: "local" }, hash: "#code=WXYZ-2345" });
  assert.equal(opened.el("pair-lead").textContent, "Pairing this browser with Workstation…");
  assert.deepEqual(opened.posted, [{ code: "WXYZ-2345", name: "Chrome on macOS" }], "its link's code claimed at once");
  assert.deepEqual(opened.loc.went, ["/ui/harness.html"]);
  const toConsole = await pairPage({ me: { who: "local" }, hash: "#code=WXYZ-2345&to=console" });
  assert.deepEqual([toConsole.posted.length, toConsole.loc.went], [1, ["/"]], "`filament open console`: the console once paired");
  assert.deepEqual([goesTo("#code=A&to=console"), goesTo("#code=A"), goesTo("")], ["/", "/ui/harness.html", "/ui/harness.html"]);
  // (fails before: yes — the review of x46: `npm run app -- -Page` with any other page opened the harness) A page of this
  // Filament's own address, never another's.
  assert.equal(goesTo(`#code=A&to=${encodeURIComponent("/ui/flows.html#f1")}`), "/ui/flows.html#f1");
  for (const away of ["//evil.example/x", "/\\evil.example", "https://evil.example/", "javascript:alert(1)", "ui/x.html", "/ui/a b"])
    assert.equal(goesTo(`#code=A&to=${encodeURIComponent(away)}`), "/ui/harness.html", away);
  // (fails before: yes — your own tailnet login, let in where it is trusted, was told it was the machine itself)
  const tailnet = await pairPage({ me: { who: "tailnet", login: "owner@example.com" } });
  assert.equal(tailnet.el("pair-lead").textContent, "This browser is signed in to Tailscale as owner@example.com, whom Workstation trusts: opening Filament…");
  assert.deepEqual(tailnet.loc.went, ["/ui/harness.html"]);
  // (fails before: yes — s4f: a browser whose pairing lapsed unused met the page as one never paired)
  const lapsed = await pairPage({ refused: { error: "this device went unused here for 60 days…", lapsed: true, days: 60, pair: "/ui/pair.html" } });
  assert.equal(lapsed.el("pair-lead").textContent, "This browser went unused on Workstation for 60 days, so its pairing ran out. Type a new code from Settings › Machines on that machine to pair it again.");
  assert.equal(lapsed.el("pair-form").hidden, false, "the form stays, to pair again");
  assert.equal((await pairPage()).el("pair-lead").textContent, "", "one never paired: the page's own lead");
});

// (fails before: yes — the harness and the console were served to any browser that reached the port)
test("a browser no one paired that opens the harness or the console is sent to the pairing page; paired, here, or for its files, it is served", async () => {
  const shim = await startApp();
  try {
    const { port } = shim;
    const FAR = { "x-forwarded-for": "100.88.1.2" };
    /** @param {string} path @param {Record<string, string>} [headers] @returns {Promise<{ status: number, location?: string, text: string }>} */
    const get = (path, headers = {}) =>
      new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
          let b = "";
          res.on("data", (d) => (b += d));
          res.on("end", () => resolve({ status: Number(res.statusCode), location: res.headers.location, text: b }));
        });
        req.on("error", reject);
        req.end();
      });
    for (const page of ["/", "/ui", "/ui/", "/ui/harness.html", "/ui/index.html", "/ui//harness.html", "/ui/b/0123456789ab/harness.html", "/ui/b/0123456789ab//harness.html", "/ui/tray-card.html"]) {
      const r = await get(page, FAR);
      assert.deepEqual([r.status, r.location], [302, "/ui/pair.html"], page);
    }
    // (fails before: yes — the review of 35049d31f: the check read the address as written, and the disk served other
    // spellings of the same file.) Where the disk ignores case or a trailing dot (Windows, macOS) these are the harness;
    // elsewhere they are no file: never the page.
    for (const page of ["/ui/Harness.html", "/ui/INDEX.html", "/ui/harness.html.", "/ui/harness.html::$DATA", "/ui/HARNESS.HTML"]) {
      const r = await get(page, FAR);
      assert.ok(r.status === 302 ? r.location === "/ui/pair.html" : r.status === 404, `${page}: ${r.status} ${r.location || ""}`);
    }
    for (const file of ["/ui/harness.css", "/ui/harness/zc.css", "/ui/filament-icon.png", "/ui/Pair.html"])
      assert.ok([200, 404].includes((await get(file, FAR)).status), `${file}: a file pages are built of, or the pairing page`);
    assert.equal((await get("/ui/harness.css", FAR)).status, 200);
    const pairPage = await get("/ui/pair.html", FAR);
    assert.equal(pairPage.status, 200);
    assert.match(pairPage.text, /<script type="module" src="\/ui\/(b\/[0-9a-f]{12}\/)?pair\.js"><\/script>/);
    assert.equal((await get("/ui/pair.js", FAR)).status, 200, "its script, to anyone");
    assert.equal((await get("/ui/harness.html")).status, 200, "this computer");
    const code = (await (await shim.api("/api/remote/pair", { method: "POST", body: { scope: "full" } })).json()).code;
    const claimed = await fetch(`${shim.url}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json", origin: shim.url, ...FAR }, body: JSON.stringify({ code, name: "Laptop" }) });
    const cookie = String(claimed.headers.get("set-cookie") || "").split(";")[0];
    assert.equal((await get("/ui/harness.html", { ...FAR, cookie })).status, 200, "a paired device");
  } finally {
    await shim.stop();
  }
});

test("in the desktop app, Add on this computer's page enters another machine's code: its sheet leads to the app's; not in a browser, nor on another machine's page", async () => {
  let asked = 0;
  const app = { addMachine: () => void asked++ };
  const p = await open({ app });
  await add(p.body, COMPUTER);
  assert.match(textOf(sheetOf(p.body)), /On the other computer, open Settings › Machines › Add › A computer with Filament, press Enter a code and type this one\./);
  await press(sheetOf(p.body), "Enter a code…");
  assert.equal(asked, 1);
  assert.deepEqual([sheetOf(p.body), p.openIds()], [null, []], "the app's sheet takes this one's place, and its code goes");
  const page = await open();
  await add(page.body, COMPUTER);
  assert.equal(pressAt(sheetOf(page.body), "Enter a code…"), null, "a browser has no app's sheet");
  const far = await open({ app, state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.equal(isStill(pressAt(far.body, "Add a machine or a device")), true, "another machine's page drives no window of this one's");
});

test("in the desktop app, Add on this computer's page sets a machine up over SSH: a server without Filament opens the setup sheet; not where the app makes no setup, nor on another machine's page", async () => {
  /** @type {any[]} */
  const opened = [];
  const app = { addMachine: () => {}, sshSetup: async () => null };
  const p = await open({ app, sshSetup: (/** @type {any} */ o) => opened.push(o) });
  await add(p.body, SERVER);
  assert.deepEqual(opened, [{}], "opened once, with no host typed: the sheet's copies say themselves (lib/clipboard.js)");
  assert.equal(sheetOf(p.body), null, "in Add's place");
  assert.ok(!p.calls.some(([, path]) => path.startsWith("/remote/pair")), "no code for it");
  const none = await open({ app: { addMachine: () => {} } });
  await openAdd(none.body);
  assert.ok(choiceAt(none.body, COMPUTER));
  assert.equal(choiceAt(none.body, SERVER), null, "an app that makes no setup offers none");
  const far = await open({ app, state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.equal(isStill(pressAt(far.body, "Add a machine or a device")), true, "another machine's page sets up nothing from this window");
});
