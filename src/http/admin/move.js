// @ts-check
// The admin API's part of a chat and its project going on at another machine. A device with full access here — paired
// full, or another machine's agents' under Full control — opens a ticket for one transfer (`POST /moves/tickets`); every
// call of its copy then comes to one address under that ticket (`answerWire`), as raw frames (core/move-wire.js): no
// other caller is let in there, and that ticket opens nothing else.
import { sendJson } from "../../app/pipeline/respond.js";
import { FRAME_MOST, MOVE_WIRE, REQUEST_MS, TICKET_PREFIX, frameOf, readFrame } from "../../core/move-wire.js";
import { lowerHeaders } from "../../core/headers.js";
import { atVisitorsDoor, endsWithDevice, sealedWay } from "../guards.js";
import { guard } from "./guard.js";
import { fullAccess } from "../../services/devices.js";

/** Where a copy's calls come, the transfer's id after it. */
export const WIRE_PATH = "/moves/wire/";
/** How long a call's bytes may stop coming before it is ended. */
const QUIET_MS = 30_000;

/**
 * One call of a copy another machine drives: a frame in, a frame out. Answered before the admin API's own gates, which
 * know no ticket: the ticket is the whole of who calls, taken over a sealed way alone, never from a web page.
 * @param {{ moves?: import("../../services/move/index.js").Moves | null, devices?: any }} a
 * @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res @param {string} path  under /api
 */
export async function answerWire(a, req, res, path) {
  const h = lowerHeaders(req.headers);
  const length = Number(h["content-length"]);
  const fits = Number.isSafeInteger(length) && length <= FRAME_MOST;
  /**
   * A refusal. The call's bytes are let run out unread: a connection closed on them would take the answer with it, and
   * the caller ask again for what it was refused. More than a call ever has ends the connection. @param {number} status @param {string} error
   */
  const no = (status, error) => {
    if (fits) req.resume();
    else res.setHeader("connection", "close");
    sendJson(res, status, { error });
  };
  const secret = String(h.authorization || "").replace(/^bearer\s+/i, "").trim();
  if (atVisitorsDoor(req) || req.method !== "POST" || h.origin || h["sec-fetch-site"]) return no(403, "a copy between machines alone comes here");
  if (!sealedWay(req)) return no(403, "a copy's ticket is taken over https alone: this call came where anyone on the network could read it");
  const ticket = secret.startsWith(TICKET_PREFIX) ? a.moves?.tickets.open(secret, path.slice(WIRE_PATH.length)) : null;
  if (!ticket || !a.moves) return no(401, "this copy's ticket is not taken here: its device was revoked, or the copy ended");
  if (!Number.isSafeInteger(length)) return no(411, "a part of a copy says how long it is");
  if (!fits) return no(413, "a part of a copy is not that long");
  // The device revoked, or its Full control switched off, what it has under way ends, whatever it is.
  const device = a.devices?.get(ticket.device);
  res.on("close", endsWithDevice(a.devices || null, device ? { kind: "device", device, scope: device.scope } : null, () => res.destroy(), "full"));
  const bytes = await wholeBody(req, length);
  if (!bytes) return void res.destroy();
  const frame = readFrame(bytes);
  if (!frame) return no(400, "this is no part of a copy");
  try {
    const out = await a.moves.answer(ticket, frame.head, frame.body);
    const back = frameOf(out.head, out.body);
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": back.length, "cache-control": "no-store" });
    res.end(back);
  } catch (/** @type {any} */ e) {
    sendJson(res, 503, { error: String(e?.message || e) });
  }
}

/** A body of a length it says, in one piece; null where it ends before, or stops coming. @param {import("node:http").IncomingMessage} req @param {number} length @returns {Promise<Buffer | null>} */
function wholeBody(req, length) {
  return new Promise((done) => {
    // Memory of its own: its bytes go on to the copy's process as they are.
    const buf = Buffer.allocUnsafeSlow(length);
    let at = 0;
    const end = (/** @type {Buffer | null} */ v) => {
      clearTimeout(whole);
      req.setTimeout(0);
      done(v);
    };
    const whole = setTimeout(() => end(null), REQUEST_MS);
    req.setTimeout(QUIET_MS, () => end(null));
    req.on("data", (/** @type {Buffer} */ c) => {
      if (at + c.length > length) return end(null);
      c.copy(buf, at);
      at += c.length;
    });
    req.once("end", () => end(at === length ? buf : null));
    req.once("error", () => end(null));
    req.once("close", () => end(at === length ? buf : null));
  });
}

/** A row of a chat's move: its answer, or its refusal in words with what the page weighs. @param {(r: any) => Promise<any>} what */
const moving = (what) =>
  guard(async (r) => {
    try {
      return sendJson(r.res, 200, await what(r));
    } catch (/** @type {any} */ e) {
      if (!Number.isInteger(e?.status)) throw e;
      return sendJson(r.res, e.status, { ...e.extra, error: e.message });
    }
  });

/**
 * @param {any} a  the admin context: `moves` (services/move/index.js), `chatHandover` (app/chat-handover.js), `chatCalling` (app/chat-calling.js), `bringBack` (app/bring-back.js),
 *   `movePlaces` (app/move-places.js), `machine`
 * @returns {import("../router.js").RouteRow[]}
 */
export function moveRoutes(a) {
  /** What a move is asked of: the machine it leaves is this one, or it was asked for from here. @param {any} r */
  const moveOf = (r) => (a.chatCalling().has(r.params.transfer) ? a.chatCalling() : a.chatHandover());
  return [
    // `{ transfer, role, from: { id, name } }`: a ticket for one transfer, for a device with full access → `{ ticket,
    // wire, machine, platform }`. `role`: this machine's side, `landing` where the files come here, `source` where they
    // go from here. Asked again for the same transfer, another ticket for it.
    [
      "POST",
      "/moves/tickets",
      guard(async (r) => {
        if (r.who?.kind !== "device" || !fullAccess(a.devices, r.who.device.id))
          return sendJson(r.res, 403, { error: "a project is copied here by a machine paired with this one with full access: pair it so in Settings › Remote access", pair: true });
        if (!a.moves) return sendJson(r.res, 503, { error: "this Filament takes no copies" });
        const b = await r.json();
        const name = String(b?.from?.name || r.who.device.name || "").slice(0, 80);
        try {
          const ticket = a.moves.tickets.mint({ transfer: b?.transfer, role: b?.role, device: r.who.device.id, from: { id: String(b?.from?.id || "").slice(0, 80), name } });
          const m = a.machine?.get?.() ?? null;
          return sendJson(r.res, 200, { ticket, wire: MOVE_WIRE, platform: process.platform, machine: m ? { id: m.id, name: m.name } : null });
        } catch (/** @type {any} */ e) {
          return sendJson(r.res, e?.code === "TAKEN" ? 409 : 400, { error: String(e?.message || e) });
        }
      }),
    ],
    // The machines this Filament keeps a way into (app/move-places.js), and one of them asked now: why a chat cannot go on
    // on it, else what it has to work with.
    ["GET", "/moves/places", moving(async () => ({ machines: a.movePlaces.places() }))],
    ["GET", "/moves/places/:machine", moving((r) => a.movePlaces.place(r.params.machine))],
    // A chat that goes on on another machine, from this one (app/chat-handover.js), and one asked for from here
    // (app/chat-calling.js, `here`): every move, each as the page shows it.
    ["GET", "/moves", moving(async () => ({ moves: [...a.chatHandover().all(), ...a.chatCalling().all()] }))],
    // `{ chat, transfer, at?: { id, name? }, ways?, ticket?, folder?, take?, leave? }`: a chat of another machine's asked
    // for from here, its sheet read, or read anew, by the machine that has it: `at`, else the one it left this one for. Every row of a move then answers for it, its yes with the
    // `folder` the sheet shows.
    ["POST", "/moves/here", moving(async (r) => a.chatCalling().look((await r.json()) || {}))],
    // `{ chat, transfer, to: { id, name? }, ways?, ticket?, folder?, take?, leave? }`: the sheet read, or read anew. With
    // no ticket, this Filament opens one there itself, by the access it keeps.
    ["POST", "/moves", moving(async (r) => a.chatHandover().look((await r.json()) || {}))],
    ["GET", "/moves/:transfer", moving(async (r) => moveOf(r).get(r.params.transfer))],
    // `{ print, summary?, folder? }`: the yes to the sheet that has that print.
    ["POST", "/moves/:transfer/go", moving(async (r) => moveOf(r).go(r.params.transfer, (await r.json()) || {}))],
    // `{ ways?, ticket? }`: tried again from where it stands.
    ["POST", "/moves/:transfer/again", moving(async (r) => moveOf(r).again(r.params.transfer, (await r.json()) || {}))],
    // `{ ways?, ticket? }`: taken back, or what came there taken away by a new ticket.
    ["POST", "/moves/:transfer/cancel", moving(async (r) => moveOf(r).cancel(r.params.transfer, (await r.json()) || {}))],
    // What changed there in the project since, brought back into the one here (app/bring-back.js): how it stands, and the
    // last one that was put → `{ of, now, last }`, as every row under it answers.
    ["GET", "/moves/:transfer/bring", moving(async (r) => a.bringBack().get(r.params.transfer))],
    // `{ bring, ways?, ticket? }`: read, or read anew, under an id of its own, by a ticket opened there for it.
    ["POST", "/moves/:transfer/bring", moving(async (r) => a.bringBack().look(r.params.transfer, (await r.json()) || {}))],
    // `?bring=&of=&after=`: a page of its files. `of`: `open`, those both changed, or `new`, `changed`, `gone` there.
    ["GET", "/moves/:transfer/bring/files", moving(async (r) => a.bringBack().page(r.params.transfer, { bring: r.url.searchParams.get("bring") || "", of: r.url.searchParams.get("of") || "open", after: r.url.searchParams.get("after") || "" }))],
    // `{ bring, path?, act }`: which of a file both changed, or of all of them: `take`, `keep`, `merge`, `wait`.
    ["POST", "/moves/:transfer/bring/choose", moving(async (r) => a.bringBack().choose(r.params.transfer, (await r.json()) || {}))],
    // `{ bring }`: put in place, taken back again, or closed with nothing changed.
    ["POST", "/moves/:transfer/bring/put", moving(async (r) => a.bringBack().put(r.params.transfer, (await r.json()) || {}))],
    ["POST", "/moves/:transfer/bring/undo", moving(async (r) => a.bringBack().undo(r.params.transfer, (await r.json()) || {}))],
    ["POST", "/moves/:transfer/bring/cancel", moving(async (r) => a.bringBack().cancel(r.params.transfer, (await r.json()) || {}))],
  ];
}
