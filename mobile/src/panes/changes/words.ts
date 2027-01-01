// What is said of a chat's changes where they are opened from.
import { linesWords } from "../../../../src/ui/harness/panes/changes-places.js";
import type { Beside } from "../../chat/beside";

export function changesSub({ agents, place }: Pick<Beside, "agents" | "place">): string {
  const waits = ((agents?.subagents ?? []) as any[]).reduce((n, { status, rebaseDue, work }) => n + (status !== "running" && !rebaseDue ? Number(work?.pending) || 0 : 0), 0);
  const u = place?.ok ? place.uncommitted : null;
  const said = [waits ? `${waits} file${waits === 1 ? "" : "s"} wait${waits === 1 ? "s" : ""} for your Apply` : "", u?.files ? [`${u.files} uncommitted`, linesWords(u.added, u.removed)].filter(Boolean).join(" · ") : ""].filter(Boolean);
  return said.join(" · ") || (place && !place.ok ? "Not read by git" : u ? "Nothing uncommitted" : "What its agents wrote, file by file");
}
