// @ts-check
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { listOf } from "./library.js";

export const REPOSITORIES_USAGE = "repositories [list|save|preview|status|archive|restore|recover|discard] [--folder <path>]";
export const REPOSITORIES_HELP = [
  "list shows saved member IDs, local branches, suggestions and the project revision.",
  "save --revision <revision> --folders <JSON array> replaces the project list. Optional --excluded <JSON array> replaces hidden suggestions.",
  "preview --revision <revision> --repositories <id,id> --branch <name> checks the selected members. Optional --bases <JSON object> maps member IDs to local branches.",
  "Use the same folder, model and selection with filament chat, the free branch name and --preview <digest>. Uncommitted files stay in the originals.",
  "status shows setup progress, errors and the next available action. Use archive|restore|recover <set-id> --version <version> to take that action.",
  "Archive child sets first. Restoring a thread, fork or flow set also restores any archived parents.",
  "After deleting a child chat, restore its set first. Where offered, discard <set-id> --version <version> permanently removes its clean worktrees and branches without new commits.",
  "If a deleted chat left a builder copy, save its changes elsewhere and clean it before using discard.",
  "Use --json for the full result. Where the app requires a press, make the change in Start or Space.",
].join("\n");

/** @param {Record<string, string | true>} flags @param {string} name */
function required(flags, name) {
  const value = flagValue(flags, name).trim();
  if (!value) throw new CliError("Supply --" + name + ". See filament repositories --help.", EXIT.usage);
  return value;
}

/** @param {Record<string, string | true>} flags @param {string} name */
function parsed(flags, name) {
  const text = required(flags, name);
  try { return JSON.parse(text); } catch {
    throw new CliError("--" + name + " needs valid JSON.", EXIT.usage);
  }
}

/** @param {Record<string, string | true>} flags */
function selection(flags) {
  const name = required(flags, "branch");
  const revision = required(flags, "revision");
  const ids = listOf(required(flags, "repositories"));
  const bases = "bases" in flags ? parsed(flags, "bases") : {};
  if (!ids.length || !bases || typeof bases !== "object" || Array.isArray(bases) ||
      Object.entries(bases).some(([id, branch]) => !ids.includes(id) || typeof branch !== "string" || !branch)) {
    throw new CliError("Choose repository IDs and map only those IDs to branch names in --bases.", EXIT.usage);
  }
  return { name, repositories: { revision, ids, bases } };
}

/** Never drop a partial selection and start in the source folder.
 * @param {Record<string, string | true>} flags */
export function chatWorktree(flags) {
  if (!["branch", "repositories", "revision", "bases", "preview"].some((k) => k in flags)) return null;
  if ("chat" in flags) throw new CliError("Choose repositories when starting a new chat.", EXIT.usage);
  return { ...selection(flags), preview: required(flags, "preview") };
}

export const CHECKOUT_WAIT = 60 * 60 * 1000;

/** @param {any} client @param {import("./commands.js").Run} r @param {string} cwd */
export async function runRepositories(client, r, cwd) {
  const { flags, words } = r;
  const [sub = "list", id] = words;
  const query = "?cwd=" + encodeURIComponent(cwd);
  const route = "/git/repositories";
  const sets = "/git/worktree-sets";
  const wait = { timeoutMs: CHECKOUT_WAIT, signal: r.signal };
  const manage = ["archive", "restore", "recover", "discard"].includes(sub);
  if (words.length > (manage ? 2 : 1)) throw new CliError(REPOSITORIES_USAGE, EXIT.usage);
  if (sub === "save") {
    const revision = required(flags, "revision");
    const folders = parsed(flags, "folders");
    const excluded = "excluded" in flags ? parsed(flags, "excluded") : (await client.get(route + query)).excluded;
    const json = await client.post(route, { cwd, revision, folders, excluded }, wait);
    return { json, lines: ["Saved " + json.members.length + " repositories. Revision " + json.revision] };
  }
  if (sub === "preview") {
    const body = { cwd, model: flagValue(flags, "model"), ...selection(flags) };
    const json = await client.post(route + "/preview", body, wait);
    const lines = json.members.map((/** @type {any} */ m) =>
      m.folder + " (" + (m.from || "HEAD") + " @" + m.base.slice(0, 10) + ") → " + m.dest +
      (m.uncommitted ? " · " + m.uncommitted + " uncommitted, left in place" : "") + (m.conflict ? " · name taken" : ""));
    lines.push("Use --branch " + json.name + " --preview " + json.preview);
    return { json, lines };
  }
  if (sub === "status") {
    const json = await client.get(sets + query + "&details=1", wait);
    const lines = json.sets.flatMap((/** @type {any} */ s) => [
      s.branch + " · " + s.phase + " · " + s.root + (s.action ? " · " + s.action + " " + s.id + " --version " + s.version : ""),
      ...(s.discardable ? ["  Remove worktrees and branches permanently with discard " + s.id + " --version " + s.version] : []),
      ...(s.error ? [s.error] : []),
      ...s.members.map((/** @type {any} */ m) => "  " + m.state + " " + m.dest + (m.error ? " · " + m.error : "")),
    ]);
    return { json, lines: lines.length ? lines : ["No coordinated worktrees."] };
  }
  if (manage) {
    const version = Number(required(flags, "version"));
    if (!id || !Number.isSafeInteger(version) || version < 1) throw new CliError("Supply the set ID and version from repositories status.", EXIT.usage);
    const json = await client.post(sets, { cwd, id, version, action: sub }, wait);
    return { json, lines: ["Finished " + sub + " for " + id + "."] };
  }
  if (sub !== "list") throw new CliError(REPOSITORIES_USAGE, EXIT.usage);
  const json = await client.get(route + query + "&details=1", wait);
  return { json, lines: [
    "Revision " + json.revision,
    ...json.members.map((/** @type {any} */ m) => m.id + " · " + m.folder + " · " + (m.error || m.branches.join(", ") || m.head)),
    ...json.suggestions.map((/** @type {any} */ s) => "Suggested " + s.folder + (s.workspace ? " by " + s.workspace : "")),
    ...json.excluded.map((/** @type {string} */ path) => "Hidden " + path),
    ...json.warnings, ...(json.truncated ? ["Only some suggestions are shown."] : []),
  ] };
}
