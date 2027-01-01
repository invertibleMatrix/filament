// What the made-up machines' lists hold as one types, and what a new chat there starts from.
import type { Row } from "../store/disk";

const FILES = ["src/game/fire.js", "src/game/stick.js", "src/game/player.js", "src/ui/hud.css", "src/ui/menu.js", "docs/PLAN.md", "docs/Release notes.md", "package.json"];
const GROUPS = [
  { title: "Session", commands: [["/btw <question>", "A question beside the work: it goes on meanwhile"], ["/status", "How this chat stands"], ["/cost", "What this chat cost so far"], ["/help", "Every command, in groups"], ["/settings", "This chat's settings"]] },
  { title: "Work", commands: [["/plan <words>", "Plan it whole first, and wait for your yes"], ["/craft <words>", "Work it out with care"], ["/subagent <task>", "Give a task to an agent of its own"], ["/goal <words>", "Work in rounds until it holds"], ["/steer-fork <message>", "Weigh a message aside before the agent reads it"]] },
  { title: "Context", commands: [["/compaction", ""], ["/compact", ""], ["/autofit", ""], ["/autocompact", ""]] },
].map(({ title, commands }) => ({ title, commands: commands.map(([command, summary]) => ({ command, summary })) }));
const SKILLS = [["frontend-design", "Pages that look designed, not generated", true], ["release-notes", "Writes what changed for the people who use it", true], ["pixel-art", "Sprites and tiles at their own size", false], ["playtest", "Plays the game in a browser and says what felt wrong", false]] as const;
const inOrder = (word: string, q: string) => [...q].every(((at) => (letter: string) => (at = word.indexOf(letter, at) + 1) > 0)(0));

/** What a machine answers of these; undefined for what is none of them. */
export function sampleTyped(path: string, rows: readonly Row[]): unknown {
  const at = new URL(path, "https://c");
  const q = (at.searchParams.get("q") ?? "").toLowerCase();
  if (at.pathname === "/api/commands") return { groups: GROUPS };
  if (at.pathname === "/api/skills") return { skills: SKILLS.map(([name, description, on]) => ({ name, description, on: { on } })), plugins: [{ name: "figma", title: "Figma", on: true, skills: ["figma:read-design"] }] };
  if (at.pathname === "/api/files/mentions") {
    const under = /^(.*\/)([^/]*)$/.exec(q);
    const dirs = [...new Set(FILES.filter((file) => file.includes("/")).map((file) => file.slice(0, file.lastIndexOf("/") + 1)))];
    if (under) return { under: under[1], files: FILES.filter((file) => file.toLowerCase().startsWith(under[1]!) && inOrder(file.slice(under[1]!.length).toLowerCase(), under[2]!)).map((file) => ({ path: file, name: file.split("/").pop() })), folders: [] };
    return { files: FILES.filter((file) => inOrder(file.toLowerCase(), q)).map((file) => ({ path: file, name: file.split("/").pop() })), folders: dirs.filter((dir) => inOrder(dir, q)).map((dir) => ({ path: dir, name: dir.slice(0, -1).split("/").pop() })) };
  }
  if (at.pathname === "/api/lsp/symbols") return { symbols: [{ name: "fireStick", kind: "function", path: "src/game/fire.js", line: 12, end: 48 }, { name: "FireButton", kind: "class", path: "src/ui/menu.js", line: 4, end: 90 }].filter(({ name }) => inOrder(name.toLowerCase(), q)) };
  if (at.pathname === "/api/memory/sessions" && at.searchParams.get("limit") === "20")
    return { sessions: rows.filter((row) => row.id.startsWith("chat:") && String(row.title).toLowerCase().includes(q)).slice(0, 20).map((row) => ({ id: row.chain, title: row.title })) };
  if (at.pathname === "/api/git/places/new") return { ok: true, name: at.searchParams.get("name"), branch: at.searchParams.get("name"), folder: `${at.searchParams.get("cwd")}-${at.searchParams.get("name")}`, from: { branch: "main", head: "4f2c9ae" }, uncommitted: 2, here: at.searchParams.get("cwd") };
  return undefined;
}
