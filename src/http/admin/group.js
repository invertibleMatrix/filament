// @ts-check
// The admin API's group area, `groupRoutes` (one group of machines, 12-25): the person's machines let each other in for
// their keys (services/group), so one added on any of them is every other's.
//   Before any caller is known, over a way no one reads (guards.js `sealedWay`):
//     POST /group/hello   this machine proves which one it is; nothing is told.
//     POST /group/enter   one of the person's machines proves itself: told the news, its agents given a device, or — by
//                         its person's key — a window given a code. A stranger's proof opens nothing.
//   A person's press, here or on a full device's window of this machine (press.js, the door's rows):
//     POST /group/join    the other half of an Add: the machine that adds introduces itself, and this one takes it.
//     POST /group/machines/:mark/phone   a phone just paired here let in at another of them.
//     POST /group/machines, DELETE /group/machines/:mark, …/block, POST /group/leave, POST /group/machines/:mark/open
//   GET /group            who is the person's, for the page, the app and the command line.
import { sendJson } from "../../app/pipeline/respond.js";
import { drives, sealedWay } from "../guards.js";
import { guard } from "./guard.js";
import { ANSWER_MOST, deviceText } from "../../services/group/entry.js";
import { MEMBER_GRANTS } from "../../services/group/grants.js";
import { isMark, markOf, sameText } from "../../services/group/keys.js";
import { SELF } from "../../services/group/table.js";
import { machineIdOf } from "../../services/devices.js";

/** The rows answered before any caller is known (index.js), as a pairing's claim is: each proves itself. */
export const GROUP_OPEN_PATHS = Object.freeze(["/group/hello", "/group/enter"]);
/** How long after a pairing its window may put a machine in the place of the one it was, and a phone be let in at the others: an older one may be stolen. */
const PAIRED_MS = 10 * 60_000;
/** How long a look at every machine is waited on. */
const SYNC_MS = 5000;
/** The most a caller nobody knows yet says at one of them, or at a pairing's claim. */
export const OPEN_BODY_BYTES = ANSWER_MOST;

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function groupRoutes(a) {
  /** @returns {import("../../services/group/index.js").Group | null} */
  const group = () => a.group ?? null;
  const machine = () => a.machine?.get?.() ?? null;
  /** @param {any} r */
  const none = (r) => sendJson(r.res, 503, { error: "this Filament keeps no group of machines" });
  /** @param {any} r */
  const localOnly = (r) => (r.who?.kind === "local" ? null : sendJson(r.res, 403, { error: "this is asked on the machine itself: open Filament there" }));
  /** @param {any} r */
  const managers = (r) => (drives(r.who) ? null : sendJson(r.res, 403, { error: "only this computer, or a device that drives it, sees and changes your machines" }));
  /** A key of the person's at hand here, where one can be: the app is asked for it, or, where none runs this Filament, one is made and kept (server.js). */
  const personHere = async () => void (await a.personHere?.());
  /** @param {import("../../services/group/index.js").GroupMember} m */
  const nameOf = (m) => m.card?.name || "A machine";
  /** The machines as said to the person: names and addresses, never keys. */
  const said = () => {
    const g = /** @type {import("../../services/group/index.js").Group} */ (group());
    const all = g.members();
    const names = new Map(all.map((m) => [m.mark, nameOf(m)]));
    return all
      .map((m) => ({
        mark: m.mark, id: m.card?.id ?? "", name: nameOf(m), kind: m.card?.kind ?? "", role: m.role, works: m.works, until: m.until, blocked: m.blocked, ways: m.card?.ways ?? [],
        by: m.by.map((x) => (x === SELF ? { here: true } : { mark: x, name: names.get(x) ?? "" })),
        brought: g.broughtBy(m.mark).map((x) => ({ mark: x, name: names.get(x) ?? "" })),
        ...(a.groupKeeper?.standing?.(m.mark) ?? {}),
        ...(m.role === "own" && !g.rentedHere() && a.memorySync ? { memories: a.memorySync.standing(m.mark) } : {}),
        ...(m.role === "own" && !g.rentedHere() && a.sameSync ? { settings: a.sameSync.standing(m.mark) } : {}),
      }))
      .sort((x, y) => x.name.localeCompare(y.name));
  };
  /** The machine a row names. @param {any} r */
  const named = (r) => group()?.member(decodeURIComponent(r.params.mark)) ?? null;
  /** What a service throws in words, answered. @param {any} r @param {() => unknown} act */
  const tried = async (r, act) => {
    try {
      await act();
      return null;
    } catch (/** @type {any} */ e) {
      return sendJson(r.res, 409, { error: String(e?.message || e), ...(e?.gone ? { gone: true } : {}) });
    }
  };
  return [
    [
      "POST",
      "/group/hello",
      guard(async (r) => {
        if (!a.groupEntry) return none(r);
        const got = a.groupEntry.hello(await r.json());
        return got ? sendJson(r.res, 200, got, { "cache-control": "no-store" }) : sendJson(r.res, 400, { error: "a hello names its machine's key and a once" });
      }),
    ],
    [
      // `{ key, person, once, as, sig, statements?, cards?, device?, agents? }` (services/group/entry.js). → what this
      // machine heard of the person's machines (`news`), and `agents` or `code`. `agents`: how the caller's agents stand
      // here by the device it keeps (`device`, and `deviceProof` that it holds its token): `known`, `ask` where it has none that stands and may have one, "" where it
      // may not; `proof`, that this machine handed that one out (devices.js `proofOf`); asked for (`agents: true`), the device made, its token this once. `code`: a window's.
      // One this machine does not know yet comes in by what it brings: a word signed by one it holds.
      "POST",
      "/group/enter",
      guard(async (r) => {
        const g = group();
        if (!g || !a.groupEntry || !a.devices) return none(r);
        if (!sealedWay(r.req)) return sendJson(r.res, 403, { error: "your machines let each other in over https" });
        const b = await r.json();
        const who = a.groupEntry.prove(b);
        if ("why" in who) return sendJson(r.res, 403, { error: who.why });
        const here = machine();
        // One removed is so for good, whatever it brings: none of it is worked through.
        if (g.isGone(who.key)) return sendJson(r.res, 403, { error: `${here?.name || "This machine"} heard that machine was removed from yours`, removed: true, statements: g.removalOf(who.key) });
        if (!g.member(who.mark) && !g.knownBy(b.statements, who.key)) return sendJson(r.res, 403, { error: "that machine is none of yours here", unknown: true });
        g.hear(b, { by: who.mark });
        const m = g.member(who.mark);
        if (!m) return sendJson(r.res, 403, { error: "that machine is none of yours here", unknown: true });
        if (m.blocked) return sendJson(r.res, 403, { error: `${nameOf(m)} is shut out on ${here?.name || "that machine"}: let it in again in Settings › Machines there`, blocked: true });
        if (who.as === "machine") a.groupKeeper?.heard?.(who.mark, b);
        if (who.as === "machine" && b.wake !== undefined) return sendJson(r.res, 200, { machine: here, woke: (await a.groupKeeper?.wakeFor?.(who.mark, b.wake)) === true });
        if (who.as === "machine" && b.gitLogin !== undefined) return sendJson(r.res, 200, { machine: here, git: m.role === "own" && a.gitLogins ? await a.gitLogins.lend(who.mark, b.gitLogin) : { why: "none is lent to a server you rent" } }, { "cache-control": "no-store" });
        // What the person's own machines share, a page at a time (server.js `shared`); a server they rent is told nothing.
        if (who.as === "machine" && typeof b.asks === "string") return sendJson(r.res, 200, { machine: here, says: m.role === "own" ? await a.shared?.(who.mark, b.asks, b.q) : { off: true, why: "nothing is shared with a server you rent" } }, { "cache-control": "no-store" });
        const answer = { machine: here, role: m.role, works: m.works, news: g.news(who.mark), ...a.groupKeeper?.self?.(who.mark) };
        if (who.as === "window") {
          if (m.role !== "own" || !m.persons.includes(who.person)) return sendJson(r.res, 403, { error: `${here?.name || "That machine"} does not know the key your Filament app keeps on ${nameOf(m)}: add ${nameOf(m)} again from another of your machines`, person: true });
          const phone = machineIdOf(b.phone);
          if (b.phone !== undefined && (!phone || a.devices.phoneEnded(phone))) return sendJson(r.res, 403, { error: "that phone was let go of: pair it again" });
          const open = a.devices.startPairing({ scope: "full", member: who.mark, phone });
          a.log?.("info", `group: a ${phone ? "phone" : "window"} of ${nameOf(m)} was given a code`);
          return sendJson(r.res, 200, { ...answer, code: open.code, leftMs: open.leftMs, ...(phone ? { phone } : {}) }, { "cache-control": "no-store" });
        }
        const may = m.role === "own" && m.works;
        const has = typeof b.device === "string" && b.device ? a.devices.get(b.device) : null;
        const stands = may && has?.scope === "agent" && has.revokedAt == null && (has.member ? has.member === who.mark : a.devices.machineOf(has.id) === m.card?.id);
        if (stands && !has.member && typeof b.deviceProof === "string" && sameText(b.deviceProof, a.devices.proofOf(has.id, deviceText(String(b.deviceOnce ?? ""), markOf(g.key()), who.mark)))) {
          a.devices.knowMember(has.id, who.mark);
          a.remoteCopies?.repaired?.(has.id);
        }
        if (!may || b.agents !== true) return sendJson(r.res, 200, { ...answer, agents: stands ? "known" : may ? "ask" : "", ...(stands ? { proof: a.devices.proofOf(b.device, deviceText(String(b.deviceOnce ?? ""), who.mark, markOf(g.key()))) } : {}) }, { "cache-control": "no-store" });
        const got = a.devices.mintMember(who.mark, { machine: m.card?.id, from: nameOf(m), grants: MEMBER_GRANTS });
        if (!got.ok) return sendJson(r.res, 500, { error: got.why });
        a.remoteCopies?.repaired?.(got.device.id, { from: got.was });
        a.log?.("info", `group: ${got.device.name} let in`);
        return sendJson(r.res, 200, { ...answer, agents: { device: got.device, token: got.token } }, { "cache-control": "no-store" });
      }),
    ],
    [
      // `person`: where the key of the person's is that signs here ("app", "file", "" for none at hand); `strange`: the
      // others do not know it, as the one before it was lost; `unread`: this machine's list was lost, and no machine
      // added since; `link`: how this one is reached from anywhere (services/link); `mark`, this machine as the others know it; `machines`: the person's others; `gone`: the marks of those removed.
      "GET",
      "/group",
      guard((r) => {
        const g = group();
        if (!g) return none(r);
        const no = managers(r);
        if (no) return no;
        const { card } = g.introduction();
        return sendJson(r.res, 200, { machine: machine(), mark: markOf(g.key()), kind: card.kind, person: g.personAt(), strange: g.personStrange(), unread: g.unread(), ways: card.ways, link: a.link?.state?.() ?? null, ...(a.memorySync && !g.rentedHere() ? { memories: a.memorySync.here() } : {}), ...(a.sameSync && !g.rentedHere() ? { settings: a.sameSync.here() } : {}), machines: said(), gone: g.gone() });
      }),
    ],
    [
      // This machine's introduction, for the app or the command line that adds a machine from here; `to`: the mark of a
      // server the person's machines open and that opens none, which learns this one's name and no address.
      "POST",
      "/group/introduction",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = localOnly(r);
        if (no) return no;
        const b = await r.json();
        // One that names no machine is told nothing: said to no one, it would give this machine's addresses.
        if (b?.to !== undefined && !isMark(b.to)) return sendJson(r.res, 400, { error: "to is the mark of the machine it is said to" });
        await personHere();
        await a.groupKeeper?.card?.();
        return sendJson(r.res, 200, g.introduction({ to: b?.to ?? "" }), { "cache-control": "no-store" });
      }),
    ],
    [
      // The other half of an Add, asked by the machine that adds, whose window is a full device here: `{ who, as,
      // renew? }`. `who`: its introduction, taken as one of the person's own; `as`: what this machine is to be to it.
      // `renew`: this machine's keys are ones that were removed before, and it takes new ones first. → this machine's
      // introduction, and the others it brings. A window introduces the machine it is on alone, by the key it was opened
      // for, or by the id it was paired with: a stolen one brings no other in by this one's word. A machine whose own
      // list was lost comes with new keys and the id it had: the one it was goes for it, where its app paired its window
      // here by a code just now — an older window may be a stolen one's.
      "POST",
      "/group/join",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = managers(r);
        if (no) return no;
        const b = await r.json();
        if (b?.as !== "own" && b?.as !== "rented") return sendJson(r.res, 400, { error: `as is "own" or "rented", not ${JSON.stringify(b?.as ?? null)}` });
        const from = r.who?.kind === "device" ? a.devices?.get(r.who.device.id) : null;
        if (from?.phone) return sendJson(r.res, 403, { error: "a phone is no machine to add: add it on the computer" });
        const id = from && a.devices.machineOf(from.id);
        if (from && !from.member && !id) return sendJson(r.res, 403, { error: "this window was paired without saying which machine it is on: pair it again with a code from Settings › Machines here, then add it" });
        if (from && (from.member ? markOf(String(b.who?.key ?? "")) !== from.member : id !== b.who?.card?.id)) return sendJson(r.res, 403, { error: "this window was opened for one machine, and only that one is added in it: pair the other with a code from Settings › Machines here, then add it" });
        const before = markOf(g.key());
        if (b.renew === true) g.renew({ spare: r.who?.device?.id });
        await personHere();
        await a.groupKeeper?.card?.();
        const was = from && !from.member && Date.now() - from.createdAt < PAIRED_MS ? g.members().find((m) => m.card?.id === id && m.key !== b.who.key && m.role === "own") : null;
        const bad = await tried(r, () => g.add(b.who, { role: "own", instead: was?.mark, was: before }));
        if (bad) return bad;
        const who = g.members().find((m) => m.key === b.who.key);
        a.log?.("info", `group: ${who ? nameOf(who) : "a machine"} is one of your machines`);
        a.groupKeeper?.soon?.();
        return sendJson(r.res, 200, { who: g.introduction(), machines: said() }, { "cache-control": "no-store" });
      }),
    ],
    [
      // A machine added from here: `{ who, role, until? }`, its introduction as it answered `/group/join`.
      "POST",
      "/group/machines",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = localOnly(r);
        if (no) return no;
        const b = await r.json();
        const role = b?.role === "rented" ? "rented" : b?.role === "own" ? "own" : null;
        if (!role) return sendJson(r.res, 400, { error: `role is "own" or "rented", not ${JSON.stringify(b?.role ?? null)}` });
        await personHere();
        const bad = await tried(r, () => g.add(b.who, { role, until: Number.isSafeInteger(b.until) ? b.until : null }));
        if (bad) return bad;
        a.groupKeeper?.soon?.();
        return sendJson(r.res, 200, { machines: said() });
      }),
    ],
    [
      // Removed from the person's machines, for good and on all of them: `{ lost?, also? }`. `also`: the marks of those
      // it alone brought that go with it.
      "DELETE",
      "/group/machines/:mark",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = managers(r);
        if (no) return no;
        const m = named(r);
        if (!m) return sendJson(r.res, 404, { error: "none of your machines is that one" });
        const b = await r.json().catch(() => null);
        await personHere();
        const bad = await tried(r, async () => {
          // Told while it still counts: a machine that hears of it lets no one of yours in from then on.
          g.remove(m.mark, { lost: b?.lost === true, also: Array.isArray(b?.also) ? b.also.filter((/** @type {unknown} */ x) => typeof x === "string") : [] });
        });
        if (bad) return bad;
        a.log?.("info", `group: ${nameOf(m)} was removed from your machines${b?.lost === true ? ", as lost" : ""}`);
        a.groupKeeper?.soon?.({ told: [m] });
        return sendJson(r.res, 200, { machines: said() });
      }),
    ],
    [
      // Shut out here alone, whatever the others say of it, and with it those it alone vouches for; or let in again: `{ on }`.
      "POST",
      "/group/machines/:mark/block",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = managers(r);
        if (no) return no;
        const m = named(r);
        if (!m) return sendJson(r.res, 404, { error: "none of your machines is that one" });
        const b = await r.json();
        if (typeof b?.on !== "boolean") return sendJson(r.res, 400, { error: "on is true, to shut it out here, or false, to let it in again" });
        if (!b.on) await personHere();
        const bad = await tried(r, () => g.block(m.mark, b.on));
        if (bad) return bad;
        a.log?.("info", `group: ${nameOf(m)} is ${b.on ? "shut out" : "let in"} here`);
        if (!b.on) a.groupKeeper?.soon?.();
        return sendJson(r.res, 200, { machines: said() });
      }),
    ],
    [
      // A window of this computer's app opened on one of the person's machines with no code typed: this machine enters it
      // by the person's key, and hands the app the one-use code it got, with the address it answered at.
      "POST",
      "/group/machines/:mark/open",
      guard(async (r) => {
        const g = group();
        if (!g || !a.groupKeeper) return none(r);
        const no = localOnly(r);
        if (no) return no;
        const m = named(r);
        if (!m) return sendJson(r.res, 404, { error: "none of your machines is that one" });
        /** @type {any} */
        let got = null;
        const bad = await tried(r, async () => void (got = await a.groupKeeper.open(m.mark)));
        return bad ?? sendJson(r.res, 200, got, { "cache-control": "no-store" });
      }),
    ],
    [
      // A phone paired here let in at another of the person's machines, on its person's yes: this one enters it by the
      // person's key as a window's `open` does, and hands the phone that machine's one-use code, with where it answers.
      // Within PAIRED_MS of its pairing alone; the phone ends there as it is let go of here (devices.js `endPhone`).
      "POST",
      "/group/machines/:mark/phone",
      guard(async (r) => {
        const g = group();
        if (!g || !a.groupKeeper || !a.devices) return none(r);
        const from = r.who?.kind === "device" ? a.devices.get(r.who.device.id) : null;
        const phone = from && !g.rentedHere() ? a.devices.phoneId(from.id) : "";
        if (!phone) return sendJson(r.res, 403, { error: "a phone paired here with full control is let in at your other machines; this is none" });
        if (Date.now() - from.createdAt >= PAIRED_MS) return sendJson(r.res, 403, { error: "this phone was paired a while ago: pair it again, and your other machines are offered", late: true });
        const m = named(r);
        if (m?.role !== "own" || m.blocked) return sendJson(r.res, 404, { error: "none of your machines is that one" });
        await personHere();
        /** @type {any} */
        let got = null;
        const bad = await tried(r, async () => void (got = await a.groupKeeper.openPhone(m.mark, phone)));
        if (bad) return bad;
        if (a.devices.get(from.id)?.revokedAt != null) return sendJson(r.res, 403, { error: "this phone was let go of meanwhile" });
        a.log?.("info", `group: ${from.name} is let in at ${nameOf(m)}`);
        return sendJson(r.res, 200, got, { "cache-control": "no-store" });
      }),
    ],
    [
      // One that is asleep asked to wake, by the machines that are on its network (services/group/wake.js): whether it
      // did, its row says (`waking`, then `last`).
      "POST",
      "/group/machines/:mark/wake",
      guard(async (r) => {
        const g = group();
        if (!g || !a.groupKeeper) return none(r);
        const no = managers(r);
        if (no) return no;
        const m = named(r);
        if (!m) return sendJson(r.res, 404, { error: "none of your machines is that one" });
        return (await tried(r, () => a.groupKeeper.wake(m.mark))) ?? sendJson(r.res, 200, { machines: said() });
      }),
    ],
    [
      // Told and asked again now, as the page or the command line asks: answered once each said so, or SYNC_MS past.
      "POST",
      "/group/sync",
      guard(async (r) => {
        if (!group()) return none(r);
        const no = managers(r);
        if (no) return no;
        await Promise.race([a.groupKeeper?.run?.(), new Promise((resolve) => void setTimeout(resolve, SYNC_MS).unref())]);
        return sendJson(r.res, 200, { machines: said() });
      }),
    ],
    [
      // The settings, agents and skills that stood differently on each before the machines met: here, and on each.
      "GET",
      "/group/differs",
      guard(async (r) => {
        if (!group() || !a.sameSync) return none(r);
        const no = managers(r);
        if (no) return no;
        return sendJson(r.res, 200, { differs: await a.sameSync.differing() });
      }),
    ],
    [
      // The person picked whose stands for these (`keys`): this machine's, or `from`'s; every machine takes it.
      "POST",
      "/group/differs",
      guard(async (r) => {
        const g = group();
        if (!g || !a.sameSync) return none(r);
        const no = managers(r);
        if (no) return no;
        const b = await r.json();
        if (!Array.isArray(b?.keys) || !b.keys.length || b.keys.some((/** @type {unknown} */ k) => typeof k !== "string")) return sendJson(r.res, 400, { error: "say which: { keys: [...] }, as GET /group/differs lists them" });
        const from = b.from == null ? null : g.member(String(b.from));
        if (b.from != null && from?.role !== "own") return sendJson(r.res, 404, { error: "that machine is none of yours here" });
        const did = await a.sameSync.use(b.keys, from?.mark ?? null);
        return sendJson(r.res, 200, { ...did, differs: await a.sameSync.differing() });
      }),
    ],
    [
      // This machine leaves the person's machines: the others hear it, and it goes on with new keys, knowing no one.
      "POST",
      "/group/leave",
      guard(async (r) => {
        const g = group();
        if (!g) return none(r);
        const no = managers(r);
        if (no) return no;
        /** @type {string[]} */
        let unheard = [];
        const bad = await tried(r, async () => void (unheard = (await (a.groupKeeper ? a.groupKeeper.leave() : g.leave())) ?? []));
        if (bad) return bad;
        a.log?.("info", `group: this machine left your machines${unheard.length ? `, and none of them was reached to hear it: ${unheard.join(", ")}` : ""}`);
        // `unheard`: they let this one in till it is removed on one of them.
        return sendJson(r.res, 200, { machines: said(), ...(unheard.length ? { unheard } : {}) });
      }),
    ],
  ];
}
