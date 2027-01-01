// @ts-check
// Settings › Machines says each machine as it is, and acts on what is there now: a setting that is on and lets nobody in,
// a switch moved while an older read is out, a machine that went, one that refuses this one by its key, a page read from
// another machine that would cut itself off (the reviews of 12-25).
import assert from "node:assert/strict";
import { test } from "node:test";
import { textOf } from "./helpers/fake-dom.js";
import { banners, byClass, detailOf, entryAt, every, flip, groupsIn, isOn, listed, openMachines, pick, press, pressAt, rowAt, sectionOf, settle, stateIn, subOf, switchOf, switchesIn, unfold, unfoldThere } from "./helpers/machines-page.js";
import { keptField } from "../src/ui/harness/lib/fields.js";
import { keepingFocus } from "../src/ui/harness/lib/keep-focus.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const TAIL = "desktop-1.tail5e6f7a.ts.net";
const leaf = { type: "boolean", default: false, description: "" };
const SCHEMA = { config: { server: { lan: { enabled: leaf, port: { ...leaf, type: "number", default: 20343 } }, link: { enabled: leaf, port: { ...leaf, type: "number", default: 20348 }, outsidePort: { ...leaf, type: "number", default: 0 }, name: { ...leaf, type: "string", default: "" } }, tailscale: { serve: leaf, trustOwnLogin: leaf }, same: { memories: { ...leaf, default: true } } } } };
const LAN = { on: true, port: 20343, listening: { port: 20343 }, error: null, hostOnly: null, fingerprint: "AB:CD", addresses: ["https://192.168.1.20:20343", "https://10.8.0.2:20343"], platform: "win32", firewall: { open: true, fix: false, words: "Windows Firewall lets the machines on this network reach port 20343." } };
const TS = { installed: true, running: true, name: TAIL, login: "owner@example.com", tailnet: "example.com", address: `https://${TAIL}`, https: true, funnel: false, error: null, unread: null };

/** The way in from anywhere, open at a home's router; its address is one of those kept for examples. */
const LINK = { on: true, listening: 20348, pid: 1, outside: 28443, address: "203.0.113.9", open: true, behind: "", words: "", reachedAt: 0, platform: "win32", firewall: { open: true, fix: false, words: "Windows Firewall lets your machines through to port 20348." } };

/**
 * The page over a server and an app as a test has them.
 * @param {{ lan?: any, tail?: any, link?: any, lanOn?: boolean, tailOn?: boolean, port?: number, devices?: any[], yours?: () => any[], app?: any, device?: any, confirm?: () => boolean, claimed?: () => any, start?: string, more?: any, memories?: { kept: string, shared: boolean } }} [o]
 */
const open = async (o = {}) => {
  /** @type {[string, string, any][]} */
  const calls = [];
  const config = { server: { lan: { enabled: o.lanOn ?? !!o.lan, port: o.port ?? 20343 }, tailscale: { serve: o.tailOn ?? !!o.tail, trustOwnLogin: false }, link: { enabled: !!o.link, port: 20348, outsidePort: 0 }, same: { memories: true } } };
  let made = 0;
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    calls.push([init.method || "GET", path, init.body]);
    if (path === "/schema") return SCHEMA;
    if (path === "/state") return structuredClone({ machine: { name: "Workstation" }, viewer: o.device ? "remote" : "local", device: o.device ?? null, config });
    if (path === "/config/fields") {
      for (const [k, v] of Object.entries(init.body.set || {})) k.split(".").reduce((at, name, i, all) => (i === all.length - 1 ? (at[name] = v) : at[name]), /** @type {any} */ (config));
      return { changes: Object.keys(init.body.set || {}), values: init.body.set };
    }
    if (path.startsWith("/remote/lan")) return o.lan || { ...LAN, on: false, listening: null, addresses: [], firewall: null };
    if (path === "/remote/tailscale") return o.tail || { installed: false };
    if (path === "/remote/link/firewall") return { ok: true, firewall: (o.link.firewall = LINK.firewall) };
    if (path.startsWith("/remote/link")) return structuredClone(o.link || { ...LINK, on: false, listening: 0, open: false, address: "", firewall: null });
    if (path === "/remote/devices") return { devices: [...(o.devices || []), ...(o.claimed?.() ?? [])], pending: [] };
    if (path === "/group") return { machines: o.yours?.() ?? [], memories: o.memories };
    if (path === "/remote/pair") return { id: `c${++made}`, code: `CODE-000${made}`, leftMs: 300_000, fingerprint: "AB:CD", links: (o.lan?.addresses ?? []).map((/** @type {string} */ a) => `${a}/ui/pair.html#code=CODE-000${made}&fp=ABCD`) };
    if (path.startsWith("/remote/pair?id=")) return { ok: true, closed: !o.claimed?.()?.length };
    if (path === "/upstreams") return { upstreams: o.app?.ups ?? [] };
    if (path.startsWith("/upstreams/") || path.startsWith("/group/")) return {};
    throw new Error(`no route ${path}`);
  };
  /** @type {any[]} */
  const asked = [];
  const p = await openMachines({ api, app: o.app ?? null, now: () => NOW, confirm: async (/** @type {any} */ q) => (asked.push(q), o.confirm?.() ?? true), ...o.more }, o.start ? { start: o.start } : {});
  return { ...p, calls, asked };
};
/** This computer's own line and what its details say of the way in. @param {any} body */
const here = (body) => ({ list: stateIn(body, "Workstation"), head: textOf(byClass(detailOf(body), "mch-hd")[0]).split("|").at(-1), net: subOf(rowAt(detailOf(body), "On my network")) });
const MAC = { id: "mac", name: "Mac", on: true, models: false, full: false, kept: true, ready: true, words: null };
/** An app that keeps these machines. @param {any} [o] */
const appWith = (o = {}) => ({ addMachine() {}, agentMachines: async () => ({ machines: [MAC] }), machineMap: async () => ({ at: NOW, here: {}, nodes: [] }), agentsOn: async () => ({}), agentsModels: async () => ({}), agentsFull: async () => ({}), agentsForget: async () => ({}), browserOn: async () => ({}), openOn: async () => true, ...o });

test("a network that is on and lets nobody in is never said as reached: a Public network, a port taken, addresses that open from here alone", async () => {
  const PUBLIC = "Windows calls this network Public, so it lets no other machine reach port 20343.";
  const NAT = "These addresses open from this computer alone.";
  for (const [lan, words] of /** @type {[any, string][]} */ ([
    [{ ...LAN, firewall: { open: false, fix: false, words: PUBLIC } }, PUBLIC],
    [{ ...LAN, listening: null, addresses: [], firewall: null, error: "port 20343 is in use" }, "It does not listen: port 20343 is in use"],
    [{ ...LAN, hostOnly: NAT }, NAT],
  ])) {
    const p = await open({ lan });
    assert.deepEqual(here(p.body), { list: ["Not reachable yet", "warn"], head: "This computer · nothing else can reach it yet", net: words });
  }
  const fine = await open({ lan: LAN });
  assert.deepEqual(here(fine.body), { list: ["Open on your network", "up"], head: "This computer · your other devices can reach it", net: "192.168.1.20:20343 · the firewall lets it through" });
  // …and where a code is made, before a phone tries it.
  const shut = await open({ lan: { ...LAN, firewall: { open: false, fix: false, words: PUBLIC } }, start: "add" });
  await press(shut.body, "A phone or a browser|Scan a code, or type it there");
  assert.match(textOf(byClass(shut.body, "mch-sheet")[0]), /Windows calls this network Public/);
});

test("Funnel stays said beside an error of Tailscale's: anyone on the internet still reaches the address", async () => {
  const p = await open({ tail: { ...TS, funnel: true, error: "port 8443 is taken" } });
  assert.equal(subOf(rowAt(detailOf(p.body), "Over Tailscale")), "port 8443 is taken. Funnel is on: anyone on the internet reaches its address, and still pairs with a code");
});

test("from anywhere is said as it is: off, asking the router, what is in the way, open with none in yet, and one that came in from outside", async () => {
  const shut = { open: false, fix: true, words: "Windows Firewall lets nothing reach port 20348 yet." };
  for (const [link, list, words] of /** @type {[any, any[], string][]} */ ([
    [null, ["Open to nothing else", "off"], "Off: turn on so your own machines and phones reach this computer from anywhere, through your router"],
    [{ ...LINK, listening: 0, open: false, outside: 0, firewall: null }, ["Reading how it is reached…", "off"], "Asking your router for a port…"],
    [{ ...LINK, open: false, words: "no router here opens a port by itself" }, ["Not reachable yet", "warn"], "No router here opens a port by itself"],
    [{ ...LINK, behind: "shared" }, ["Not reachable yet", "warn"], "Your provider shares one address between homes, so nothing gets in from outside: use Tailscale"],
    [{ ...LINK, firewall: shut }, ["Not reachable yet", "warn"], shut.words],
    [LINK, ["Open to your machines", "up"], "Open to your machines · none has come in from outside yet"],
    [{ ...LINK, reachedAt: NOW - 2 * 3_600_000 }, ["Open to your machines", "up"], "Open to your machines · one came in from outside 2 h ago"],
  ])) {
    const p = await open({ link });
    assert.deepEqual([stateIn(p.body, "Workstation"), subOf(rowAt(detailOf(p.body), "From anywhere"))], [list, words]);
  }
  const p = await open({ link: { ...LINK, firewall: shut } });
  await press(rowAt(detailOf(p.body), "From anywhere"), "Allow");
  assert.equal(subOf(rowAt(detailOf(p.body), "From anywhere")), "Open to your machines · none has come in from outside yet");
});

test("this home's address stays hidden until it is shown, and its ports are set where it opens", async () => {
  const p = await open({ link: { ...LINK, behind: "router" } });
  await unfold(p.body, "From anywhere");
  const text = () => textOf(detailOf(p.body));
  assert.ok(text().includes("Hidden") && !text().includes(LINK.address), text());
  assert.match(text(), /forward port 28443 on that one to yours/);
  await press(detailOf(p.body), "Show");
  assert.ok(text().includes(`${LINK.address}:28443`));
  // The name that leads here is said to be behind where it leads elsewhere, and nothing where it is right.
  for (const [named, words] of /** @type {[any, RegExp | null][]} */ ([
    [{ name: "home.example.com", address: LINK.address, here: true }, null],
    [{ name: "home.example.com", address: "81.2.70.9", here: false }, /home\.example\.com leads to another address now, not to this home/],
    [{ name: "home.example.com", address: "", here: false }, /home\.example\.com leads nowhere now: check the name/],
  ])) {
    const q = await open({ link: { ...LINK, named } });
    await unfold(q.body, "From anywhere");
    const said = textOf(detailOf(q.body));
    if (words) assert.match(said, words);
    else assert.doesNotMatch(said, /leads/);
  }
});

test("what is the same on the person's machines is a switch of this one, and says each machine it is not the same on yet", async () => {
  const mac = { mark: "m", id: "mac", name: "Mac", role: "own", by: [{ here: true }], brought: [], last: { at: NOW, answered: true, words: "" }, memories: { at: NOW, words: "", same: true } };
  const studio = { ...mac, mark: "s", id: "studio", name: "Studio" };
  const what = "Your rules and decisions, and what was learned in each project";
  for (const [yours, words, warn] of /** @type {[any[], string, boolean][]} */ ([
    [[mac, studio], `${what} · the same on Mac and Studio`, false],
    [[mac, { ...studio, memories: { at: NOW, words: "it did not answer in time" } }], `${what} · the same on Mac · Studio's could not be read: it did not answer in time`, true],
    [[{ ...mac, memories: { at: NOW, words: "its memories are kept to itself", off: true } }, { ...studio, memories: { asking: true } }], `${what} · Mac keeps its own · taking in Studio's now`, false],
    [[{ ...mac, last: { at: NOW, answered: false, words: "no answer" }, memories: { at: NOW, words: "no answer" } }, { ...studio, memories: {} }], `${what} · Mac is not reached: it hears what is new once it answers · Studio's Filament is older and shares none: update it`, false],
    [[{ ...mac, last: { at: NOW, answered: false, words: "no answer" } }, { ...studio, memories: { at: NOW, words: "" } }], `${what} · the same on Mac · Studio has yet to take in what is new here`, false],
    [[mac, { ...studio, memories: { at: NOW, words: "", left: 2 } }], `${what} · the same on Mac · Studio could not take 2 of them: its own page says why`, false],
    [[mac, { ...studio, memories: undefined, role: "rented" }], `${what} · the same on Mac`, false],
  ])) {
    const p = await open({ yours: () => yours });
    const row = rowAt(detailOf(p.body), "Memories");
    assert.deepEqual([subOf(row), byClass(row, "is-warn").length > 0], [words, warn]);
  }
  const p = await open({ yours: () => [mac] });
  await flip(p.body, "Memories");
  assert.deepEqual(p.calls.filter(([m]) => m === "PATCH").map((c) => c[2].set), [{ "server.same.memories": false }]);
  assert.equal(subOf(rowAt(detailOf(p.body), "Memories")), `${what}. Off: this computer keeps its own and hears none of the others'`);
  const quiet = await open({ yours: () => [mac], memories: { kept: "Memory is off here.", shared: false } });
  assert.equal(subOf(rowAt(detailOf(quiet.body), "Memories")), `${what}. Memory is off here.`);
  // With no machine of theirs beside it, or none but a server they rent, there is nothing to be the same on.
  for (const yours of [[], [{ ...mac, memories: undefined, role: "rented" }]]) assert.equal(rowAt(detailOf((await open({ yours: () => yours })).body), "Memories") ?? null, null);
});

test("a machine reached by a line says so beside how it is", async () => {
  const at = { mark: "m", id: "mac", name: "Mac", role: "own", by: [{ here: true }], brought: [], last: { at: NOW, answered: true, words: "" } };
  const p = await open({ yours: () => [{ ...at, line: { address: "", since: NOW } }] });
  assert.deepEqual(stateIn(p.body, "Mac"), ["Online · from anywhere", "up"]);
  const home = await open({ yours: () => [at] });
  assert.deepEqual(stateIn(home.body, "Mac"), ["Online", "up"]);
});

test("a machine's name on the tailnet stays hidden in its own words too, until it is shown", async () => {
  const words = `Mac does not answer: nothing listens at https://${TAIL}.`;
  const p = await open({ tail: TS, app: appWith({ agentMachines: async () => ({ machines: [{ ...MAC, ready: false, browser: true, browserLink: "connecting", browserWords: `Connecting to Mac: ${words}`, words }] }), browserOn: async () => ({ id: "mac", said: words, failed: true }) }) });
  await pick(p.body, "Mac");
  await flip(p.body, "Use my browser (Mac)");
  const all = JSON.stringify(every(p.body, () => true).map((n) => [textOf(n), n.attrs?.title ?? "", n.attrs?.["aria-label"] ?? ""]));
  assert.ok(all.includes("Connecting to Mac: Mac does not answer"), "said all the same");
  assert.ok(!all.includes(TAIL) && !JSON.stringify(p.toasts).includes(TAIL), "and names nothing");
});

test("what this computer may do there follows its switch at once, whatever the app's snapshot held", async () => {
  const nodes = [{ id: "mac", name: "Mac", outgoing: { state: "online", access: "full", grants: ["agents", "full", "models", "codingAgents"] } }];
  const p = await open({ app: appWith({ agentMachines: async () => ({ machines: [{ ...MAC, full: true }] }), machineMap: async () => ({ at: NOW, here: {}, nodes }), agentsFull: async () => ({ id: "mac", full: false }) }) });
  await pick(p.body, "Mac");
  const line = () => textOf(byClass(sectionOf(p.body, "On Mac, Workstation may"), "mch-l")[0]);
  assert.equal(line(), "Run chats, use its coding agents, act there as you", "its models are lent, and not used here");
  await flip(await unfoldThere(p.body, "Mac", "Workstation"), "Full control there (Mac)");
  assert.equal(line(), "Run chats, use its coding agents");
  await press(p.body, "Map");
  assert.equal(every(byClass(p.body, "mnet-pill")[0], (n) => n.tag === "span" && !n.attrs.class).map(textOf).join(" "), "Run chats · Coding agents");
});

test("a list of the app's asked before a press and answered after it puts no switch back", async () => {
  /** @type {((v: any) => void)[]} */
  const waits = [];
  let slow = false;
  const p = await open({ app: appWith({ agentMachines: () => (slow ? new Promise((r) => void waits.push(r)) : Promise.resolve({ machines: [{ ...MAC, full: true }] })), agentsFull: async () => ({ id: "mac", full: false }) }) });
  await pick(p.body, "Mac");
  const full = async () => isOn(switchOf(await unfoldThere(p.body, "Mac", "Workstation"), "Full control there (Mac)"));
  assert.equal(await full(), true);
  slow = true;
  await press(p.body, "Ask your machines again");
  await flip(p.body, "Full control there (Mac)");
  assert.equal(await full(), false);
  waits[0]({ machines: [{ ...MAC, full: true }] });
  await settle();
  assert.equal(await full(), false, "as the press left it");
  // One asked after it is the news.
  await press(p.body, "Ask your machines again");
  waits[1]({ machines: [{ ...MAC, full: true }] });
  await settle();
  assert.equal(await full(), true);
});

test("a machine the app let go of, or took, goes and comes in the list as the app says so, with no press", async () => {
  let machines = [MAC];
  /** @type {(d: any) => void} */
  let tell = () => {};
  const p = await open({ app: appWith({ agentMachines: async () => ({ machines }) }), more: { kept: (/** @type {any} */ fn) => ((tell = fn), fn({ machines: [{ id: "mac", name: "Mac", status: "connected" }] }), () => {}) } });
  assert.deepEqual(listed(p.body), ["Workstation", "Mac"]);
  machines = [];
  tell({ machines: [] });
  await settle();
  assert.deepEqual(listed(p.body), ["Workstation"]);
  machines = [{ ...MAC, id: "mini", name: "Mini" }];
  tell({ machines: [{ id: "mini", name: "Mini", status: "connected" }] });
  await settle();
  assert.deepEqual(listed(p.body), ["Workstation", "Mini"]);
});

test("one shut out and let in again: its agents' switches stand though its app has not come since; while it is shut out, no code is said to undo it", async () => {
  const devices = [
    { id: "app", name: "Filament app on Mac", scope: "full", kind: "browser", machine: "mac", revokedAt: NOW - 120_000 },
    { id: "agents", name: "Filament agents on Mac", from: "Mac", scope: "agent", machine: "mac", member: "m1", grants: { agents: true, unasked: true }, revokedAt: null },
  ];
  const yours = { mark: "m1", id: "mac", name: "Mac", role: "own", by: [{ here: true }] };
  const p = await open({ devices, yours: () => [yours] });
  await pick(p.body, "Mac");
  assert.ok(switchesIn(sectionOf(p.body, "On Workstation, Mac may")).includes("Act without asking (Mac)"));
  assert.equal(isOn(switchOf(detailOf(p.body), "Run its chats here (Mac)")), true);
  const out = await open({ devices: [devices[0]], yours: () => [{ ...yours, blocked: true }] });
  await pick(out.body, "Mac");
  assert.equal(textOf(sectionOf(out.body, "On Workstation, Mac may")), "Nothing, while it is shut out.");
  assert.ok(pressAt(out.body, "Let it in again") && pressAt(out.body, "Forget"));
});

test("one of the person's that answers and refuses this one is not said as online, and why is told", async () => {
  const why = "Mac shut this machine out: let it in again in Settings › Machines there";
  const p = await open({ yours: () => [{ mark: "m1", id: "mac", name: "Mac", role: "own", by: [{ here: true }], last: { at: NOW - 1000, answered: true, words: why } }] });
  assert.deepEqual(stateIn(p.body, "Mac"), ["Needs a look", "warn"]);
  await pick(p.body, "Mac");
  assert.deepEqual(banners(p.body), [`${why}|Try again`]);
});

test("one that signed this computer out: what is kept here of it can still be let go", async () => {
  const p = await open({ app: { ...appWith({ agentMachines: async () => ({ machines: [{ ...MAC, ready: false, words: "This app's sign-in on Mac ran out." }] }), machineMap: async () => ({ at: NOW, here: {}, nodes: [{ id: "mac", name: "Mac", outgoing: { state: "refused" } }] }) }), ups: [{ id: "u1", type: "filament", machine: "mac" }] } });
  await pick(p.body, "Mac");
  assert.match(banners(p.body)[0], /^This app's sign-in on Mac ran out\./, "the reason, not a guess at it");
  const there = await unfoldThere(p.body, "Mac", "Workstation");
  assert.match(textOf(there), /^Nothing: it signed this computer out/);
  assert.ok(pressAt(there, "Forget this Filament's agents on Mac"));
  await flip(there, "Use its models and keys (Mac)");
  assert.deepEqual(p.calls.at(-1)?.slice(0, 2), ["DELETE", "/upstreams/u1"]);
});

test("the person's pick stands over what the page was to open on; with no app to wait for, the first machine opens", async () => {
  /** @type {(v: any) => void} */
  let answer = () => {};
  const devices = ["Mac", "Studio"].map((name) => ({ id: name, name, scope: "full", kind: "browser", machine: name.toLowerCase(), revokedAt: null }));
  const p = await open({ devices, start: "machine", app: appWith({ agentMachines: () => new Promise((r) => void (answer = r)) }) });
  await pick(p.body, "Studio");
  answer({ machines: [] });
  await settle();
  assert.equal(entryAt(p.body, "Studio").attrs["aria-current"], "true");
  const none = await open({ devices, start: "machine" });
  assert.equal(entryAt(none.body, "Mac").attrs["aria-current"], "true");
});

test("read from another machine, a way in that this page may come by is asked first; turned on, it is not", async () => {
  const device = { id: "d9", name: "Laptop", scope: "full" };
  let yes = false;
  const p = await open({ device, lan: LAN, tail: { ...TS }, tailOn: false, confirm: () => yes });
  const written = () => p.calls.filter(([, path]) => path === "/config/fields").map(([, , b]) => b.set);
  await flip(detailOf(p.body), "On my network");
  assert.match(p.asked[0].description, /it stops reaching Workstation at once/);
  assert.deepEqual([written(), isOn(switchOf(detailOf(p.body), "On my network"))], [[], true], "declined: as it was");
  await flip(detailOf(p.body), "Over Tailscale");
  assert.deepEqual([written(), p.asked.length], [[{ "server.tailscale.serve": true }], 1]);
  yes = true;
  await flip(detailOf(p.body), "On my network");
  assert.deepEqual(written().at(-1), { "server.lan.enabled": false });
  const own = await open({ lan: LAN });
  await flip(detailOf(own.body), "On my network");
  assert.equal(own.asked.length, 0, "this computer's own window: nothing to cut off");
});

test("a field a redraw takes away keeps nothing half typed; left by the person, it is kept", async () => {
  /** @type {string[]} */
  const kept = [];
  const f = /** @type {any} */ (keptField(/** @type {any} */ ((/** @type {string} */ tag, /** @type {any} */ attrs) => ({ tag, ...attrs })), "20343", async (v) => (kept.push(v), true)));
  f.value = "84";
  keepingFocus(null, () => f.onblur(), null);
  assert.deepEqual(kept, []);
  f.value = "8443";
  f.onblur();
  await settle();
  assert.deepEqual(kept, ["8443"]);
});

test("the port, where it is the person's own, goes back to the usual one at a press", async () => {
  const p = await open({ lan: LAN, port: 8443 });
  await unfold(p.body, "On my network");
  await press(p.body, "Back to 20343");
  assert.deepEqual(p.calls.filter(([, path]) => path === "/config/fields").map(([, , b]) => b.set), [{ "server.lan.port": 20343 }]);
  assert.equal(pressAt(p.body, "Back to 20343"), null);
});

test("a phone's code: each address has its own QR code, the certificate to compare is in sight, and a device that took the code as its scope was changed is said", async () => {
  /** @type {any[]} */
  let claimed = [];
  /** @type {string[]} */
  const drawn = [];
  const qr = async () => () => ({ addData: (/** @type {string} */ t) => void drawn.push(t), make() {}, getModuleCount: () => 21, isDark: () => true });
  const p = await open({ lan: LAN, start: "add", claimed: () => claimed, more: { qr } });
  await press(p.body, "A phone or a browser|Scan a code, or type it there");
  const sheet = () => byClass(p.body, "mch-sheet")[0];
  assert.match(String(drawn.at(-1)), /^https:\/\/192\.168\.1\.20/);
  await press(sheet(), "Its QR code");
  assert.match(String(drawn.at(-1)), /^https:\/\/10\.8\.0\.2/);
  assert.match(textOf(sheet()), /This computer's certificate\|AB:CD/);
  claimed = [{ id: "d1", name: "Phone", scope: "full", kind: "browser", pairing: "c1", revokedAt: null }];
  await press(sheet(), "Only look");
  assert.deepEqual(p.toasts.at(-1), ["Phone is paired", undefined]);
  assert.equal(sheet(), undefined, "no second code stays open unseen");
});

test("over the map stands what could not be read, and none is said as none only once all is read", async () => {
  const p = await open({ app: appWith({ machineMap: async () => { throw new Error("no"); }, agentMachines: async () => { throw new Error("no"); } }) });
  assert.doesNotMatch(textOf(p.body), /No other machine or device yet/);
  await press(p.body, "Map");
  assert.match(textOf(byClass(p.body, "mch-map")[0]), /Your other machines could not be asked how they are/);
});

test("asked again, the page reads this computer's own settings anew too", async () => {
  const p = await open({ lan: LAN, lanOn: false });
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]]]);
  const before = p.calls.filter(([, path]) => path === "/state").length;
  await press(p.body, "Ask your machines again");
  assert.equal(p.calls.filter(([, path]) => path === "/state").length, before + 1);
});
