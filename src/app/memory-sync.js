// @ts-check
// The person's memories kept the same on all their own machines (Settings › Machines, "The same on your machines"). Each says to the
// others where its memories stand (`said`), as they tell each other what they know (services/group/keeper.js); one that
// hears it is behind asks for what changed, a page at a time, and takes it in (services/memory/claim-sync.js). Nobody is
// asked first and none has to be on: what one learned while another slept is asked for as that one wakes.
//
// What holds everywhere goes to every machine; a project's memories to those that have the project, known by its
// repository's address and its place in it, never by a folder's name (`sameProject`). A server the person rents is told
// nothing.
import { pageWhole } from "../services/memory/claim-sync.js";

/** How long a change here waits for the ones that follow it, and how often the others are told at most. */
const QUIET_MS = 5000;
const TELL_MS = 30_000;
/** What one machine is asked in one go at most: far more than a person's memories are. */
const PAGES_MOST = 2000;
const PROJECTS_MOST = 5000;

/**
 * What a project is known by on every machine: its repository's address and its place in it (`git`), or, where it has
 * none, its first commit (`root`), and what a move between two machines named it (`names`).
 * @typedef {{ git: string | null, root: string | null, names: string[] }} ProjectNames
 */
/** Whether two machines' projects are one. @param {ProjectNames} a @param {ProjectNames} b */
export const sameProject = (a, b) => (a.git && b.git ? a.git === b.git : (!a.git && !b.git && !!a.root && a.root === b.root) || a.names.some((n) => b.names.includes(n)));

const wordOr = (/** @type {unknown} */ v) => (typeof v === "string" && v && v.length <= 600 ? v : null);
/** What one that keeps its memories to itself is said to do, whatever its reason. */
const KEPT = "its memories are kept to itself";
const countOf = (/** @type {unknown} */ v) => (Number.isSafeInteger(v) && Number(v) >= 0 ? Number(v) : 0);

/** Where a machine's memories stand, or how far one was heard; null for anything else. @param {any} v @returns {Head | null} */
const headOf = (v) => (typeof v?.epoch === "string" && Number.isSafeInteger(v.rev) && v.rev >= 0 ? { epoch: v.epoch.slice(0, 80), rev: v.rev } : null);
/** @typedef {{ epoch: string, rev: number }} Head */

/**
 * @param {{
 *   archive: () => import("../services/memory/archive.js").Archive | null, kept: () => string, me: () => string,
 *   peer: (mark: string) => string | null, ask: (mark: string, q: Record<string, unknown>) => Promise<any>,
 *   named: (projects: { id: string, cwd: string }[]) => Promise<Map<string, ProjectNames>>,
 *   came: (moved: number[]) => void, tell: () => void, changed?: () => void,
 *   log?: (level: string, msg: string) => void, now?: () => number, quietMs?: number, tellMs?: number }} o
 *   `archive`: null while it is closed; `kept`: why this machine keeps its memories to itself, "" while it shares them;
 *   `me`: this machine's mark; `peer`: the name of one of the person's own machines by its mark, null for any other;
 *   `ask`: one of them asked now; `named`: what these projects are known by, none for one whose folder is not there;
 *   `came`: something changed here, and those of it that stand otherwise now; `tell`: the others are told where this one stands; `changed`: how it stands with one is another now
 */
export function createMemorySync({ archive, kept, me, peer, ask, named, came, tell, changed = () => {}, log = () => {}, now = Date.now, quietMs = QUIET_MS, tellMs = TELL_MS }) {
  const on = () => kept() === "";
  /** Where each machine said it stands. @type {Map<string, Head>} */
  const heads = new Map();
  /** How far each said it has taken this one's in. @type {Map<string, Head | null>} */
  const took = new Map();
  /** How each was asked last. @type {Map<string, { at: number, words: string, off?: boolean }>} */
  const last = new Map();
  /** Those looked at now, each once however many ask, and those of them asked for more. @type {Map<string, Promise<void>>} */
  const asking = new Map();
  /** @type {Set<string>} */
  const pulling = new Set();
  /** What the projects here were known by as each was asked last: one opened or given a remote since is asked for, though nothing changed there. @type {Map<string, string>} */
  const asked = new Map();
  /** How each was shown to stand last. @type {Map<string, string>} */
  const shown = new Map();
  let stopped = false;
  /** Whether the others heard last that this one shares, and whether it did as it was looked at last. */
  let shares = false, was = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let told = 0;

  /** The projects here (`of`: those of these alone), and what each is known by. @param {import("../services/memory/archive.js").Archive} a @param {ReadonlyMap<string, unknown>} [of] */
  const mine = async (a, of) => {
    const rows = a.sync.projects().filter((p) => p.cwd && (!of || of.has(p.id)));
    const names = await named(rows);
    return rows.flatMap((p) => (names.has(p.id) ? [{ ...p, is: /** @type {ProjectNames} */ (names.get(p.id)) }] : []));
  };

  /**
   * What another of the person's machines asks: how this one's memories stand (`list`), a page of a scope's, or the names
   * of those deleted for good; or it says how far it has taken them in (`took`). @param {any} q @param {string} mark
   */
  const answer = async (q, mark) => {
    const a = archive();
    if (!a || !on()) return { off: true, why: KEPT };
    if (q?.took) {
      await hearTook(mark, q.took);
      show(mark);
      return {};
    }
    const from = countOf(q?.from), epoch = String(q?.epoch ?? "");
    if (q?.list) {
      const { projects, ...at } = a.sync.scopes();
      const its = await mine(a, projects);
      return { ...at, tidied: a.sync.tidied(null), projects: its.map((p) => ({ id: p.id, ...p.is, rev: projects.get(p.id), tidied: a.sync.tidied(p.id) })) };
    }
    if (q?.gone) return a.sync.gone({ epoch, from });
    if (typeof q?.heard === "string") return { at: headOf(a.sync.heard(mark, q.heard)) };
    if (typeof q?.scope !== "string") return { why: "it was asked what this Filament does not know: update it" };
    const project = q.scope === "*" ? null : a.sync.projects().find((p) => p.id === q.scope);
    if (project === undefined) return { why: "that project is not there now" };
    return a.sync.page({ project: project?.id ?? null, epoch, from, me: me(), root: project?.cwd ?? null });
  };

  /** One of them asked, and what it answered. @param {string} mark @param {Record<string, unknown>} q */
  const asks = async (mark, q) => {
    const r = await ask(mark, q);
    if (r?.off) throw Object.assign(new Error(String(r.why || KEPT).slice(0, 200)), { off: true });
    if (!r || r.why) throw new Error(String(r?.why || "its Filament is older and shares no memories yet: update it").slice(0, 200));
    const a = archive();
    if (!a || !on() || !peer(mark) || stopped) throw Object.assign(new Error("it was switched off meanwhile"), { off: true });
    return { r, a };
  };
  /**
   * Whether another page is due: one that says there is more, but gives nothing past what was heard, or more than anyone's
   * memories are, would be asked for ever. @param {{ more: boolean, epoch: string, to: number }} page @param {Head | null} was @param {number} i
   */
  const goesOn = (page, was, i) => {
    if (page.more && (i >= PAGES_MOST || (was?.epoch === page.epoch && page.to <= was.rev))) throw new Error("it says there is more, and gives nothing new");
    return page.more;
  };

  /** How far one took this machine's memories in: what waited for that is let go. @param {string} mark @param {any} v @returns {Promise<void>} */
  const hearTook = async (mark, v) => {
    const had = took.get(mark), at = headOf(v);
    took.set(mark, at);
    if (at && (at.epoch !== had?.epoch || at.rev !== had.rev)) await letGo(mark).catch(() => {}); // asleep again: at its next word
  };
  /**
   * What one moved to a project this machine has not, once it heard all this one has to say of it: it says how far of
   * each project itself, for one it has no more it passed by. @param {string} mark
   */
  const letGo = async (mark) => {
    const its = on() && peer(mark) ? (archive()?.sync.leavesIn(mark) ?? []) : [];
    if (!its.length) return;
    /** @type {Map<string, Head | null>} */
    const far = new Map();
    for (const p of its) far.set(p, headOf((await asks(mark, { heard: p })).r.at));
    if (archive()?.sync.leave(mark, far, me())) came([]);
  };

  /** What one machine knows and this one does not yet, asked for and taken in. @param {string} mark @param {Awaited<ReturnType<typeof mine>>} its  the projects here */
  const pull = async (mark, its) => {
    const { r: list, a } = await asks(mark, { list: true });
    const head = { epoch: String(list.epoch), rev: countOf(list.rev) };
    let n = 0;
    /** Whether a scope there says nothing new. @param {string} scope @param {unknown} rev */
    const heardAll = (scope, rev) => {
      const h = a.sync.heard(mark, scope);
      return !!h && h.epoch === head.epoch && h.rev >= countOf(rev);
    };
    const isOf = new Map(its.map((p) => [p.id, p.is]));
    const kin = (/** @type {string} */ x, /** @type {string} */ y) => ((p, q) => !!p && !!q && sameProject(p, q))(isOf.get(x), isOf.get(y));
    /** @param {string} scope @param {{ id: string, cwd: string } | null} into  the project here, null for what holds everywhere @param {string[]} [clones]  every folder of it here */
    const take = async (scope, into, clones) => {
      for (let i = 1; ; i++) {
        const h = a.sync.heard(mark, scope);
        // Taken into another project here before, or into none: from the start.
        const at = h && h.project === (into?.id ?? null) ? h : { epoch: "", rev: 0 };
        const { r: page } = await asks(mark, { scope, epoch: at.epoch, from: at.rev });
        if (!pageWhole(page)) throw new Error("it answered with words this Filament does not know: update the older of the two");
        const did = a.sync.take({ page, project: into?.id ?? null, clones, kin, peer: mark, scope, me: me(), root: into?.cwd ?? null });
        // Deleted here meanwhile: asked for from the start, should it be opened again.
        if (!did) return;
        if (did.moved.length || did.arrived.length) came(did.moved);
        n += did.changed;
        if (!goesOn(page, at, i)) return;
      }
    };
    if (!heardAll("*", list.everywhere)) await take("*", null);
    a.sync.hearTidied(null, countOf(list.tidied));
    for (const p of (Array.isArray(list.projects) ? list.projects : []).slice(0, PROJECTS_MOST)) {
      const is = { git: wordOr(p?.git), root: wordOr(p?.root), names: (Array.isArray(p?.names) ? p.names : []).map(wordOr).filter((/** @type {string | null} */ x) => x !== null) };
      const same = its.filter((x) => sameProject(x.is, is));
      if (typeof p?.id !== "string" || !same.length) continue;
      // Of two clones here, the one another machine's are taken into already, else the one last worked in.
      const bound = a.sync.bound();
      const into = same.find((x) => a.sync.heard(mark, p.id)?.project === x.id) ?? same.find((x) => bound.has(x.id)) ?? same.reduce((m, x) => (x.last > m.last ? x : m));
      if (!heardAll(p.id, p.rev) || a.sync.heard(mark, p.id)?.project !== into.id) await take(p.id, into, same.map((x) => x.id));
      a.sync.hearTidied(into.id, countOf(p.tidied));
    }
    // After the pages: a memory another chat taught too has its other name here by now, and stays.
    for (let i = 1, more = !heardAll("-", list.gone); more; i++) {
      const h = a.sync.heard(mark, "-");
      const { r } = await asks(mark, { gone: true, epoch: h?.epoch ?? "", from: h?.rev ?? 0 });
      if (!Array.isArray(r.gone)) throw new Error("it answered with words this Filament does not know");
      const went = a.sync.hearGone(r.gone);
      if (went) came([]);
      a.sync.hearTo(mark, "-", { epoch: String(r.epoch), rev: countOf(r.to) });
      n += went;
      more = goesOn({ more: r.more === true, epoch: String(r.epoch), to: countOf(r.to) }, h, i);
    }
    a.sync.hearTo(mark, "#", head);
    await letGo(mark);
    await asks(mark, { took: head });
    if (n) log("info", `memory: ${n} of ${peer(mark)}'s memories taken in here`);
  };

  /** Whether one says more than was heard of it. @param {string} mark */
  const newer = (mark) => {
    const said = heads.get(mark), h = archive()?.sync.heard(mark, "#");
    return !!said && (!h || h.epoch !== said.epoch || h.rev < said.rev);
  };
  /** What one is asked for now: the projects here as they are known, where it says something new or they are others than it was asked with last. @param {string} mark */
  const due = async (mark) => {
    const may = () => !stopped && on() && heads.has(mark) && !!peer(mark);
    const a = archive();
    if (!a || !may()) return null;
    const its = await mine(a);
    const known = JSON.stringify(its.map((p) => [p.id, p.is]));
    return may() && (newer(mark) || asked.get(mark) !== known) ? { its, known } : null;
  };

  /** How it stands with one: when it was last heard or asked, why it could not be, and whether both hold the same. @param {string} mark */
  const standing = (mark) => {
    const here = on() ? archive()?.sync.head() : null, its = took.get(mark);
    const same = !!here && heads.has(mark) && !newer(mark) && its?.epoch === here.epoch && its.rev >= here.rev;
    return { ...(last.get(mark) ?? {}), ...(pulling.has(mark) ? { asking: true } : {}), ...(same ? { same } : {}) };
  };
  /** Said where it is another than was shown. @param {string} mark @param {{ words: string, off?: boolean }} [to] */
  const show = (mark, to) => {
    if (to) last.set(mark, { at: now(), ...to });
    if (stopped || !archive()) return;
    const is = JSON.stringify({ ...standing(mark), at: 0 });
    if (is === shown.get(mark)) return;
    shown.set(mark, is);
    changed();
  };

  /** One asked until nothing it says is new. @param {string} mark @returns {Promise<void>} */
  const catchUp = (mark) => {
    const had = asking.get(mark);
    if (had) return had;
    const p = Promise.resolve().then(async () => {
      try {
        let more = await due(mark);
        for (let i = 0; i < 5 && more; i++) {
          pulling.add(mark);
          show(mark);
          await pull(mark, more.its);
          asked.set(mark, more.known);
          more = await due(mark);
        }
        pulling.delete(mark);
        if (heads.has(mark) && on()) show(mark, { words: "" });
      } catch (/** @type {any} */ e) {
        const words = String(e?.message || e);
        if (!stopped && last.get(mark)?.words !== words && !e?.off) log("warn", `memory: ${peer(mark) ?? "another machine"}'s could not be read: ${words}`);
        pulling.delete(mark);
        show(mark, { words, ...(e?.off && { off: true }) });
      } finally {
        asking.delete(mark);
      }
    });
    asking.set(mark, p);
    return p;
  };
  /**
   * Looked at again: a machine that is the person's no more, or shut out here, is heard from the start should it come
   * again; any other is asked for what it said and was not asked for yet.
   */
  const look = () => {
    if (stopped) return;
    for (const mark of new Set([...heads.keys(), ...(archive()?.sync.peers() ?? [])])) {
      if (peer(mark)) {
        if (on()) void catchUp(mark);
        continue;
      }
      for (const m of [heads, took, last, asked, shown]) m.delete(mark);
      archive()?.sync.unhear({ peer: mark });
    }
  };
  /** A memory changed here, or this machine shares them no more: the others are told, once it is quiet. */
  const moved = () => {
    if (stopped || timer || (!on() && !shares)) return;
    timer = setTimeout(() => {
      timer = null;
      told = now();
      tell();
      for (const mark of heads.keys()) show(mark);
    }, Math.max(quietMs, told + tellMs - now()));
    timer.unref?.();
  };

  return {
    /** Where this machine's memories stand, for one of the person's own, and how far that one's were taken in; null while they are kept to it. @param {string} mark */
    said: (mark) => {
      const a = archive();
      shares = !!a && on();
      return a && shares ? { ...a.sync.head(), took: headOf(a.sync.heard(mark, "#")) } : null;
    },
    /** One of the person's own machines says where its memories stand. @param {string} mark @param {any} said */
    heard(mark, said) {
      if (stopped) return;
      const at = headOf(said);
      void hearTook(mark, said?.took);
      if (!at) {
        heads.delete(mark);
        return show(mark, { words: KEPT, off: true });
      }
      heads.set(mark, at);
      if (on()) void catchUp(mark);
    },
    answer,
    moved,
    look,
    standing,
    /** Its switch moved, memory went on or off, or its archive opened: where it shares again what the others said meanwhile is asked for, and they hear. */
    turned() {
      const is = !!archive() && on();
      if (is === was) return;
      was = is;
      look();
      moved();
    },
    /** Why this machine keeps its memories to itself ("" while it shares them), and whether another one shares them with it. */
    here: () => ({ kept: kept(), shared: on() && [...heads.keys()].some((mark) => peer(mark)) }),
    /** Whether another machine has a project of here too, and keeps what it learned in it when it is deleted here. @param {string} project */
    keeps: (project) => on() && !!archive()?.sync.peersOf(project).some((mark) => peer(mark)),
    /** Every one asked for what it knows now, as far as it said. */
    catchUp: () => Promise.all([...heads.keys()].map(catchUp)).then(() => {}),
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await Promise.all(asking.values());
    },
  };
}
