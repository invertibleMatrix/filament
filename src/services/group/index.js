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
// the new one, and is let go.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { replaceFileSync } from "../../files/replace-file.js";
import { isSealed, loadKey, open, seal } from "../config/secrets.js";
import { sealsSecrets } from "../machines/remotes.js";
import { isKey, makeKey, markOf, publicOf } from "./keys.js";
import { MEMBERS_MOST, readCard, readStatement, sayCard, sayLeave, sayMember, sayRemoval, textOf } from "./statements.js";
import { heardWith, standing, staysWithout } from "./table.js";

/** The file in Filament's data folder it is kept in. */
export const GROUP_FILE = "group.json";

/** @typedef {import("./keys.js").KeyPair} KeyPair */
/** @typedef {import("./statements.js").Rights} Rights */
/** @typedef {import("./statements.js").Statement} Statement */
/** @typedef {import("./statements.js").Card} Card */
/** @typedef {import("./table.js").Member & { card: Card | null, blocked: boolean }} GroupMember */
/** How a machine introduces itself to one that adds it. @typedef {{ key: string, person: string | null, card: Card }} Introduction */
/** What moved: the machines that came, those that went, whether this one was removed, whether a card is new, the device the person asked it with where that stays. @typedef {{ joined: GroupMember[], left: GroupMember[], out: { by: string, lost: boolean } | null, cards: boolean, spare?: string }} GroupChange */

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
  /** Every person's key that speaks for this machine, public: those let go too, whose words still stand. @type {string[]} */
  let persons = [];
  /** The person's keys of a machine key before this one, never taken up again: the others know them as a removed machine's. @type {string[]} */
  let spent = [];
  /** @type {Rights[]} */
  let words = [];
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
      writeFileSync(tmp, JSON.stringify({ version: 1, machine: kept(own), person: kept(filed), persons, spent, words, said, cards: [...cards.values()], card: mine, seq, blocked: [...blocked] }, null, 1), { mode: 0o600, flush: true });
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
      words = list(j.words).filter((/** @type {any} */ w) => isKey(w?.key));
      said = list(j.said).map(readStatement).flatMap((/** @type {Statement | null} */ s) => s ?? []);
      cards = new Map(list(j.cards).map(readCard).flatMap((/** @type {Card | null} */ c) => (c ? [/** @type {[string, Card]} */ ([markOf(c.key), c])] : [])));
      seq = Number.isSafeInteger(j.seq) && j.seq > 0 ? j.seq : 0;
      const card = readCard(j.card);
      mine = card?.key === own.public && card.seq === seq ? card : null;
      blocked = new Set(list(j.blocked).filter((/** @type {unknown} */ m) => typeof m === "string"));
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
    }
  if (!own.public) {
    own = makeKey();
    save();
  }

  const known = () => ({ self: own.public, persons, words, said });
  /** Who counts, worked out once for each change and each moment a rented machine ends. @type {{ at: number, until: number, st: import("./table.js").Standing } | null} */
  let worked = null;
  const stand = () => {
    const t = now();
    if (worked && t >= worked.at && t < worked.until) return worked.st;
    const st = standing(known(), t);
    const ends = said.flatMap((s) => (s.type === "member" && s.until !== null && s.until > t ? [s.until] : [])).concat(words.flatMap((w) => (w.until !== null && w.until > t ? [w.until] : [])));
    worked = { at: t, until: Math.min(Infinity, ...ends), st };
    return st;
  };
  /** @param {import("./table.js").Member} m @returns {GroupMember} */
  const shown = (m) => ({ ...m, card: cards.get(m.mark) ?? null, blocked: blocked.has(m.mark) });
  const members = () => [...stand().members.values()].map(shown);
  const hand = () => {
    const person = handed ?? filed;
    return person ? { machine: own.public, person } : null;
  };

  /** @type {Set<(c: GroupChange) => void>} */
  const listeners = new Set();
  /** What `act` does, kept, and told to those who listen where it moved anything. @param {() => void} act @param {{ cards?: boolean, spare?: string }} [o] */
  const moved = (act, { cards: fresh = false, spare = "" } = {}) => {
    const before = new Map(members().map((m) => [m.mark, m]));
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
    const change = { joined: [...after.values()].filter((m) => !before.has(m.mark)), left: [...before.values()].filter((m) => !after.has(m.mark)), out, cards: fresh, ...(spare ? { spare } : {}) };
    if (change.joined.length || change.left.length || out || fresh)
      for (const fn of [...listeners])
        try {
          fn(change);
        } catch (/** @type {any} */ e) {
          log("warn", `[group] what follows your machines failed: ${e?.message || e}`);
        }
    return unsaved;
  };
  /** New keys, and no one known: what a machine that was removed, or leaves, goes on with. */
  const anew = () => {
    spent = [...new Set([...spent, ...persons])];
    own = makeKey();
    filed = null;
    handed = null;
    persons = [];
    words = [];
    said = [];
    cards = new Map();
    mine = null;
    seq = 0;
    blocked = new Set();
    worked = null;
  };
  /** What this machine's person said of others while no key of theirs was at hand, signed now. */
  const signWords = () => {
    const by = hand();
    if (!by) return;
    const signed = new Set(said.flatMap((s) => (s.type === "member" && s.from === own.public && persons.includes(s.by) ? [`${markOf(s.key)} ${s.person ?? ""} ${s.role} ${s.works}`] : [])));
    for (const w of words) if (!signed.has(`${markOf(w.key)} ${w.person ?? ""} ${w.role} ${w.works}`) && !stand().gone.has(markOf(w.key))) said = [...said, sayMember(w, by)];
    words = [];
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
     * The person's key the desktop app keeps, handed over at its start. False where it speaks for a machine that was
     * removed, or is none: the app makes another then.
     * @param {unknown} kept  the private key
     */
    takePerson(kept) {
      const pub = publicOf(kept);
      if (!pub || spent.includes(pub)) return false;
      const pair = { public: pub, private: String(kept) };
      if (handed?.public === pub) return true;
      moved(() => {
        // The key kept here vouches for the app's, so the others know it, and is let go.
        if (!persons.includes(pub) && filed) said = [...said, sayMember({ key: own.public, person: pub, role: "own", works: true, until: null }, { machine: own.public, person: filed })];
        handed = pair;
        filed = null;
        if (!persons.includes(pub)) persons = [...persons, pub];
        signWords();
      });
      return true;
    },
    /** The person's key made and kept here, where none is at hand: a Filament no app runs. */
    filePerson() {
      if (handed || filed) return;
      moved(() => {
        filed = makeKey();
        persons = [...persons, filed.public];
        signWords();
      });
    },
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
    /** Whether a person's key spoke for a machine since removed, whose old words it would bring back. @param {string} person */
    isSpent: (person) => spent.includes(person) || said.some((s) => (s.type === "member" && s.person === person && stand().gone.has(markOf(s.key))) || (s.type === "removal" && s.stays.some((r) => r.person === person && stand().gone.has(markOf(r.key))))),
    /** Whether a machine not known here is the person's by the words it brings with it. @param {unknown} statements @param {string} key */
    knownBy(statements, key) {
      const list = (Array.isArray(statements) ? statements : []).map(readStatement).filter((s) => !!s);
      return standing({ ...known(), said: heardWith(known(), /** @type {Statement[]} */ (list), now()).said }, now()).members.has(markOf(key));
    },
    /** What was said of a machine's removal, for it to hear. @param {string} key @returns {Statement[]} */
    removalOf: (key) => said.filter((s) => s.type === "removal" && (s.key === key || s.gone.includes(markOf(key)))).slice(0, 8),
    /** This machine as it introduces itself; `to`: a rented machine's mark, which learns its name and no address. @param {{ to?: string }} [o] @returns {Introduction} */
    introduction: ({ to = "" } = {}) => ({ key: own.public, person: (handed ?? filed)?.public ?? null, card: to ? cardTo(to) : (mine ?? signCard([])) }),
    /** This machine's card with the addresses it answers at now, signed anew where anything of it changed. @param {import("./statements.js").CardWay[]} ways @returns {Card} */
    card(ways) {
      const was = mine;
      const card = signCard(ways);
      if (card !== was) save();
      return card;
    },
    /** All this machine heard, for a machine that counts: who belongs, and — to one of the person's own — each one's card; to a rented one this one's name. @param {string} mark @returns {{ statements: Statement[], cards: Card[] }} */
    news: (mark) => ({ statements: said, cards: stand().members.get(mark)?.role === "own" ? [...(mine ? [mine] : []), ...[...cards.values()].filter((c) => !c.to)] : [cardTo(mark)] }),
    /** For a machine removed here, which counts no more: who belongs, its own removal among it. @param {string} mark */
    newsOfRemoval: (mark) => (stand().gone.has(mark) ? { statements: said } : {}),
    /**
     * What a machine that counts told, taken: each word by its signature and its signer, each card by its machine's own.
     * @param {{ statements?: unknown, cards?: unknown }} told @returns {boolean} whether anything was new
     */
    hear({ statements, cards: given }) {
      const had = new Set(said.map(textOf));
      const list = (Array.isArray(statements) ? statements : []).filter((s) => !(s && typeof s === "object" && isHad(had, s))).map(readStatement);
      const next = heardWith(known(), /** @type {Statement[]} */ (list.filter((s) => !!s)), now());
      const signed = (Array.isArray(given) ? given : []).slice(0, MEMBERS_MOST * 2).filter((c) => !sameCard(c)).map(readCard);
      const holds = next.news ? standing({ ...known(), said: next.said }, now()).members : stand().members;
      // One of this machine's own it does not remember — its folder put back from a copy —: the next one goes past it.
      const past = Math.max(0, ...signed.flatMap((c) => (c?.key === own.public && !c.to && c.seq >= seq ? [c.seq] : [])));
      const fresh = signed.flatMap((c) => (c && (!c.to || c.to === markOf(own.public)) && holds.has(markOf(c.key)) && c.seq > (cards.get(markOf(c.key))?.seq ?? 0) && !idTaken(c, holds) ? [c] : []));
      if (!next.news && !past && !fresh.length) return false;
      moved(() => {
        said = next.said;
        if (past) {
          seq = past;
          mine = null;
        }
        for (const c of fresh) if (c.seq > (cards.get(markOf(c.key))?.seq ?? 0)) cards.set(markOf(c.key), c);
      }, { cards: !!past || fresh.length > 0 });
      return true;
    },
    /**
     * A machine taken as the person's, on their press here. Its word passes on as it is signed: now where the person's
     * key is at hand, else once the app that keeps it is here. Throws in words where it may not be.
     * @param {Introduction} who @param {{ role?: import("./statements.js").Role, until?: number | null }} [o]
     */
    add(who, { role = "own", until = null } = {}) {
      const card = readCard(who?.card);
      if (!isKey(who?.key) || !(who.person === null || isKey(who.person)) || card?.key !== who.key) throw new Error("that machine did not say who it is in a way this Filament reads: update Filament on it");
      if (who.key === own.public) throw new Error("that is this machine itself");
      if (stand().gone.has(markOf(who.key)) || (who.person && this.isSpent(who.person))) throw Object.assign(new Error(`${card.name} was removed from your machines before, and comes back with new keys`), { gone: true });
      if (idTaken(card, stand().members)) throw new Error(`another of your machines goes by the id ${card.name} says: one of the two holds a copy of the other's data folder`);
      if (stand().members.size >= MEMBERS_MOST - 1 && !stand().members.has(markOf(who.key))) throw new Error(`${MEMBERS_MOST} machines are the most: remove one first`);
      const unsaved = moved(() => {
        words = [...words, { key: who.key, person: role === "own" ? who.person : null, role, works: role === "own", until: role === "rented" ? until : null }];
        cards.set(markOf(who.key), card);
        signWords();
      });
      if (unsaved) throw new Error(`the machine could not be kept: ${unsaved}`);
    },
    /**
     * A machine removed from the person's, for good and everywhere, on their press here; with it `also`, those it alone
     * brought that the person does not know. Throws in words where the person's key is not at hand.
     * @param {string} mark @param {{ lost?: boolean, also?: string[] }} [o]
     */
    remove(mark, { lost = false, also = [] } = {}) {
      const by = hand();
      const goes = [mark, ...also].flatMap((m) => stand().members.get(m) ?? []);
      if (!goes.length || goes[0].mark !== mark) throw new Error("no machine of yours is that one");
      if (!by) throw new Error("your key here is kept by the Filament app: open it, and remove the machine in its window");
      const unsaved = moved(() => {
        words = words.filter((w) => !goes.some((g) => g.key === w.key));
        for (const g of goes) {
          const { members: all, gone } = stand();
          said = [...said, sayRemoval({ key: g.key, lost, stays: staysWithout(all.values(), goes.map((x) => x.mark)), gone: [...gone.keys()] }, by)];
          worked = null;
        }
      });
      if (unsaved) throw new Error(`the machine is removed until Filament restarts: ${unsaved}`);
    },
    /** A machine shut out here alone, or let in again, whatever the others say. @param {string} mark @param {boolean} on */
    block(mark, on) {
      if (blocked.has(mark) === on) return;
      moved(() => {
        if (on) blocked.add(mark);
        else blocked.delete(mark);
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
   * at the wrong one's address. The first to say it keeps it. @param {Card} c @param {ReadonlyMap<string, unknown>} holds
   */
  function idTaken(c, holds) {
    return c.id === machine().id.toLowerCase() || [...cards].some(([mark, x]) => x.id === c.id && x.key !== c.key && holds.has(mark));
  }
  /** A card kept already, as it came. @param {any} c */
  function sameCard(c) {
    const had = c?.key === own.public ? mine : typeof c?.key === "string" ? cards.get(markOf(c.key)) : null;
    return !!had && had.sig === c.sig && had.seq === c.seq;
  }
}

/** Whether a statement is one kept already, read no further: its signature was checked when it came. @param {Set<string>} had @param {any} s */
const isHad = (had, s) => {
  try {
    return had.has(textOf(s));
  } catch {
    return false;
  }
};

/** @typedef {ReturnType<typeof createGroup>} Group */
