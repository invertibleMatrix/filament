import { uuid } from "expo";
import { awayOf, chatKey, idOf, machineIdOf } from "../../../src/ui/rules/family.js";

import type { Device, FilamentTransport, Request } from "../../modules/filament-transport";
import type { InboxChat } from "../model/inbox/read";
import { record } from "../model/session";
import { deviceAccess } from "./protocol";
import type { Grant } from "./turns/steer";

type Source = {
  native: FilamentTransport; device: Device; chat: InboxChat; tab: string; signal: AbortSignal; mine?: Grant;
};
export type Place = { id: string; name: string };
export type Options = { folder?: string; branch?: string; way?: "in" | "beside" | "copy"; take?: string[] };
type Data = Record<string, unknown>;
type Trip = { id: string; other: Place; here: boolean };
type Choice = "go" | "again" | "cancel";
export type Stage = ReturnType<typeof describe>;
type Line = { head: string; sub: string };
type Shared = {
  isUnderWay(move: Data): boolean;
  commitWords(move: Data): string;
  readingWords(move: Data): string;
  startWords(move: Data): string;
  turnsWords(move: Data): string;
  newBranchWords(branch: { name: string; on: string | null }): string;
  moveCardOf(move: Data): { words: string; acts: string[] } | null;
  sheetWords(move: Data): {
    goes: Line[]; stays: Line[]; both: { head: string; files: { name: string; sub: string }[]; more: number } | null;
    folders: { path: string; name: string; sub: string; none: boolean }[]; foldersMore: number; ignoredMore: string;
  };
  waysWords(move: Data): { head: string; ways: { way: Options["way"]; name: string; sub: string; on: boolean; off: boolean }[] } | null;
};

function shared(): Shared {
  return require("../../../src/ui/harness/lib/move-on.js");
}
class Missing extends Error {}
class Changed extends Error {}
let sequence = 0;

function list(value: unknown) {
  if (!Array.isArray(value)) throw new Error("Move details unavailable");
  return value.map(record);
}

function machine(value: unknown): Place {
  const row = record(value);
  const id = machineIdOf(row.id);
  if (!id || typeof row.name !== "string" || !row.name.trim()) throw new Error("Machine unavailable");
  return { id, name: row.name };
}

function identify(row: Data, chain: string, host: string): Trip {
  const here = row.here === true;
  const id = row.transfer;
  const other = machine(here ? row.of : row.to);
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id) || row.chat !== chain ||
      other.id === host || (here && machineIdOf(record(row.to).id) !== host)) throw new Error("Wrong move");
  return { id, other, here };
}

function details(row: Data, chain: string) {
  const { sheetWords, waysWords, turnsWords, commitWords, startWords, newBranchWords } = shared();
  const sheet = record(row.sheet);
  const blockers = list(sheet.blockers).map((r) => String(r.words || "Cannot move this chat"));
  const notes = list(sheet.notes).map((r) => String(r.words || ""));
  if (!sheet.there) {
    if (!blockers.length) throw new Error("No destination");
    return { blockers, notes };
  }
  const folder = record(sheet.there).folder;
  const chats = list(sheet.chats);
  if (typeof folder !== "string" || !folder.trim() || !chats.some((c) => c.id === chain) ||
      chats.some((c) => !idOf(c.id)) || (!blockers.length && (typeof row.print !== "string" || !row.print)))
    throw new Error("Invalid preview");
  const words = sheetWords(row);
  return {
    blockers, notes,
    review: {
      folder, clone: sheet.clone ? String(record(sheet.clone).folder || "") : "", chats: chats.map((c) => String(c.title || c.id)), words, ways: waysWords(row),
      branch: !!sheet.branch, summary: !!(sheet.leaving && record(sheet.leaving).summary),
      changes: [turnsWords(row), commitWords(row), startWords(row),
        sheet.branch && record(sheet.branch).name ? newBranchWords({
          name: String(record(sheet.branch).name), on: String(record(sheet.branch).on || "") || null,
        }) : ""].filter(Boolean),
    },
  };
}

function describe(row: Data, trip: Trip, chain: string) {
  const { moveCardOf, readingWords, isUnderWay } = shared();
  const state = String(row.state);
  const card = moveCardOf(row);
  const sheet = state === "asked" ? details(row, chain) : undefined;
  const error = row.error && record(row.error);
  const status = state === "look" ? readingWords(row) : state === "done" ? "Move complete."
    : state === "cancelled" ? "Move cancelled." : card?.words || String(error && record(error).words || row.words || "");
  return {
    trip, state, status, sheet, print: row.print,
    fingerprint: JSON.stringify([row.transfer, row.print, row.state, row.given, row.sheet, trip]),
    poll: state === "look" || isUnderWay(row),
    canMove: !!sheet?.review && !sheet.blockers.length && !row.given,
    canCancel: !row.given && !["giving", "given", "done", "cancelled"].includes(state) &&
      (state === "asked" || state === "look" || !!card?.acts.includes("cancel")),
    canResume: !!card?.acts.includes("again"),
  };
}

export function transfer({ native, device, chat, tab, signal, mine }: Source) {
  const chain = idOf(chat.there.chain);
  const host = device.machineId;
  const here = !!chat.away;
  let current: Stage | undefined;
  let destinations: Place[] = [];
  let busy = false;
  let uncertain = false;
  let trip: Trip | undefined;
  let previewOnly = false;

  function check() {
    if (signal.aborted || chat.machine.id !== host || chat.machine.scope !== "full" || chat.machine.status !== "online" ||
        !chain || chat.key !== chatKey(host, chain) || chat.history || chat.shelved || chat.runsOn || chat.aside)
      throw new Error("Chat unavailable");
  }

  async function request(path: Request["path"], body?: object) {
    check();
    const id = "move-chat-" + ++sequence;
    const stop = () => native.cancel(id);
    signal.addEventListener("abort", stop);
    try {
      const result = await native.request(device.handle, id, {
        method: body ? "POST" : "GET", path, tab, ...(body && { body: JSON.stringify(body) }),
      });
      check();
      if (result.status === 404) throw new Missing();
      if (result.status === 409 && path.endsWith("/go") && record(JSON.parse(result.body)).changed === true)
        throw new Changed();
      if (result.status !== 200 || result.body.length > 4 * 1024 * 1024) throw new Error("Move unavailable");
      return result;
    } finally { signal.removeEventListener("abort", stop); }
  }
  async function read(path: Request["path"], body?: object) {
    return record(JSON.parse((await request(path, body)).body));
  }
  async function access() {
    const verified = deviceAccess(await request("/api/remote/me"), device);
    if (!verified.canApprove || !verified.flags.has("move")) throw new Error("Move unavailable");
  }
  async function owner() {
    await access();
    const rows = list((await read(`/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chain)}`)).sessions);
    const row = rows[0];
    if (rows.length !== 1 || row.id !== chain || row.archived || row.there || row.threadOf || row.threadUnder ||
        row.fromAgents || row.moveWaits || row.kind === "team") throw new Error("Owner changed");
    if (here) {
      const away = awayOf(row.away);
      if (away?.standing !== "given" || chat.away?.standing !== "given" ||
          away.to.id !== chat.away.to.id || away.at !== chat.away.at) throw new Error("Away copy changed");
    } else {
      if (row.away || !mine || mine.grant.tab !== tab || !await mine.editor.verify(true)) throw new Error("Control lost");
      const { editor, grant } = mine;
      await editor.writer.verify(grant);
      if (editor.signal.aborted || !editor.writer.owns(grant, device, chain) || !editor.writer.canSend(grant))
        throw new Error("Control lost");
    }
  }
  async function serial<T>(work: () => Promise<T>) {
    if (busy) throw new Error("Move pending");
    busy = true;
    try { return await work(); } finally { busy = false; }
  }
  function accepted(row: Data, expected: Trip) {
    const actual = identify(row, chain, host);
    if (expected.id !== actual.id || actual.here !== expected.here || actual.other.id !== expected.other.id)
      throw new Error("Move changed");
    if (shared().isUnderWay(row) || row.given || row.state === "done" || row.state === "cancelled") previewOnly = false;
    return describe(row, actual, chain);
  }
  async function snapshot(expected: Trip) {
    try {
      return accepted(await read(`/api/moves/${expected.id}`), expected);
    } catch (error) {
      if (!(error instanceof Missing) || !expected.here || !current?.poll || current.state === "look") throw error;
      const rows = list((await read(`/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chain)}`)).sessions);
      const now = rows[0];
      if (rows.length !== 1 || now.id !== chain || now.archived || now.away || now.there) throw error;
      const done = describe({ state: "done", here: true, of: expected.other, transfer: expected.id }, expected, chain);
      return { ...done, status: "The chat is now on this computer." };
    }
  }
  async function active() {
    const moves = list((await read("/api/moves")).moves).filter((m) =>
      (m.chat === chain || (Array.isArray(m.chats) && m.chats.includes(chain))) && shared().isUnderWay(m));
    if (moves.length > 1) throw new Error("Check moves on the computer");
    return moves.length ? identify(moves[0], chain, host) : undefined;
  }
  return {
    dismiss() {
      if (!trip || uncertain || !previewOnly) return;
      previewOnly = false;
      void native.request(device.handle, "move-dismiss-" + ++sequence, {
        method: "POST", path: `/api/moves/${trip.id}/cancel`, tab, body: "{}",
      }).catch(() => {});
    },
    start: () => serial(async () => {
      await access();
      trip = await active();
      if (trip) return { stage: current = await snapshot(trip) };
      if (chat.away?.standing === "held") throw new Error("Move status unavailable");
      destinations = list((await read("/api/moves/places")).machines).map(machine)
        .filter((p) => p.id !== host && (!here || p.id === chat.away?.to.id));
      return { destinations };
    }),
    look: (place: Place, options: Options = {}) => serial(async () => {
      if (uncertain || !destinations.includes(place) || (trip && (trip.other.id !== place.id || current?.state !== "asked")))
        throw new Error("Choose a destination");
      const probe = await read(`/api/moves/places/${encodeURIComponent(place.id)}`);
      if (machine(probe).id !== place.id || probe.answers !== true || probe.words || await active())
        throw new Error("Machine unavailable");
      await owner();
      const id = trip?.id ?? uuid.v4().replaceAll("-", "").toLowerCase();
      if (!/^[0-9a-f]{32}$/.test(id)) throw new Error("Invalid transfer id");
      trip = { id, other: place, here };
      const body = { chat: chain, transfer: id, [here ? "at" : "to"]: { id: place.id },
        folder: options.folder ?? "", branch: options.branch ?? "", way: options.way ?? "", take: options.take ?? [], leave: [] };
      previewOnly = true;
      await request(here ? "/api/moves/here" : "/api/moves", body);
      return current = await snapshot(trip);
    }),
    refresh: () => serial(async () => {
      if (!trip) throw new Error("No move");
      await access();
      return current = await snapshot(trip);
    }),
    act: (seen: Stage, choice: Choice, summary = true) => serial(async () => {
      if (!trip || current?.fingerprint !== seen.fingerprint || uncertain) throw new Error("Review the move again");
      await access();
      const fresh = await snapshot(trip);
      if (fresh.fingerprint !== seen.fingerprint) return current = fresh;
      if (choice === "go") {
        if (!fresh.canMove || await active()) throw new Error("Move blocked");
        await owner();
      } else if (choice === "cancel" ? !fresh.canCancel : !fresh.canResume) throw new Error("Action unavailable");
      const body = choice === "go" ? { print: fresh.print, summary,
        ...(trip.here && { folder: fresh.sheet!.review!.folder }) } : {};
      uncertain = true;
      try {
        const reply = await read(`/api/moves/${trip.id}/${choice}`, body);
        const next = accepted(reply, trip);
        uncertain = false;
        previewOnly = false;
        return current = next;
      } catch (error) {
        if (!(error instanceof Changed)) throw error;
        uncertain = false;
        return current = await snapshot(trip);
      }
    }),
  };
}
