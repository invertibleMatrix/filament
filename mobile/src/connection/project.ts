import { idOf } from "../../../src/ui/rules/family.js";
import type { Device, FilamentTransport, Request } from "../../modules/filament-transport";
import { projectOf, type Project } from "../model/inbox/read";
import { record } from "../model/session";
import { deviceAccess } from "./protocol";

export type ProjectAction = "makeSpace" | "restoreSpace" | "deleteSpace" | "delete" | "folders";
export type ProjectPreview = { text: string; key: string; at?: number };
type Native = Pick<FilamentTransport, "request" | "cancel">;

export type ProjectChange = {
  version: number; machine: string; project: string; details: Project; action: "create" | "archive" | "restore" | ProjectAction;
};
let sequence = 0;

function requests(native: Native, device: Device, signal: AbortSignal) {
  return async (req: Request) => {
    if (signal.aborted) throw new Error("Closed");
    const key = "project-" + ++sequence;
    const cancel = () => native.cancel(key);
    signal.addEventListener("abort", cancel);
    try {
      const reply = await native.request(device.handle, key, req);
      if (signal.aborted || reply.body.length > 4 * 1024 * 1024) throw new Error("Unavailable");
      return reply;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  };
}

export async function previewProject(native: Native, device: Device, tab: string, target: ProjectChange,
  signal: AbortSignal): Promise<ProjectPreview> {
  const { machine, project, action, details } = target;
  if (machine !== device.machineId || !idOf(project) || details.outside || details.archived || !details.cwd)
    throw new Error("Invalid project");
  const request = requests(native, device, signal);
  const get = async (path: Request["path"]) => {
    const reply = await request({ method: "GET", path, tab });
    const data = record(JSON.parse(reply.body));
    if (reply.status !== 200) throw new Error("Unavailable");
    return data;
  };
  if (action === "folders") {
    const git = await get(`/api/git/places?cwd=${encodeURIComponent(details.cwd)}`);
    if (!git.ok || !Array.isArray(git.places)) throw new Error("No repository");
    const lines = git.places.map(record).map((item) => [
      [item.main ? "Main folder" : "Worktree", item.branch || item.head, item.missing && "Missing", item.locked != null && "Locked",
        item.refused && "Unavailable", item.merged && "Merged"].filter(Boolean).join(" · "),
      item.path,
    ].join("\n"));
    return { text: lines.join("\n\n") || "No worktrees reported.", key: "" };
  }
  const path = `/api/space/${encodeURIComponent(project)}` as const;
  const reply = await request({ method: "GET", path, tab });
  const data = record(JSON.parse(reply.body));
  const exists = reply.status === 200 && data.project === project && Number.isSafeInteger(data.seq);
  const absent = reply.status === 404 && data.none === true;
  if ((!exists && !absent) || data.own) throw new Error("Unavailable");
  const at = typeof data.deletedAt === "number" && data.deletedAt > 0 ? data.deletedAt : undefined;
  const key = JSON.stringify([action, project, details.cwd, data.seq, at]);
  if (action === "restoreSpace" && absent && at)
    return { key, at, text: "Bring back the Space deleted on " + new Date(at).toLocaleString() + ". Its routines and watchers may resume. Apps kept elsewhere stay there." };
  if (action === "makeSpace" && absent && data.deletedAt == null)
    return { key, text: "Create a Space for this project. Tasks from an older board may come back." };
  if (action !== "delete" && !(action === "deleteSpace" && exists)) throw new Error("Space changed");
  const info = await get(`${path}/goes`);
  if (typeof info.words !== "string" || typeof info.kept !== "string") throw new Error("Missing review");
  const text = action === "deleteSpace" ? [
    "Remove this Space and stop what runs in it. You can bring it back for 30 days. Chats and memory stay.",
    info.words.replace(/^Its Space goes too: /, "Includes "),
  ] : [
    "Permanently delete this project, all its chats, turns, task notes, learned items and dossier on this computer. The folder and its files stay.",
    info.words, info.kept, "This includes chats added before the computer receives the request. You cannot undo it.",
  ];
  return { key: JSON.stringify([key, text]), text: text.filter(Boolean).join("\n\n") };
}

export async function applyProject(native: Native, device: Device, tab: string, target: ProjectChange,
  signal: AbortSignal, seen?: ProjectPreview) {
  const { action, details } = target;
  let project = target.project;
  let cwd = details.cwd;
  const creating = action === "create";
  const outside = creating && !project && details.outside;
  let posted = false;
  const send = requests(native, device, signal);
  function request(req: Request) {
    if (req.method !== "GET") posted = true;
    return send(req);
  }
  try {
    if (action === "folders") return { status: "blocked" } as const;
    const manage = !creating && action !== "archive" && action !== "restore";
    if (device.machineId !== target.machine || (!outside && !idOf(project)) || details.archived !== (action === "restore") ||
        (!outside && !cwd) || (!creating && details.outside)) return { status: "blocked" } as const;
    const access = deviceAccess(await request({ method: "GET", path: "/api/remote/me", tab }), device);
    if (access.scope !== "full" || ((action === "restore" || manage) && !access.canApprove)) throw new Error("No access");
    if (outside) {
      const home = await request({ method: "POST", path: "/api/memory/projects/everything", tab, body: "{}" });
      if (home.status !== 200) return { status: "blocked" } as const;
      const made = record(JSON.parse(home.body));
      project = idOf(made.project);
      cwd = projectOf(made).cwd;
      if (!project || !cwd) throw new Error("Folder unavailable");
    }
    const check = await request({ method: "GET", path: "/api/memory/projects", tab });
    if (check.status !== 200) throw new Error("Projects unavailable");
    const { projects } = record(JSON.parse(check.body));
    if (!Array.isArray(projects)) throw new Error("Projects unavailable");
    const rows = projects.map(record).filter((p) => p.id === project);
    if (rows.length !== 1) throw new Error("Changed");
    const current = projectOf(rows[0]);
    if (outside ? !current.outside || current.cwd !== cwd || current.archived :
        current.cwd !== cwd || current.name !== details.name || current.archived !== details.archived ||
        current.outside !== details.outside) throw new Error("Changed");
    if (manage) {
      if (!seen || !seen.key || (await previewProject(native, device, tab, target, signal)).key !== seen.key)
        return { status: "blocked" } as const;
      const path = `/api/space/${encodeURIComponent(project)}` as const;
      const reply = await request(action === "deleteSpace" ? { method: "DELETE", tab, path, body: "{}" } : {
        method: "POST", tab, body: action === "makeSpace" ? JSON.stringify({ need: true }) : "{}",
        path: action === "delete" ? `/api/memory/projects/${encodeURIComponent(project)}/delete` :
          action === "restoreSpace" ? `${path}/back` : path,
      });
      if (reply.status >= 400 && reply.status < 500) return { status: "blocked" } as const;
      const saved = record(JSON.parse(reply.body));
      if (reply.status !== 200) throw new Error("No receipt");
      if (action === "delete" ? saved.deleted === "project" && saved.id === project :
          saved.ok === true && (action === "deleteSpace" ? Number.isSafeInteger(saved.at) :
            record(saved.space).project === project && (action === "restoreSpace" ? saved.at === seen.at : saved.made === true)))
        return { status: "done" } as const;
      throw new Error("Unexpected receipt");
    }
    const archived = action === "archive";
    const reply = await request(creating
      ? { method: "POST", tab, path: "/api/sessions", body: JSON.stringify({ cwd, autoTitle: true }) }
      : { method: "POST", tab, path: `/api/memory/projects/${encodeURIComponent(project)}/archive`, body: JSON.stringify({ archived }) });
    if (reply.status >= 400 && reply.status < 500) return { status: "blocked" } as const;
    if (reply.status !== 200) throw new Error("No receipt");
    const saved = record(JSON.parse(reply.body));
    if (creating && saved.kind === "interactive" && saved.projectId === project && saved.cwd === cwd && idOf(saved.id))
      return { status: "created", project, id: idOf(saved.id) } as const;
    if (!creating && saved.id === project && saved.archived === archived) return { status: "done" } as const;
    throw new Error("Unexpected receipt");
  } catch {
    return posted ? { status: "unknown" } as const : { status: "blocked" } as const;
  }
}
