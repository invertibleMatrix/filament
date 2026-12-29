// @ts-check
// Continue on another machine, the page's part that draws nothing: the calls — through the desktop app where the page
// is in one, which opens the way there by the window's own sign-in (desktop/lib/chat-moves.js), else this Filament's
// (http/admin/move.js) —, which machine fits the chat best and why, and what its sheet says goes and stays, in words.
import { permissionWords, sizeWords } from "./labels.js";
import { idleOf, memoryOf, modelThere, readPlaces } from "./run-on.js";

/** @typedef {import("./run-on.js").Place} Place */

/** What git ignores, as the scan of a project says it, and the tick that sends all of it (core/stays-behind.js). */
export const IGNORED = "ignored";
export const TAKE_IGNORED = ":ignored";
/** How many of what git ignores a sheet names, the largest. */
const IGNORED_NAMED = 6;

/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * A call that needs a way in on another machine: asked of the app, which opens one by its own sign-in there, else of the
 * server. It answers the server's JSON, or throws its words with the answer (`body`).
 * @param {{ api: (path: string, init?: any) => Promise<any>, bridge?: (p: any) => Promise<any> }} o  `bridge`: the app's
 *   (harness-preload.cjs `filamentMachines.move`); null from it, this page is none it hears, and the server is asked
 */
export const asker = ({ api, bridge }) => async (/** @type {any} */ p, /** @type {string} */ path, /** @type {any} */ init = undefined) => {
  const a = await bridge?.(p);
  if (!a) return api(path, init);
  if (a.ok) return a.json;
  throw Object.assign(new Error(String(a.words || "this could not be asked")), { status: a.status, body: a.json });
};

/** The calls of a move. @param {Parameters<typeof asker>[0]} o */
export function moveCalls({ api, bridge }) {
  const by = asker({ api, bridge });
  const post = (/** @type {any} */ body) => ({ method: "POST", body });
  const at = (/** @type {string} */ transfer) => `/moves/${encodeURIComponent(transfer)}`;
  return {
    /** The machines, none asked. @returns {Promise<{ id: string, name: string }[]>} */
    places: async () => readPlaces(await by({ op: "places" }, "/moves/places"))?.machines ?? [],
    /** One of them, asked now. @param {string} id @returns {Promise<Place | null>} */
    place: async (id) => readPlaces({ machines: [await by({ op: "place", machine: id }, `/moves/places/${encodeURIComponent(id)}`)] })?.machines[0] ?? null,
    /** The sheet read, or read anew. @param {{ machine: string, chat: string, transfer: string, folder: string, take: string[], leave: string[], branch: string, way: Way | "" }} o  `branch`: a new one's name, "" for none */
    look: ({ machine, ...o }) => by({ op: "look", machine, ...o }, "/moves", post({ ...o, to: { id: machine } })),
    /** …of a chat that comes back here, read by the machine that has it. @param {{ machine: string, chat: string, transfer: string, folder: string, take: string[], leave: string[], branch: string, way: Way | "" }} o */
    here: ({ machine, ...o }) => by({ op: "here", machine, ...o }, "/moves/here", post({ at: { id: machine }, ...o })),
    /** @param {string} transfer */
    get: (transfer) => api(at(transfer)),
    /** The yes to the sheet that has that print. @param {string} transfer @param {{ print: string, summary: boolean, folder?: string }} o  `folder`: where the project of a chat that comes here is to stand, as the sheet said */
    go: (transfer, o) => api(`${at(transfer)}/go`, post(o)),
    /** `comes`: the chat comes from that machine. @param {{ machine: string, transfer: string, comes?: boolean }} o */
    again: (o) => by({ op: "again", ...o }, `${at(o.transfer)}/again`, post({})),
    /**
     * Taken back, whether that machine can be reached or not; one that would not hear of it (`left`), asked by a new way
     * in. @param {{ machine: string, transfer: string, comes?: boolean, left?: boolean }} o
     */
    cancel: ({ left = false, ...o }) => (left ? by({ op: "cancel", ...o }, `${at(o.transfer)}/cancel`, post({})) : api(`${at(o.transfer)}/cancel`, post({}))),
  };
}
/** @typedef {ReturnType<typeof moveCalls>} MoveCalls */

/**
 * The machine a move is with, and how each end is named on this page: the chat goes from here, or it was asked for from here (`here`).
 * `on`: the machine the chat leaves, by name, where the page is on neither (a phone's). @param {any} move
 */
export const endsOf = (move) =>
  move.here
    ? { other: move.of, comes: true, to: "This machine", at: "this machine", there: "here", from: `on ${move.of.name}`, home: move.of.name }
    : { other: move.to, comes: false, to: move.to.name, at: move.to.name, there: "there", from: move.on ? `on ${move.on}` : "here", home: move.on || "this machine" };

/** Whether a chat can go on on a machine: it answers, and nothing stands in the way. @param {Place} p */
export const open = (p) => p.answers && !p.words;

/** How well a machine suits the chat: how idle it is before all, then its memory free; one its model does not answer on, after the rest. @param {Place} p @param {string} model */
const fitOf = (p, model) => 3 * (idleOf(p) ?? 0.5) + (memoryOf(p) ?? 0.5) - (modelThere(p, model) === false ? 4 : 0);

/** The machine that suits the chat best, of those it can go on on; the first of the list where two are alike. @param {readonly Place[]} places @param {string} model */
export const bestOf = (places, model) => places.filter(open).reduce((/** @type {Place | null} */ best, p) => (!best || fitOf(p, model) > fitOf(best, model) ? p : best), null);

/** What a machine has to work with, or what stands in the way, in words. @param {Place} p @param {string} model */
export function placeWords(p, model) {
  if (!open(p)) return p.words || "It does not answer";
  const [idle, memory, there] = [idleOf(p), memoryOf(p), modelThere(p, model)];
  return [
    idle == null ? "" : `${Math.round(idle * 100)}% idle`,
    memory == null ? "" : `${sizeWords(/** @type {number} */ (p.memFree))} of memory free`,
    p.diskFree == null ? "" : `${sizeWords(p.diskFree)} of disk free`,
    there === null ? "" : there ? `${model} answers there` : `${model} does not answer there`,
  ].filter(Boolean).join(" · ") || "It answers";
}

/** Something of the project that is not sent, by its path on the wire. `as`: made again there, missing there, or ignored by git, which says neither. @typedef {{ path: string, name: string, sub: string, as: "made" | "missed" | "ignored", none: boolean }} Unsent */

/** How a project comes to a machine that has it already: into its folder there, into a worktree beside that, or as a copy of its own. @typedef {"in" | "beside" | "copy"} Way */

/** What goes of a project's work by git, and beside it. How many commits is not known where that machine has one this has not. @param {any} s  the sheet */
const byGitWords = ({ clone, project: { copied } }) => [
  `${clone.commits === null ? "Your commits and" : clone.commits ? `${count(clone.commits, "commit")} and your` : "Your"} uncommitted work, by git`,
  copied.files ? `${count(copied.files, "file")} git does not track, ${sizeWords(copied.bytes)}` : "",
].filter(Boolean);

/**
 * The ways into a machine that has the project already, for one to be picked: `off`, one that is not to be had, `sub` says
 * why. Null where it has it not, or an older Filament. @param {any} move  its sheet read
 * @returns {{ head: string, ways: { way: Way, name: string, sub: string, on: boolean, off: boolean }[] } | null}
 */
export function waysWords(move) {
  const { clone: c, branch } = move.sheet;
  if (!c) return null;
  const { to, there } = endsOf(move);
  const not = (/** @type {string} */ why) => `Not now: ${why}`;
  const goes = branch?.name ? `On the new branch ${branch.name}` : c.commits ? `${c.branch} gets your ${count(c.commits, "commit")}` : `On ${c.branch}`;
  const ways = [
    { way: /** @type {const} */ ("in"), name: `In its folder ${there}`, sub: c.no.in ? not(c.no.in) : c.way === "in" ? goes : `${goes}, in ${c.folder}`, off: !!c.no.in },
    { way: /** @type {const} */ ("beside"), name: "In a folder of its own beside it", sub: c.no.beside ? not(c.no.beside) : `A git worktree. The project's folder ${there} stays as it is`, off: !!c.no.beside },
    { way: /** @type {const} */ ("copy"), name: "In a copy of its own", sub: "All of the project goes", off: false },
  ];
  return { head: `${to} has this project already. The chat works`, ways: ways.map((w) => ({ ...w, on: w.way === c.way })) };
}

/** The system a machine runs, and the room on the drive the project goes to. @param {any} there */
export const roomWords = (there) => [there.system, `${sizeWords(there.free)} free on that drive`].filter(Boolean).join(" · ");

/**
 * What a sheet says goes and what stays, each a line and what is said under it. `folders`: what is not sent, each to be
 * ticked to go all the same; `none`: one that holds nothing, which no tick sends. Of what git ignores the largest are
 * named, `ignoredMore` says the rest, and the first of them is all of it. Pure.
 * @param {any} move  as GET /moves/:transfer says it, its sheet read
 * @returns {{ goes: { head: string, sub: string }[], stays: { head: string, sub: string }[], both: { head: string, files: { name: string, sub: string }[], more: number } | null, folders: Unsent[], foldersMore: number, ignoredMore: string }}
 */
export function sheetWords(move) {
  const s = move.sheet;
  const { other, comes, to, at, there, from, home } = endsOf(move);
  const changed = [s.project.files ? `${count(s.project.files, "file")}, ${sizeWords(s.project.bytes)}, uncommitted work with them` : "", s.files.gone ? `${count(s.files.gone, "file")} deleted ${from}` : ""].filter(Boolean).join(" · ");
  const { turns, compactions, memories, memoriesStay } = s.counts;
  const threads = s.chats.length - 1;
  const models = Object.keys(s.there.models || {});
  // A machine whose Filament is older leaves nothing behind for git's ignoring it.
  const ignored = s.files.ignored ?? { count: 0, bytes: 0 };
  const named = s.files.stays.filter((/** @type {any} */ f) => f.kind === IGNORED).slice(0, IGNORED_NAMED);
  const rest = ignored.count - named.length;
  const [folders, yeses] = [s.standing.filter((/** @type {string} */ k) => k === "loop.addedFolders"), s.standing.filter((/** @type {string} */ k) => k !== "loop.addedFolders")];
  return {
    goes: [
      { head: "The conversation", sub: [count(turns, "turn"), compactions ? count(compactions, "compaction") : "", threads ? `${count(threads, "child thread")} with it` : ""].filter(Boolean).join(" · ") },
      s.clone && s.clone.way !== "copy" ? { head: "The project's work", sub: [...byGitWords(s), s.beside.length ? `with ${besideWords(s.beside)} beside it` : ""].filter(Boolean).join(" · ") } : s.back ? { head: "What changed in the project", sub: changed || `Nothing since the chat came to ${home}` } : { head: "A copy of the project", sub: [`${count(s.project.files, "file")}, ${sizeWords(s.project.bytes)}, uncommitted work with them`, s.beside.length ? `with ${besideWords(s.beside)} beside it` : ""].filter(Boolean).join(" · ") },
      { head: "Its goal, task graph and memories", sub: memories ? `${count(memories, "memory", "memories")} about ${threads ? "these chats" : "this chat"}` : "Exactly as they are" },
      ...(models.length ? [{ head: models.length === 1 ? "Its model" : "Their models", sub: `${models.join(", ")}, as ${at} runs ${models.length === 1 ? "it" : "them"}` }] : []),
      { head: "Its permission mode", sub: s.mode ? permissionWords(s.mode) : `As ${at}'s settings say` },
    ],
    stays: [
      { head: `The project ${comes ? "there" : from}`, sub: "Nothing of it is moved or deleted" },
      { head: "Your sign-ins and keys", sub: s.servers.length ? `Sign in again ${there} for ${s.servers.join(", ")}` : `${to} uses its own` },
      ...(yeses.length ? [{ head: `What you always allow in ${threads ? "these chats" : "this chat"}`, sub: `${to} asks you again` }] : []),
      ...(folders.length ? [{ head: `More folders you let ${threads ? "these chats" : "this chat"} read`, sub: `They are ${home}'s` }] : []),
      ...(memoriesStay ? [{ head: "Your other memories", sub: `${count(memoriesStay, "memory", "memories")} not about ${threads ? "these chats" : "this chat"}` }] : []),
      ...(s.worktrees.length ? [{ head: count(s.worktrees.length, "worktree"), sub: "None of these chats works in them" }] : []),
    ],
    both: s.back?.files.length ? bothWords(s.back, move) : null,
    folders: [
      ...s.files.stays.filter((/** @type {any} */ f) => f.kind !== IGNORED).map((/** @type {any} */ f) => unsent(f, f.made ? "made" : "missed", f.why)),
      ...(ignored.count > 1 ? [/** @type {const} */ ({ path: TAKE_IGNORED, name: "All of it", sub: sizeWords(ignored.bytes), as: "ignored", none: false })] : []),
      ...named.map((/** @type {any} */ f) => unsent(f, "ignored", "")),
    ],
    foldersMore: s.files.staysMore,
    ignoredMore: rest > 0 ? `and ${rest.toLocaleString()} more, ${sizeWords(ignored.bytes - named.reduce((/** @type {number} */ n, /** @type {any} */ f) => n + (f.bytes ?? 0), 0))}` : "",
  };
}

/** One thing that stays. @param {any} f @param {Unsent["as"]} as @param {string} why @returns {Unsent} */
const unsent = (f, as, why) => ({ path: f.path, name: f.path.slice(f.path.indexOf("/") + 1), sub: [f.bytes == null ? "" : sizeWords(f.bytes), why].filter(Boolean).join(" · "), as, none: f.kind === "live" });

/** The folders that go beside the project's own, by their names. @param {readonly string[]} names */
function besideWords(names) {
  const [said, more] = [names.slice(0, 6), Math.max(0, names.length - 6)];
  return more ? `${said.join(", ")} and ${count(more, "more folder")}` : [said.slice(0, -1).join(", "), said.at(-1)].filter(Boolean).join(" and ");
}

/** What was changed on both machines since the chat went, and which of each comes to stand. @param {any} back @param {any} move */
function bothWords({ files, more }, move) {
  const { other, comes, from } = endsOf(move);
  /** @param {{ size: number } | null} f @param {string} at */
  const as = (f, at) => (f ? `${sizeWords(f.size)} ${at}` : `deleted ${at}`);
  return {
    head: comes ? `Changed on both machines. ${other.name}'s comes into place, and yours is kept here for 30 days.` : `Changed on both machines. The one ${from} goes into place, and ${other.name}'s own is kept there for 30 days.`,
    files: files.map((/** @type {any} */ f) => ({ name: f.path.slice(f.path.indexOf("/") + 1), sub: comes ? `${as(f.here, `on ${other.name}`)} · ${as(f.there, "here")}` : `${as(f.here, from)} · ${as(f.there, `on ${other.name}`)}` })),
    more,
  };
}

/** What a sheet of a way back says of git, where a repository goes. @param {any} move */
export const commitWords = (move) => (move.sheet.back?.repositories ? `Commits you made ${endsOf(move).there} meanwhile are kept: a branch that went two ways gets a second name for them.` : "");

/** …and of the branch the project's folder is on once the chat is back in it, where that is another. @param {any} move */
export const turnsWords = (move) => {
  const turns = move.sheet.back?.turns;
  return turns ? `The project ${endsOf(move).there} goes from ${turns.from} to ${turns.to}, the branch the chat works on: ${turns.from} stays as it is.` : "";
};

/** What becomes of the branch the chat is on, where it goes on on a new one. @param {{ on: string | null, name: string }} branch */
export const newBranchWords = ({ on, name }) => `${name} starts where ${on ?? "the project"} stands now, your uncommitted work with it${on ? `: ${on} stays as it is` : ""}.`;

/**
 * What a sheet comes down to on the card of an agent's offer, a line each: what goes and where to, every folder of it by
 * name, how freely the chat works there, what is left out, what both machines changed, and what is in the way. @param {any} move  its sheet read
 * @returns {{ words: string, as?: "err" }[]}
 */
export function offerWords(move) {
  const s = move.sheet;
  const inWay = s.blockers.map((/** @type {any} */ b) => ({ words: sentence(b.words), as: /** @type {const} */ ("err") }));
  if (!s.there) return [...inWay, ...s.notes.map((/** @type {any} */ n) => ({ words: sentence(n.words) }))];
  const w = sheetWords(move);
  const { other } = endsOf(move);
  const threads = s.chats.length - 1;
  const names = (/** @type {import("./move-on.js").Unsent["as"]} */ as) => w.folders.filter((f) => f.as === as && !f.none && f.path !== TAKE_IGNORED).map((f) => f.name);
  /** @param {string[]} all @param {string} why @param {number} [many]  how many there are, where not all are named here */
  const out = (all, why, many = all.length) => (many ? `${all.slice(0, 4).join(", ")}${many > 4 ? ` and ${many - 4} more` : ""}${why && `, ${why}`}` : "");
  const { count: many = 0, bytes = 0 } = s.files.ignored ?? {};
  const ignored = many ? `${out(names("ignored"), "", many)}, ${sizeWords(bytes)} that git ignores` : "";
  const left = [out(names("missed"), "not made again there"), ignored, out(names("made"), "made again there")].filter(Boolean).join("; ");
  const [with_, stays] = [threads ? `, and ${count(threads, "child thread")}` : "", "The project here stays, and the chat here is then read only."];
  const into = s.clone?.way === "in" ? `into the project there, at ${s.there.folder}` : `into a git worktree beside the project there, at ${s.there.folder}${s.clone?.no.in ? ` (not into the project's own folder: ${s.clone.no.in})` : ""}`;
  return [
    s.clone && s.clone.way !== "copy" ? { words: `Its project's work goes with it${with_}: ${byGitWords(s).join(", and ").replace(/^Your/, "your")}, ${into}. ${stays}` } : { words: `${s.back ? "What changed in its project" : "A copy of its project"} goes with it${with_}: ${s.project.files ? `${count(s.project.files, "file")}, ${sizeWords(s.project.bytes)}, uncommitted work with them` : "nothing since it came here"}, to ${s.there.folder}. ${stays}` },
    { words: s.beside.length ? `${s.beside.length === 1 ? "Another folder its chats work in goes" : "Other folders its chats work in go"} too: ${besideWords(s.beside)}.` : "" },
    ...(s.branch?.name ? [{ words: newBranchWords(s.branch) }] : []),
    { words: turnsWords(move) },
    { words: s.mode ? `It keeps its permission mode there: ${permissionWords(s.mode)}.` : "" },
    { words: w.both ? `${count(w.both.files.length + w.both.more, "file")} changed on both machines: the one here goes into place, and ${other.name}'s own is kept there for 30 days.` : "" },
    { words: left ? `Left out: ${left}.` : "" },
    ...s.notes.map((/** @type {any} */ n) => ({ words: sentence(n.words) })),
    ...inWay,
  ].filter((x) => x.words);
}

/** How far the read of what goes is. @param {any} move */
export const readingWords = (move) => {
  const p = move?.progress;
  const what = `Reading what would ${move?.here ? "come" : "go"}`;
  return p?.files ? `${what}: ${count(p.files, "file")}, ${sizeWords(p.bytes)}…` : `${what}…`;
};

/** The states a move is on its way in, till the chat is open there. */
const UNDER_WAY = new Set(["copying", "waiting", "handing", "giving", "given"]);
/** The steps of a move, in order, each with the states it is under way in. @type {readonly [string, readonly string[]][]} */
const STEPS = Object.freeze([["Files", ["copying"]], ["Chat", ["waiting", "handing", "giving"]], ["Open", ["given"]]]);

/** Whether a move is on its way. @param {any} move */
export const isUnderWay = (move) => UNDER_WAY.has(move?.state);

/** What a move under way does now, in words. @param {any} move */
function nowWords(move) {
  const { state, progress: p, waits, link, words } = move;
  const { other, to, at } = endsOf(move);
  if (link && !link.up) return `${other.name} does not answer${link.why ? ` (${link.why})` : ""}: it goes on as soon as it does`;
  if (state === "waiting") return waits?.length ? `It waits for ${waits.map((/** @type {any} */ w) => w.words).join("; ")}` : words || "The chat gets ready to go";
  if (state === "given") return `${to} opens the chat`;
  if (p?.phase === "send") return `${sizeWords(p.doneBytes)} of ${sizeWords(p.bytes)}, ${count(p.files, "file")}`;
  return state === "copying" ? "It looks at what goes" : `The last changes go, and all of it is checked on ${at}`;
}

/**
 * A move as its card over the box says it: its steps, what it does now, and what the person can do. Null where there is
 * nothing to say: only looked at, over there, or taken back whole. `acts`: `cancel` it, `again`, or `dismiss` the card.
 * @param {any} move  as the events feed and GET /moves say it
 * @returns {{ title: string, steps: { name: string, at: "done" | "now" | "next" }[], share: number | null, words: string, tone: "" | "err", acts: ("cancel" | "again" | "dismiss")[] } | null}
 */
export function moveCardOf(move) {
  if (!move) return null;
  const { state, error } = move;
  const { other, comes, to, from } = endsOf(move);
  if (state === "failed" && move.read)
    return { title: comes ? `The chat did not come from ${other.name}` : `The chat did not go to ${other.name}`, steps: [], share: null, words: `${sentence(error?.words || "It could not go on")} Nothing moved: the chat stays ${from} and goes on as it was.`, tone: "err", acts: ["again", "dismiss"] };
  if (state === "cancelled" && error) return { title: `The move ${comes ? "from" : "to"} ${other.name} was cancelled`, steps: [], share: null, words: sentence(error.words), tone: "err", acts: ["again", "dismiss"] };
  if (!UNDER_WAY.has(state)) return null;
  const at = STEPS.findIndex(([, states]) => states.includes(state));
  const p = move.progress;
  return {
    title: comes ? "Continuing here" : `Continuing on ${other.name}`,
    steps: STEPS.map(([name], i) => ({ name, at: i < at ? "done" : i === at ? "now" : "next" })),
    share: state === "copying" && p?.phase === "send" && p.bytes ? Math.min(1, p.doneBytes / p.bytes) : null,
    // Given and not opened there yet: the chat is that machine's, and what holds it is said.
    words: state === "given" && error ? `${sentence(error.words)} The chat is ${comes ? "this machine's" : `${to}'s`} already: it opens ${comes ? "here" : "there"} as soon as it can.` : sentence(nowWords(move)),
    tone: error ? "err" : "",
    acts: state === "given" ? (error ? ["again"] : []) : ["cancel"],
  };
}
/** Words as a sentence: a capital, and a full stop. @param {string} w */
const sentence = (w) => `${w.charAt(0).toUpperCase()}${w.slice(1)}${/[.!?…]$/.test(w) ? "" : "."}`;

/**
 * What a chat that is another machine's says over its box here, which takes no words. @param {{ standing: string, to: { name: string }, at: number }} away
 * @param {(at: number) => string} clock
 */
export const awayWords = (away, clock) =>
  away.standing === "held" ? `This chat is on its way to ${away.to.name}: it is read only until the move ends or is cancelled.` : `This chat continues on ${away.to.name} since ${clock(away.at)}. The copy here is read only.`;

/** …and that it is not opened there now, its machine silent. @param {{ to: { name: string } }} away */
export const silentWords = (away) => `${away.to.name} does not answer now, so this is the chat as it stood then.`;

/** …as it lets this window in no more. @param {{ to: { name: string } }} away */
export const refusedWords = (away) => `${away.to.name} does not let this window in now: pair it again in Settings › Machines. This is the chat as it stood then.`;

/** …and that it moved on from there. @param {{ to: { name: string } }} away  the word of the machine it went to first */
export const onwardWords = (away) => `It went on from there to ${away.to.name}.`;

/** …and in the box itself. @param {{ standing: string, to: { name: string } }} away */
export const awayHint = (away) => (away.standing === "held" ? `This chat is on its way to ${away.to.name}` : `This chat is on ${away.to.name}: write in it there`);

/** …and its row in the left bar, under its name. @param {{ standing: string, to: { name: string } } | null | undefined} away */
export const awayRowWords = (away) => (!away ? "" : away.standing === "held" ? `going to ${away.to.name}` : `on ${away.to.name}`);

/** The words of the mark by a chat's name where it came here from another machine. @param {{ name: string, at: number, beside?: string, why?: string } | null | undefined} came  `beside`: the project here it was to go into and stands beside, for `why` */
export const cameFromWords = (came) => (came ? `Continued here from ${came.name}, ${new Date(came.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}${came.why ? `. It works beside ${came.beside}, not in it: ${came.why}` : ""}` : "");

/**
 * The newest move by which a chat of another machine's comes here, its own or its lead's. @param {Iterable<any>} moves  those that say something still (`moveCardOf`)
 * @param {string} machine  its id as the app keeps it @param {string} chain
 */
export const comingOf = (moves, machine, chain) =>
  [...moves].filter((m) => m.here && String(m.of?.id).toLowerCase() === machine && (m.chat === chain || m.chats?.includes(chain))).sort((a, b) => b.at - a.at)[0] ?? null;

/** …and what the chat's row says of it, under its name. @param {any} move */
export const comingWords = (move) => (!move ? "" : isUnderWay(move) ? "coming here" : "did not come here");

/** What the chat starts from there, where there is more to say than that it goes on. @param {any} move */
export const startWords = (move) => {
  const l = move.sheet.leaving;
  const { at, from } = endsOf(move);
  if (l?.summary) return `${l.summary.by} writes a summary ${from} first, so its new session on ${at} reads less`;
  return l?.form ? `Its agent starts a new session on ${at}, from this chat's own record` : "";
};
