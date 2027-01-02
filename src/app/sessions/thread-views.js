// @ts-check
// A laptop reads through the desktop that started a thread. The build server
// keeps the approvals. Only its owner can make a pending request active.
import { randomUUID } from "node:crypto";
import { machineIdOf } from "../../services/devices.js";
import { cleanName } from "../../services/machine.js";
import { withoutAskLine } from "../../core/messages.js";
import { briefWords } from "../../core/threads.js";
import { byOfTurn } from "../../core/turn-by.js";
import { takes } from "../agent/remote-agents.js";
import { answeredPause } from "./shapes.js";

const CHAT = /^[a-z0-9]{8}$/;
/** @param {unknown} id */
const uuid = (id) => !!id && machineIdOf(id) === id;
const PAGE = 12;
const TEXT = 8192;
const PENDING = 5 * 60000;
const LIFETIME = 15 * 60000;
const lost = Object.freeze({ state: "lost" });
const offline = Object.freeze({ state: "offline" });

/** @typedef {{ viewer: string, name: string, machine: string, via: string, leadId: string, standIn: string, start: string }} Route */
/** @typedef {Route & { chat: string, device: string, visit: string, id: string, expiresAt: number, state: "pending" | "active" }} View */
/** @typedef {ReturnType<typeof import("../../services/devices.js").createDevices>} Devices */
/** @typedef {ReturnType<typeof import("../../services/machines/index.js").createMachines>} Machines */

/** @param {any} n */
export const pageBefore = (n) => n === null || (Number.isSafeInteger(n) && n > 0);

/** @param {any} message */
function words(message) {
  const blocks = message?.content;
  if (typeof blocks === "string") return blocks;
  if (!Array.isArray(blocks)) return "";
  return blocks.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
}

/** @param {any} turn */
function opening(turn) {
  // A turn is stamped composed as it ends. Until then the opening of one an older Filament began can include reports
  // meant only for the agent.
  if (!turn.meta.composed || turn.meta.answers || turn.meta.resumes) return "";
  const blocks = turn.user?.content;
  const count = Number(turn.meta.deliveries) || 0;
  const user = count ? { content: Array.isArray(blocks) ? blocks.slice(count) : [] } : turn.user;
  return turn.meta.brief || byOfTurn(turn) === "thread" ? briefWords(user) : words(withoutAskLine(user));
}

/** @param {any} m */
const hidden = (m) => !m || m.archived || m.hidden || m.namedApart || m.routine || m.ask;

/** @param {Route} a @param {Route} b */
function same(a, b) {
  return a.viewer === b.viewer && a.machine === b.machine && a.via === b.via &&
    a.leadId === b.leadId && a.standIn === b.standIn && a.start === b.start;
}

/**
 * @param {{ memory: import("../../services/memory/index.js").MemoryService, devices: Devices, machines: Machines,
 * self: () => string, quiet: (chat: string) => boolean, now?: () => number,
 * sessions: { threadState: (chat: string) => { busy: boolean, asking: boolean, goesOn: boolean }, answerOf: (turn: any) => string },
 * runs: { getRun: (id: string) => any }, liveWords: { blocks: (id: string) => any[] } }} deps
 */
export function createThreadViews({ memory, devices, machines, self, quiet, sessions, runs, liveWords, now = Date.now }) {
  /** @type {Map<string, View>} */
  const views = new Map();
  // A stand-in can be archived and reopened between reads while its host is
  // offline. Bind the host's consent to this uninterrupted visit on the desktop.
  /** @type {Map<string, { id: string, lead: string, until: number }>} */
  const visits = new Map();
  /** @param {string} device */
  function forget(device) {
    for (const v of views.values()) if (v.device === device) views.delete(v.id);
  }
  devices.onRevoke(forget);
  devices.onGrant((id, grants) => {
    if (!grants.agents) forget(id);
  });

  /** @param {string} chat @param {string} device @param {Route} route */
  function hosted(chat, device, route) {
    const agent = devices.get(device);
    if (agent?.scope !== "agent" || agent.revokedAt != null || !agent.grants?.agents) return false;
    if (!CHAT.test(chat) || typeof route.standIn !== "string" || !CHAT.test(route.standIn) ||
        typeof route.leadId !== "string" || !CHAT.test(route.leadId) || route.standIn === route.leadId ||
        !uuid(route.viewer) || !uuid(route.start) || !uuid(route.via) ||
        route.via === self() || (route.machine !== "" && (!uuid(route.machine) ||
          route.machine === self() || route.machine === route.via))) return false;
    const m = memory.archive?.metaOf(chat, ["archived", "hidden", "namedApart", "routine", "ask", "remoteThread", "agentDevice", "agentLead"]);
    return !hidden(m) && !m?.remoteThread && m?.agentDevice === device && m.agentLead?.chat === route.leadId &&
      m.agentLead.machine === route.via && m.agentLead.start === route.start && !quiet(chat);
  }

  function prune(expiredOnly = false) {
    for (const v of views.values()) {
      if (v.expiresAt <= now() || (!expiredOnly && !hosted(v.chat, v.device, v))) views.delete(v.id);
    }
  }

  /** @param {View} view @param {number | null} before */
  function snapshot(view, before) {
    const { chat, expiresAt } = view;
    if (!memory.archive) return lost;
    const { busy, asking, goesOn } = sessions.threadState(chat);
    const a = memory.archive;
    const rows = a.turnBodies(chat, { last: PAGE + 1, to: before == null ? null : before - 1 });
    const older = rows.length > PAGE ? rows[1].n : null;
    const paused = a.metaOf(chat, ["paused"])?.paused;
    const turns = [];
    for (const t of rows.slice(-PAGE)) {
      const m = t.meta;
      if (m.apart || m.hidden || m.command || m.rewound || !["thread", "person"].includes(byOfTurn(t))) continue;
      const user = opening(t);
      // A pause's final is Filament's card. Only the assistant's introduction
      // goes out, even after the answer moves it to the next turn's work.
      let answer = m.notice || !m.composed ? "" : sessions.answerOf(t);
      const run = t.requestIds?.at(-1);
      if (paused?.requestId && t.requestIds?.includes(paused.requestId)) answer = words(paused.dangling);
      else if (m.notice) {
        // A command such as /status may intervene, even on the next page.
        const next = a.turnAfter(chat, t.turnId);
        if (next && !next.meta?.apart && !next.meta?.hidden && answeredPause(t, next))
          answer = words(a.turnWork(next.id, { from: 0, to: 1 }).messages[0]);
      } else if (!before && busy && t === rows.at(-1) && !t.finished && run && runs.getRun(run)?.meta?.chain === chat)
        answer = words({ content: liveWords.blocks(run) });
      const truncated = user.length > TEXT || answer.length > TEXT;
      turns.push({ n: t.n, user: user.slice(0, TEXT), answer: answer.slice(0, TEXT), ...(truncated ? { truncated: true } : {}) });
    }
    const leftMs = expiresAt - now();
    // An exclusive upper bound lets Newer return to this page even as the live tail grows.
    const boundary = before ?? (rows.length ? rows[rows.length - 1].n + 1 : null);
    return leftMs > 0 ? { state: "watching", leftMs, turns, older, before: boundary, busy, asking, goesOn } : lost;
  }

  // Nothing from a viewer names the destination. Re-read this whole link when
  // the reply arrives, including the device if it was signed out meanwhile.
  /** @param {string} id @param {string} viewer */
  function routeOf(id, viewer) {
    const a = memory.archive;
    const d = devices.get(viewer);
    if (!a || !CHAT.test(id) || !d || d.revokedAt != null || d.here || (d.scope !== "view" && d.scope !== "full")) return null;
    const fields = ["archived", "hidden", "namedApart", "routine", "ask", "agentDevice", "remoteThread"];
    const m = a.metaOf(id, fields);
    const rt = m?.remoteThread;
    const host = rt?.machine?.id;
    if (hidden(m) || m?.agentDevice || !rt?.briefed || rt.ended || !uuid(rt.start) || typeof rt.chat !== "string" || !CHAT.test(rt.chat) ||
        !uuid(host) || host === self() || d.machine === host || d.machine === self()) return null;
    const leadId = a.threadsOf(id).from;
    if (!leadId || !a.chainHead(leadId)?.native) return null;
    const lead = a.metaOf(leadId, fields);
    if (hidden(lead) || lead?.agentDevice || lead?.remoteThread || quiet(leadId)) return null;
    const to = machines.find(host, { agents: true });
    if (!to || to.machine.id !== host) return null;
    const route = { viewer, name: d.name, machine: d.machine || "", via: self(), leadId, standIn: id, start: rt.start };
    return { to, chat: rt.chat, route };
  }

  return {
    /** @param {string} chat */
    archived(chat) {
      for (const v of views.values()) if (v.chat === chat) views.delete(v.id);
      for (const [id, visit] of visits) if (id === chat || visit.lead === chat) visits.delete(id);
    },
    list() {
      prune();
      return Array.from(views.values(), (v) => ({
        id: v.id, chat: v.chat, title: memory.archive?.chainHead(v.chat)?.title || v.chat,
        viewer: v.viewer, name: v.name, via: v.via, from: devices.get(v.device)?.name,
        state: v.state, expiresAt: v.expiresAt,
      }));
    },
    /** @param {string} id */
    approve(id) {
      prune();
      const v = views.get(id);
      if (!v || v.state !== "pending") return false;
      v.state = "active";
      v.expiresAt = now() + LIFETIME;
      return true;
    },
    /** @param {string} id */
    revoke: (id) => views.delete(id),
    /** On the host. @param {string} chat @param {string} device @param {Route & { visit: string, request: boolean, before: number | null }} body */
    read(chat, device, body) {
      if (!body || !uuid(body.visit) || typeof body.request !== "boolean" || !pageBefore(body.before) || (body.request && body.before !== null) ||
          typeof body.name !== "string" || !body.name || cleanName(body.name) !== body.name) return lost;
      prune(true);
      const all = [...views.values()];
      const v = all.find((item) => item.chat === chat && item.device === device && same(item, body));
      if (!hosted(chat, device, body)) {
        if (v) views.delete(v.id);
        return lost;
      }
      if (v?.visit === body.visit) return v.state === "active" ? snapshot(v, body.before) : { state: "pending" };
      if (!body.request) return lost;
      if (v) views.delete(v.id);
      else if (all.length >= 128 || all.filter((item) => item.device === device).length >= 32) return { state: "full" };
      const { viewer, name, machine, via, leadId, standIn, start, visit } = body;
      const id = randomUUID();
      views.set(id, { id, chat, device, viewer, name, machine, via, leadId, standIn, start, visit, expiresAt: now() + PENDING, state: "pending" });
      return { state: "pending" };
    },
    /** On the desktop. @param {string} id @param {string} viewer @param {boolean} request @param {number | null} before @param {AbortSignal} signal */
    async watch(id, viewer, request, before, signal) {
      try {
        const link = routeOf(id, viewer);
        if (!link || !pageBefore(before)) return lost;
        for (const [key, v] of visits) if (v.until <= now()) visits.delete(key);
        const lead = link.route.leadId;
        let visit = visits.get(id);
        if (!visit || visit.lead !== lead) {
          if (!request) return lost;
          if (visits.size >= 128) return { state: "full" };
          visit = { id: randomUUID(), lead, until: 0 };
          visits.set(id, visit);
        }
        if (request) visit.until = now() + PENDING + LIFETIME;
        const c = await machines.clientOf(link.to, { agents: true, signal, timeoutMs: 5000 });
        if (!takes(c, "thread-views")) return { state: "unsupported" };
        if (c.remote?.machine.id !== link.to.machine.id || c.remote?.device.id !== link.to.device.id) return lost;
        const began = now();
        if (visits.get(id) !== visit) return lost;
        const answer = await c.post(`/sessions/${link.chat}/thread-view-read`, { ...link.route, visit: visit.id, request, before }, { signal, timeoutMs: 5000 });
        const current = routeOf(id, viewer);
        if (visits.get(id) !== visit || !current || current.to.device.id !== link.to.device.id || current.to.machine.id !== link.to.machine.id ||
            current.chat !== link.chat || !same(current.route, link.route)) return lost;
        return received(answer, now() - began);
      } catch (/** @type {any} */ e) {
        return e?.known === false || e?.status === 403 || e?.body?.grant || e?.body?.gone || e?.body?.state === "lost" ? lost : offline;
      }
    },
  };
}

/** Return only the agreed words and status, even from a newer host.
 * @param {any} reply @param {number} elapsed */
function received(reply, elapsed) {
  if (reply?.state === "pending" || reply?.state === "full") return { state: reply.state };
  if (reply?.state !== "watching" || !Array.isArray(reply.turns) || reply.turns.length > PAGE ||
      !Number.isFinite(reply.leftMs) || !pageBefore(reply.older)) return lost;
  const leftMs = Math.min(reply.leftMs, LIFETIME) - Math.max(0, elapsed);
  if (leftMs <= 0) return lost;
  const turns = [];
  for (const t of reply.turns) {
    if (!Number.isSafeInteger(t?.n) || t.n <= 0 || typeof t.user !== "string" || typeof t.answer !== "string" ||
        t.user.length > TEXT || t.answer.length > TEXT) return lost;
    turns.push({ n: t.n, user: t.user, answer: t.answer, ...(t.truncated === true ? { truncated: true } : {}) });
  }
  const before = pageBefore(reply.before) ? reply.before : null;
  return { state: "watching", leftMs, turns, older: reply.older, before, busy: !!reply.busy, asking: !!reply.asking, goesOn: !!reply.goesOn };
}
