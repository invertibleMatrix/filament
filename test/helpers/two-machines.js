// @ts-check
// Two Filaments on one machine, for the tests of Filament's agents on every paired machine: each in a data folder of its
// own, at ports of its own, a machine of its own name and id, its network listener on loopback with a certificate of its
// own (services/lan-tls.js). `here` pairs with `there` the way `filament connect` does — a code started on `there`, its
// link carrying the certificate's fingerprint, claimed over https pinned to it (services/machines/remotes.js `connectTo`)
// — and keeps the device token in its own remotes.json, sealed, where its own machines store (services/machines) and its
// command line find it. Between them stands the network: a relay on loopback to each listener whose
// connections come from FAR_ADDRESS, never 127.0.0.1, so each takes the other's calls as another machine's — a paired
// device by its token, or nobody — and never as this computer's (guards.js `isLocalCaller`), which it trusts as you.
import net from "node:net";
import { fork } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApp } from "./app.js";
import { scratchDir } from "./scratch.js";
import { removeDirs } from "./wait.js";
import { createMachines } from "../../src/services/machines/index.js";
import { connectTo } from "../../src/services/machines/remotes.js";
import { pinnedFetch } from "../../src/services/machines/pinned.js";
import { pairLinks } from "../../src/http/admin/remote.js";

/**
 * Where the other machine's connections come from: an address of loopback's own range that is not 127.0.0.1 (guards.js
 * `isLoopback` names 127.0.0.1 and ::1 alone). Windows and Linux answer the whole 127.0.0.0/8 on loopback; macOS
 * answers 127.0.0.1 alone until it is given another (`farUsable`).
 */
export const FAR_ADDRESS = "127.0.0.2";

/** Why two machines cannot stand on this one, where no connection comes from FAR_ADDRESS. */
const NO_FAR = `no connection comes from ${FAR_ADDRESS} on this machine, so the other Filament's calls would come from 127.0.0.1, which Filament trusts as you: on macOS, \`sudo ifconfig lo0 alias ${FAR_ADDRESS} up\` gives loopback that address`;

/** @type {Promise<boolean> | null} */
let farChecked = null;
/** Whether a connection can come from FAR_ADDRESS here, asked once. */
const farUsable = () =>
  (farChecked ??= new Promise((resolve) => {
    const s = net.createServer((c) => c.destroy());
    s.listen(0, "127.0.0.1", () => {
      const c = net.connect({ host: "127.0.0.1", port: /** @type {net.AddressInfo} */ (s.address()).port, localAddress: FAR_ADDRESS });
      /** @param {boolean} ok */
      const done = (ok) => {
        c.destroy();
        s.close();
        resolve(ok);
      };
      c.once("connect", () => done(true));
      c.once("error", () => done(false));
    });
  }));

/**
 * The network to a listener on loopback: each connection taken at a port of its own on 127.0.0.1 is handed on, byte for
 * byte, from FAR_ADDRESS — the TLS is the listener's own, end to end, so its certificate is the one a pin reads.
 * `connections`: how many it has taken so far; `cutAfter`: the network goes once that many bytes more have passed it,
 * every connection with it, and is there again for the next one (`whole`: it is to go no more); `down`: it takes no
 * connection, as to a machine that is off, till it is up again.
 * @param {() => number} port  the listener's, as it is now
 */
async function relayTo(port) {
  /** @type {Set<net.Socket>} */
  const held = new Set();
  let taken = 0;
  let passed = 0, cut = Infinity;
  let off = false;
  const count = (/** @type {Buffer} */ b) => {
    passed += b.length;
    if (passed < cut) return;
    cut = Infinity;
    for (const s of held) s.destroy();
  };
  const server = net.createServer((inbound) => {
    if (off) return void inbound.destroy();
    taken++;
    const out = net.connect({ host: "127.0.0.1", port: port(), localAddress: FAR_ADDRESS });
    for (const s of [inbound, out]) held.add(s);
    const end = () => {
      for (const s of [inbound, out]) {
        s.destroy();
        held.delete(s);
      }
    };
    for (const s of [inbound, out]) s.once("error", end).once("close", end).on("data", count);
    inbound.pipe(out).pipe(inbound);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  return {
    port: /** @type {net.AddressInfo} */ (server.address()).port,
    connections: () => taken,
    passed: () => passed,
    cutAfter: (/** @type {number} */ bytes) => void (cut = passed + bytes),
    whole: () => cut === Infinity,
    down: (/** @type {boolean} */ is) => {
      off = is;
      if (is) for (const s of held) s.destroy();
    },
    close: () =>
      new Promise((r) => {
        server.close(() => r(undefined));
        for (const s of held) s.destroy();
        held.clear();
      }),
  };
}

/** @typedef {NonNullable<Parameters<typeof startApp>[0]> & { name?: string, id?: string }} MachineOptions  startApp's, and the machine's name; `id`: the one it says, another's say */

/**
 * @typedef {Awaited<ReturnType<typeof startApp>> & {
 *   machine: { id: string, name: string },
 *   lan: { port: number, fingerprint: string },
 *   far: string,
 *   connections: () => number,
 * }} Machine
 *   `machine`: its id and name, as /.well-known/filament says them; `lan`: its network listener, on loopback; `far`: the
 *   https address the other machine reaches it at, through the network between them; `connections`: how many connections
 *   have reached it there so far
 */

/**
 * One Filament as a machine of its own: startApp's, with server.lan on at any free port (a test's `configure` runs after,
 * and may say otherwise), the listener on loopback alone, and `name` kept in its machine.json, made before it starts —
 * left as it is where `dataDir` brings one back.
 * @param {MachineOptions} o
 * @returns {Promise<Machine>}
 */
export async function startMachine({ name = "A machine", id = randomUUID(), configure = () => {}, overrides = {}, ...rest }) {
  const app = await startApp({
    ...rest,
    configure: (cfg, ctx) => {
      cfg.server.lan = { enabled: true, port: 0 };
      const file = join(ctx.dataDir, "machine.json");
      if (!existsSync(file)) writeFileSync(file, JSON.stringify({ version: 1, id, name }));
      configure(cfg, ctx);
    },
    // Loopback alone: on every address, a test's Filament would be open to the network, and Windows Firewall would ask.
    overrides: { lanHost: "127.0.0.1", ...overrides },
  });
  /** @type {{ close: () => Promise<unknown> } | null} */
  let relay = null;
  try {
    const lan = app.started.lan;
    if (!lan?.listening || !lan.fingerprint) throw new Error(`${name}: its network listener is not on (${lan?.error || "server.lan is off"})`);
    const machine = await (await fetch(`${app.url}/.well-known/filament`)).json();
    const { port } = lan.listening;
    const r = await relayTo(() => port);
    relay = r;
    const stop = app.stop;
    return Object.assign(app, {
      machine: { id: String(machine.id), name: String(machine.name) },
      lan: { port: lan.listening.port, fingerprint: lan.fingerprint },
      far: `https://127.0.0.1:${r.port}`,
      connections: r.connections,
      relay: r,
      async stop() {
        await r.close();
        await stop();
      },
    });
  } catch (e) {
    await relay?.close();
    await app.stop();
    throw e;
  }
}

const CHILD = fileURLToPath(new URL("./machine-child.js", import.meta.url));
const KILL_POINTS = new URL("./kill-points.js", import.meta.url).href;
/**
 * A Filament as a machine of its own in a process of its own (machine-child.js), its data folder kept from one start to
 * the next, always at the same address on the network between machines: for a test that kills it. `die`: where it ends,
 * as `points` names what it passed since it was last told (kill-points.js); `dead` settles as it is. `fill`: where its
 * disk runs full, till it is filled with "".
 * @param {{ name: string, upstream: string, overrides?: Record<string, unknown> }} o  `upstream`: where `m-*` answers
 */
export async function machineProcess({ name, upstream, overrides = {} }) {
  if (!(await farUsable())) throw new Error(NO_FAR);
  const dataDir = scratchDir("machine-");
  const [points, end, full] = ["points.txt", "die.txt", "full.txt"].map((f) => join(dataDir, f));
  const machine = { id: randomUUID(), name };
  writeFileSync(join(dataDir, "machine.json"), JSON.stringify({ version: 1, ...machine }));
  /** @type {{ child: import("node:child_process").ChildProcess, dead: Promise<void>, url: string, headers: any, port: number, fingerprint: string } | null} */
  let now = null;
  const running = () => {
    if (!now) throw new Error(`${name} does not run`);
    return now;
  };
  const relay = await relayTo(() => now?.port ?? 1);
  const log = join(dataDir, "said.txt");
  /** What it says next. @param {import("node:child_process").ChildProcess} child @returns {Promise<any>} */
  const heard = (child) =>
    new Promise((done, no) => {
      const ended = (/** @type {number | null} */ code) => no(new Error(`${name} ended (${code}): ${readFileSync(log, "utf8").slice(-2000)}`));
      child.once("exit", ended);
      child.once("message", (said) => {
        child.off("exit", ended);
        done(said);
      });
    });
  const m = {
    dataDir,
    machine,
    far: `https://127.0.0.1:${relay.port}`,
    relay,
    get lan() {
      return { port: running().port, fingerprint: running().fingerprint };
    },
    /** @param {string} path @param {{ method?: string, body?: unknown }} [o] */
    api: (path, { method = "GET", body } = {}) => fetch(running().url + path, { method, headers: running().headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    runs: () => !!now,
    async start() {
      m.die();
      const out = openSync(log, "a");
      const child = fork(CHILD, { execArgv: ["--import", KILL_POINTS], stdio: ["ignore", out, out, "ipc"], env: { ...process.env, FILAMENT_TEST_MACHINE: JSON.stringify({ dataDir, name, upstream, overrides }) } });
      closeSync(out);
      const dead = new Promise((r) => child.once("exit", () => r((now = null))));
      now = { child, dead: /** @type {Promise<any>} */ (dead), ...(await heard(child)) };
    },
    /** It ends at a point, or as it goes on past none of that name; "" for none. @param {string} [at] */
    die(at = "") {
      writeFileSync(end, at);
      writeFileSync(points, "");
    },
    dead: () => now?.dead ?? Promise.resolve(),
    /** @param {string} [at] */
    fill: (at = "") => writeFileSync(full, at),
    isFull: () => existsSync(full) && readFileSync(full, "utf8") === "now",
    /** What it passed since. @returns {string[]} */
    points: () => readFileSync(points, "utf8").split("\n").filter(Boolean),
    async kill() {
      const was = now;
      was?.child.kill("SIGKILL");
      await was?.dead;
    },
    async stop() {
      await m.kill();
      await relay.close();
      await removeDirs(dataDir);
    },
  };
  await m.start();
  return m;
}
/** @typedef {Awaited<ReturnType<typeof machineProcess>>} MachineProcess */

/**
 * `from` pairs with `to`: a code started on `to` by its own computer, its link — `to`'s address on the network, the code
 * and its certificate's fingerprint, as Settings › Remote access shows it — claimed by `from` over https pinned to it,
 * and the device token kept in `from`'s remotes.json, sealed. `name`: the device's, else `from`'s machine name. `from`
 * may be any Filament: only its data folder is read.
 * @param {{ dataDir: string, machine?: { name: string } }} from @param {Pick<Machine, "api" | "machine" | "lan" | "far">} to
 * @param {{ scope?: "full" | "view", name?: string }} [o]
 */
export async function pairMachines(from, to, { scope = "full", name = from.machine?.name || "This computer" } = {}) {
  const r = await to.api("/api/remote/pair", { method: "POST", body: { scope } });
  const open = await r.json();
  if (r.status !== 200) throw new Error(`${to.machine.name} started no pairing: HTTP ${r.status} ${JSON.stringify(open)}`);
  const [link] = pairLinks({ listening: { port: to.lan.port }, addresses: [to.far], fingerprint: open.fingerprint }, open.code);
  if (!link) throw new Error(`${to.machine.name} gave its pairing no certificate to pin`);
  const remote = await connectTo(from.dataDir, link, { name });
  const pinned = pinnedFetch(remote.fingerprint || "");
  return {
    link,
    /** The machine as `from` keeps it: its address, its fingerprint, the device and its token. */
    remote,
    /**
     * A request from `from` to `to` as the paired device: over the network, pinned, its token as a Bearer.
     * @param {string} path @param {RequestInit} [init]
     */
    ask: (path, init = {}) => {
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${remote.token}`);
      return pinned(`${remote.url}${path}`, { ...init, headers });
    },
  };
}

/**
 * Two Filaments on this machine, `here` paired with `there` (`scope`, full by default); `stop()` stops both and removes
 * their data folders. `here` and `there` take startApp's options for each and a machine name. One that fails to start
 * or pair stops what was started.
 * @param {{ here?: MachineOptions, there?: MachineOptions, scope?: "full" | "view" }} [o]
 */
export async function startTwoMachines({ here: hereOptions = {}, there: thereOptions = {}, scope = "full" } = {}) {
  if (!(await farUsable())) throw new Error(NO_FAR);
  /** @type {Machine[]} */
  const up = [];
  const stopAll = async () => {
    /** @type {unknown[]} */
    const failed = [];
    for (const m of up.splice(0).reverse())
      await m.stop().catch((/** @type {unknown} */ e) => failed.push(e));
    if (failed.length) throw failed[0];
  };
  try {
    const here = await startMachine({ name: "Laptop", ...hereOptions });
    up.push(here);
    const there = await startMachine({ name: "Workstation", ...thereOptions });
    up.push(there);
    const pairing = await pairMachines(here, there, { scope });
    return { here, there, ...pairing, stop: stopAll };
  } catch (e) {
    await stopAll().catch(() => {});
    throw e;
  }
}

/**
 * A machine `from` keeps for its agents, as the person's desktop app keeps one: another Filament (`there`: startApp's
 * options and its machine name), `from` paired with it, an agents' device minted by that pairing's device, kept in
 * `from`'s remotes.json, sealed, and switched on by the machine's own computer. The list beside its agent tool then
 * names it (agent/tools.js `agentsMachines`). `from` may be any Filament: only its data folder is read. `stop()` stops
 * the machine and removes its data folder.
 * @param {{ dataDir: string, machine?: { name: string } }} from @param {{ there?: MachineOptions, name?: string }} [o]
 *   `name`: the device `from` pairs as
 * @returns {Promise<Machine & { agents: string }>}  the machine, and its agents' device's id
 */
export async function keptForAgents(from, { there: thereOptions = {}, name } = {}) {
  if (!(await farUsable())) throw new Error(NO_FAR);
  const there = await startMachine({ name: "Workstation", ...thereOptions });
  try {
    const pairing = await pairMachines(from, there, name ? { name } : {});
    const r = await pairing.ask("/api/remote/agent-device", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const minted = await r.json();
    if (r.status !== 200) throw new Error(`${there.machine.name} minted no agents' device: HTTP ${r.status} ${JSON.stringify(minted)}`);
    createMachines({ dataDir: from.dataDir }).keep({ url: pairing.remote.url, fingerprint: pairing.remote.fingerprint, machine: pairing.remote.machine, device: minted.device, token: minted.token });
    const on = await there.api(`/api/remote/devices/${encodeURIComponent(minted.device.id)}`, { method: "PATCH", body: { grants: { agents: true } } });
    if (on.status !== 200) throw new Error(`${there.machine.name} did not switch its agents' device on: HTTP ${on.status} ${await on.text()}`);
    return Object.assign(there, { agents: String(minted.device.id) });
  } catch (e) {
    await there.stop();
    throw e;
  }
}

/**
 * The person's own part of a chat's move from `here` to `there` (Continue on another machine): a ticket for one
 * transfer opened there as the paired device, and the calls of `here`'s own page.
 * @param {{ here: Pick<Machine, "api" | "machine">, there: Pick<Machine, "machine" | "far"> } & Pick<Awaited<ReturnType<typeof pairMachines>>, "remote" | "ask">} two
 * @param {string} transfer  its id
 * @param {{ comes?: boolean }} [o]  `comes`: the chat is `there`'s, and is asked for from here (Continue here)
 */
export function moveOver({ here, there, remote, ask }, transfer, { comes = false } = {}) {
  /** @param {string} method @param {string} path @param {any} [body] */
  const call = async (method, path, body) => {
    const r = await here.api(path, { method, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: await r.json() };
  };
  /** @param {string} path @param {any} [body] */
  const ok = async (path, body = {}) => {
    const r = await call("POST", path, body);
    if (r.status !== 200) throw new Error(`${path}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const get = async () => (await call("GET", `/api/moves/${transfer}`)).body;
  return {
    transfer,
    call,
    get,
    /** A ticket there, as the person's app opens it. */
    async ticket() {
      const asked = () => ask("/api/moves/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transfer, role: comes ? "line" : "landing", from: here.machine }) });
      // The connection kept from the call before may end as this one takes it; a ticket may be asked for twice.
      const r = await asked().catch((e) => {
        if (e?.code !== "ECONNRESET") throw e;
        return asked();
      });
      const said = /** @type {any} */ (await r.json());
      if (r.status !== 200) throw new Error(`no ticket: HTTP ${r.status} ${JSON.stringify(said)}`);
      return String(said.ticket);
    },
    /** The sheet read until it stands. @param {string} chat @param {Record<string, any>} [o] @returns {Promise<any>} */
    async look(chat, o = {}) {
      await ok(comes ? "/api/moves/here" : "/api/moves", { chat, transfer, ...(comes ? {} : { to: there.machine }), ways: [{ url: there.far, fingerprint: remote.fingerprint }], ticket: await this.ticket(), ...o });
      return this.until((m) => m.state === "asked" || m.state === "failed", "the sheet");
    },
    go: (/** @type {string} */ print, /** @type {any} */ o = {}) => ok(`/api/moves/${transfer}/go`, { print, ...o }),
    again: (/** @type {any} */ o = {}) => ok(`/api/moves/${transfer}/again`, o),
    cancel: () => ok(`/api/moves/${transfer}/cancel`),
    /** The move as it stands once `is` holds of it. @param {(m: any) => unknown} is @param {string} what @param {number} [ms] @returns {Promise<any>} */
    async until(is, what, ms = 60_000) {
      for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 50))) {
        const m = await get();
        if (is(m)) return m;
        if (Date.now() > end) throw new Error(`${what} did not come: ${JSON.stringify({ ...m, sheet: undefined })}`);
      }
    },
  };
}
