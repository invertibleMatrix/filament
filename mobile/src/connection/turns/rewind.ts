import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import { record, sessionPath } from "../../model/session";
import { inspector, rows, words } from "../inspection";
import { person } from "../replay/history";
import type { Grant } from "./steer";

type Target = Grant & { native: FilamentTransport; device: Device; version: number };
type Choice = "conversation" | "both" | "files";
type Entry = { n: number; id: number; text: string };
export type Review = {
  title: string; lines: string[]; choices: Choice[]; item: Entry; hash: string; key: string;
};
type Standing = { title: string; key: string; turn: number; what: Choice };
export type List = { items: Entry[]; partial: boolean; undo?: Standing };
const valid = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0;
const actions = { changed: "Restore previous contents", restored: "Bring back", deleted: "Delete", renamed: "Rename back" };
function label(value: unknown) {
  const s = words(value);
  if (!s || /[\p{Cc}\p{Cf}]/u.test(s)) throw new Error("Unclear path");
  return s;
}

function preview(item: Entry, data: Record<string, unknown>): Review {
  const { turn, hash, blocked, busy, asking } = data;
  const convo = record(data.conversation);
  if (turn !== item.n || typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash) ||
      convo.from !== turn || !valid(convo.to) || convo.to < turn || !valid(convo.turns)) throw new Error("Invalid preview");
  const files = rows(data.files);
  const lines: string[] = [];
  if (data.folder) lines.push(label(data.folder));
  if (busy || blocked) lines.push(words(busy) || words(blocked) || "Files unavailable.");
  if (asking) lines.push("A question is waiting. Answer it before rewinding.");
  if (files.some((f) => f.via === "command"))
    lines.push("Changes inferred from commands can include edits by you or another chat.");
  for (const file of files) {
    const key = words(file.kind);
    if (!Object.prototype.hasOwnProperty.call(actions, key) || (file.via && file.via !== "command")) throw new Error("Unknown file change");
    const path = file.oldPath ? label(file.path) + (key === "renamed" ? " → " : " · previous name ") + label(file.oldPath) : label(file.path);
    lines.push(actions[key as keyof typeof actions] + (file.via ? " · inferred from command" : "") + "\n" + label(file.place) + "\n" + path);
  }
  for (const file of [...rows(data.left), ...rows(data.cannot)])
    lines.push(["Keep unchanged", label(file.place), label(file.path), words(file.why) || "Later or shared edits"].join("\n"));
  if (!Array.isArray(data.outside)) throw new Error("Incomplete preview");
  for (const path of data.outside) lines.push("Outside Git · " + label(path));
  for (const err of rows(data.errors)) lines.push([words(err.place), words(err.error) || "File check failed"].join("\n"));
  const choices: Choice[] = [];
  if (!busy && !asking) {
    choices.push("conversation");
    if (!blocked && files.length) choices.push("both", "files");
  }
  const title = (turn === convo.to ? "Turn " + turn : "Turns " + turn + "–" + convo.to) + " · " + files.length + " file changes";
  return { item, title, lines, choices, hash, key: JSON.stringify([item, title, lines, choices, hash]) };
}

let sequence = 0;
export function rewind({ editor, grant, native, device, version }: Target, signal: AbortSignal) {
  const chain = grant.chainId;
  const path = sessionPath(chain);
  const api = inspector({ native, device, tab: grant.tab }, { sessionId: chain, machineId: device.machineId, tool: "Overview", version }, signal);
  const active = () => !signal.aborted && !editor.signal.aborted && editor.writer.owns(grant, device, chain) && editor.writer.canSend(grant);
  let sent = false;
  async function load(): Promise<List> {
    if (!active() || !await editor.verify(true)) throw new Error("Control required");
    let tr;
    for (const limit of [40, 5, 1]) {
      try {
        tr = await api.get(`${path}/transcript?work=held&limit=${limit}`);
        break;
      } catch (e) {
        if (!(e && typeof e === "object" && "code" in e && e.code === "overflow")) throw e;
      }
    }
    if (!tr || tr.chainId !== chain || "remote" in tr || tr.away || tr.live !== null || tr.paused !== null || !active())
      throw new Error("Chat unavailable");
    const turns = rows(tr.turns);
    const items: Entry[] = [];
    for (const t of turns.reverse()) {
      if (!valid(t.n) || !valid(t.turnId) || t.open || t.command || t.rewound) continue;
      const text = person(t, true);
      if (text.trim()) items.push({ n: t.n, id: t.turnId, text });
    }
    const result: List = { items, partial: tr.total !== turns.length };
    if (tr.rewind) {
      const { turn, what, files } = record(tr.rewind);
      if (valid(turn) && (what === "both" || what === "files" || what === "conversation") && Number.isSafeInteger(files)) {
        result.undo = { turn, what, key: JSON.stringify(tr.rewind),
          title: "Undo latest rewind · turn " + turn + " · " + what + " · " + files + " files" };
      }
    }
    return result;
  }
  async function review(item: Entry) {
    if (!active() || !valid(item.n)) throw new Error("Chat unavailable");
    return preview(item, await api.get(`${path}/rewind?turn=${item.n}`));
  }
  async function apply(seen: Review | Standing, what: Choice | "undo") {
    if (sent || !active()) return "blocked";
    sent = true;
    let posted = false;
    const id = "rewind-" + ++sequence;
    const cancel = () => native.cancel(id);
    try {
      const current = await load();
      let turn, mode, body;
      if ("item" in seen) {
        const entry = current.items.find((t) => t.id === seen.item.id && t.n === seen.item.n);
        if (!entry || what === "undo" || !seen.choices.includes(what) || (await review(entry)).key !== seen.key) return "changed";
        turn = entry.n;
        mode = what;
        body = { turn, what, hash: seen.hash };
      } else {
        if (what !== "undo" || current.undo?.key !== seen.key) return "changed";
        turn = seen.turn;
        mode = seen.what;
        body = {};
      }
      await editor.writer.verify(grant);
      const asks = await api.get(`${path}/asks`);
      if (asks.chainId !== chain || rows(asks.asks).length || !active()) return "blocked";
      // Undo always targets the latest rewind. Read it last to catch a replacement during the other checks.
      if (!("item" in seen)) {
        const latest = await api.head();
        if (!active() || latest.live !== null || latest.paused !== null || JSON.stringify(latest.rewind) !== seen.key)
          return "changed";
      }
      signal.addEventListener("abort", cancel);
      editor.signal.addEventListener("abort", cancel);
      posted = true;
      const reply = await native.request(device.handle, id, {
        method: "writerPost", tab: grant.tab, body: JSON.stringify(body),
        path: what === "undo" ? `${path}/rewind/undo` as const : `${path}/rewind` as const,
      });
      if (reply.status === 409) return "changed";
      if (reply.status === 403) return "blocked";
      const result = record(JSON.parse(reply.body));
      if (reply.status !== 200 || result.ok !== true || result.turn !== turn || result.what !== mode) return "unknown";
      if (what !== "undo" && what !== "conversation" && (rows(result.left).length || rows(result.errors).length)) return "partial";
      return "done";
    } catch {
      return posted ? "unknown" : "blocked";
    } finally {
      signal.removeEventListener("abort", cancel);
      editor.signal.removeEventListener("abort", cancel);
    }
  }
  return { load, review, apply };
}
