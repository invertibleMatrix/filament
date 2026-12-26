import type { Reply, Request } from "../../modules/filament-transport";

export const library = [
  "Agents", "Skills", "Memory", "Plugins & Connectors", "Artifacts", "Accounts & limits",
] as const;
export type LibraryPage = (typeof library)[number] | "Spaces";
export type Subject =
  | { kind: "space"; id: string; task?: string }
  | { kind: "skill"; id: string }
  | { kind: "artifact"; id: string; version?: number }
  | { kind: "memory"; id: string | null };
export type Entry = { name: string; detail: string; subject?: Subject };
export type Reading = { entries: Entry[]; note?: string; partial?: string };
export type Filter = { state: "standing" | "review" | "retired"; query: string };
export type Catalog = { entries: Entry[]; count: number; partial?: boolean };

type Data = Record<string, unknown>;
const { boardOrder }: { boardOrder: (tasks: Data[], column: string) => Data[] } =
  require("../../../src/ui/harness/lib/space-view.js");
type Read = (path: Request["path"]) => Promise<Reply>;

function object(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid library response");
  return value as Data;
}

function list(value: unknown): Data[] {
  if (!Array.isArray(value)) throw new Error("Invalid library list");
  return value.map(object);
}

function label(value: unknown) {
  return typeof value === "string" ? value.slice(0, 240).replace(/[\p{Cc}\p{Cf}]/gu, " ").trim() : "";
}

function identity(value: unknown): value is string {
  return typeof value === "string" && !!value && value === label(value) && !/[\\/?#%]/.test(value) && value !== "." && value !== "..";
}

function item(row: Data, detail: string, subject?: Subject): Entry {
  const name = label(row.title) || label(row.name) || label(row.tag) || label(row.id);
  if (!name) throw new Error("Missing item name");
  return subject ? { name, detail, subject } : { name, detail };
}

function account(row: Data) {
  if (row.off === true) return item(row, "Disabled");
  if (row.here === false) return item(row, "Unavailable on this machine");
  const plan = row.account == null ? {} : object(row.account);
  if (plan.signedOut) return item(row, "Signed out");
  if (plan.spent) return item(row, "Limit reached");
  const windows = list(plan.windows ?? []).flatMap((window) => {
    if (window.state === "reset") return [];
    const used = window.usedPercent;
    if (typeof used !== "number" || !Number.isFinite(used) || used < 0) return [];
    return [(label(window.label) || "Usage") + " · " + Math.round(used) + "%"];
  });
  return item(row, windows.join("   ") || "No usage reported");
}

export type Space = { name: string; open?: number; needs?: number; details: string[] };
export type Spaces = { projects: Map<string, Space>; deleted: Set<string> };

export function spaceCounts({ open, needs }: Space, missing = "Count unavailable") {
  return [
    open == null ? missing : open + " open",
    needs ? needs + (needs === 1 ? " needs you" : " need you") : "",
  ].filter(Boolean).join(" · ");
}

async function request(read: Read, path: Request["path"]) {
  const response = await read(path);
  if (response.status !== 200 || response.body.length > 4 * 1024 * 1024) throw new Error("Library unavailable");
  return object(JSON.parse(response.body));
}

function count(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

export async function readSpaces(read: Read): Promise<Spaces> {
  const data = await request(read, "/api/spaces");
  const open = object(data.open);
  const needs = object(data.needs);
  const apps = object(data.apps ?? {});
  const routines = object(data.routines ?? {});
  const watchers = object(data.watchers ?? {});
  const names = new Map<string, string>();
  for (const row of list(data.own)) if (identity(row.project)) names.set(row.project, label(row.name));
  const projects = new Map<string, Space>();
  for (const id of new Set([...names.keys(), ...Object.keys(open)])) {
    if (!id || id !== label(id)) continue;
    const details: string[] = [];
    for (const [key, rows] of [["Routines", routines], ["Watchers", watchers]] as const) {
      if (Object.hasOwn(rows, id)) details.push(key + (object(rows[id]).failed === true ? " · Run failed" : ""));
    }
    if (Object.hasOwn(apps, id)) for (const app of list(apps[id])) {
      const title = label(app.title) || label(app.name);
      if (title) details.push(title + (app.draft ? " · Draft" : ""));
    }
    projects.set(id, { name: names.get(id) || id, open: count(open[id]), needs: count(needs[id]), details });
  }
  const deleted = new Set(Object.entries(object(data.back ?? {})).filter(([, at]) => !!count(at)).map(([id]) => id));
  return { projects, deleted };
}

export async function readLibrary(page: LibraryPage, scope: "full" | "view", read: Read): Promise<Catalog> {
  const get = (path: Request["path"]) => request(read, path);

  let entries: Entry[];
  switch (page) {
    case "Agents": {
      const cards = await get("/api/agents");
      entries = [...list(cards.shipped), ...list(cards.saved), ...list(cards.plugins)].map((card) =>
        item(card, [card.meta ? "Orchestrator" : "Agent", label(card.model), label(card.goodFor)].filter(Boolean).join(" · ")),
      );
      break;
    }
    case "Skills": {
      const catalog = await get("/api/skills?place=all");
      entries = list(catalog.skills).map((row) => {
        const on = row.on ? object(row.on).on : undefined;
        const status = row.there === false ? "Missing" : on === true ? "On" : on === false ? "Off" : "";
        return item(row, [status, label(row.description)].filter(Boolean).join(" · "),
          scope === "full" && row.there !== false && identity(row.name) ? { kind: "skill", id: row.name } : undefined);
      });
      for (const plugin of list(catalog.plugins ?? [])) {
        const about = object(plugin.about ?? {});
        for (const kind of ["skills", "commands"]) {
          const names = plugin[kind] ?? [];
          if (!Array.isArray(names)) throw new Error("Invalid plugin entries");
          const descriptions = object(about[kind] ?? {});
          for (const name of names) {
            const detail = kind === "skills" ? "Plugin skill" : "Plugin command";
            entries.push(item({ name }, label(descriptions[label(name)]) || detail));
          }
        }
      }
      break;
    }
    case "Artifacts":
      entries = list((await get("/api/artifacts")).artifacts).map((row) => item(row, label(row.description) || label(row.type),
        identity(row.name) ? { kind: "artifact", id: row.name } : undefined));
      break;
    case "Accounts & limits":
      entries = list((await get("/api/agent-accounts")).agents).map(account);
      break;
    case "Memory": {
      if (scope === "view") throw new Error("Memory scopes unavailable");
      const scopes = list((await get("/api/memory/claims/scopes")).scopes);
      let count = 0;
      entries = scopes.map((row) => {
        if (typeof row.claims !== "number" || !Number.isSafeInteger(row.claims) || row.claims < 0)
          throw new Error("Unknown memory count");
        count += row.claims;
        return item(row, row.claims === 1 ? "1 memory" : row.claims + " memories",
          row.project === null || identity(row.project) ? { kind: "memory", id: row.project } : undefined);
      });
      return { entries, count };
    }
    case "Plugins & Connectors": {
      if (scope === "view") throw new Error("Connectors unavailable");
      const plugins = list((await get("/api/plugins/installed")).plugins);
      const connectors = await get("/api/mcp-servers?scope=all");
      const servers = list(connectors.servers);
      entries = [
        ...plugins.map((row) => item(row, "Plugin")),
        ...servers.filter((row) => !row.plugin && !row.orphan).map((row) => item(row, "Connector")),
      ];
      if (list(connectors.unread ?? []).length) return { entries, count: entries.length, partial: true };
      break;
    }
    case "Spaces": {
      const { projects } = await readSpaces(read);
      entries = Array.from(projects, ([id, space]) => item({ name: space.name }, spaceCounts(space, ""),
        scope === "full" && identity(id) ? { kind: "space", id } : undefined));
      break;
    }
  }
  return { entries, count: entries.length };
}

const prose = (value: unknown) => typeof value === "string" ? value : "";
function date(value: unknown) {
  return typeof value === "number" && value > 0 && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString() : "";
}

function board(data: Data, subject: Extract<Subject, { kind: "space" }>): Reading {
  if (data.project !== subject.id || data.deletedAt) throw new Error("Space unavailable");
  const names = object(data.names ?? {});
  const chat = (id: string) => Object.hasOwn(names, id) ? label(names[id]) || id : id;
  const entries: Entry[] = [];
  const notes: string[] = [];
  function author(by: Data) {
    if (by.kind === "machine") return ["On " + (label(by.name) || "another machine"), label(by.who)].filter(Boolean).join(" · ");
    if (by.kind === "you") return "You";
    if (by.kind === "sync") return "Sync";
    if (by.kind === "keeper") return "Record keeper";
    if (by.kind === "filament") return ["Filament", label(by.name)].filter(Boolean).join(" · ");
    const owner = chat(label(by.chain));
    return [label(by.name), owner].filter(Boolean).join(" · ") || "Agent";
  }
  if (!subject.task) {
    for (const need of list(data.needs)) entries.push({
      name: ["Needs you", label(need.title), label(need.state)].filter(Boolean).join(" · "),
      detail: [need.machine && "On " + (label(object(need.machine).name) || "another machine"), prose(need.text), prose(need.why)].filter(Boolean).join("\n"),
    });
  }
  const columns = new Map([["planned", "Planned"], ["doing", "Doing"], ["waits", "Waits for you"], ["done", "Done"]]);
  const cards: Data[] = [];
  if (!subject.task) for (const source of [data.feeds, data.pulled]) {
    if (!source) continue;
    const feed = object(source);
    cards.push(...list(feed.tasks));
    for (const stat of list(feed.counts ?? [])) {
      if (stat.more || stat.error || stat.held) notes.push([label(stat.title), stat.more && count(stat.more) + " more",
        stat.error && "Unavailable", stat.held && "Waiting for approval"].filter(Boolean).join(" · "));
    }
  }
  if (cards.some((card) => !columns.has(label(card.column)))) notes.push("Some cards are unavailable.");
  const tasks = list(data.tasks);
  const selected = subject.task ? tasks.filter((t) => t.id === subject.task) : tasks;
  if (subject.task && selected.length !== 1) throw new Error("Task unavailable");
  if (selected.some((t) => !columns.has(label(t.column)) || !identity(t.id))) throw new Error("Unknown task");
  for (const [column, name] of columns) {
    for (const task of boardOrder(selected.filter((t) => t.column === column), column)) {
      const files = list(task.files ?? []).map((file) => label(file.name)).filter(Boolean);
      entries.push({
        name: [name, task.parked && "Parked", prose(task.title)].filter(Boolean).join(" · "),
        detail: [[task.id, chat(label(task.chain))].filter(Boolean).join(" · "), prose(task.line), ...files].filter(Boolean).join("\n"),
        subject: subject.task ? undefined : { ...subject, task: String(task.id) },
      });
    }
    for (const card of cards.filter((t) => t.column === column)) {
      entries.push({
        name: [name, label(card.keyWords), prose(card.task)].filter(Boolean).join(" · "),
        detail: [[label(card.title), label(card.state), card.held && "Waiting for approval", card.stale && "Out of date"]
          .filter(Boolean).join(" · "), prose(card.line)].filter(Boolean).join("\n"),
      });
    }
  }
  const log = list(data.log).filter((event) => !subject.task || event.task === subject.task).reverse();
  if (log.length) entries.push({ name: "What happened", detail: "" });
  for (const event of log) {
    const by = object(event.by);
    entries.push({
      name: [author(by), label(event.task), date(event.at)].filter(Boolean).join(" · "),
      detail: prose(event.text),
    });
  }
  const more = count(data.logMore);
  if (more) notes.push(more + " older entries across this Space are outside the activity shown here.");
  return { entries, partial: notes.join("\n") || undefined };
}

export async function readSubject(subject: Subject, scope: "full" | "view", read: Read,
  filter: Filter = { state: "standing", query: "" }): Promise<Reading> {
  if (scope !== "full" && subject.kind !== "artifact") throw new Error("Full access required");
  if (!(subject.kind === "memory" && subject.id === null) && !identity(subject.id)) throw new Error("Missing address");
  const id = encodeURIComponent(subject.id ?? "");
  if (subject.kind === "space") return board(await request(read, `/api/space/${id}`), subject);
  if (subject.kind === "skill") {
    const data = await request(read, `/api/skills/${id}`);
    if (data.name !== subject.id || data.there === false || typeof data.text !== "string") throw new Error("Skill unavailable");
    const entries: Entry[] = [{ name: "Instructions", detail: data.text }];
    for (const file of data.files && Array.isArray(data.files) ? data.files : []) {
      const name = typeof file === "string" ? label(file) : label(object(file).path);
      if (name) entries.push({ name, detail: typeof file !== "string" && object(file).dir ? "Folder" : "Skill file" });
    }
    return { entries, note: prose(data.description), partial: [
      data.cut && "Instructions shortened on the computer.", data.more && "More files in the skill folder.",
    ].filter(Boolean).join(" ") || undefined };
  }
  if (subject.kind === "memory") {
    const parts = [id ? "project=" + id : "", "state=" + filter.state, "limit=200",
      filter.query.trim() ? "q=" + encodeURIComponent(filter.query.trim()) : ""].filter(Boolean);
    const data = await request(read, `/api/memory/claims?${parts.join("&")}`);
    if (data.project !== subject.id || count(data.more) == null) throw new Error("Wrong memory scope");
    const entries = list(data.claims).map((row) => {
      const flags = Array.isArray(row.flags) ? row.flags.map(label).filter(Boolean) : [];
      return {
        name: [label(row.id), label(row.kind), label(row.status), label(row.trust),
          typeof row.sure === "number" && Math.round(100 * row.sure) + "%"].filter(Boolean).join(" · "),
        detail: [prose(row.text), ...flags].filter(Boolean).join("\n"),
      };
    });
    return { entries, partial: data.more ? data.more + " more. Refine your search to narrow the list." : undefined };
  }
  const path = `/api/artifacts/${id}` as const;
  if (subject.version !== undefined) {
    if (!count(subject.version)) throw new Error("Invalid version");
    const data = await request(read, `${path}/text?v=${subject.version}`);
    if (data.v !== subject.version || typeof data.markdown !== "string") throw new Error("Version unavailable");
    return { entries: [{ name: "Version " + subject.version, detail: data.markdown }] };
  }
  const data = await request(read, path);
  if (data.name !== subject.id) throw new Error("Wrong artifact");
  const readable = data.type === "doc" || data.type === "slides";
  const entries = list(data.versions).reverse().map((row) => {
    const version = count(row.v);
    if (!version) throw new Error("Version unavailable");
    return {
      name: "Version " + version,
      detail: [date(row.at), label(row.model), count(row.files) != null && row.files + " files",
        count(row.bytes) != null && Number(row.bytes).toLocaleString() + " bytes"].filter(Boolean).join(" · "),
      subject: readable ? { ...subject, version } : undefined,
    };
  });
  return { entries, note: [prose(data.description), !readable && "Open the interactive artifact on desktop."].filter(Boolean).join("\n") };
}
