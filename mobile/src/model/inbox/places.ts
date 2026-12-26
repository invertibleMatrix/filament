import type { Reply, Request } from "../../../modules/filament-transport";
import type { InboxChat } from "./read";

type Place = Record<string, unknown>;
export type Folders = Map<string, Place>;
type Mark = { text: string } | null;
const { whereLine, apartMark }: {
  whereLine(row: InboxChat, place: (folder: string) => Place | undefined, options: { lead: boolean }): Mark;
  apartMark(place?: Place): Mark;
} = require("../../../../src/ui/harness/lib/labels.js");

export function folder(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 1024 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

// One bounded batch per directory refresh, with active folders first. Unknown paths have no badge.
export async function readFolders(get: (path: Request["path"]) => Promise<Reply>, recent: InboxChat[]) {
  const result: Folders = new Map();
  const local = recent.filter((c) => !c.away && !c.runsOn && !c.shelved);
  const ordered = local.filter((c) => c.group === "works" || c.group === "needs");
  const wanted = new Set<string>();
  let path: Request["path"] = "/api/git/where?apart=1";
  for (const row of [...ordered, ...local]) {
    for (const cwd of [row.cwd, ...(row.places ?? [])]) {
      if (!folder(cwd) || wanted.has(cwd)) continue;
      const part = "&cwd=" + encodeURIComponent(cwd);
      if (path.length + part.length > 6000) continue;
      wanted.add(cwd);
      path = `${path}${part}`;
      if (wanted.size === 20) break;
    }
    if (wanted.size === 20) break;
  }
  if (!wanted.size) return result;
  const reply = await get(path);
  if (reply.status !== 200) return result;
  const places = JSON.parse(reply.body)?.places;
  if (!places || typeof places !== "object" || Array.isArray(places)) return result;
  for (const cwd of wanted) {
    const p = places[cwd];
    if (!Object.hasOwn(places, cwd) || p?.ok !== true || !folder(p.place) ||
        [p.branch, p.head, p.main, p.base].some((value) => value != null && value !== "" && !folder(value))) continue;
    result.set(cwd, { ok: true, place: p.place, main: p.main, branch: p.branch, head: p.head, base: p.base,
      worktree: p.worktree === true, onBase: p.onBase === true,
      ahead: Number.isSafeInteger(p.ahead) && p.ahead > 0 ? p.ahead : 0,
      uncommitted: { files: Number.isSafeInteger(p.uncommitted?.files) && p.uncommitted.files > 0 ? p.uncommitted.files : 0 },
    });
  }
  return result;
}

export function located(chat: InboxChat, folders?: Folders): InboxChat {
  if (!folders?.size || chat.away || chat.runsOn || chat.shelved) return chat;
  const apart = chat.cwd ? apartMark(folders.get(chat.cwd)) : null;
  const where = whereLine(chat, (cwd) => folders.get(cwd), { lead: !!apart });
  const location = [where?.text, apart?.text].filter(Boolean).join(" · ");
  return location ? { ...chat, location } : chat;
}
