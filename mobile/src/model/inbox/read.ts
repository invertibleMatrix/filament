import {
  awayOf,
  chatKey,
  idOf,
  machineIdOf,
  mergeKey,
  momentOf,
  type Chat,
} from "../../../../src/ui/rules/family.js";
import { folder, type Folders } from "./places";
import { Working } from "./working";
import type { Spaces } from "../library";
import { samePermissions, type HostReader } from "../../connection/hosts";
import type { Request } from "../../../modules/filament-transport";

type Host = Parameters<HostReader<unknown>>[0];
type Json = Record<string, unknown>;
export function activeWorker(agent: { status?: unknown }) {
  return ["running", "waiting", "paused", "queued"].includes(String(agent.status));
}

type Agent = { id: string; name: string; status: string };
type Machine = { id: string; scope?: "full" | "view"; status: "online" | "offline" | "reconnecting"; name: string };
type Summary = Omit<Chat, "last"> & {
  cwd?: string; places?: string[]; location?: string; turns?: number;
  machine: Machine; model: string; originalTitle?: string; agentModel?: string; agent?: string; created?: number;
};
export type Pending = { id: string; runId: string; from: string; title: string; at: number };
export type InboxChat = Summary & {
  last: { failed: boolean; at: number; runId?: string; finished?: boolean } | null;
  requests?: Pending[];
  initialRequests?: boolean;
  craftFrom?: string;
  projectMove?: string;
  moveWaits?: string;
  group?: "needs" | "works" | "done";
  asks: number;
  activity?: string;
  preview?: string;
  parentTitle?: string;
  history?: "Archived" | "Archived project" | "Round" | "Subagent";
  agents: Agent[];
  commands: string[];
};
export type HistoryMode = "rounds" | "archived" | "archivedAll";
export type History = { mode: HistoryMode; chats: InboxChat[]; partial: boolean };
export type Inbox = Machine & {
  projects?: Map<string, Project>;
  spaces?: Spaces | null;
  folders?: Folders;
  history?: History;
  recent: InboxChat[];
  partial: boolean;
  cpu?: number;
  memory?: number;
};

export function withHistory(source: Inbox, mode?: HistoryMode): Inbox {
  if (!mode) return source;
  const extra = source.history?.mode === mode ? source.history : undefined;
  let recent = extra?.chats ?? [];
  if (mode === "rounds") {
    const active = new Set(source.recent.map((c) => c.key));
    recent = source.recent.concat(recent.filter((c) => !active.has(c.key))).sort((a, b) => b.when - a.when);
  }
  return { ...source, recent, partial: source.partial || !!extra?.partial };
}

const object = (x: unknown): Json => x && typeof x === "object" && !Array.isArray(x) ? x as Json : {};
const words = (value: unknown, max = 160) =>
  typeof value === "string" ? value.slice(0, max).replace(/[\p{Cc}\p{Cf}]/gu, " ").trim() : "";

function rows(value: unknown) {
  if (!Array.isArray(value)) throw new Error("Invalid Filament list");
  return value.map(object);
}

async function fetchRow({ get }: Pick<Host, "get">, path: Request["path"]) {
  const reply = await get(path);
  if (reply.status !== 200) throw new Error("Filament read unavailable");
  try {
    return object(JSON.parse(reply.body));
  } catch {
    throw new Error("Invalid Filament response");
  }
}

export type Project = { name: string; archived: boolean; cwd?: string; outside?: boolean };

export function projectOf(value: Json): Project {
  const cwd = value.cwd;
  return { name: words(value.name), archived: value.archived === true,
    ...(value.outside === true && { outside: true }),
    ...(typeof cwd === "string" && cwd.trim() && !/[\p{Cc}\p{Cf}]/u.test(cwd) && { cwd }) };
}
function summary(row: Json, machine: Machine, projects: Map<string, Project>): Summary | undefined {
  const chain = idOf(row.id);
  if (!chain) return;
  const key = chatKey(machine.id, chain);
  const projectId = words(row.project);
  const project = projects.get(projectId);
  const away = awayOf(row.away);
  const there = object(row.there);
  const target = machineIdOf(object(there.machine).id);
  const remote = idOf(there.chat);
  const from = object(row.fromAgents);
  const lead = idOf(object(from.lead).chat);
  const parent = (v: unknown) => idOf(v) ? chatKey(machine.id, idOf(v)) : null;
  return {
    id: key, key, machine, there: { chain },
    cwd: folder(row.cwd) ? row.cwd : undefined,
    places: Array.isArray(row.places) ? row.places.slice(0, 20).filter(folder) : undefined,
    title: words(row.title) || words(row.preview) || "Untitled",
    ...(typeof row.title === "string" && row.title !== words(row.title) && { originalTitle: row.title }),
    projectId,
    ...(idOf(object(row.craft).from) && { craftFrom: idOf(object(row.craft).from) }),
    ...(typeof row.projectMove === "string" && row.projectMove && { projectMove: row.projectMove }),
    ...(words(object(row.moveWaits).name) && { moveWaits: words(object(row.moveWaits).name) }),
    project: project?.outside ? "No Project" : project?.name || words(row.projectName) || words(row.cwd).split(/[\\/]/).pop() || "",
    merge: mergeKey(row.remoteKey),
    created: momentOf(Date.parse(words(row.created) || words(row.when))) || undefined,
    when: momentOf(row.lastAt) || momentOf(Date.parse(words(row.when))),
    pinned: row.pinned === true,
    unread: row.unread === true && away?.standing !== "given",
    turns: typeof row.turns === "number" && Number.isSafeInteger(row.turns) && row.turns >= 0 ? row.turns : undefined,
    fresh: row.turns === 0 && !row.preview && !row.there,
    aside: row.kind === "team",
    shelved: !!project?.archived,
    threadOf: parent(row.threadOf),
    threadUnder: parent(row.threadUnder),
    threadOfName: words(row.threadOfName),
    leadThere: lead ? { machine: machineIdOf(from.machineId), chat: lead } : null,
    runsOn: target && remote ? { machine: { id: target }, chat: remote } : null,
    away,
    model: words(object(row.ranOn).model),
    agentModel: words(object(row.ranOn).agentModel),
    agent: words(object(row.ranOn).agent),
  };
}

const pageSize = 100;
const path = `/api/memory/sessions?limit=${pageSize}&kind=interactive,fork,team&remotes=1` as const;
type Detail = Awaited<ReturnType<typeof details>>;
type Check = { order: number; run: string; value?: Detail };
type Directory = {
  at: number;
  turns: Map<string, string>;
  initial?: Map<string, string>;
  access: Host["access"];
  checks: Map<string, Check>;
  working: Working;
  sequence: number;
  projects: Map<string, Project>;
  sessions: Map<string, Summary>;
  partial: boolean;
  active: Set<string>;
};
// The signal belongs to one verified connection. No directory survives a reconnect or change of binding.
const directories = new WeakMap<AbortSignal, Directory>();

async function directory(host: Host, machine: Machine, active: Set<string>, turns: Map<string, string>) {
  const { signal, access } = host;
  const cached = directories.get(signal);
  const last = cached && cached.access.machineId === access.machineId && samePermissions(cached.access, access)
    ? cached : undefined;
  const now = Date.now();
  if (!host.forceDirectory && last && now - last.at < 60000) {
    // A fast turn can finish without ever appearing in the active set.
    const updated = [...turns.keys()].filter((id) => turns.get(id) !== last.turns.get(id));
    const changed = [...new Set([...last.active, ...active, ...updated])];
    if (changed.length <= pageSize) {
      if (changed.length) {
        const wanted = new Set(changed);
        const response = await fetchRow(host, `${path}&ids=${changed.map(encodeURIComponent).join(",")}`);
        for (const id of wanted) last.sessions.delete(id);
        for (const row of rows(response.sessions)) {
          const item = row.archived ? undefined : summary(row, machine, last.projects);
          if (item && wanted.has(item.there.chain)) last.sessions.set(item.there.chain, item);
        }
      }
      last.active = active;
      last.turns = turns;
      return last;
    }
  }

  const [names, first] = await Promise.all([fetchRow(host, "/api/memory/projects"), fetchRow(host, path)]);
  const projects = new Map<string, Project>();
  for (const p of rows(names.projects)) {
    if (idOf(p.id)) projects.set(idOf(p.id), projectOf(p));
  }
  const sessions = new Map<string, Summary>();
  let partial = true;
  for (let offset = 0; offset < 500; offset += pageSize) {
    const response = offset ? await fetchRow(host, `${path}&offset=${offset}`) : first;
    const page = rows(response.sessions);
    const before = sessions.size;
    for (const row of page.slice(0, pageSize)) {
      const item = row.archived ? undefined : summary(row, machine, projects);
      if (item && !sessions.has(item.there.chain)) sessions.set(item.there.chain, item);
    }
    if (page.length < pageSize) {
      partial = false;
      break;
    }
    if (before === sessions.size) break;
  }
  const current: Directory = {
    at: now, sessions, projects, partial, active, access, turns, initial: last?.initial,
    working: last?.working ?? new Working(),
    checks: last?.checks ?? new Map(), sequence: last?.sequence ?? 0,
  };
  directories.set(signal, current);
  return current;
}

// Extra lists never replace the live directory or its activity. Share a five-page budget across archived projects.
export async function readHistory(host: Pick<Host, "get" | "signal">, source: Pick<Inbox, "id" | "name" | "scope" | "status" | "projects">, mode: HistoryMode): Promise<History> {
  const { id, name, scope, status } = source;
  const machine = { id, name, scope, status };
  const projects = source.projects ?? new Map<string, Project>();
  const archive = mode !== "rounds";
  const kinds = !archive ? "tick,subagent" : mode === "archivedAll" ? "interactive,fork,tick,subagent" : "interactive,fork";
  const allowed = new Set(kinds.split(","));
  const queries = archive ? ["&archived=only"] : [""];
  if (archive) for (const [key, project] of projects) {
    if (project.archived) queries.push("&archived=all&project=" + encodeURIComponent(key));
  }
  const seen = new Map<string, InboxChat>();
  let partial = false;
  let pages = 5;
  for (const query of queries) {
    if (!pages) { partial = true; break; }
    for (let offset = 0; ; offset += pageSize) {
      if (host.signal.aborted) throw new Error("Closed");
      if (!pages) { partial = true; break; }
      pages--;
      const result = await fetchRow(host,
        `/api/memory/sessions?limit=${pageSize}&kind=${kinds}&remotes=1${query}&offset=${offset}`);
      const batch = rows(result.sessions);
      const before = seen.size;
      for (const row of batch.slice(0, pageSize)) {
        const kind = words(row.kind) || "interactive";
        if (!allowed.has(kind)) continue;
        const chat = summary(row, machine, projects);
        if (!chat || archive !== (row.archived === true || chat.shelved)) continue;
        const history = archive ? (row.archived === true ? "Archived" : "Archived project")
          : kind === "tick" ? "Round" : "Subagent";
        seen.set(chat.key, {
          ...chat, history, pinned: false, shelved: false, last: null, asks: 0, agents: [], commands: [],
        });
      }
      if (batch.length < pageSize) break;
      if (seen.size === before && offset) { partial = true; break; }
    }
  }
  return { mode, chats: Array.from(seen.values()).sort((a, b) => b.when - a.when), partial };
}

export async function readRequests(host: Pick<Host, "get">, id: string) {
  const data = await fetchRow(host, `/api/sessions/${encodeURIComponent(id)}/asks`);
  if (data.chainId !== id) throw new Error("Unexpected chat");
  const asks = rows(data.asks);
  const requests = new Map<string, Pending>();
  let incomplete = false;
  for (const ask of asks) {
    const key = idOf(ask.id);
    const from = idOf(ask.from);
    const runId = idOf(ask.runId);
    if (!key || (ask.chainId !== undefined && ask.chainId !== id) ||
        (ask.from && !from) || (ask.runId && !runId)) {
      incomplete = true;
      continue;
    }
    const kind = words(object(ask.form).kind) || words(ask.kind);
    const title = kind === "secret" || ask.kind === "secret" ? "Secret requested on desktop"
      : kind === "permission" ? "Waiting for command review"
      : words(ask.question, 320) || (kind === "plan" ? "Review a plan" : "Review on desktop");
    requests.set(JSON.stringify([runId, from, key]), { id: key, from, runId, title, at: momentOf(ask.at) });
  }
  return {
    asks: requests.size || (asks.length ? 1 : 0),
    requests: [...requests.values()].sort((a, b) => b.at - a.at),
    partial: incomplete,
  };
}

async function details(host: Host, id: string, crew: boolean) {
  const pending = await readRequests(host, id);
  let records: Json[] = [];
  if (crew) {
    try {
      const data = await fetchRow(host, `/api/sessions/${encodeURIComponent(id)}/subagents?heads=1`);
      if (data.chainId !== id) throw new Error("Unexpected chat");
      records = rows(data.subagents);
    } catch {
      if (host.signal.aborted) throw new Error("Disconnected");
      pending.partial = true;
    }
  }
  const agents = new Map<string, Agent>();
  const ordered = records.filter(activeWorker).concat(records.filter((agent) => !activeWorker(agent)));
  for (const agent of ordered) {
    if (agents.size === 32) break;
    const key = idOf(agent.id);
    if (!key || (agent.chainId !== undefined && agent.chainId !== id)) continue;
    agents.set(key, {
      id: key, name: words(agent.name) || words(object(agent.card).name) || words(agent.description) || key,
      status: words(agent.status),
    });
  }
  return {
    ...pending,
    agents: [...agents.values()],
    partial: pending.partial || records.length !== agents.size,
  };
}

export async function readInbox(host: Host): Promise<Inbox> {
  const { access } = host;
  const machine: Machine = {
    id: access.machineId, name: access.name, scope: access.scope === "full" ? "full" : "view", status: "online",
  };
  if (!machineIdOf(machine.id)) throw new Error("Invalid machine");
  const [running, held] = await Promise.all([
    fetchRow(host, "/api/runs?limit=50"),
    fetchRow(host, "/api/sessions/holders"),
  ]);
  const turns = new Map<string, Json>();
  const agents = new Set<string>();
  const active = new Set<string>();
  const commands = new Map<string, string[]>();
  const runs = rows(running.runs);
  const sample = runs.slice(0, 50);
  const parents = new Map(sample.flatMap((run) => {
    const key = idOf(run.id);
    const chain = idOf(object(run.meta).chain);
    return key && chain ? [[key, chain] as const] : [];
  }));
  let unbound = false;
  for (const run of sample) {
    const remote = run.kind === "remote-subagent";
    const id = idOf(object(run.meta).chain) || (remote ? parents.get(idOf(run.parentId)) : "");
    if (remote && !id && (run.status === "running" || run.status === "paused")) unbound = true;
    if (!id) continue;
    if (remote || run.kind === "subagent") agents.add(id);
    else if (run.kind === "agent-turn" || run.kind === "coding-agent") {
      if (turns.has(id)) continue;
      turns.set(id, run);
    } else continue;
    if (run.status === "running" || run.status === "paused") active.add(id);
  }
  for (const holder of rows(held.holders)) {
    if (idOf(holder.chainId)) active.add(idOf(holder.chainId));
  }
  let partial = runs.length >= 50;
  for (const item of rows(held.commands ?? [])) {
    const id = idOf(item.chainId);
    if (!id) continue;
    const list = rows(item.commands);
    if (list.length > 20) partial = true;
    const names = list.slice(0, 20).map((c) => words(c.said) || words(c.command));
    if (names.length) {
      active.add(id);
      commands.set(id, names);
    }
  }

  const list = await directory(host, machine, active,
    new Map([...turns].map(([id, turn]) => [id, JSON.stringify([idOf(turn.id), words(turn.status)])])));
  if (list.partial) partial = true;
  const working = list.working.refresh(host, turns, list.sessions);
  const extras = new Map<string, Detail>();
  // Rotate the six checks across refreshes. Opening a chat reads its own current requests.
  let remaining = 6;
  const byAge = (a: string, b: string) =>
    (list.checks.get(a)?.order ?? 0) - (list.checks.get(b)?.order ?? 0) ||
    Number(turns.get(b)?.status === "paused") - Number(turns.get(a)?.status === "paused");
  const ordered = [...active].sort(byAge);
  if (unbound) {
    // Give an unlinked remote worker one slot plus any the known active chats don't need.
    partial = true;
    const search = [...list.sessions.keys()].filter((key) => !active.has(key)).sort(byAge);
    ordered.splice(remaining - 1, 0, ...search);
  }
  // Initial discovery can take more than one refresh. Only silence the original run.
  list.initial ??= new Map(ordered.map((id) => [id, idOf(turns.get(id)?.id)]));
  const initial = new Set<string>();
  for (const id of list.checks.keys()) {
    const chat = list.sessions.get(id);
    if ((!unbound && !active.has(id)) || !chat || chat.away || chat.runsOn) list.checks.delete(id);
  }
  for (const id of ordered) {
    const chat = list.sessions.get(id);
    if (!chat) {
      partial = true;
      continue;
    }
    if (chat.away || chat.runsOn) continue;
    const turn = turns.get(id);
    if (list.initial.get(id) !== idOf(turn?.id)) list.initial.delete(id);
    const run = turn && (turn.status === "running" || turn.status === "paused") ? idOf(turn.id) : "";
    if (!remaining) {
      partial = true;
      const last = list.checks.get(id);
      if (run && last?.run === run && last.value) extras.set(id, last.value);
      else if (last) last.value = undefined;
      continue;
    }
    remaining--;
    const check: Check = { order: ++list.sequence, run };
    list.checks.set(id, check);
    try {
      const extra = await details(host, id, unbound || agents.has(id));
      if (list.initial.delete(id)) initial.add(id);
      if (extra.agents.some((a) => a.status === "running" || a.status === "paused")) active.add(id);
      extras.set(id, extra);
      if (run) check.value = extra;
      if (extra.partial) partial = true;
    } catch {
      if (host.signal.aborted) throw new Error("Disconnected");
      partial = true;
    }
  }

  await working;
  if (host.signal.aborted) throw new Error("Disconnected");
  const recent = Array.from(list.sessions.values(), (chat): InboxChat => {
    const id = chat.there.chain;
    const turn = turns.get(id);
    const failed = turn?.status === "failed" || turn?.status === "error";
    const last = turn ? {
      failed, runId: idOf(turn.id), at: momentOf(turn.endedAt) || momentOf(turn.startedAt),
      finished: failed || turn.status === "done" || turn.status === "completed",
    } : null;
    const extra = extras.get(id);
    const asks = extra?.asks ?? 0;
    const group = asks || turn?.status === "paused" ? "needs"
      : active.has(id) ? "works" : failed || chat.unread ? "done" : undefined;
    return {
      ...chat, machine, group, last, asks, requests: extra?.requests, initialRequests: initial.has(id),
      model: words(object(turn?.meta).model) || chat.model,
      activity: group === "works" ? list.working.line(id, turn?.events) : undefined,
      commands: commands.get(id) ?? [],
      agents: extra?.agents ?? [],
    };
  }).sort((a, b) => b.when - a.when);

  const inbox: Inbox = { ...machine, recent, partial, projects: list.projects };
  if (access.flags.has("load")) {
    try {
      const load = await fetchRow(host, "/api/machine/load");
      const cpu = object(load.cpu).busyPercent;
      const { totalBytes, availableBytes } = object(load.memory);
      if (typeof cpu === "number" && cpu >= 0 && cpu <= 100) inbox.cpu = Math.round(cpu);
      if (typeof totalBytes === "number" && typeof availableBytes === "number" &&
          totalBytes > 0 && availableBytes >= 0 && availableBytes <= totalBytes) {
        inbox.memory = Math.round(100 * (1 - availableBytes / totalBytes));
      }
    } catch {
      inbox.partial = true;
    }
  }
  return inbox;
}
