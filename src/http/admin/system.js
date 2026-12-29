// @ts-check
// The admin API's system area: what Filament is (/state, /commands), its alerts, what's running right now
// (/live), this machine's clones of a repository (/clones), the live event stream, and the graceful stop. Every handler
// gets the request facts (`r`) and the admin context (`a`, built once by the composition root — see index.js).
import { arch, availableParallelism, cpus, release, totalmem } from "node:os";
import { sep } from "node:path";
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";
import { configView, serverAddress } from "../../services/config/store.js";
import { exposedWords } from "../../app/agent/turn.js";
import { nestLive } from "../../services/records.js";
import { commandCatalog } from "../../app/commands/registry.js";
import { attachEventsStream } from "../events.js";
import { placeOf } from "../../services/session-writers.js";
import { featureBoard } from "../../app/features.js";
import { systemOf } from "../../app/agent/environment.js";
import { SHELL, POWERSHELL } from "../../adapters/tools/shell.js";
import { clonesOf, folderFacts, remoteKey } from "../../adapters/git/inspect.js";
import { leftAtStop, stateWords } from "../../core/running-state.js";
import { threadLead } from "../../core/threads.js";
import { startFacts } from "../../app/readiness.js";
import { AGENT_WORK } from "../../adapters/agents/acp/bridge.js";
import { agentsDevice, isLocalCaller, loopbackTrusted, onTailnetDoor } from "../guards.js";
import { fullControl } from "../../services/devices.js";
import { guestHears } from "./embed.js";
import { artifactsAt, artifactsByLine, nearOf } from "../../core/artifacts.js";
import { holderPass } from "../artifacts.js";
import { tailnetDoor } from "../../services/tailscale.js";
import { roomAt } from "../../adapters/git/folder-there.js";
import { createMachineCaps } from "../../services/machine-caps.js";
import { createMachineLoad } from "../../services/machine-load.js";
import { createChatLoad } from "../../services/chat-load.js";
import { createOverloadWatch } from "../../services/machine-overload.js";
import { listProcesses } from "../../adapters/agents/left-running.js";
import { AGENT_TAKES, agentFolderRefusal } from "./remote.js";

/** How long this machine's processes are waited for: one that is overloaded answers late, and the page asks again. */
const TABLE_WAIT_MS = 5000;
/** The folders /clones looks at most: each costs a git run, and a clone two more. */
const CLONE_FOLDERS = 200;

/**
 * @typedef {object} MachineFacts  this machine as an agent of another machine's must know it to work here
 * @property {string} os  the system by the name its owner knows it: "Windows 11 Pro", "macOS 15.1", "Ubuntu 22.04.4 LTS"
 * @property {string} arch  Node's name for it: x64, arm64
 * @property {string} release  the kernel's: "10.0.26200", "24.1.0", "5.15.0-91-generic"
 * @property {{ kind: string, name: string, file: string }} shell  what the bash tool runs its commands in
 * @property {{ kind: string, name: string, file: string } | null} powershell  what the powershell tool runs; null without one
 * @property {string} sep  what parts a path's folders: "\\" on Windows, "/" elsewhere
 * @property {number} cpus  the CPUs Node may run on
 * @property {number} memoryBytes  the machine's memory, all of it
 */
/** @type {MachineFacts | null} */
let factsKept = null;
/**
 * This machine's facts (the remote-agents plan's f-ident): its system as environment.js `systemOf` names it, the
 * shells shell.js chose, and the rest from Node. Read once: none of it changes while Filament runs.
 * @returns {MachineFacts}
 */
const machineFacts = () => {
  const shellOf = (/** @type {{ kind: string, name: string, file: string }} */ s) => ({ kind: s.kind, name: s.name, file: s.file });
  factsKept ||= Object.freeze({ os: systemOf().name, arch: arch(), release: release(), shell: shellOf(SHELL), powershell: POWERSHELL ? shellOf(POWERSHELL) : null, sep, cpus: availableParallelism(), memoryBytes: totalmem() });
  return factsKept;
};
/** This machine's facts as another machine's agents read them: its shells without their programs' paths. */
const theirFacts = () => {
  const f = machineFacts();
  const named = (/** @type {{ kind: string, name: string }} */ s) => ({ kind: s.kind, name: s.name });
  return { ...f, shell: named(f.shell), powershell: f.powershell ? named(f.powershell) : null };
};

/**
 * How loaded this machine is (services/machine-load.js), its disks those Filament's data and the projects are on.
 * @param {{ dataDir: string, memory?: any }} o
 */
export const machineLoadOf = ({ dataDir, memory = null }) =>
  createMachineLoad({
    room: roomAt,
    places: () => [
      { of: "data", path: dataDir },
      ...(memory?.projects?.() || []).filter((/** @type {any} */ p) => p.cwd).map((/** @type {any} */ p) => ({ of: /** @type {const} */ ("projects"), path: String(p.cwd) })),
    ],
  });

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function systemRoutes(a) {
  const {
    config,
    usage,
    memory,
    sessions = null,
    alerts,
    log,
    ops,
    VERSION,
    startedAt,
    dataDir,
    supervisor = null,
    machine = null,
    listening = () => null,
    stopApi,
    drain,
    sessionTurns = null,
    subagents = null,
    agentTasksNow = () => [],
    onShutdown,
    runs = null,
    catalogue = async () => [],
    discoveryOf = null,
    codingAgents = null,
    accounts = null,
    programs = () => [],
    chatsWork = () => false,
    chatLoad = createChatLoad({
      table: () => listProcesses({ waitMs: TABLE_WAIT_MS }), programs, cpus: () => cpus().length, total: totalmem,
      leadOf: (chat) => threadLead((id) => memory?.archive?.threadsOf(id).from ?? null, chat),
    }),
    machineCaps = createMachineCaps(),
    machineLoad = machineLoadOf({ dataDir, memory }),
    overload = createOverloadWatch({
      read: machineLoad.memoryAndDisks, working: chatsWork, on: () => config?.get().ui?.desk?.overload !== false,
      tell: (spells) => a.events?.publish("load", { type: "overload", spells }),
    }),
  } = a;
  /**
   * The coding agents signed in here, by the names Settings › Coding agents gives them: connected, their program here,
   * and an account of theirs on that no agent said is signed out. Never whose accounts they are.
   * @returns {string[]}
   */
  const signedInAgents = () => {
    const on = new Set((config?.get().upstreams || []).filter((/** @type {any} */ u) => u.enabled !== false).map((/** @type {any} */ u) => u.id));
    return (codingAgents?.list().entries || [])
      .filter((/** @type {any} */ e) => e.state === "connected" && !e.gone && e.upstreams.some((/** @type {string} */ id) => on.has(id) && accounts?.view(id)?.signedOut !== true))
      .map((/** @type {any} */ e) => String(e.name));
  };
  /** A run's newest events, for what its turn is doing now (`nestLive`): from the ring, never the file, and an event too
   *  large for a line as its envelope, which carries its type, time, call's id and tool's name. @param {string} id */
  const recentEvents = (id) => {
    const meta = runs?.getRun?.(id);
    if (!meta || meta.endedAt != null) return null;
    return runs.events(id, { since: Math.max(0, (Number(meta.events) || 0) - 200), limit: 200, bodies: false })?.events || [];
  };
  return [
    [
      "GET",
      "/state",
      (r) => {
        // Another machine's agents read what Filament is — its version, this machine, its system —, who they are here
        // (the remote-agents plan's f-fence) and what it takes from them (remote.js AGENT_TAKES): never the
        // configuration, the data folder, the config file or the usage, which serve the person
        // (services/machines/remotes.js `connectRemote` reads the version).
        // Its shells by their kind and name alone: a program's path names whose machine it is (a user's AppData), which
        // theirs do not need (the swarm's review of 11-10).
        if (agentsDevice(r.who))
          return sendJson(r.res, 200, { version: VERSION, platform: process.platform, system: theirFacts(), machine: machine?.get() ?? null, viewer: "remote", device: { id: r.who.device.id, name: r.who.device.name, scope: r.who.scope }, takes: [...AGENT_TAKES] });
        return sendJson(r.res, 200, {
          version: VERSION,
          ...(a.agentUpdates?.upgradedPast?.("0.9.94") ? { codexWorkerUpgrade: true } : {}),
          uptimeMs: Date.now() - startedAt,
          dataDir,
          // The system Filament runs on, in Node's names (win32, darwin, linux): a folder opens in its file manager, which
          // the page names by it — Explorer, Finder.
          platform: process.platform,
          // What an agent of another machine's must know to work on this one — its system, architecture and kernel, the
          // shells its commands run in, its path separator, CPUs and memory (`MachineFacts`) —, read once.
          system: machineFacts(),
          // What starts Filament again after a stop (HC-66): "desktop" (the Filament app), or null when nothing does.
          supervisor,
          // This machine's id and name (services/machine.js), and who reads this answer: "local" — this computer, through
          // no proxy, or a call in Filament's own process, which has no socket — or "remote" (the owner's remote Filament
          // of 11-06). It says; it guards nothing.
          machine: machine?.get() ?? null,
          viewer: r.req?.socket && !isLocalCaller(r.req) ? "remote" : "local",
          // The paired device that reads it, its scope — the page draws a view-only device's controls off —, and the
          // machine whose app it is, where its claim said one: what is to go on there is asked for from there.
          device: r.who?.kind === "device" ? { id: r.who.device.id, name: r.who.device.name, scope: r.who.scope, ...(r.who.device.machine ? { machine: r.who.device.machine } : {}) } : null,
          // One a website let into the whole of Filament: the website whose page shows this one, and until when.
          ...(r.who?.kind === "device" && r.who.visit ? { visit: { site: r.who.site, until: r.who.device.expiresAt } } : {}),
          // This computer's calls without its owner key since this start, and the programs that made them
          // (services/owner.js): this computer's to read, which Settings › Machines and `filament doctor` say —
          // refused under `server.loopbackTrust` "token", answered under "legacy".
          ...(r.who?.kind === "local" && a.owner ? { ownerless: { ...a.owner.said(), refused: !loopbackTrusted(config.get().server) } } : {}),
          // Whether it is held awake while chats work on it, and what works (services/awake.js): Settings › Machines says it.
          ...(a.awake ? { awake: a.awake() } : {}),
          // Filament's port at the other loopback address held by another program, in words (server.js `holdTwin`): no
          // browser here pairs meanwhile, which `filament doctor` says.
          ...(r.who?.kind === "local" && a.loopbackTaken?.() ? { loopbackTaken: a.loopbackTaken() } : {}),
          // Where it listens since it started; a host or port saved since waits for a restart (HC-67).
          listening: listening(),
          configFile: config.loaded.file,
          // The configuration, and the places whose stored value this secret.key cannot open (`unreadable`).
          ...configView(config),
          // The pack this start loaded (app/provision.js): the agent a new chat opens with, whether the picker is
          // locked to it, and what the message box shows.
          ...(a.pack ? { pack: a.pack } : {}),
          // The door a website's visitors come in by, while it is on (`filament embed`).
          ...(a.embedState?.() ? { embed: a.embedState() } : {}),
          // What a draft read from this answer sends back with its save, so a newer change is never quietly undone.
          configVersion: config.version(),
          summary: usage.summary(24 * 3600 * 1000),
          logReach: usage.logReach?.() ?? null, // how far back the request log reaches (R7)
          // Where apps reach Filament now: where it listens, not a host or port saved since — a wildcard host as
          // localhost, an IPv6 one in brackets (`serverAddress`).
          endpoints: {
            anthropic: `${serverAddress(listening() ?? config.get().server)}/v1`,
            openai: `${serverAddress(listening() ?? config.get().server)}/v1`,
          },
          // A listener open beyond this machine with no folder in agentLoop.roots, said plainly (`exposedWords`); null
          // where there is nothing to say. Settings shows it.
          exposed: exposedWords(config.get()) || null,
          // Where this page reads the artifacts (the owner's remote Filament of 11-06, Part 4), by the address it reached
          // Filament at: this machine's `<name>.art.localhost` (an SSH tunnel's too), else the network's artifacts
          // address — null where it does not listen; reached on the tailnet, its artifacts' https port there. A call with no
          // request (Filament's own) says none: the page's own address. This machine's carry the page's pass for every
          // artifact where its programs need the owner key (http/artifacts.js `holderPass`): no frame carries a credential.
          ...(r.req?.headers?.host
            ? {
                artifacts: nearOf(r.req) ? artifactsByLine(nearOf(r.req)) : artifactsAt(String(r.req.headers.host), onTailnetDoor(r.req) ? tailnetDoor()?.artPort ?? null : a.artifactsNet?.()?.state?.()?.listening?.port ?? null, () =>
                  !loopbackTrusted(config.get().server) && r.who && a.artifactPasses ? holderPass(a.artifactPasses(), r.who, config.get().server) : "",
                ),
              }
            : {}),
        });
      },
    ],
    // Get started's steps as the server knows them (HarnessV3-Launch LD-D2): whether a model can answer, memory's state,
    // whether the harness has a task yet. Home and Start here draw them from this one answer.
    [
      "GET",
      "/start",
      guard(async (r) =>
        sendJson(r.res, 200, await startFacts({ cfg: config.get(), models: await catalogue(), memory, accounts, discoveryOf })),
      ),
    ],
    // This machine's clones of a repository, named by its remote's URL in any of its forms — its ssh one finds a clone
    // whose remote is https (the remote-agents plan's f-ident): where an agent another machine launches here may work on
    // the same project. The folders looked at are its projects' and its chats' (`chatFolders`), the first CLONE_FOLDERS
    // of them, said with how many there are; each clone once, with its path, HEAD, branch and whether it is dirty. The
    // answer names the repository by its key alone, never by the URL asked, which may hold a token. Another machine's
    // agents' device is answered from the folders its chats may start in alone — the person's own projects and chats,
    // fenced as a chat of theirs is (remote.js `agentFolderRefusal`, its Full control too) —, as the Space feed is: never
    // another device's. A folder the launch names (`cwd`) is read itself, where a chat of theirs may start in it: whether
    // it is there, in git, and a clone of this repository, a subfolder of one its clone (`named`, inspect.js
    // `folderFacts`; null where it may not; the review of 11-10).
    [
      "GET",
      "/clones",
      guard(async (r) => {
        const url = String(r.url.searchParams.get("remote") || "").trim();
        const key = remoteKey(url);
        if (!key) return sendJson(r.res, 400, { error: "name the repository with remote=: its remote's URL, as `git remote get-url origin` prints it" });
        /** @type {string[]} */
        let folders = [];
        const theirs = agentsDevice(r.who);
        try {
          folders = memory?.chatFolders?.(theirs ? { person: true } : undefined) || [];
        } catch {} // no archive: no project or chat is known, so no folder is looked at
        const cwd = String(r.url.searchParams.get("cwd") || "").trim();
        /** Why a chat of theirs may not start in a folder: none for this machine's person. @type {(f: string) => string | null} */
        let fenced = () => null;
        if (theirs) {
          const roots = config.get().agentLoop?.roots || [];
          const person = folders;
          const full = fullControl(a.devices, r.who.device.id);
          const copies = a.remoteCopies?.fenceOf(r.who.device.id);
          fenced = (f) => agentFolderRefusal(f, { dataDir, roots, folders: person, full, ...copies });
          folders = person.filter((f) => !fenced(f));
        }
        const looked = folders.slice(0, CLONE_FOLDERS);
        // One their fence refuses is said with why, for the launch to say before it starts anything (the swarm's review).
        const refused = cwd ? fenced(cwd) : null;
        const named = cwd ? (refused ? null : await folderFacts(cwd, url)) : undefined;
        // A clone is said by its repository's top folder, which may hold the folder looked at from beyond their fence (a
        // home that is a repository, a parent no root lists): such a clone is not theirs, and the folder named is said
        // as itself (the swarm's review of 11-10).
        const clones = (await clonesOf(looked, url)).filter((c) => !fenced(c.path));
        if (named?.path && fenced(named.path)) named.path = cwd;
        return sendJson(r.res, 200, { key, clones, folders: folders.length, looked: looked.length, cap: CLONE_FOLDERS, ...(named !== undefined ? { named } : {}), ...(refused ? { refused } : {}) });
      }),
    ],
    // What this machine has to work with now (the remote-agents plan's p-caps): its system, its CPUs and their load, its memory free,
    // its GPUs (services/machine-caps.js `MachineCaps`), and the coding agents signed in here, by name — what another
    // machine's agents choose where a task runs by. Nothing of whose machine it is: no folder, user, environment or account.
    ["GET", "/machine/caps", guard(async (r) => sendJson(r.res, 200, { platform: process.platform, ...(await machineCaps.read()), codingAgents: signedInAgents() }))],
    // How loaded it is now (services/machine-load.js `MachineLoad`): asked every few seconds while a window shows it.
    ["GET", "/machine/load", guard(async (r) => sendJson(r.res, 200, { platform: process.platform, ...(await machineLoad.read()) }))],
    // What each chat takes of it (services/chat-load.js `ChatLoad`), by the chats' ids; `load` null where its processes
    // cannot be read. The person's own devices alone: whose chats run here is nothing of another machine's agents.
    ["GET", "/machine/chats", guard(async (r) => sendJson(r.res, 200, { load: await chatLoad.read() }))],
    // Everything you can type into a chat, with the words THIS configuration uses (Docs → Commands).
    ["GET", "/commands", (r) => sendJson(r.res, 200, commandCatalog(config.get()))],
    // The Feature board (HarnessV2 §10.6): every feature with its switch, its state in the session named by
    // `?session=`, a number from the owner's own traffic, and where the evidence lives.
    [
      "GET",
      "/features",
      (r) => {
        const id = String(r.url.searchParams.get("session") || "").trim();
        const archive = memory?.archive || null;
        let session = null;
        if (id && archive?.getChain?.(id)) {
          const { records, capped } = usage?.forChain ? usage.forChain(id) : { records: [], capped: false };
          const truth = memory.sessionTruth(id, { records, capped });
          let settings = null;
          try {
            settings = sessions?.settingsOf ? sessions.settingsOf(id) : null;
          } catch {}
          session = { id, truth, settings };
        }
        return sendJson(r.res, 200, featureBoard({ cfg: config.get(), records: usage.records || [], archive, session }));
      },
    ],
    ["GET", "/alerts", (r) => sendJson(r.res, 200, { alerts: alerts.list })],
    [
      "POST",
      "/alerts/ack",
      async (r) => {
        // Those named, or all: every open page takes them off as the feed says it.
        const { ids } = (await r.json()) || {};
        const gone = Array.isArray(ids) ? new Set(ids.map(String)) : null;
        alerts.list = gone ? alerts.list.filter((x) => !gone.has(x.id)) : [];
        a.events?.publish("alerts", { type: "alerts-read", ids: gone ? [...gone] : null });
        return sendJson(r.res, 200, { ok: true });
      },
    ],
    [
      "GET",
      "/live",
      (r) => sendJson(r.res, 200, { active: nestLive(usage.live(), recentEvents) }),
    ],
    // Graceful stop (the tray's Restart uses it): from here no model request and no session turn starts (`drain`),
    // what is in flight finishes, up to 20 s, then Filament exits so the supervisor restarts it. `{ ifIdle: true }`
    // stops it only while nothing is in flight — no request (an outside client's included: its turn between two of
    // its requests holds nothing here), no harness turn holding its chat (one still composing has no request yet), no
    // compaction, no sub-agent at work: Filament's own, which a stop cuts, nor a coding agent's (`AGENT_WORK`), which
    // dies with its process — each between its calls holds no request, and works on after its session's turn ended.
    // Asked and decided in one step here, so a turn that began a moment before the call is never cut: 409 says what
    // held it back, and Filament goes on.
    [
      "POST",
      "/shutdown",
      async (r) => {
        const b = await r.json();
        // `{ unlessAtWork: true }`, as the website that runs this machine asks it (http/embed-door.js `POST /embed/v1/stop`):
        // held by all that works or waits (core/running-state.js), but what its caller lets go (`waiting`, `commands`);
        // `learn`: what waits to be learned is read first.
        const state = b?.unlessAtWork === true ? a.workNow() : null;
        if (state) {
          const left = leftAtStop(state, { waiting: b.waiting === true, commands: b.commands === true });
          if (left.holds.length || left.waits.length) return sendJson(r.res, 409, { ok: false, state, note: `not stopped: ${stateWords(left)}` });
          const read = b.learn === true ? memory?.readNow?.() || 0 : 0;
          if (read) return sendJson(r.res, 409, { ok: false, state: a.workNow(), note: `not stopped: memory reads ${read === 1 ? "a chat" : `${read} chats`} first` });
          const chats = sessions?.compactIdleNow?.() || 0;
          if (chats) return sendJson(r.res, 409, { ok: false, state: a.workNow(), note: `not stopped: ${chats === 1 ? "an idle chat is" : `${chats} idle chats are`} compacted first, while the cache still holds ${chats === 1 ? "it" : "them"}; ask again` });
        }
        const inflight = usage.live().length;
        const holders = sessionTurns?.holders() || [];
        const turns = holders.length;
        const compacting = sessions?.compactionsNow().length || 0;
        const working = subagents?.running() || 0;
        const tasks = agentTasksNow();
        const agentTasks = tasks.filter((/** @type {{ kind: string }} */ t) => AGENT_WORK.has(t.kind)).length;
        // Local restarts may stop a long-lived shell. A paired update has nobody there to confirm that.
        const commands = b?.pairedUpdate === true ? (a.commandsNow?.() || 0) + tasks.filter(t => t.kind === "local_bash").length : 0;
        if (b?.ifIdle === true && (inflight || turns || compacting || working || agentTasks || commands)) {
          const many = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ rest) => (n ? `${n} ${one}${n === 1 ? "" : "s"} ${rest}` : "");
          // The chats whose turns hold it, named as the sidebar names them, by title or else their first words
          // (HarnessV4_Settings_Plan HC-65): the page says which to wait for.
          const chats = holders
            .map((h) => {
              const id = memory?.archive?.chainIdForKey?.(h.key);
              if (!id) return null;
              const c = memory.archive.getChain?.(id);
              const name = String(c?.title || c?.preview || "").replace(/\s+/g, " ").trim();
              return !name ? "an untitled chat" : name.length > 48 ? `${name.slice(0, 47)}…` : name;
            })
            .filter((t) => t !== null);
          const held = [
            many(inflight, "request", "in flight"),
            `${many(turns, "turn", "running")}${chats.length ? ` in ${chats.map((t) => `“${t}”`).join(", ")}` : ""}`,
            many(compacting, "compaction", "running"),
            many(working, "sub-agent", "working"),
            many(agentTasks, "coding-agent task", "working"),
            many(commands, "background command", "running"),
          ]
            .filter(Boolean)
            .join(", ");
          if (!b.pairedUpdate) log("info", `shutdown asked for only while idle; not stopped: ${held}`);
          return sendJson(r.res, 409, { ok: false, inflight, turns, chats, compacting, subagents: working, agentTasks, note: `not stopped: ${held}` });
        }
        drain();
        log("info", `shutdown requested; ${inflight} request(s) in flight`);
        ops.record("config", `shutdown requested with ${inflight} request(s) in flight`, {
          sub: "shutdown",
          level: inflight ? "warn" : "info",
          detail: { inflight },
        });
        sendJson(r.res, 200, {
          ok: true,
          inflight,
          ...(state ? { state } : {}),
          note: inflight ? "finishing the requests in flight first (up to 20 s)" : "stopping now",
        });
        setTimeout(() => stopApi().finally(() => onShutdown()), 50);
        return;
      },
    ],
    [
      "GET",
      "/events",
      // A device revoked, or signed out, hears no more: its stream ends at once (index.js, as every device's request).
      // Where the page is — this computer or a paired machine — is its tab's place: the words say where a chat is open.
      (r) => attachEventsStream(r.req, r.res, { ...a, overload }, placeOf(r.who, a.machine?.get?.()?.name), r.who?.kind === "guest" ? guestHears(r.who.visit, a.memory?.archive) : null),
    ],
  ];
}
