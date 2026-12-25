// @ts-check
// What a person's machines tell each other of who belongs (one group of machines, 12-25), each signed, so it may come by
// any of them and is believed for its signature alone, never for who brought it:
// - `member`: a person's key says a machine is theirs. `own` is one of their computers: it opens the others and may add
//   and remove machines. `rented` is a server the others open, which opens none of them. `works`: its agents may work on
//   the others. `until`: a rented one's end, where it has one.
// - `removal`: a person's key says a machine is theirs no more, for good. `stays` names every machine that stays, so what
//   the removed one alone had vouched for is vouched for anew or goes with it; `gone`, the short names of every key
//   removed before, so a machine that joins later knows them too.
// - `leave`: a machine says it goes itself.
// - `card`: a machine's own words on itself, its name and the addresses it answers at, the newest by its count. One said
//   to a single machine (`to`, its mark) is that one's alone, never passed on: a rented one learns names, no address.
// Each is signed over a line that says what it is, then its fields in one order, so none is ever read as another. One
// that is not whole, not signed, or of a kind this Filament does not know says nothing. The rules for who may say what
// are the table's (table.js).
import { isKey, isMark, isOnce, once, signText, signedBy } from "./keys.js";
import { cleanName } from "../machine.js";
import { deskMachineId } from "../../core/desk-hidden.js";
import { isList } from "../../core/lists.js";
import { printOf } from "../../core/x509.js";

/** The wire's version, in every line signed. */
export const GROUP_WIRE = 1;
/** The most machines one statement names, and the most keys gone it carries. */
export const MEMBERS_MOST = 64;
export const GONE_MOST = 1024;
/** The most addresses a card gives. */
export const CARD_WAYS_MOST = 8;
/** What a machine may be. */
export const ROLES = Object.freeze(["own", "rented"]);
/** The kinds a card says. */
export const KINDS = Object.freeze(["desktop", "server", "phone"]);

/** @typedef {"own" | "rented"} Role */
/** What a machine is let: its person's key where it has one, its role, whether its agents work on the others, and when it ends. @typedef {{ key: string, person: string | null, role: Role, works: boolean, until: number | null }} Rights */
/** Who says it: the machine they are at and their key there. The machine is signed too, so a person's key speaks for no other machine, whoever claims it for theirs. @typedef {{ from: string, by: string }} Sayer */
/** @typedef {Rights & Sayer & { type: "member", n: string, sig: string }} MemberStatement */
/** @typedef {Sayer & { type: "removal", key: string, lost: boolean, stays: Rights[], gone: string[], n: string, sig: string }} RemovalStatement */
/** @typedef {{ type: "leave", key: string, n: string, sig: string }} LeaveStatement */
/** @typedef {MemberStatement | RemovalStatement | LeaveStatement} Statement */
/** @typedef {{ url: string, fingerprint?: string }} CardWay */
/** @typedef {{ type: "card", key: string, to: string, id: string, name: string, kind: string, seq: number, ways: CardWay[], sig: string }} Card */

/** @param {Rights} r */
const rightsFields = (r) => [r.key, r.person, r.role, r.works, r.until];

/** The line a statement is signed over. @param {any} s */
export const textOf = (s) => {
  const fields =
    s.type === "member"
      ? [s.from, s.by, ...rightsFields(s), s.n]
      : s.type === "removal"
        ? [s.from, s.by, s.key, s.lost, s.stays.map(rightsFields), s.gone, s.n]
        : s.type === "leave"
          ? [s.key, s.n]
          : [s.key, s.to, s.id, s.name, s.kind, s.seq, s.ways.map((/** @type {CardWay} */ w) => [w.url, w.fingerprint || ""])];
  return `filament-group ${GROUP_WIRE} ${s.type}\n${JSON.stringify(fields)}`;
};

/** A machine's rights as said, or null where they are not whole. @param {any} r @returns {Rights | null} */
const rightsOf = (r) => {
  if (!isKey(r?.key) || !(r.person === null || isKey(r.person)) || !ROLES.includes(r.role) || typeof r.works !== "boolean") return null;
  if (!(r.until === null || (Number.isSafeInteger(r.until) && r.until > 0))) return null;
  // A rented one is let nothing on the others, and only a rented one ends by itself.
  if (r.role === "rented" ? r.works || r.person !== null : r.until !== null) return null;
  return { key: r.key, person: r.person, role: r.role, works: r.works, until: r.until };
};

/**
 * A statement as said by anyone, whole and signed as it says; null for any other. A removal is signed by the person who
 * removed, a leave by the machine that goes. @param {any} s @returns {Statement | null}
 */
export function readStatement(s) {
  if (!s || typeof s !== "object" || !isOnce(s.n)) return null;
  /** @type {any} */
  let got = null;
  let signer = "";
  if (s.type === "member") {
    const rights = rightsOf(s);
    if (!rights || !isKey(s.from) || !isKey(s.by)) return null;
    got = { type: "member", ...rights, from: s.from, by: s.by, n: s.n };
    signer = s.by;
  } else if (s.type === "removal") {
    if (!isKey(s.key) || !isKey(s.from) || !isKey(s.by) || typeof s.lost !== "boolean" || !isList(s.stays) || !isList(s.gone) || s.stays.length > MEMBERS_MOST || s.gone.length > GONE_MOST) return null;
    const stays = s.stays.map(rightsOf);
    if (stays.some((/** @type {Rights | null} */ r) => !r || r.key === s.key) || !s.gone.every(isMark)) return null;
    got = { type: "removal", key: s.key, from: s.from, by: s.by, lost: s.lost, stays, gone: [...s.gone], n: s.n };
    signer = s.by;
  } else if (s.type === "leave") {
    if (!isKey(s.key)) return null;
    got = { type: "leave", key: s.key, n: s.n };
    signer = s.key;
  } else return null;
  return signedBy(signer, textOf(got), s.sig) ? { ...got, sig: s.sig } : null;
}

/** An address a card may give: https alone, its certificate's fingerprint where no authority signed it. @param {any} w @returns {CardWay | null} */
const wayOf = (w) => {
  try {
    const u = new URL(String(w?.url ?? ""));
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password || u.origin !== w.url) return null;
    if (!w.fingerprint) return { url: u.origin };
    const pin = printOf(String(w.fingerprint));
    return pin.length === 95 && pin === w.fingerprint ? { url: u.origin, fingerprint: pin } : null;
  } catch {
    return null;
  }
};

/** A machine's card as said by anyone, whole and signed by its machine; null for any other. @param {any} c @returns {Card | null} */
export function readCard(c) {
  if (c?.type !== "card" || !isKey(c.key) || !(c.to === "" || isMark(c.to)) || !Number.isSafeInteger(c.seq) || c.seq < 1 || !KINDS.includes(c.kind)) return null;
  const id = deskMachineId(c.id);
  if (!id || id !== c.id || typeof c.name !== "string" || !c.name || cleanName(c.name) !== c.name) return null;
  if (!isList(c.ways) || c.ways.length > CARD_WAYS_MOST) return null;
  const ways = c.ways.map(wayOf);
  if (ways.some((/** @type {CardWay | null} */ w) => !w)) return null;
  const got = { type: /** @type {const} */ ("card"), key: c.key, to: c.to, id, name: c.name, kind: c.kind, seq: c.seq, ways: /** @type {CardWay[]} */ (ways) };
  return signedBy(c.key, textOf(got), c.sig) ? { ...got, sig: c.sig } : null;
}

/** @template T @param {T} s @param {string} kept  the signer's private key @returns {T & { sig: string }} */
const signed = (s, kept) => ({ ...s, sig: signText(kept, textOf(s)) });

/** A person at one machine, who signs: that machine's key, and theirs there. @typedef {{ machine: string, person: import("./keys.js").KeyPair }} Hand */

/** @param {Rights} rights @param {Hand} hand @returns {MemberStatement} */
export const sayMember = (rights, { machine, person }) =>
  signed({ type: /** @type {const} */ ("member"), key: rights.key, person: rights.person, role: rights.role, works: rights.works, until: rights.until, from: machine, by: person.public, n: once() }, person.private);
/** @param {{ key: string, lost: boolean, stays: Rights[], gone: string[] }} r @param {Hand} hand @returns {RemovalStatement} */
export const sayRemoval = (r, { machine, person }) =>
  signed({ type: /** @type {const} */ ("removal"), key: r.key, from: machine, by: person.public, lost: r.lost, stays: r.stays.map((s) => ({ key: s.key, person: s.person, role: s.role, works: s.works, until: s.until })), gone: r.gone, n: once() }, person.private);
/** @param {import("./keys.js").KeyPair} machine @returns {LeaveStatement} */
export const sayLeave = (machine) => signed({ type: /** @type {const} */ ("leave"), key: machine.public, n: once() }, machine.private);
/** @param {{ to?: string, id: string, name: string, kind: string, seq: number, ways: CardWay[] }} c @param {import("./keys.js").KeyPair} machine @returns {Card} */
export const sayCard = (c, machine) =>
  signed({ type: /** @type {const} */ ("card"), key: machine.public, to: c.to ?? "", id: c.id, name: c.name, kind: c.kind, seq: c.seq, ways: c.ways.slice(0, CARD_WAYS_MOST) }, machine.private);
