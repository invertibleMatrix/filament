// @ts-check
// This Filament's part in one group of machines (12-25): its two keys (keys.js), every word heard of who belongs
// (statements.js) and who counts by them (table.js), the cards the others gave of themselves, and the machines its
// person shut out here alone. Kept in <dataDir>/group.json, readable by this account alone, its private keys sealed with
// the data folder's secret.key as every secret is. Who may enter, and what is sent where, is not here: the admin API's
// rows ask it (http/admin/group.js), and what keeps up with the other machines does (keeper.js).
//
// The person's key: the desktop app keeps it (desktop/lib/person-key.js) and hands it over at each start, so it stands
// in this process's memory alone and no program here reads it from a file; without an app, one is made here the first
// time it is needed and kept beside the machine's. An app that comes later takes over from it: the old key vouches for
// the new one, and is let go. The file is any program's to write, so while the app's key is here only words said by it
// count as this person's, and by the keys it found as it was made and signed for (`trusts`): said to this machine alone,
// so no other takes a key from the file for the person's.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { replaceFileSync } from "../../files/replace-file.js";
import { isSealed, loadKey, open, seal } from "../config/secrets.js";
import { sealsSecrets } from "../machines/remotes.js";
import { isKey, makeKey, markOf, publicOf, signText, signedBy } from "./keys.js";
import { MEMBERS_MOST, bindOf, isBound, readCard, readStatement, sayCard, sayLeave, sayMember, sayRemoval } from "./statements.js";
import { heardWith, restWithout, rightsIn, standing } from "./table.js";

/** The file in Filament's data folder it is kept in. */
export const GROUP_FILE = "group.json";

/** @typedef {import("./keys.js").KeyPair} KeyPair */
/** @typedef {import("./statements.js").Rights} Rights */
/** @typedef {import("./statements.js").Statement} Statement */
/** @typedef {import("./statements.js").Card} Card */
/** `blocked`: shut out here, by the person's press or because only one shut out here vouches for it. @typedef {import("./table.js").Member & { card: Card | null, blocked: boolean }} GroupMember */
/** How a machine introduces itself to one that adds it. @typedef {{ key: string, person: string | null, bind: string | null, card: Card }} Introduction */
/** What moved: the machines that came, those that went, whether this one was removed, whether a card is new, whether the person's key went, the device the person asked it with where that stays. @typedef {{ joined: GroupMember[], left: GroupMember[], out: { by: string, lost: boolean } | null, cards: boolean, keyless: boolean, spare?: string }} GroupChange */

/** What the app's key signs, for this machine alone, of a key it found as it was made. @param {string} machine @param {string} person */
const trustText = (machine, person) => `filament-group here\n${JSON.stringify([machine, person])}`;
/** The most cards told, and read. */
const CARDS_MOST = MEMBERS_MOST * 2;

/**
 * @param {{ dataDir?: string | null, machine: () => { id: string, name: string }, kind?: () => string, log?: (level: string, msg: string) => void, now?: () => number }} o
 *   `dataDir` null keeps it in memory alone (tests); `machine`: this machine's id and name (services/machine.js);
 *   `kind`: what it is, for its card
 */
export function createGroup({ dataDir = null, machine, kind = () => "server", log = () => {}, now = () => Date.now() }) {
  const file = dataDir ? join(dataDir, GROUP_FILE) : null;
  /** @type {KeyPair} */
  let own = { public: "", private: "" };
  /** The person's key kept here, where no app keeps one. @type {KeyPair | null} */
  let filed = null;
  /** The app's, in memory alone. @type {KeyPair | null} */
  let handed = null;
  /** Every person's key that spoke for this machine, public: those let go too. @type {string[]} */
  let persons = [];
  /** The app's key's word for those before it, by their keys. @type {Map<string, string>} */
  let trusts = new Map();
  /** Those of `persons` whose words count as this person's. @type {string[]} */
  let trusted = [];
  /** Set as the file could not be read, till a machine is added: what the others' windows keep of this one is of its old key. */
  let unread = false;
  /** The person's keys of a machine key before this one, never taken up again: the others know them as a removed machine's. @type {string[]} */
  let spent = [];
  /** @type {Statement[]} */
  let said = [];
  /** By mark. @type {Map<string, Card>} */
  let cards = new Map();
  let seq = 0;
  /** This machine's card as last signed. @type {Card | null} */
  let mine = null;
  /** The same for a rented machine alone, by its mark. @type {Map<string, Card>} */
  const told = new Map();
  /** The marks of the machines shut out here. @type {Set<string>} */
  let blocked = new Set();
  /** Why the keys may not be used: kept sealed with another secret.key. */
  let shut = "";

  const vault = () => (dataDir && sealsSecrets(dataDir) ? loadKey(dataDir) : null);
  /** @param {any} kept @returns {KeyPair | null} */
  const pairOf = (kept) => {
    if (typeof kept !== "string" || !kept) return null;
    let text = kept;
    if (isSealed(kept)) {
      const key = dataDir ? loadKey(dataDir, { create: false }) : null;
      if (!key) throw new Error("its keys are sealed and secret.key is gone");
      text = open(kept, key);
    }
    const pub = publicOf(text);
    return pub ? { public: pub, private: text } : null;
  };
  const save = () => {
    if (!file || !dataDir) return "";
    try {
      mkdirSync(dataDir, { recursive: true });
      const key = vault();
      const kept = (/** @type {KeyPair | null} */ k) => (k ? (key ? seal(k.private, key) : k.private) : null);
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, machine: kept(own), person: kept(filed), persons, spent, trusts: [...trusts], said, cards: [...cards.values()], card: mine, seq, blocked: [...blocked], ...(unread ? { unread } : {}) }, null, 1), { mode: 0o600, flush: true });
      try {
        chmodSync(tmp, 0o600);
      } catch {}
      replaceFileSync(tmp, file);
      return "";
    } catch (/** @type {any} */ e) {
      log("warn", `[group] could not keep which machines are yours: ${e?.message || e}`);
      return String(e?.message || e);
    }
  };
  if (file)
    try {
      const j = JSON.parse(readFileSync(file, "utf8"));
      const list = (/** @type {any} */ x) => (Array.isArray(x) ? x : []);
      try {
        const pair = pairOf(j?.machine);
        if (!pair) throw new Error("it holds no key");
        own = pair;
        filed = pairOf(j?.person);
      } catch (/** @type {any} */ e) {
        shut = String(e?.message || e);
        throw e;
      }
      persons = list(j.persons).filter(isKey);
      spent = list(j.spent).filter(isKey);
      trusts = new Map(list(j.trusts).flatMap((/** @type {any} */ t) => (isKey(t?.[0]) && typeof t[1] === "string" ? [/** @type {[string, string]} */ ([t[0], t[1]])] : [])));
      said = list(j.said).map(readStatement).flatMap((/** @type {Statement | null} */ s) => s ?? []);
      cards = new Map(list(j.cards).map(readCard).flatMap((/** @type {Card | null} */ c) => (c ? [/** @type {[string, Card]} */ ([markOf(c.key), c])] : [])));
      seq = Number.isSafeInteger(j.seq) && j.seq > 0 ? j.seq : 0;
      const card = readCard(j.card);
      mine = card?.key === own.public && card.seq === seq ? card : null;
      blocked = new Set(list(j.blocked).filter((/** @type {unknown} */ m) => typeof m === "string"));
      unread = j.unread === true;
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") {
        // Set aside, never written over: a machine whose list cannot be read lets no one in by it, and is added again.
        const aside = `${file}.unreadable-${now()}`;
        try {
          renameSync(file, aside);
        } catch {}
        log("warn", `[group] could not read ${file} (${shut || e?.message || e}), set aside as ${aside}: this machine is added to your others again`);
      }
      own = { public: "", private: "" };
      filed = null;
      if (e?.code !== "ENOENT") unread = true;
    }
  if (!own.public) {
    own = makeKey();
    save();
  }
  /** Whose words count as this person's: without the app's key, those the file names, which holds the key itself. */
  const trust = () => {
    const app = handed?.public;
    trusted = persons.filter((p) => !app || p === app || signedBy(app, trustText(own.public, p), trusts.get(p)));
  };
  trust();

  const known = () => ({ self: own.public, persons: trusted, said });
  /** Who counts, worked out once for each change and each moment a rented machine ends; `here`, whom of them this one lets in. @type {{ at: number, until: number, st: import("./table.js").Standing, here: ReadonlyMap<string, import("./table.js").Member> } | null} */
  let worked = null;
  const work = () => {
    const t = now();
    if (worked && t >= worked.at && t < worked.until) return worked;
    const st = standing(known(), t);
    const here = blocked.size ? standing(known(), t, { deaf: blocked }).members : st.members;
    let until = Infinity;
    for (const s of said) if (s.type === "member" && s.until !== null && s.until > t && s.until < until) until = s.until;
    return (worked = { at: t, until, st, here });
  };
  const stand = () => work().st;
  /** A machine as this one takes it: what it is let is what those let in here say of it. @param {import("./table.js").Member} m @returns {GroupMember} */
  const shown = (m) => {
    const h = work().here.get(m.mark);
    return { ...m, ...(h ? { persons: h.persons, binds: h.binds, role: h.role, works: h.works, until: h.until } : {}), card: cards.get(m.mark) ?? null, blocked: !h || blocked.has(m.mark) };
  };
  const members = () => [...stand().members.values()].map(shown);
  const hand = () => {
    const person = handed ?? filed;
    return person ? { machine: own.public, person } : null;
  };
  /**
   * Whether the others do not know the person's key at hand: the app made it anew where the one before it was lost, so
   * no word of it counts with them till one of them takes this machine again.
   */
  const strange = () => {
    const it = hand()?.person.public;
    if (!it || persons.length < 2) return false;
    /** @param {Rights} r */
    const names = (r) => r.key === own.public && r.person === it;
    return stand().members.size > 0 && !said.some((s) => (s.type === "member" ? names(s) : s.type === "removal" && s.stays.some(names)));
  };

  /** @type {Set<(c: GroupChange) => void>} */
  const listeners = new Set();
  /** Those who wait for a key of the person's (`personSoon`). @type {Set<() => void>} */
  const waiters = new Set();
  /** What `act` does, kept, and told to those who listen where it moved anything. @param {() => void} act @param {{ cards?: boolean, spare?: string }} [o] */
  const moved = (act, { cards: fresh = false, spare = "" } = {}) => {
    const before = new Map(members().map((m) => [m.mark, m]));
    const had = !!hand();
    act();
    worked = null;
    const { out } = stand();
    if (out) {
      log("warn", "[group] this machine was removed from your machines by another of them: it lets none of them in any more, and has new keys");
      anew();
    }
    const after = new Map(members().map((m) => [m.mark, m]));
    for (const mark of cards.keys()) if (!after.has(mark)) cards.delete(mark);
    const unsaved = save();
    /** @type {GroupChange} */
    const change = { joined: [...after.values()].filter((m) => !before.has(m.mark)), left: [...before.values()].filter((m) => !after.has(m.mark)), out, cards: fresh, keyless: had && !hand(), ...(spare ? { spare } : {}) };
    if (change.joined.length || change.left.length || out || fresh || change.keyless)
      for (const fn of [...listeners])
        try {
          fn(change);
        } catch (/** @type {any} */ e) {
          log("warn", `[group] what follows your machines failed: ${e?.message || e}`);
        }
    if (hand()) for (const fn of [...waiters]) fn();
    return unsaved;
  };
  /** New keys, and no one known: what a machine that was removed, or leaves, goes on with. */
  const anew = () => {
    spent = [...new Set([...spent, ...persons])];
    own = makeKey();
    filed = null;
    handed = null;
    persons = [];
    trusts = new Map();
    trust();
    said = [];
    cards = new Map();
    mine = null;
    seq = 0;
    blocked = new Set();
    unread = false;
    worked = null;
  };
  /** The person's hand here, for what they sign. Throws in words where it is not at hand. */
  const signer = () => {
    const by = hand();
    if (!by) throw Object.assign(new Error("your key here is kept by the Filament app: open the app on this machine, then try again"), { keyless: true });
    return by;
  };

  return {
    /** This machine's public key. */
    key: () => own.public,
    /** This machine's keys, to prove who it is with (entry.js). @returns {KeyPair} */
    machineKey: () => own,
    /** The person's key at hand here, to prove who asks with: null where the app that holds it is not here. @returns {KeyPair | null} */
    personKey: () => handed ?? filed,
    /** Where the person's key is kept: `app`, `file`, or "" for none at hand. */
    personAt: () => (handed ? "app" : filed ? "file" : ""),
    /**
     * The person's key the desktop app keeps, handed over at its start. `fresh`: it made it just now, so no other machine
     * knows it yet. False where it is none, speaks for a machine that was removed, or is older and yet unknown to this
     * file: the app makes another then.
     * @param {unknown} kept  the private key @param {{ fresh?: boolean }} [o]
     */
    takePerson(kept, { fresh = false } = {}) {
      const pub = publicOf(kept);
      if (!pub || spent.includes(pub) || (!fresh && persons.length && !persons.includes(pub))) return false;
      const pair = { public: pub, private: String(kept) };
      if (handed?.public === pub) return true;
      moved(() => {
        if (!persons.includes(pub)) {
          // The key at hand before vouches for the app's, so the others know it; the app's takes its words, here alone.
          const by = hand();
          if (by) said = [...said, sayMember({ key: own.public, person: pub, bind: bindOf(own, pair), role: "own", works: true, until: null }, by)];
          trusts = new Map(persons.map((p) => [p, signText(pair.private, trustText(own.public, p))]));
          persons = [...persons, pub];
        } else if (filed) log("warn", "[group] a key of yours was kept in a file while the Filament app kept another: the machines added by it here are added again");
        handed = pair;
        filed = null;
        trust();
      });
      return true;
    },
    /** The person's key made and kept here, where none is at hand and the app keeps none for this machine: a Filament no app runs. */
    filePerson() {
      if (hand() || persons.length) return;
      moved(() => {
        filed = makeKey();
        persons = [filed.public];
        trust();
      });
    },
    /** A key of the person's at hand, or `ms` past. @param {number} ms @returns {Promise<void>} */
    personSoon: (ms) =>
      hand()
        ? Promise.resolve()
        : new Promise((resolve) => {
            const done = () => {
              clearTimeout(timer);
              waiters.delete(done);
              resolve();
            };
            const timer = setTimeout(done, ms);
            waiters.add(done);
          }),
    /** Whether the person's key at hand is one the others do not know: the app lost the one before it. */
    personStrange: strange,
    /** Whether what was kept here could not be read, and no machine was added since. */
    unread: () => unread,
    members,
    /** @param {string} mark @returns {GroupMember | null} */
    member: (mark) => {
      const m = stand().members.get(mark);
      return m ? shown(m) : null;
    },
    /** The marks of the machines removed for good. @returns {string[]} */
    gone: () => [...stand().gone.keys()],
    /** Whether a key is one removed for good. @param {string} key */
    isGone: (key) => stand().gone.has(markOf(key)),
    /** Whether a person's key may be in other hands: it spoke for this machine before it was removed, or for one that was lost. @param {string} person */
    isSpent: (person) => spent.includes(person) || said.some((s) => (s.type === "member" ? [s] : s.type === "removal" ? s.stays : []).some((r) => r.person === person && stand().gone.get(markOf(r.key))?.lost)),
    /** Whether a machine not known here is the person's by the words it brings with it. @param {unknown} statements @param {string} key */
    knownBy(statements, key) {
      const { said: with_, news } = heardWith(known(), listOf(statements), now());
      return news && standing({ ...known(), said: with_ }, now()).members.has(markOf(key));
    },
    /** What was said of a machine's removal, for it to hear. @param {string} key @returns {Statement[]} */
    removalOf: (key) => said.filter((s) => s.type === "removal" && (s.key === key || s.gone.includes(markOf(key)))).slice(0, 8),
    /** This machine as it introduces itself; `to`: a rented machine's mark, which learns its name and no address. @param {{ to?: string }} [o] @returns {Introduction} */
    introduction({ to = "" } = {}) {
      const person = handed ?? filed;
      return { key: own.public, person: person?.public ?? null, bind: person ? bindOf(own, person) : null, card: to ? cardTo(to) : (mine ?? signCard([])) };
    },
    /** This machine's card with the addresses it answers at now, signed anew where anything of it changed. @param {import("./statements.js").CardWay[]} ways @returns {Card} */
    card(ways) {
      const was = mine;
      const card = signCard(ways);
      if (card !== was) save();
      return card;
    },
    /** All this machine heard, for a machine that counts: who belongs, and — to one of the person's own — each one's card; to a rented one this one's name. @param {string} mark @returns {{ statements: Statement[], cards: Card[] }} */
    news(mark) {
      return { statements: said, cards: this.member(mark)?.role === "own" ? [...(mine ? [mine] : []), ...[...cards.values()].filter((c) => !c.to)].slice(0, CARDS_MOST) : [cardTo(mark)] };
    },
    /** For a machine removed here, which counts no more: who belongs, its own removal among it. @param {string} mark */
    newsOfRemoval: (mark) => (stand().gone.has(mark) ? { statements: said } : {}),
    /**
     * What a machine that counts told, taken: each word by its signature and its signer, each card by its machine's own.
     * @param {{ statements?: unknown, cards?: unknown }} told @returns {boolean} whether anything was new
     */
    hear({ statements, cards: given }) {
      const next = heardWith(known(), listOf(statements), now());
      const signed = listOf(given).slice(0, CARDS_MOST).filter((c) => !sameCard(c)).map(readCard);
      const holds = next.news ? standing({ ...known(), said: next.said }, now()).members : stand().members;
      // One of this machine's own it does not remember — its folder put back from a copy —: the next one goes past it.
      const past = Math.max(0, ...signed.flatMap((c) => (c?.key === own.public && !c.to && c.seq >= seq ? [c.seq] : [])));
      /** @type {Card[]} */
      const fresh = [];
      for (const c of signed)
        if (c && (!c.to || c.to === markOf(own.public)) && holds.has(markOf(c.key)) && c.seq > (cards.get(markOf(c.key))?.seq ?? 0) && !idTaken(c, holds) && !fresh.some((x) => x.id === c.id)) fresh.push(c);
      if (!next.news && !past && !fresh.length) return false;
      moved(() => {
        said = next.said;
        if (past) {
          seq = past;
          mine = null;
        }
        for (const c of fresh) cards.set(markOf(c.key), c);
      }, { cards: !!past || fresh.length > 0 });
      return true;
    },
    /**
     * A machine taken as the person's, on their press here, signed by their key. Throws in words where it may not be.
     * `instead`: the mark of the machine it was before its own list was lost, removed for it; `was`: this machine's own
     * mark as the other said who it is, before it took new keys.
     * @param {Introduction} who @param {{ role?: import("./statements.js").Role, until?: number | null, instead?: string, was?: string }} [o]
     */
    add(who, { role = "own", until = null, instead = "", was: before = "" } = {}) {
      const by = signer();
      const card = readCard(who?.card);
      if (!isKey(who?.key) || !(who.person === null || isKey(who.person)) || !isBound(who) || card?.key !== who.key) throw new Error("that machine did not say who it is in a way this Filament reads: update Filament on it");
      if (who.key === own.public) throw new Error("that is this machine itself");
      if (card.to && card.to !== markOf(own.public) && card.to !== before) throw new Error("that machine said who it is to another machine, not to this one");
      if (role === "own" && !who.person) throw new Error(`${card.name} has no key of yours at hand: open the Filament app on it, then add it again`);
      const mark = markOf(who.key);
      const was = stand().members.get(mark);
      if (stand().gone.has(mark) || (who.person && this.isSpent(who.person))) throw Object.assign(new Error(`${card.name} was removed from your machines before, and comes back with new keys`), { gone: true });
      if (role === "rented" && was?.role === "own") throw new Error(`${card.name} is one of your own machines: remove it first, then add it as a server you rent`);
      const goes = instead ? stand().members.get(instead) : undefined;
      if (idTaken(card, stand().members, goes?.mark)) throw new Error(`another of your machines goes by the id ${card.name} says. Where it is that machine with new keys, remove the old one first, then add it again; else one of the two holds a copy of the other's data folder`);
      if (stand().members.size >= MEMBERS_MOST - 1 && !was) throw new Error(`${MEMBERS_MOST} machines are the most: remove one first`);
      const unsaved = moved(() => {
        if (goes) said = [...said, sayRemoval({ key: goes.key, lost: false, ...restWithout(known(), [goes.mark], now(), blocked) }, by)];
        said = [...said, sayMember({ key: who.key, person: role === "own" ? who.person : null, bind: role === "own" ? who.bind : null, role, works: role === "own", until: role === "rented" ? until : null }, by)];
        if (card.seq > (cards.get(mark)?.seq ?? 0)) cards.set(mark, card);
        blocked.delete(mark);
        unread = false;
      }, { cards: true });
      if (unsaved) throw new Error(`the machine could not be kept: ${unsaved}`);
    },
    /**
     * A machine removed from the person's, for good and everywhere, on their press here; with it `also`, those it alone
     * brought that the person does not know. Throws in words where the person's key is not at hand, or none the others know.
     * @param {string} mark @param {{ lost?: boolean, also?: string[] }} [o]
     */
    remove(mark, { lost = false, also = [] } = {}) {
      const goes = [mark, ...also.filter((m) => m !== mark)].flatMap((m) => stand().members.get(m) ?? []);
      if (goes[0]?.mark !== mark) throw new Error("no machine of yours is that one");
      const by = signer();
      if (strange()) throw new Error("your other machines do not know your key here, which was made anew: add one of them here again, then remove this one, or remove it on another of your machines");
      const unsaved = moved(() => {
        const rest = restWithout(known(), goes.map((g) => g.mark), now(), blocked);
        said = [...said, ...goes.map((g) => sayRemoval({ key: g.key, lost, ...rest }, by))];
      });
      if (unsaved) throw new Error(`the machine is removed until Filament restarts: ${unsaved}`);
    },
    /**
     * A machine shut out here alone, whatever the others say, and with it those it alone vouches for; or let in again:
     * one that only a machine shut out here vouches for, by this one's own word. Throws in words where that needs the
     * person's key and it is not at hand. @param {string} mark @param {boolean} on
     */
    block(mark, on) {
      const m = stand().members.get(mark);
      if (!m || shown(m).blocked === on) return;
      const by = on || standing(known(), now(), { deaf: new Set([...blocked].filter((x) => x !== mark)) }).members.has(mark) ? null : signer();
      moved(() => {
        if (on) blocked.add(mark);
        else blocked.delete(mark);
        if (by) said = [...said, ...rightsIn(m).map((r) => sayMember(r, by))];
      }, { cards: true });
    },
    /** This machine's word that it goes, for the others to hear before it does. @returns {Statement} */
    bye: () => sayLeave(own),
    /** This machine leaves the person's machines: new keys, no one known. */
    leave: () => void moved(anew),
    /**
     * New keys where the others know this machine's as removed ones: nothing of before is kept. `spare`: the device the
     * person asks it with, which stays. @param {{ spare?: string }} [o]
     */
    renew: ({ spare = "" } = {}) => void moved(anew, { spare }),
    /** Hear each change. @param {(c: GroupChange) => void} fn @returns {() => void} */
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };

  /** This machine's card for a rented one alone: its name, and no address. @param {string} to @returns {Card} */
  function cardTo(to) {
    const { name, kind: is, id, seq: n } = mine ?? signCard([]);
    const had = told.get(to);
    if (had && had.seq === n && had.key === own.public) return had;
    const c = sayCard({ to, id, name, kind: is, seq: n, ways: [] }, own);
    told.set(to, c);
    return c;
  }
  /** @param {import("./statements.js").CardWay[]} ways @returns {Card} */
  function signCard(ways) {
    const { id, name } = machine();
    const next = { id: id.toLowerCase(), name, kind: kind(), ways };
    if (mine && JSON.stringify([mine.id, mine.name, mine.kind, mine.ways]) === JSON.stringify([next.id, next.name, next.kind, next.ways])) return mine;
    seq += 1;
    mine = sayCard({ ...next, seq }, own);
    return mine;
  }
  /**
   * Whether a card says the id of this machine, or of another the person has: whoever is opened by an id would be opened
   * at the wrong one's address. The first to say it keeps it, but one shut out here.
   * @param {Card} c @param {ReadonlyMap<string, import("./table.js").Member>} holds @param {string} [but]  the mark of one that goes
   */
  function idTaken(c, holds, but = "") {
    if (c.id === machine().id.toLowerCase()) return true;
    return [...cards].some(([mark, x]) => x.id === c.id && x.key !== c.key && mark !== but && holds.has(mark) && !shown(/** @type {import("./table.js").Member} */ (holds.get(mark))).blocked);
  }
  /** A card kept already, as it came. @param {any} c */
  function sameCard(c) {
    const had = c?.key === own.public ? mine : typeof c?.key === "string" ? cards.get(markOf(c.key)) : null;
    return !!had && had.sig === c.sig && had.seq === c.seq;
  }
}

/** What was sent as a list, or none. @param {unknown} x @returns {unknown[]} */
const listOf = (x) => (Array.isArray(x) ? x : []);

/** @typedef {ReturnType<typeof createGroup>} Group */
