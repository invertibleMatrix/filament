// @ts-check
// `filament machines …` over the person's machines (one group of machines, 12-25), between real Filaments
// (helpers/two-machines.js): add by a pairing's link, or by the name of one connected; the list says which are theirs;
// connect opens one of theirs with no code; remove, shut-out, let-in and leave; and what is refused, in words, with no
// code spent. No desktop app runs here: a press is any program's of this computer, as on a server.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { runCli } from "../src/cli/main.js";
import { EXIT } from "../src/cli/client.js";
import { setPressKey } from "../src/http/guards.js";
import { startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { keepRemote, readRemotes } from "../src/services/machines/remotes.js";
import { runMachines } from "../src/cli/group-tools.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** @type {Machine[]} */
let all;
/** @type {Machine} */ let pc;
/** @type {Machine} */ let mac;
/** @type {Machine} */ let vps;
/** @type {Machine} */ let mini;

before(async () => {
  all = await Promise.all(
    ["Main PC", "MacBook Pro", "build-1", "Mini"].map(async (name) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({ name, overrides: { groupWays: () => at.ways, groupMs: 60_000, memorySyncMs: 50 } });
      at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
      m.app.groupKeeper.look();
      return m;
    }),
  );
  [pc, mac, vps, mini] = all;
  // Set otherwise on each before they meet, so each keeps its own until the person picks.
  for (const [m, n] of /** @type {[Machine, number][]} */ ([[pc, 9], [mac, 30]])) await m.api("/api/config/fields", { method: "PATCH", body: { set: { "sessions.idleWakeMinutes": n } } });
});
after(async () => void (await Promise.all(all.map((m) => m.stop()))));

/** A command on a machine, as an agent or a script runs it. @param {Machine} m @param {...string} argv */
const run = async (m, ...argv) => {
  /** @type {string[]} */
  const said = [];
  const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
  const code = await runCli(argv, { dataDir: m.dataDir, term, out: (s) => void said.push(s), err: (s) => void said.push(s), write: (s) => void said.push(s) });
  return { code, text: said.join("\n"), get json() { return JSON.parse(said.join("\n")); } };
};
/** The link `m`'s own `filament pair` gives, at the address the others reach it. @param {Machine} m @param {boolean} [view] */
const linkOf = async (m, view = false) => {
  const p = await (await m.api("/api/remote/pair", { method: "POST", body: { scope: view ? "view" : "full" } })).json();
  return `${m.far}/ui/pair.html#code=${p.code}&fp=${m.lan.fingerprint.replaceAll(":", "").toLowerCase()}`;
};
/** @param {Machine} m */
const group = async (m) => (await (await m.api("/api/group")).json()).machines;
/** @param {Machine} m @param {string} names */
const holds = (m, names) => until(async () => (await group(m)).map((/** @type {any} */ x) => x.name).sort().join(", ") === names, `${m.machine.name} holds ${names || "no one"}`);
/** Codes a machine holds open. @param {Machine} m */
const codes = async (m) => (await (await m.api("/api/remote/devices")).json()).pending.length;

test("add says what the machine is first, and spends no code on a refusal; a link adds it both ways, and what it is already is said", async () => {
  assert.match((await run(pc, "machines")).text, /^No other machine yet: `filament machines add <link> --mine` adds one of yours/);
  const link = await linkOf(mac);
  for (const flags of [[], ["--mine", "--rented"]]) {
    const no = await run(pc, "machines", "add", link, ...flags);
    assert.deepEqual([no.code, /say what it is to you: --mine/.test(no.text)], [EXIT.usage, true], no.text);
  }
  assert.equal(await codes(mac), 1, "the code is still good");
  const yes = await run(pc, "machines", "add", link, "--mine");
  assert.equal(yes.text, "MacBook Pro is one of your machines now: each of them opens it, and it opens them.");
  await Promise.all([holds(pc, "MacBook Pro"), holds(mac, "Main PC")]);
  const again = await run(pc, "machines", "add", "macbook", "pro", "--mine");
  assert.deepEqual([again.code, again.text], [EXIT.ok, "MacBook Pro is one of your machines already."]);
});

test("a rented server is opened and opens none; the list says each; one added elsewhere is on it, and connected by its name with no code", async () => {
  const rented = await run(pc, "machines", "add", await linkOf(vps), "--rented", "--json");
  assert.deepEqual([rented.json.name, rented.json.yours, rented.json.added, rented.json.brings], ["build-1", "rented", true, []]);
  assert.deepEqual((await group(vps)).map((/** @type {any} */ x) => x.name), ["Main PC"], "it holds who may open it");
  const mine = await run(mac, "machines", "add", await linkOf(mini), "--mine");
  assert.equal(mine.code, EXIT.ok, mine.text);
  await holds(pc, "MacBook Pro, Mini, build-1");

  const list = await run(pc, "machines");
  assert.match(list.text, /^name +yours +address +as +since\n/);
  assert.match(list.text, /\nbuild-1 +rented +https:\/\/127\.0\.0\.1:\d+ +.+ \(full\)/);
  assert.match(list.text, /\nMini +yes +/);
  assert.match(list.text, /\nMini +yes +- +not connected/);
  assert.match(list.text, /\nfilament connect Mini connects this command line to one of yours, with no code\.$/);
  const row = (await run(pc, "machines", "--json")).json.find((/** @type {any} */ x) => x.name === "MacBook Pro");
  assert.deepEqual([row.yours, row.shutOut, row.scope, row.machine], ["own", false, "full", mac.machine.id]);

  // One its agents alone have a device on is not one this command line is connected to; and a name is typed as it can be.
  await until(async () => readRemotes(pc.dataDir).some((x) => x.machine.id === mini.machine.id && x.device.scope === "agent"), "the PC's agents at the Mini");
  assert.match((await run(pc, "machines")).text, /\nfilament connect Mini connects/);
  const to = await run(pc, "connect", "mini");
  assert.match(to.text, /^Connected to Mini at https:/);
  assert.match((await run(pc, "status", "--machine", "Mini")).text, /Mini/);
  assert.deepEqual((await (await mini.api("/api/remote/devices")).json()).devices.filter((/** @type {any} */ d) => d.kind === "cli" && d.name.startsWith("Main PC")).map((/** @type {any} */ d) => d.name), ["Main PC (command line)"], "named for the machine, as the person knows it");
  // A rented server's own command line opens none of them, and is told no way to.
  assert.doesNotMatch((await run(vps, "machines")).text, /filament connect/);
  const from = await run(vps, "connect", "Main PC");
  assert.notEqual(from.code, EXIT.ok, from.text);
});

test("same says what is the same on the person's machines and what was set differently; use picks whose stands, on all of them", async () => {
  await until(async () => (await run(pc, "machines", "same", "--json")).json.settings.machines.every((/** @type {any} */ m) => m.same), "the settings are the same but for what differs");
  const said = await run(pc, "machines", "same");
  assert.match(said.text, /^Settings, skills and agents: MacBook Pro \(the same\), Mini \(the same\)\nMemories: /);
  assert.match(said.text, /\nsessions\.idleWakeMinutes +9 +30/);
  assert.match(said.text, /filament machines same use sessions\.idleWakeMinutes --here \| --from "MacBook Pro"/);
  assert.match((await run(pc, "machines")).text, /\n1 of your settings, skills and agents was set differently on your machines: filament machines same/);
  for (const [argv, why] of /** @type {[string[], RegExp][]} */ ([
    [["sessions.idleWakeMinutes"], /say whose stands: --here/],
    [["--here"], /missing|needs|use <what>/],
    [["ui.view", "--here"], /nothing named "ui\.view" differs: what does is sessions\.idleWakeMinutes/],
    [["sessions.idleWakeMinutes", "--from", "build-1"], /nothing named .* differs on build-1/],
  ])) {
    const no = await run(pc, "machines", "same", "use", ...argv);
    assert.deepEqual([no.code, why.test(no.text)], [EXIT.usage, true], no.text);
  }
  const did = await run(pc, "machines", "same", "use", "sessions.idleWakeMinutes", "--from", "MacBook Pro");
  assert.equal(did.text, "sessions.idleWakeMinutes: MacBook Pro's on all of your machines.");
  await until(() => [pc, mac, mini].every((m) => m.app.config.sessions.idleWakeMinutes === 30), "each has it");
  assert.doesNotMatch((await run(pc, "machines", "same")).text, /Set differently/);
  // A rented server shares none, and says so.
  assert.match((await run(vps, "machines", "same")).text, /shares no settings: it is a server you rent/);
});

test("shut-out keeps one from this machine alone, let-in takes it back; a name none of them has is refused with theirs", async () => {
  assert.match((await run(pc, "machines", "shut-out", "MacBook Pro")).text, /^MacBook Pro is shut out of Main PC: .+ Your other machines still let it in\.$/);
  assert.deepEqual([(await group(pc)).find((/** @type {any} */ x) => x.name === "MacBook Pro").blocked, (await group(mini)).find((/** @type {any} */ x) => x.name === "MacBook Pro").blocked], [true, false]);
  assert.match((await run(pc, "machines")).text, /MacBook Pro +yes, shut out here/);
  assert.equal((await run(pc, "machines", "let-in", "MacBook", "Pro")).text, "MacBook Pro is let in on Main PC again.");
  const none = await run(pc, "machines", "remove", "Toaster");
  assert.deepEqual([none.code, none.text], [EXIT.usage, 'filament machines: none of your machines is "Toaster": they are build-1, MacBook Pro, Mini']);
  assert.match((await run(pc, "machines", "sell", "Mini")).text, /no machines command "sell" — usage: filament machines/);
});

test("remove takes one from every machine and lets this command line's own way there go; what came by way of it stays, and is said; leave takes this one out", async () => {
  // Whoever has a lost one may have added a machine of their own on it: which it is, the person says.
  const ask = await run(pc, "machines", "remove", "MacBook Pro", "--lost");
  assert.deepEqual([ask.code, /Mini was added on MacBook Pro.+--with-brought removes it too, --keep-brought keeps it\. Nothing was removed\.$/.test(ask.text)], [EXIT.usage, true], ask.text);
  const gone = await run(pc, "machines", "remove", "MacBook Pro", "--lost", "--keep-brought");
  assert.match(gone.text, /^MacBook Pro is removed from your machines: none of them opens it any more, and it opens none\./);
  assert.match(gone.text, /\nAlso sign out its coding agents and change the providers' keys it held/);
  assert.match(gone.text, /\nMini came by way of it and stays: filament machines remove Mini removes it too\.$/);
  await Promise.all([holds(pc, "Mini, build-1"), holds(mini, "Main PC, build-1")]);
  await until(async () => !(await run(pc, "machines", "--json")).json.some((/** @type {any} */ x) => x.name === "MacBook Pro"), "its row gone, its agents' device with it");

  // Added again by a new code: it takes new keys, and is one of them again.
  const back = await run(pc, "machines", "add", await linkOf(mac), "--mine");
  assert.equal(back.code, EXIT.ok, back.text);
  await holds(pc, "MacBook Pro, Mini, build-1");

  assert.equal((await run(mini, "connect", "Main PC")).code, EXIT.ok);
  assert.match((await run(mini, "machines", "leave")).text, /^Mini left your machines/);
  assert.deepEqual(readRemotes(mini.dataDir).filter((x) => x.device.scope !== "agent"), [], "its own ways there went with them");
  await Promise.all([holds(mini, ""), holds(pc, "MacBook Pro, build-1")]);
  assert.equal((await run(mini, "machines", "leave")).text, "Mini is on its own already.");
  // A server shows its key where this command line opens it.
  const opens = () => readRemotes(pc.dataDir).filter((x) => x.device.scope !== "agent").map((x) => x.name);
  assert.ok(opens().includes("build-1"));
  assert.equal((await run(pc, "machines", "remove", "build-1")).code, EXIT.ok);
  assert.ok(!opens().includes("build-1"));
});

test("a server that says the id of a machine this command line opens signs it out of none, as it goes or as this one leaves", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "filament-cli-group-"));
  try {
    const kept = (/** @type {string} */ name) => keepRemote(dataDir, { url: `https://127.0.0.1:${name === "Work" ? 1 : 2}`, machine: { id: `id-${name.toLowerCase()}`, name }, device: { id: name, scope: "full" }, token: "t" });
    const said = (/** @type {string} */ name, /** @type {string} */ role, /** @type {string} */ id, /** @type {string} */ url) => ({ mark: name, id, name, role, blocked: false, ways: [{ url }], brought: [] });
    const g = { machine: { name: "Main PC" }, machines: [said("Server", "rented", "id-work", "https://127.0.0.1:1"), said("Mac", "own", "id-mac", "https://203.0.113.8")] };
    const client = { get: async () => g, post: async () => ({}), del: async () => ({}) };
    const machines = (/** @type {string[]} */ ...words) => runMachines({ dataDir, words, flags: {} }, { ready: async () => ({ client }), table: () => "", when: () => "", ago: () => "" });
    const names = () => readRemotes(dataDir).map((x) => x.name).sort().join(" ");
    for (const n of ["Work", "Mac"]) kept(n);
    await machines("remove", "Server");
    assert.equal(names(), "Mac Work");
    await machines("leave");
    assert.equal(names(), "Work");
  } finally {
    removeTreeSync(dataDir);
  }
});

test("while the desktop app runs, a machine is added in its window: the command says so, and the other machine's code is not spent; a view-only code adds none", async () => {
  const link = await linkOf(vps);
  // As the desktop app holds it: every machine of this process hears a press from its window alone.
  setPressKey("the-apps-own");
  const no = await run(mini, "machines", "add", link, "--mine").finally(() => setPressKey(""));
  assert.equal(no.code, EXIT.failed);
  assert.match(no.text, /app/i);
  assert.equal(await codes(vps), 1);
  const view = await run(mini, "machines", "add", await linkOf(vps, true), "--mine");
  assert.notEqual(view.code, EXIT.ok, view.text);
  assert.deepEqual(await group(mini), []);
});
