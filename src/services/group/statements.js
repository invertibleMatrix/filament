// @ts-check
// What a person's machines tell each other of who belongs (one group of machines, 12-25), each signed, so it may come by
// any of them and is believed for its signature alone, never for who brought it:
// - `member`: a person's key says a machine is theirs. `own` is one of their computers: it opens the others and may add
//   and remove machines. `rented` is a server the others open, which opens none of them. `works`: its agents may work on
//   the others; a phone has none. `until`: a rented one's end, where it has one.
// - `removal`: a person's key says a machine is theirs no more, for good. `stays` names every machine that stays, so what
//   the removed one alone had vouched for is vouched for anew (`kept`) or goes with it; `gone`, the short names of every
//   key removed before, so a machine that joins later knows them too; `id`, the id it went by, for what it was let in by
//   before its key was known.
// - `leave`: a machine says it goes itself, and whom it brought (`brought`, their short names): what it said of those
//   stands on, and of no other, whatever is said with its key from then on.
// Whose key speaks for a machine is for the two of them alone to say: wherever a statement names a person's key, it
// carries both keys' signatures for each other (`bind`), so no other machine, a stolen one least, puts a key of its own
// there, nor says another machine's person's key is its own.
// - `card`: a machine's own words on itself, its name and the addresses it answers at, the newest by its count. One said
//   to a single machine (`to`, its mark) is that one's alone, never passed on: a rented one learns names, no address.
// Each is signed over a line that says what it is, then its fields in one order, so none is ever read as another, and
// the same word said twice is one. One that is not whole, not signed, or of a kind this Filament does not know says
// nothing. The rules for who may say what are the table's (table.js).
import { isKey, isMark, looksKey, signText, signedBy } from "./keys.js";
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
/** What a machine is let: its person's key where it has one, the two's word for each other (`bind`), its role, whether its agents work on the others, and when it ends. @typedef {{ key: string, person: string | null, bind: string | null, role: Role, works: boolean, until: number | null }} Rights */
/** Who says it: the machine they are at and their key there. The machine is signed too, so a person's key speaks for no other machine, whoever claims it for theirs. @typedef {{ from: string, by: string }} Sayer */
/** @typedef {Rights & Sayer & { type: "member", sig: string }} MemberStatement */
/** One that stays as another goes. `kept`: those that go alone brought it, and the person at the one that says so keeps it; else it stays the one's that brought it. @typedef {Rights & { kept: boolean }} Stay */
/** @typedef {Sayer & { type: "removal", key: string, id: string, lost: boolean, stays: Stay[], gone: string[], sig: string }} RemovalStatement */
/** @typedef {{ type: "leave", key: string, brought: string[], sig: string }} LeaveStatement */
/** @typedef {MemberStatement | RemovalStatement | LeaveStatement} Statement */
/** @typedef {{ url: string, fingerprint?: string }} CardWay */
/** @typedef {{ type: "card", key: string, to: string, id: string, name: string, kind: string, seq: number, ways: CardWay[], sig: string }} Card */

/** What is signed of them: not `bind`, which stands by itself. @param {Rights} r */
const rightsFields = (r) => [r.key, r.person, r.role, r.works, r.until];

/** The line a machine and the person's key that speaks for it both sign. @param {string} key @param {string} person */
const bindText = (key, person) => `filament-group ${GROUP_WIRE} person\n${JSON.stringify([key, person])}`;
/** A machine's word that a person's key speaks for it, and that key's that it does. @param {import("./keys.js").KeyPair} machine @param {import("./keys.js").KeyPair} person @returns {string} */
export const bindOf = (machine, person) => [machine, person].map((k) => signText(k.private, bindText(machine.public, person.public))).join(".");
/** Those checked and good, asked for at every statement that names them. @type {Set<string>} */
const bounds = new Set();
/** Whether a machine and the person's key named for it say so of each other; so for none named. @param {Pick<Rights, "key" | "person" | "bind">} r */
export function isBound({ key, person, bind }) {
  if (person === null) return bind === null;
  if (typeof bind !== "string") return false;
  const it = `${key} ${person} ${bind}`;
  if (bounds.has(it)) return true;
  const [theirs, persons, more] = bind.split(".");
  const text = bindText(key, person);
  if (more !== undefined || !signedBy(key, text, theirs) || !signedBy(person, text, persons)) return false;
  if (bounds.size >= GONE_MOST) bounds.clear();
  bounds.add(it);
  return true;
}

/** The line a statement is signed over. @param {any} s */
export const textOf = (s) => {
  const fields =
    s.type === "member"
      ? [s.from, s.by, ...rightsFields(s)]
      : s.type === "removal"
        ? [s.from, s.by, s.key, s.id, s.lost, s.stays.map((/** @type {Stay} */ x) => [...rightsFields(x), x.kept]), s.gone]
        : s.type === "leave"
          ? [s.key, s.brought]
          : [s.key, s.to, s.id, s.name, s.kind, s.seq, s.ways.map((/** @type {CardWay} */ w) => [w.url, w.fingerprint || ""])];
  return `filament-group ${GROUP_WIRE} ${s.type}\n${JSON.stringify(fields)}`;
};

/** A machine's rights as said, or null where they are not whole. @param {any} r @returns {Rights | null} */
const rightsOf = (r) => {
  if (!looksKey(r?.key) || !(r.person === null ? r.bind === null : looksKey(r.person) && typeof r.bind === "string") || !ROLES.includes(r.role) || typeof r.works !== "boolean") return null;
  if (!(r.until === null || (Number.isSafeInteger(r.until) && r.until > 0))) return null;
  // A rented one is let nothing on the others, and only a rented one ends by itself.
  if (r.role === "rented" ? r.works || r.person !== null : r.until !== null) return null;
  return { key: r.key, person: r.person, bind: r.bind, role: r.role, works: r.works, until: r.until };
};

/** @param {any} s @returns {Stay | null} */
const stayOf = (s) => {
  const rights = rightsOf(s);
  return rights && typeof s.kept === "boolean" ? { ...rights, kept: s.kept } : null;
};

/**
 * A statement as said by anyone, whole, none of its keys and signatures looked at yet (`isSigned`); null for any other.
 * @param {any} s @returns {Statement | null}
 */
export function shapeOf(s) {
  if (!s || typeof s !== "object" || typeof s.sig !== "string") return null;
  if (s.type === "member") {
    const rights = rightsOf(s);
    return rights && looksKey(s.from) && looksKey(s.by) ? { type: "member", ...rights, from: s.from, by: s.by, sig: s.sig } : null;
  }
  if (s.type === "removal") {
    if (!looksKey(s.key) || !looksKey(s.from) || !looksKey(s.by) || typeof s.lost !== "boolean" || !(s.id === "" || (typeof s.id === "string" && deskMachineId(s.id) === s.id)) || !isList(s.stays) || !isList(s.gone) || s.stays.length > MEMBERS_MOST || s.gone.length > GONE_MOST) return null;
    const stays = s.stays.map(stayOf);
    if (stays.some((/** @type {Stay | null} */ r) => !r || r.key === s.key) || !s.gone.every(isMark)) return null;
    return { type: "removal", key: s.key, id: s.id, from: s.from, by: s.by, lost: s.lost, stays: /** @type {Stay[]} */ (stays), gone: [...s.gone], sig: s.sig };
  }
  return s.type === "leave" && looksKey(s.key) && isList(s.brought) && s.brought.length <= MEMBERS_MOST && s.brought.every(isMark) ? { type: "leave", key: s.key, brought: [...s.brought], sig: s.sig } : null;
}
/** Whether rights name keys, and a person's key bound to its machine. @param {Rights} r */
const holds = (r) => isKey(r.key) && isBound(r);
/**
 * Whether a whole statement is signed as it says: a member's word and a removal by the person who said it, a leave by the
 * machine that goes; and every key it names is one, each person's bound to its machine. @param {Statement} s
 */
export const isSigned = (s) => {
  if (!signedBy(s.type === "leave" ? s.key : s.by, textOf(s), s.sig)) return false;
  return s.type === "leave" || (isKey(s.from) && (s.type === "member" ? holds(s) : isKey(s.key) && s.stays.every(holds)));
};
/** A statement as said by anyone, whole and signed; null for any other. @param {any} s @returns {Statement | null} */
export function readStatement(s) {
  const got = shapeOf(s);
  return got && isSigned(got) ? got : null;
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
  signed({ type: /** @type {const} */ ("member"), key: rights.key, person: rights.person, bind: rights.bind, role: rights.role, works: rights.works, until: rights.until, from: machine, by: person.public }, person.private);
/** @param {{ key: string, id?: string, lost: boolean, stays: (Rights & { kept?: boolean })[], gone: string[] }} r @param {Hand} hand @returns {RemovalStatement} */
export const sayRemoval = (r, { machine, person }) =>
  signed({ type: /** @type {const} */ ("removal"), key: r.key, from: machine, by: person.public, id: r.id ?? "", lost: r.lost, stays: r.stays.map((s) => ({ key: s.key, person: s.person, bind: s.bind, role: s.role, works: s.works, until: s.until, kept: s.kept === true })), gone: r.gone }, person.private);
/** @param {import("./keys.js").KeyPair} machine @param {readonly string[]} brought @returns {LeaveStatement} */
export const sayLeave = (machine, brought) => signed({ type: /** @type {const} */ ("leave"), key: machine.public, brought: brought.slice(0, MEMBERS_MOST) }, machine.private);
/** @param {{ to?: string, id: string, name: string, kind: string, seq: number, ways: CardWay[] }} c @param {import("./keys.js").KeyPair} machine @returns {Card} */
export const sayCard = (c, machine) =>
  signed({ type: /** @type {const} */ ("card"), key: machine.public, to: c.to ?? "", id: c.id, name: c.name, kind: c.kind, seq: c.seq, ways: c.ways.slice(0, CARD_WAYS_MOST) }, machine.private);
