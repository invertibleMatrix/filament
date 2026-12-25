// @ts-check
// A chat continued on another of the person's machines, or here again (`filament chats continue`), and what changed in
// its project there brought back (`filament chats bring`): what the page's sheets show, in words, and the yes to it by
// the value it says. While the desktop app runs, that yes is the person's press: a link to the sheet is given instead.
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { IGNORED, TAKE_IGNORED } from "../core/stays-behind.js";
import { gib } from "../core/text.js";
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { listOf } from "./library.js";

export const CONTINUE_USAGE = "chats continue <id> [--to <machine> | --here [--from <machine>]] [--where in|worktree|copy] [--folder <path>] [--branch <name>] [--take <paths>] | chats continue <id> --to <machine>|--here --confirm <value> [--no-summary] | chats continue <id> --again|--cancel";
export const BRING_USAGE = "chats bring <id> [--take|--keep|--merge <paths or all>] | chats bring <id> --put|--undo|--cancel";
/** How often a sheet that is read is asked for again. */
const LOOK_MS = 300;
/** The states a move is on its way in. */
const UNDER_WAY = new Set(["copying", "waiting", "handing", "giving", "given"]);

/** @typedef {import("./commands.js").Run} Run */
/** @param {Run} r @param {any} value */
const json = (r, value) => (r.flags.json === true ? (r.out(JSON.stringify(value, null, 2)), true) : false);
const newId = () => randomBytes(16).toString("hex");
/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const size = (/** @type {number} */ n) => (n < 1024 ** 2 ? `${Math.ceil(n / 1024)} KB` : gib(n));
/** A file's path without the name its folder goes by between the machines. @param {string} path */
const nameOf = (path) => path.slice(path.indexOf("/") + 1);
/** The names a flag was given: commas, or a JSON list where one holds a comma. @param {unknown} v */
const namesOf = (v) => (typeof v === "string" ? listOf(v) : []).map((s) => s.replaceAll("\\", "/").replace(/\/+$/, "")).filter(Boolean);
/** Whether a file is the one named, with its folder's own name between the machines or without. @param {{ path: string }} f @param {string} name */
const isNamed = (f, name) => f.path === name || nameOf(f.path) === name;
/** What a machine has free now, as it said. @param {any} p */
const freeWords = (p) => [p.busy == null ? "" : `${Math.round(p.busy)}% busy`, p.memFree == null ? "" : `${gib(p.memFree)} of memory free`, p.diskFree == null ? "" : `${gib(p.diskFree)} of disk free`].filter(Boolean).join(", ");
/** Names, the first few of them. @param {string[]} names @param {number} [more] */
const some = (names, more = 0) => `${names.slice(0, 5).join(", ")}${names.length + more > 5 ? ` and ${names.length + more - 5} more` : ""}`;

/**
 * What only the person's press does while the desktop app runs: the page's own sheet, by a link for a reply.
 * @param {Run} r @param {string} chat @param {string} words @param {string} ref @param {string[]} [choices]  what was asked for beside it, which the sheet opens without
 */
function review(r, chat, words, ref, choices = []) {
  const link = `[${words}](continue:${chat}/${ref})`;
  if (!json(r, { id: chat, applied: false, needsPerson: true, review: link, ...(choices.length ? { choose: choices } : {}) }))
    r.out(`No change yet. Send this link in the chat: it opens the sheet in the desktop app, for your approval.\n${link}${choices.length ? `\nThe sheet does not know these yet, choose them in it: ${choices.join("; ")}.` : ""}`);
  return EXIT.needsPerson;
}
/** Whether the running app keeps this for the person's press. @param {any} client @param {any} e */
const isPress = (client, e) => !client.remote && e?.status === 403 && e.body?.press === true;

/** What is asked for until it stands. @param {Run} r @param {() => Promise<any>} read @param {(v: any) => boolean} is */
async function until(r, read, is) {
  for (;;) {
    const v = await read();
    if (is(v)) return v;
    await sleep(LOOK_MS, undefined, { signal: r.signal });
  }
}

/** A move as it stands, in a line. @param {any} m */
function moveWords(m) {
  const other = m.here ? m.of.name : m.to.name;
  const way = m.here ? `here from ${other}` : `to ${other}`;
  const p = m.progress;
  if (m.state === "failed") return `The move ${way} stopped: ${m.error?.words || "it could not go on"}. Nothing moved: the chat is where it was. --again tries once more, --cancel lets it go.`;
  if (!UNDER_WAY.has(m.state)) return "";
  const now = m.link ? `${other} does not answer: it goes on as soon as it does`
    : m.state === "waiting" ? `it waits for ${(m.waits || []).map((/** @type {any} */ w) => w.words).join("; ") || "the chat to rest"}`
    : p?.phase === "send" ? `${size(p.doneBytes)} of ${size(p.bytes)}, ${count(p.files, "file")}` : m.state === "given" ? "the chat opens there" : "it is checked";
  return `On its way ${way}: ${now}.`;
}

/** The permission modes, as the page names them. */
const MODES = Object.freeze({ "read-only": "read-only", edit: "edit automatically", ask: "ask before changes", auto: "full access" });

/** Where a project goes on a machine that has it already, by the word that asks for it. */
const WHERE = Object.freeze({ in: "in", worktree: "beside", copy: "copy" });
/** …which of them it is, and what may be asked for instead. @param {any} c  the clone there @param {string} there */
function whereWords(c, there) {
  const at = `the project ${there}${c.branch ? `, on ${c.branch}` : ""}`;
  const other = Object.entries(WHERE).filter(([, way]) => way !== c.way && !c.no[way]).map(([w]) => `--where ${w}`);
  return `${{ in: `in ${at}`, beside: `in a worktree beside ${at}, which stays as it is`, copy: `in a copy of its own: ${at}, stays as it is` }[/** @type {"in" | "beside" | "copy"} */ (c.way)]}${c.no.in ? ` (not in it: ${c.no.in})` : ""}${other.length ? `. ${other.join(" or ")} asks for another` : ""}`;
}

/** The sheet of a move, as lines. @param {any} m */
function sheetLines(m) {
  const s = m.sheet;
  const told = [...s.notes.map((/** @type {any} */ n) => `${"Note".padEnd(14)}${n.words}`), ...s.blockers.map((/** @type {any} */ b) => `${"In the way".padEnd(14)}${b.words}`)];
  // No project was found to go: no machine was asked for a place for it.
  if (!s.there) return told;
  const [from, to] = m.here ? [m.of.name, "this machine"] : ["this machine", m.to.name];
  const { turns, memories } = s.counts;
  const threads = s.chats.length - 1;
  const both = s.back?.files ?? [];
  const row = (/** @type {string} */ name, /** @type {string} */ words) => `${name.padEnd(14)}${words}`;
  const there = m.here ? "here" : "there";
  const unsent = (/** @type {boolean} */ made) => s.files.stays.filter((/** @type {any} */ f) => f.made === made && f.kind !== IGNORED).map((/** @type {any} */ f) => nameOf(f.path));
  const ignored = s.files.stays.filter((/** @type {any} */ f) => f.kind === IGNORED).map((/** @type {any} */ f) => `${nameOf(f.path)} (${size(f.bytes ?? 0)})`);
  const [again, missed] = [unsent(true), unsent(false)];
  const take = `--take <paths> ${m.here ? "brings" : "sends"} them too`;
  return [
    `Chat ${m.chat} · ${from} → ${to}`,
    row(m.here ? "Folder here" : "Folder there", `${s.there.folder} (${s.there.system}, ${size(s.there.free)} free)`),
    row("Goes", [count(turns, "turn"), threads ? count(threads, "child thread") : "", memories ? count(memories, "memory", "memories") : "", "its goal and task graph"].filter(Boolean).join(", ")),
    ...(s.clone ? [row("Where", whereWords(s.clone, there))] : []),
    row("Project", s.clone && s.clone.way !== "copy"
      ? `${s.clone.commits === null ? "its commits and" : s.clone.commits ? `${count(s.clone.commits, "commit")} and the` : "its"} uncommitted work, by git${s.project.copied.files ? `, and ${count(s.project.copied.files, "file")} git does not track, ${size(s.project.copied.bytes)}` : ""}. The project on ${from} stays`
      : s.back
      ? `back into the one it left: ${count(s.project.files, "changed file")}, ${size(s.project.bytes)}${s.files.gone ? `, ${count(s.files.gone, "file")} deleted` : ""}`
      : `a copy, ${count(s.project.files, "file")}, ${size(s.project.bytes)}, uncommitted work with them. The one on ${from} stays`),
    ...(s.branch?.name ? [row("Branch", `${s.branch.name}, new, from ${s.branch.on ?? "the commit it is on"}, which stays as it is`)] : s.back?.turns ? [row("Branch", `the project ${there} goes from ${s.back.turns.from} to ${s.back.turns.to}: ${s.back.turns.from} stays as it is`)] : []),
    ...(both.length ? [row("Both changed", `${some(both.map((/** @type {any} */ f) => nameOf(f.path)), s.back.more)}: the one on ${from} goes into place, the other is kept for 30 days`)] : []),
    row("Permissions", s.mode ? `${MODES[/** @type {keyof typeof MODES} */ (s.mode)] ?? s.mode}, as the chat has now` : `as ${to}'s settings say`),
    ...(missed.length ? [row("Not sent", `${some(missed)}: not made again ${there}. ${take}`)] : []),
    ...(ignored.length ? [row("Git ignores", `${some(ignored, s.files.ignored.count - ignored.length)}: not sent, ${size(s.files.ignored.bytes)} in all. ${take}, and --take ${TAKE_IGNORED} all of it`)] : []),
    ...(again.length ? [row("Left out", `${some(again, s.files.staysMore)}: made again ${there}. ${take}`)] : []),
    row("Stays", `sign-ins and keys${s.servers.length ? `: sign in again ${there} for ${s.servers.join(", ")}` : ""}${s.standing.length ? ", and what you always allow" : ""}`),
    ...(s.leaving?.summary ? [row("First", `${s.leaving.summary.by} writes a summary, so its new session reads less (--no-summary leaves it out)`)] : []),
    ...told,
  ];
}

/** The chat as this machine lists it; null for one it does not. @param {any} client @param {string} id */
async function rowOf(client, id) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new CliError("Give one chat id from filament chats.", EXIT.usage);
  return (await client.get(`/memory/sessions?client=harness&outside=1&ids=${encodeURIComponent(id)}`)).sessions?.find((/** @type {any} */ s) => s.id === id) ?? null;
}
/** @param {any} client @param {string} id */
async function chatRow(client, id) {
  const row = await rowOf(client, id);
  if (!row) throw new CliError(`No active chat with id ${id}. Check filament chats archived; one of another machine's comes with chats continue ${id} --here --from <machine>.`);
  return row;
}
/** The newest move the chat goes with that says something still: a sheet that could not be read is none. @param {any} client @param {string} id */
const moveOf = async (client, id) =>
  (await client.get("/moves")).moves.filter((/** @type {any} */ m) => m.chat === id || m.chats?.includes(id)).filter((/** @type {any} */ m) => UNDER_WAY.has(m.state) || (m.state === "failed" && m.read)).sort((/** @type {any} */ a, /** @type {any} */ b) => b.at - a.at)[0] ?? null;

/** The machine named, by its name or its id. @param {any} client @param {string} name */
async function machineNamed(client, name) {
  const { machines } = await client.get("/moves/places");
  const said = machines.filter((/** @type {any} */ m) => m.id === name || m.name.toLowerCase() === name.toLowerCase());
  if (said.length === 1) return said[0];
  if (said.length) throw new CliError(`${said.length} machines are named ${name}: give one's id (${said.map((/** @type {any} */ m) => m.id).join(", ")})`, EXIT.usage);
  throw new CliError(machines.length ? `No machine named ${name} takes chats from here. There are: ${machines.map((/** @type {any} */ m) => m.name).join(", ")}` : "This Filament is paired with no other machine: Settings › Remote access › Pair a machine.", EXIT.usage);
}

/** `filament chats continue`. @param {Run} r @param {any} client @param {string} id */
export async function runContinue(r, client, id) {
  const { flags } = r;
  const [on, from, folder, branch, where, confirm] = ["to", "from", "folder", "branch", "where", "confirm"].map((f) => (typeof flags[f] === "string" ? flagValue(flags, f).trim() : ""));
  const here = flags.here === true;
  const acts = ["again", "cancel"].filter((f) => flags[f] === true);
  if (r.words.length !== 2 || (on && here) || acts.length + Number(!!on || here) > 1 || ((folder || branch || where || confirm || flags.take !== undefined) && !on && !here) || flags.to === true || (flags.from !== undefined && (!from || !here)) || (flags.take !== undefined && !namesOf(flags.take).length) || (flags.branch !== undefined && !branch) || (flags.where !== undefined && !Object.hasOwn(WHERE, where)) || (confirm && (folder || branch || where || flags.take !== undefined))) throw new CliError(`usage: filament ${CONTINUE_USAGE}`, EXIT.usage);
  const move = on || here ? null : await moveOf(client, id);
  // One of another machine's has no row here, nor while it is on its way.
  const row = from || move?.here ? await rowOf(client, id) : await chatRow(client, id);
  const title = String(row?.title || row?.preview || id);
  if (acts.length) {
    if (!move) throw new CliError(`No move of chat ${id} is under way.`);
    try {
      const now = await client.post(`/moves/${move.transfer}/${acts[0]}`, {});
      if (!json(r, now)) r.out(acts[0] === "cancel" ? `The move is cancelled: the chat is where it was.` : moveWords(now));
      return;
    } catch (e) {
      if (!isPress(client, e)) throw e;
      return review(r, id, move.here ? "Continue here" : "Continue on another machine", move.here ? `here-${move.of.id}` : `on-${move.to.id}`);
    }
  }
  if (!on && !here) {
    const { machines } = await client.get("/moves/places");
    const places = move || row.away ? [] : await Promise.all(machines.map((/** @type {any} */ m) => client.get(`/moves/places/${encodeURIComponent(m.id)}`).catch((/** @type {any} */ e) => ({ ...m, answers: false, words: String(e?.message || e) }))));
    if (json(r, { id, away: row?.away ?? null, move, machines: places })) return;
    r.out(title);
    if (move) return void r.out(moveWords(move));
    if (row.away) return void r.out(`It continues on ${row.away.to.name} now, and is read only here. chats continue ${id} --here brings it back; chats bring ${id} brings back what changed in its project alone.`);
    r.out(places.length ? places.map((/** @type {any} */ p) => `  ${p.name}: ${p.words || ["it can continue there", freeWords(p)].filter(Boolean).join(": ")}`).join("\n") : "This Filament is paired with no other machine: Settings › Remote access › Pair a machine.");
    if (places.some((/** @type {any} */ p) => p.answers && !p.words)) r.out(`See what would go with filament chats continue ${id} --to <machine>`);
    return;
  }
  if (here && row && row.away?.standing !== "given") throw new CliError(`Chat ${id} is on this machine.`, EXIT.usage);
  const machine = here && !from ? row.away.to : await machineNamed(client, from || on);
  const [transfer, print] = confirm ? confirm.split(".") : [newId(), ""];
  if (confirm && !(/^[0-9a-f]{32}$/.test(transfer) && print)) throw new CliError("--confirm takes the value the sheet ended with.", EXIT.usage);
  try {
    const at = `/moves/${transfer}`;
    if (confirm) {
      const m = await client.get(at);
      if (m.chat !== id || !!m.here !== here || (here ? m.of : m.to)?.id !== machine.id) throw new CliError(`That value is of another sheet: of ${m.chat === id ? "this chat" : `chat ${m.chat}`}, ${m.here ? `here from ${m.of.name}` : `to ${m.to.name}`}.`, EXIT.usage);
      const now = await client.post(`${at}/go`, { print, summary: flags["no-summary"] !== true, ...(here ? { folder: m.sheet?.there?.folder } : {}) });
      if (!json(r, now)) r.out(`${moveWords(now) || "It is on its way."} filament chats continue ${id} says how it goes.`);
      return;
    }
    const look = async (/** @type {string[]} */ take) => {
      await client.post(here ? "/moves/here" : "/moves", { chat: id, transfer, folder, take, leave: [], branch, way: where ? WHERE[/** @type {keyof typeof WHERE} */ (where)] : "", ...(here ? { at: { id: machine.id } } : { to: { id: machine.id } }) });
      const read = await until(r, () => client.get(at), (v) => v.state !== "look");
      if (read.state === "failed") throw new CliError(read.error?.words || "What would go could not be read.");
      return read;
    };
    let m = await look([]);
    const names = namesOf(flags.take);
    if (names.length && m.sheet.there) {
      // Each is one of those the sheet leaves out, by its name there.
      const { stays, staysMore } = m.sheet.files;
      m = await look(names.flatMap((name) => {
        if (name === TAKE_IGNORED) return [name];
        const all = stays.filter((/** @type {any} */ s) => isNamed(s, name));
        if (!all.length) throw new CliError(`${name} is none of what is left out${stays.length ? `: ${some(stays.map((/** @type {any} */ s) => nameOf(s.path)), staysMore)}` : ""}.`, EXIT.usage);
        return all.map((/** @type {any} */ s) => s.path);
      }));
    }
    const value = `${transfer}.${m.print}`;
    const no = m.sheet.blockers.length ? EXIT.failed : undefined;
    if (json(r, { id, title, ...m, confirm: no ? null : value })) return no;
    r.out(`${title}\n${sheetLines(m).join("\n")}`);
    if (no) return no;
    r.out(`Repeat with ${flags["no-summary"] === true ? "--no-summary " : ""}--confirm ${value}`);
  } catch (/** @type {any} */ e) {
    if (isPress(client, e)) return review(r, id, here ? "Continue here" : "Continue on another machine", here ? `here${from ? `-${machine.id}` : ""}` : `on-${machine.id}`, [
      folder ? `the folder ${folder}` : "", branch ? `a new branch ${branch}` : "", where ? { in: "in the project there", worktree: "a worktree beside the project there", copy: "a copy of its own" }[/** @type {keyof typeof WHERE} */ (where)] : "", flags.take === undefined ? "" : `to ${here ? "bring" : "send"} ${some(namesOf(flags.take))} too`, flags["no-summary"] === true ? "no summary first" : "",
    ].filter(Boolean));
    if (e?.body?.changed) throw new CliError("What would go changed since you looked: ask for the sheet again, without --confirm.", EXIT.busy, e.body);
    throw e;
  }
}

/** Which of a file both sides changed stands, as the words of an act. */
const ACTS = Object.freeze({ take: "theirs", keep: "the one here", merge: "both changes", wait: "not said yet" });

/** `filament chats bring`. @param {Run} r @param {any} client @param {string} id */
export async function runBring(r, client, id) {
  const { flags } = r;
  const acts = ["put", "undo", "cancel"].filter((f) => flags[f] === true);
  const says = /** @type {("take" | "keep" | "merge")[]} */ (["take", "keep", "merge"]).filter((f) => flags[f] !== undefined);
  if (r.words.length !== 2 || acts.length > 1 || (acts.length && says.length) || says.some((f) => !namesOf(flags[f]).length)) throw new CliError(`usage: filament ${BRING_USAGE}`, EXIT.usage);
  const { away } = await chatRow(client, id);
  if (away?.standing !== "given") throw new CliError(`Chat ${id} is on this machine: nothing of it is on another to bring back.`, EXIT.usage);
  const at = `/moves/${away.transfer}/bring`;
  const there = away.to.name;
  try {
    let { now, last } = await client.get(at);
    if (acts.length) {
      // One that stopped half way goes on, or is taken back as far as it came.
      const half = now?.state === "putting" ? now : null;
      const b = acts[0] === "undo" ? (half?.error ? half : last) : acts[0] === "put" ? (now?.state === "asked" ? now : half) : now;
      if (!b) throw new CliError(acts[0] === "undo" ? "Nothing that was brought back can be taken back." : `Look first: filament chats bring ${id}`);
      await client.post(`${at}/${acts[0]}`, { bring: b.bring });
      if (acts[0] === "cancel") return void (json(r, { id, cancelled: true }) || r.out("Nothing was changed here."));
      const mine = async () => Object.values(await client.get(at)).find((/** @type {any} */ x) => x?.bring === b.bring) ?? null;
      const done = await until(r, mine, (v) => !v || !!v.error || !["putting", "undoing"].includes(v.state));
      if (!done) throw new CliError("It was let go of meanwhile: look at the files here.");
      if (done.error) throw new CliError(`${done.error.words}. ${done.state === "putting" ? "--put goes on with it, --undo takes back what came." : "Run it again to go on."}`);
      if (json(r, done)) return;
      const { files, back = 0, waits = 0, left } = done.outcome;
      r.out(acts[0] === "undo" ? `${count(back, "file")} taken back.` : `Brought back ${count(files, "file")} from ${there}.${waits ? ` ${count(waits, "file")} both changed ${waits === 1 ? "stays" : "stay"} as here.` : ""} --undo takes them back.`);
      if (left?.length) r.out(`Left as they are here: ${some(left.map((/** @type {any} */ f) => `${nameOf(f.path)} (${f.why})`))}`);
      return;
    }
    if (says.length && now?.state !== "asked") throw new CliError(`Look first: filament chats bring ${id}`);
    if (!says.length) {
      const bring = newId();
      await client.post(at, { bring });
      now = await until(r, async () => (await client.get(at)).now, (v) => !v || v.bring !== bring || v.state !== "reading");
      if (now && now.bring !== bring) throw new CliError("It was opened in another place meanwhile, and goes on there. Run this again to look here.");
      if (!now || now.state === "failed") throw new CliError(now?.error?.words || "What changed there could not be read.");
    }
    const open = async () => {
      /** @type {any[]} */
      const files = [];
      for (let after = "", first = true; first || after; first = false) {
        const page = await client.get(`${at}/files?bring=${now.bring}&of=open&after=${encodeURIComponent(after)}`);
        files.push(...page.files);
        after = page.next || "";
      }
      return files;
    };
    let files = await open();
    // What is said of all first: a file that is named is said more of.
    const said = says.flatMap((act) => namesOf(flags[act]).map((name) => ({ act, name })));
    const twice = said.find((s, i) => said.some((x, k) => k < i && x.name === s.name));
    if (twice) throw new CliError(`${twice.name} is said twice.`, EXIT.usage);
    for (const { act, name } of said.sort((a, b) => Number(b.name === "all") - Number(a.name === "all"))) {
      const named = name === "all" ? [undefined] : files.filter((f) => isNamed(f, name)).map((f) => f.path);
      if (!named.length) throw new CliError(`${name} is none of the files both changed.`, EXIT.usage);
      // Both changes, for those where they fit together alone.
      const fit = name === "all" && act === "merge" ? files.filter((f) => f.merged).map((f) => f.path) : named;
      if (!fit.length) throw new CliError("Of no file do both changes fit together: say --take or --keep.", EXIT.usage);
      for (const p of fit) await client.post(`${at}/choose`, { bring: now.bring, act, ...(p ? { path: p } : {}) });
    }
    if (says.length) [now, files] = [(await client.get(at)).now, await open()];
    if (json(r, { id, ...now, files })) return;
    const { new: fresh = 0, changed = 0, gone = 0 } = now.sheet.plan.plain;
    r.out(`From ${there} since then: ${count(changed, "file")} changed, ${fresh} new, ${gone} deleted.`);
    for (const f of files) r.out(`  Both changed ${nameOf(f.path)}: ${ACTS[/** @type {keyof typeof ACTS} */ (f.act)] ?? f.act}${f.merged ? " (both changes fit together)" : ""}`);
    if (files.some((f) => f.act === "wait")) r.out("Say which with --take, --keep or --merge <paths or all>. Those not said stay as they are here.");
    if (now.sheet.commits) r.out(`${count(now.sheet.commits, "commit")} made there come as changed files.`);
    r.out(fresh + changed + gone + files.length ? `Put them in place with filament chats bring ${id} --put` : "Nothing changed there.");
  } catch (e) {
    if (isPress(client, e)) return review(r, id, "Bring back changes", "bring");
    throw e;
  }
}
