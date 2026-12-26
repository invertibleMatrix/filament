import { idOf } from "../../../src/ui/rules/family.js";
import type { Request } from "../../modules/filament-transport";
import { deviceAccess } from "./protocol";
import { RunCursor } from "./replay/RunCursor";
import { agentPath } from "../model/agent";
import { record, sessionPath, verifyOwner } from "../model/session";
import type { Detail, Target } from "../model/views";
import type { SessionSource } from "./useSessionRead";

type Data = ReturnType<typeof record>;
export type Row = { title: string; detail?: string; link?: Detail; kind?: "folder" | "added" | "deleted" | "command" };
export type Page = {
  heading: string; rows: Row[]; note?: string; content?: string; image?: string; diff?: boolean;
  link?: Detail; partial?: boolean; active?: boolean;
};
export type Get = (path: Request["path"]) => Promise<Data>;
const encode = encodeURIComponent;
let sequence = 0;

export function rows(values: unknown) {
  if (!Array.isArray(values)) throw new Error("Missing rows");
  return values.map(record);
}
export const words = (value: unknown) => typeof value === "string" ? value : "";
function pathOf(value: unknown) {
  const path = words(value);
  if (!path || path.length > 4096 || /[\p{Cc}\p{Cf}]/u.test(path)) throw new Error("Invalid path");
  return path;
}
export function relative(value: unknown) {
  const path = pathOf(value);
  if (/[:\\]/.test(path) || path.split("/").some((p) => !p || p === "." || p === "..")) throw new Error("Invalid path");
  return path;
}

export class ViewConflict extends Error {}

export function inspector({ native, device, tab }: SessionSource, target: Target, signal: AbortSignal) {
  const chain = target.sessionId;
  const path = sessionPath(chain);
  async function read(url: Request["path"], body?: object) {
    if (signal.aborted || device.machineId !== target.machineId) throw new Error("Closed");
    const key = "inspect-" + ++sequence;
    const cancel = () => native.cancel(key);
    signal.addEventListener("abort", cancel);
    try {
      const reply = await native.request(device.handle, key, body ?
        { method: "POST", path: url, tab, body: JSON.stringify(body) } : { method: "GET", path: url, tab });
      if (reply.status === 409 && !signal.aborted) throw new ViewConflict();
      if (signal.aborted || reply.status !== 200 || reply.body.length > 8 * 1024 * 1024) throw new Error("Unavailable");
      return reply;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
  const get: Get = async (url) => record(JSON.parse((await read(url)).body));
  async function owner() {
    verifyOwner(await read(`/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encode(chain)}`), chain);
  }
  async function head() {
    const entry = await get(`${path}/transcript?work=held&limit=1`);
    if (entry.chainId !== chain || entry.away || "remote" in entry) throw new Error("Wrong chat");
    return entry;
  }
  async function folder() {
    const cwd = pathOf((await head()).cwd);
    if (target.root && target.root !== cwd) throw new Error("Folder changed");
    return cwd;
  }
  async function full() {
    const access = deviceAccess(await read("/api/remote/me"), device);
    if (access.scope !== "full" || !access.canApprove) throw new Error("Full access required");
    await owner();
  }
  const post = async (url: Request["path"], body: object) => record(JSON.parse((await read(url, body)).body));
  return { get, post, full, owner, head, folder, target };
}
function tooLarge(error: unknown) {
  return error && typeof error === "object" && "code" in error && error.code === "overflow";
}
export type Inspector = ReturnType<typeof inspector>;

async function files({ get, folder, target }: Inspector): Promise<Page> {
  const cwd = await folder();
  const path = target.path === undefined ? "" : relative(target.path);
  const tree = !path || target.folder;
  let reply;
  try {
    reply = await get(`/api/files/${tree ? "tree" : "read"}?cwd=${encode(cwd)}&path=${encode(path)}${tree ? "&depth=1" : ""}`);
  } catch (error) {
    if (!tooLarge(error)) throw error;
    return { heading: path || cwd, rows: [], note: "Preview exceeds 4 MB. Open this file on the computer." };
  }
  if (reply.cwd !== cwd || reply.path !== path) throw new Error("File changed");
  const result: Page = { heading: path || cwd, rows: [], partial: reply.truncated === true, note: words(reply.note) };
  if (tree) {
    const entries = rows(reply.entries);
    const prefix = path ? path + "/" : "";
    for (const item of entries.slice(0, 2000)) {
      const name = words(item.name);
      const child = words(item.path);
      const folder = item.kind === "dir";
      let safe = !!name && !name.includes("/") && child === prefix + name && (folder || item.kind === "file");
      try { relative(child); } catch { safe = false; }
      result.rows.push({ title: name, kind: folder ? "folder" : undefined,
        detail: !safe ? "Unavailable" : typeof item.size === "number" ? item.size.toLocaleString() + " bytes" : "",
        link: safe ? { tool: "Files", path: child, root: cwd, folder } : undefined });
    }
    if (entries.length > result.rows.length) result.partial = true;
  } else if (reply.kind === "text" && typeof reply.content === "string") result.content = reply.content;
  else if (reply.kind === "image" && typeof reply.dataUrl === "string" &&
      /^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(reply.dataUrl)) result.image = reply.dataUrl;
  else result.note ||= "No preview is available for this file.";
  return result;
}

function currentFile(cwd: string, full: string, line?: number): Detail | undefined {
  const normalize = (path: string) => path.replaceAll("\\", "/");
  const prefix = normalize(cwd).replace(/\/$/, "") + "/";
  if (!normalize(full).startsWith(prefix)) return;
  try {
    return { tool: "Files", root: cwd, path: relative(normalize(full).slice(prefix.length)), line };
  } catch { return; }
}

function snapshot(file: Data) {
  return JSON.stringify([file.agent, file.from, file.to, file.status, file.added, file.removed, file.oldPath,
    file.srcSha, file.dstSha, file.srcMode, file.dstMode]);
}

function statusOf(file: Data) {
  switch (file.status) {
    case "A": return "added";
    case "D": return "deleted";
    case "M": return "modified";
    case "T": return "type changed";
    default: return words(file.status);
  }
}

async function changes(view: Inspector): Promise<Page> {
  const { target, get } = view;
  const { sessionId, worker, place } = target;
  const path = target.path === undefined ? "" : relative(target.path);
  const url = worker ? `${agentPath({ ...target, agentId: worker })}/changes` as const
    : `/api/memory/sessions/${encode(sessionId)}/changes?scope=chat` as const;
  const suffix = !path ? "" : worker ? "?path=" + encode(path)
    : "&patch=1&path=" + encode(path) + "&place=" + encode(pathOf(place));
  const reply = await get(`${url}${suffix}`);
  if (worker ? reply.ok !== true : reply.chainId !== sessionId) throw new Error("Wrong change");
  const list = rows(reply.files);
  const result: Page = { heading: path || (worker ? "Pending worker changes" : "Recorded in this chat"),
    rows: [], note: words(reply.note), partial: !!(Array.isArray(reply.errors) && reply.errors.length) };
  if (path) {
    const matches = list.filter((f) => f.path === path && (worker || f.place === place) && snapshot(f) === target.snapshot);
    if (matches.length !== 1) throw new Error("Change moved");
    const file = matches[0];
    const patch = words(worker ? reply.diff : file.patch);
    if (patch) {
      result.diff = true;
      result.content = patch;
      result.partial ||= !!file.truncated;
    } else result.note = file.binary ? "Binary file" : "No text diff available.";
    if (statusOf(file) !== "deleted") {
      const cwd = await view.folder();
      let repo = place;
      if (worker) {
        const home = await get(`/api/memory/sessions/${encode(sessionId)}/changes?scope=chat&head=1&cwd=${encode(cwd)}`);
        if (home.chainId !== sessionId) throw new Error("Wrong repository");
        repo = words(home.folder);
      }
      const first = /^@@ -\d+(?:,\d+)? \+(\d+)/m.exec(patch);
      if (repo) result.link = currentFile(cwd, repo.replace(/[\\/]$/, "") + "/" + path, Number(first?.[1]) || 1);
    }
    return result;
  }
  for (const entry of list.slice(0, 5000)) {
    const name = words(entry.path);
    const root = words(entry.place);
    let safe = !!worker || !!root;
    try { relative(name); } catch { safe = false; }
    const stats = entry.binary ? "Binary" : typeof entry.added === "number" ? "+" + entry.added + " −" + entry.removed : "";
    result.rows.push({ title: name, detail: [statusOf(entry), stats, entry.agent, root].filter(Boolean).join(" · "),
      kind: statusOf(entry) === "deleted" ? "deleted" : statusOf(entry) === "added" ? "added" : undefined,
      link: safe ? { tool: "Changes", worker, path: name, place: root, snapshot: snapshot(entry) } : undefined });
  }
  result.partial ||= list.length > result.rows.length;
  if (Array.isArray(reply.outside) && reply.outside.length) result.note = "See Outputs for files outside Git.";
  return result;
}

async function outputs({ target, get, folder }: Inspector): Promise<Page> {
  const { sessionId, artifact, revision } = target;
  const made = await get(`${sessionPath(sessionId)}/made`);
  const items = rows(made.made);
  if (artifact) {
    const item = items.find((r) => r.kind === "artifact" && r.name === artifact && r.v === revision);
    if (!item || !idOf(artifact) || !Number.isSafeInteger(revision)) throw new Error("Artifact changed");
    const data = await get(`/api/artifacts/${encode(artifact)}/text?v=${revision}`);
    if (data.v !== revision || typeof data.markdown !== "string") throw new Error("Wrong version");
    return { heading: words(item.title), content: data.markdown, rows: [] };
  }
  const result: Page = { heading: "Made in this chat", rows: [] };
  for (const item of items.slice(0, 1000)) {
    const doc = item.kind === "artifact" && (item.type === "doc" || item.type === "slides") && idOf(item.name);
    result.rows.push({ title: words(item.title), detail: [item.type || item.kind, item.v && "v" + item.v,
      !doc && "View on desktop"].filter(Boolean).join(" · "),
      link: doc ? { tool: "Outputs", artifact: doc, revision: Number(item.v) } : undefined });
  }
  const reply = await get(`/api/memory/sessions/${encode(sessionId)}/outputs`);
  if (reply.chainId !== sessionId) throw new Error("Wrong outputs");
  const written = rows(reply.files);
  const cwd = written.length ? await folder() : "";
  for (const file of written.slice(0, 2000)) {
    const link = currentFile(cwd, words(file.path));
    result.rows.push({ title: words(file.name), detail: [file.folder, file.turn && "Turn " + file.turn,
      !link && "Outside this chat’s folder"].filter(Boolean).join(" · "), link });
  }
  result.partial = items.length > 1000 || written.length > 2000 || !!rows(reply.errors).length;
  if (rows(reply.gone).length) result.note = "Some files are no longer where they were written.";
  return result;
}

async function runPage({ target, get, head }: Inspector): Promise<Page> {
  const { sessionId, call, turn } = target;
  const session = sessionPath(sessionId);
  if (call) {
    if (!idOf(call) || !turn || !Number.isSafeInteger(turn) || turn < 1) throw new Error("Invalid result");
    const saved = await get(`${session}/turns/${turn}/calls/${encode(call)}/result`);
    if (saved.id !== call || saved.n !== turn || typeof saved.result !== "string") throw new Error("Wrong result");
    return { heading: "Turn " + turn + " · " + call, rows: [], content: saved.result, partial: saved.cut === true };
  }
  const page: Page = { heading: "Commands", rows: [] };
  const commands = await get(`${session}/commands`);
  for (const cmd of rows(commands.commands)) {
    page.rows.push({ title: words(cmd.command), detail: [cmd.cwd, cmd.line].filter(Boolean).join("\n"), kind: "command" });
  }
  const history = await head();
  const latest = rows(history.turns).at(-1);
  const requests = latest && Array.isArray(latest.requestIds) ? latest.requestIds : [];
  const live = await get(`${session}/live-state`);
  const now = live.live && idOf(record(live.live).requestId);
  const id = idOf(now || (latest?.run !== false && requests.at(-1)));
  page.active = !!now || !!page.rows.length;
  if (!id) return page;
  const check = new RunCursor(id, sessionId);
  const path = `/api/runs/${encode(id)}` as const;
  let details;
  try { details = await get(path); }
  catch {
    page.note = "The run record is unavailable.";
    return page;
  }
  const run = check.verify(details.run);
  const since = Math.max(0, Number(run.events || 0) - 300);
  const recent = await get(`${path}/events?since=${since}&limit=300&graphs=last`);
  const current = check.verify(recent.run);
  page.heading = [current.title || "Latest run", current.status].filter(Boolean).join(" · ");
  page.partial = since > 0 || !!recent.gap;
  const tools = new Map<string, Row>();
  for (const event of rows(recent.events)) {
    if (event.runId && event.runId !== id) throw new Error("Wrong event");
    if (event.type === "steer-aside") {
      const key = idOf(event.id);
      if (!key) continue;
      const label = event.as === "straight" ? "Sent directly" : event.as === "question" ? "Answer"
        : event.as === "correction" ? "Correction" : event.as === "work" ? "Proposed work" : "Weighing…";
      const tasks = Array.isArray(event.tasks) ? rows(event.tasks).map((t) => [words(t.id), words(t.name)].join(" ")) : [];
      tools.set("aside:" + key, { title: label + " · " + key,
        detail: [words(event.answer), words(event.letter), words(event.why), ...tasks].filter(Boolean).join("\n") });
      continue;
    }
    if (event.type !== "tool-start" && event.type !== "tool-end" && event.type !== "tool-output") continue;
    const key = idOf(event.id);
    if (!key) continue;
    const card = event.card ? record(event.card) : {};
    const row = tools.get(key) || { title: words(card.subject) || words(card.title) || words(event.name) || key, kind: "command" as const };
    if (event.type === "tool-end") {
      row.detail = [event.ok ? "Done" : "Failed", event.exitCode != null && "Exit " + event.exitCode,
        typeof event.ms === "number" && event.ms + " ms", words(event.preview).slice(0, 2000)].filter(Boolean).join(" · ");
      if (latest && Number.isSafeInteger(latest.n) && requests.includes(id))
        row.link = { tool: "Run", call: key, turn: Number(latest.n) };
    } else row.detail = words(event.text).slice(-2000) || "Running…";
    tools.set(key, row);
  }
  page.rows.push(...Array.from(tools.values()).reverse());
  return page;
}

export async function inspect(view: Inspector): Promise<Page> {
  await view.owner();
  const { tool } = view.target;
  const result = tool === "Changes" ? await changes(view) : tool === "Outputs" ? await outputs(view)
    : tool === "Run" ? await runPage(view) : await files(view);
  await view.owner();
  return result;
}
