// What the phone says as it meets a computer, pairs with it, and stands with it.
import type { Fault, Machine, Reply } from "../../modules/filament-transport";
import type { IconName } from "../look/shapes";
import type { Standing } from "../wire/line";
import { fromAnywhere, hostOf, onTailnet } from "./link";

/** `again`: the same may be tried once more. `code`: the code is spent. `old`: the one kept here is to be forgotten first. */
export type Next = "again" | "code" | "old";
/** What came between the phone and a computer, as the person is told it. */
export class Trouble extends Error {
  constructor(words: string, readonly next: Next = "again") {
    super(words);
  }
}

const NEW_CODE = "Make a new code on the computer.";

/** Why nobody was met at an address. */
export function unmet(code: Fault, origin: string) {
  const at = hostOf(origin);
  if (code === "trust")
    return new Trouble(onTailnet(origin) ? `${at} could not prove that it is that computer.` : `Another computer answers at ${at}. ${NEW_CODE}`, onTailnet(origin) ? "again" : "code");
  if (code === "invalid") return new Trouble("That is no computer's address.");
  return new Trouble(onTailnet(origin)
    ? `No answer at ${at}. Is Tailscale on, here and on the computer?`
    : `No answer at ${at}. Is this phone on the same network as the computer?`);
}

/** Why a pairing the phone asked for did not come to be. */
export function unpaired(code: Fault, name: string, origin: string) {
  if (code === "cut" || code === "late")
    return new Trouble(`${name} was lost before it answered, and the code may be used up. ${NEW_CODE} If this phone stands in its list already, take it off there.`, "code");
  if (code === "taken")
    return new Trouble(`${name} says it is a computer this phone has, and does not know the phone. If Filament was set up anew there, forget the old one here first.`, "old");
  if (code === "unsaved") return new Trouble(`The phone could not write the pairing down. Is it full? ${NEW_CODE}`, "code");
  return unmet(code, origin);
}

/** Why the computer refused a code, in the phone's words where it knows them. */
export function refused(reply: Reply, name: string, now = Date.now()) {
  let said: { error?: unknown; retryAt?: unknown } = {};
  try {
    said = JSON.parse(reply.body) ?? {};
  } catch {}
  if (reply.status === 429) {
    const s = Math.max(1, Math.ceil(((Number(said.retryAt) || now + 60_000) - now) / 1000));
    return new Trouble(`Too many wrong codes. Try again in ${s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`}.`);
  }
  if (reply.status === 403) return new Trouble(`That code is wrong or has run out. Make a new one on ${name}.`, "code");
  return new Trouble(`${name} did not pair: ${said.error || `it answered ${reply.status}`}`, "code");
}

export const may = (scope: Machine["scope"]) => (scope === "full" ? "Does everything there that you can" : "Looks there, and changes nothing");
export const placeOf = (origin: string) => (fromAnywhere(origin) ? "From anywhere" : onTailnet(origin) ? "On your tailnet" : "On the network");
const by = (origin: string) => placeOf(origin).replace(/^./, (first) => first.toLowerCase());
/** Drawn by its name, which is all a computer says of itself. */
export const iconOf = (name: string): IconName => (/book|laptop/i.test(name) ? "laptop" : /server|cloud|vps/i.test(name) ? "server" : "monitor");

export const TOO_OLD = "Its Filament is too old for this app: update it there";
/** How the phone stands with a machine, in a few words. */
export function standingWords(machine: Machine, { state, why, way, out }: Standing, old: boolean) {
  if (machine.locked) return "This phone lost its key to it: pair again";
  if (out) return "It lets this phone in no more";
  if (state === "live") return old ? TOO_OLD : `Connected ${by(way ?? "")}`;
  if (why === "trust") return "Another computer answers at its address";
  return state === "joining" ? "Looking for it" : "Out of reach";
}
