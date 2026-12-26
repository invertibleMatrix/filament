import type { Device, FilamentTransport, Request } from "../../../modules/filament-transport";
import type { Grant } from "./steer";
import { record, sessionPath } from "../../model/session";
import { catalogue, object, settings, words, type Catalogue, type Change } from "../../model/choices";

export type Destination = Grant & { native: FilamentTransport; device: Device; chain: string };
let sequence = 0;

function optionsKey(c: Catalogue) {
  return JSON.stringify([c.locked, c.cards.map(({ tag, name, meta, models, efforts }) => [tag, name, meta, models, efforts]),
    [...c.families], c.rows, c.logins.map(({ upstream, account, priority }) =>
      [upstream, object(account).identity, object(object(priority).policy).order])]);
}

export function controls({ native, device, chain, editor, grant }: Destination) {
  const api = sessionPath(chain);
  const active = () => !editor.signal.aborted && editor.writer.owns(grant, device, chain) && editor.writer.canSend(grant);
  let busy = false;
  async function query(req: Request, signal?: AbortSignal) {
    if (!active() || signal?.aborted) throw new Error("Lost control");
    const id = "controls-" + ++sequence;
    const cancel = () => native.cancel(id);
    editor.signal.addEventListener("abort", cancel);
    signal?.addEventListener("abort", cancel);
    try {
      const result = await native.request(device.handle, id, req);
      if (result.status >= 400 && result.status < 500) throw new Error("Refused");
      if (!active() || signal?.aborted || result.status !== 200 || result.body.length > 4 * 1024 * 1024)
        throw new Error("Unavailable");
      return record(JSON.parse(result.body));
    } finally {
      editor.signal.removeEventListener("abort", cancel);
      signal?.removeEventListener("abort", cancel);
    }
  }
  const read = (path: Request["path"], signal?: AbortSignal) =>
    query({ method: "GET", path, tab: grant.tab }, signal);

  async function choices(signal: AbortSignal) {
    const [models, state, agents, accounts] = await Promise.all([
      read("/api/models?all=1", signal), read("/api/state", signal),
      read("/api/agents", signal), read("/api/agent-accounts", signal),
    ]);
    return catalogue(models, state, agents, accounts);
  }

  async function load(signal: AbortSignal) {
    const [result, changes, status] = await Promise.all([
      read(`${api}/settings?speed=1`, signal), read(`${api}/switch`, signal), read(`${api}/live-state`, signal),
    ]);
    if (status.archived !== false || changes.switch === undefined) throw new Error("Unavailable");
    const live = status.live === null ? "" : words(record(status.live).requestId);
    if (status.live !== null && !live) throw new Error("Unavailable");
    const saved = settings(result, chain);
    const sw = object(changes.switch);
    const pending = object(sw.pending);
    return {
      settings: saved, live, on: words(object(sw.on).name), pending,
      moving: words(object(sw.moving).name), owed: words(object(sw.owed).name),
      key: JSON.stringify([result.hash, saved.resetMode, saved.sources, result.readOnlyPinned, live, sw]),
    };
  }

  async function place(signal: AbortSignal) {
    const head = await read(`${api}/transcript?work=held&limit=1`, signal);
    if (head.chainId !== chain || head.away || head.remote || !words(head.cwd)) return;
    const cwd = words(head.cwd);
    const here = await read(`/api/git/place?cwd=${encodeURIComponent(cwd)}&chain=${encodeURIComponent(chain)}`, signal);
    if (!here.ok) return { cwd };
    const diff = object(here.sinceBase);
    return { cwd, branch: words(here.branch) || words(here.head).slice(0, 10),
      worktree: !!here.worktree, base: words(here.base),
      files: Number(diff.files) || 0, added: Number(diff.added) || 0, removed: Number(diff.removed) || 0 };
  }

  async function apply(seen: Awaited<ReturnType<typeof load>>, choice: Change | "step" | "next", signal: AbortSignal,
    catalog?: Catalogue) {
    if (busy || !active() || signal.aborted) return "blocked";
    busy = true;
    let posted = false;
    try {
      const mode = typeof choice !== "string" && (!!choice.patch?.loop || !!choice.unset?.includes("loop.permissions"));
      if (typeof choice !== "string" && choice.unset?.includes("loop.permissions") && !seen.settings.resetMode) return "blocked";
      if (mode && seen.settings.pinned) return "blocked";
      if (catalog && optionsKey(await choices(signal)) !== optionsKey(catalog)) return "changed";
      if (signal.aborted || !active() || !await editor.verify(mode)) return "blocked";
      const fresh = await load(signal);
      if (fresh.key !== seen.key || fresh.moving || fresh.owed) return "changed";
      if (mode) {
        const asks = await read(`${api}/asks`, signal);
        if (asks.chainId !== chain || !Array.isArray(asks.asks) || asks.asks.length) return "blocked";
      }
      await editor.writer.verify(grant);
      if (signal.aborted || !active()) return "blocked";
      let request: Request;
      if (typeof choice === "string") {
        const p = fresh.pending;
        if (!fresh.live || !Number.isSafeInteger(p.id) || p.asks !== true ||
            (choice === "step" && (p.problem || p.stays || p.cannot))) return "blocked";
        request = { method: "writerPost", path: `${api}/switch` as const, tab: grant.tab, body: JSON.stringify({ id: p.id, when: choice }) };
      } else {
        if (!choice.patch && !choice.unset?.length) return "blocked";
        request = { method: "writerPatch", path: `${api}/settings` as const, tab: grant.tab, body: JSON.stringify(choice) };
      }
      posted = true;
      const result = await query(request, signal);
      return result.ok === true ? "saved" : "unknown";
    } catch (e) {
      return !posted || (e instanceof Error && e.message === "Refused") ? "blocked" : "unknown";
    } finally {
      busy = false;
    }
  }

  return { load, choices, place, apply };
}

export type Controls = ReturnType<typeof controls>;
export type Snapshot = Awaited<ReturnType<Controls["load"]>>;
