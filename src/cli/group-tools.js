// @ts-check
// `filament machines …`: the machines this command line reaches, and which of them are the person's (one group of
// machines, 12-25: one added on any is every other's, services/group). add makes one theirs, or a server they rent, by
// a pairing's link as `connect` takes it, or by its name where it is connected already; remove takes one from all of
// them, for good; shut-out keeps it from this one alone; wake asks one that sleeps to wake; same says what is the same on
// all of them and picks whose stands where it differs; leave takes this one out. Who is whose is moved by a press:
// while the desktop app runs its window makes it, and the refusal says where.
import { setTimeout as sleep } from "node:timers/promises";
import { isMachine } from "../services/group/entry.js";
import { introduce, refusal } from "../services/group/introduce.js";
import { CliError, EXIT, connect } from "./client.js";
import { flagValue } from "./flows.js";
import { need } from "./library.js";
import { connectRemote, connectTo, disconnect, machineOf, nameKey, pairingOf, readRemotes, remoteNamed, shownRemote } from "./remotes.js";

export const MACHINES_USAGE = "machines [--load] | machines add <link | machine> --mine | --rented | machines remove <machine> [--lost] [--with-brought | --keep-brought] | machines shut-out | let-in <machine> | machines wake <machine> | machines same [use <what> --here | --from <machine>] | machines leave";
/** How often a machine asked to wake is looked for. */
const WAKE_LOOK_MS = 1000;

/** @typedef {{ dataDir: string, words: string[], flags: Record<string, string | true>, signal?: AbortSignal }} Run */
/** How a list is said, as the other commands say theirs. @typedef {{ table: (rows: string[][]) => string, when: (at: number) => string, ago: (ms: number) => string }} Say */
/** A machine of the person's, as GET /group says it. @typedef {{ mark: string, id: string, name: string, role: "own" | "rented", blocked: boolean, ways: { url: string }[], brought: { mark: string, name: string }[], last?: { at: number, answered: boolean, words: string }, asleep?: number, waking?: { at: number, failed?: true }, memories?: Standing, settings?: Standing }} Member */
/** How what is the same stands with one of them (app/memory-sync.js, same-sync.js `standing`). @typedef {{ at?: number, words?: string, off?: boolean, asking?: boolean, same?: boolean, left?: number }} Standing */

/** A Filament's API asked, a refusal answered as it came (services/group/introduce.js). @param {any} client @returns {import("../services/group/introduce.js").Ask} */
const askOf = (client) => async (path, { method = "GET", body, ms } = {}) => {
  try {
    const o = ms ? { timeoutMs: ms } : undefined;
    return { status: 200, json: method === "GET" ? await client.get(path, o) : await client.post(path, body, o) };
  } catch (/** @type {any} */ e) {
    if (typeof e?.status !== "number") throw e;
    return { status: e.status, json: e.body };
  }
};

/** The person's machines as this computer's Filament knows them; null where none runs here, or one from before there were any. @param {Run} r */
async function groupHere(r) {
  try {
    const g = await (await connect(r.dataDir, { signal: r.signal })).get("/group");
    return Array.isArray(g?.machines) ? g : null;
  } catch (/** @type {any} */ e) {
    if (e?.code === EXIT.noFilament || e?.status === 404 || e?.status === 503) return null;
    throw e;
  }
}

/** The one of the person's a word names: by its name in any case, its id, or its mark. @param {{ machines: Member[] }} g @param {string} word @returns {Member | null} */
function memberOf(g, word) {
  const w = word.trim();
  const byId = w ? g.machines.find((m) => m.id === w.toLowerCase() || m.mark === w) : null;
  if (byId) return byId;
  const named = g.machines.filter((m) => nameKey(m.name) === nameKey(w));
  if (named.length > 1) throw new CliError(`${named.length} of your machines are named "${word}": name one by its id (${named.map((m) => m.id).join(", ")})`, EXIT.usage);
  return named[0] ?? null;
}
/** @param {{ machines: Member[] }} g @param {string} word @returns {Member} */
function memberNamed(g, word) {
  const m = memberOf(g, word);
  if (!m) throw new CliError(g.machines.length ? `none of your machines is "${word}": they are ${g.machines.map((x) => x.name).join(", ")}` : `none of your machines is "${word}": you have added none (filament machines add)`, EXIT.usage);
  return m;
}

/**
 * Every machine this command line reaches or the person has: its connection, and what it is to them. `yours`: "own",
 * "rented", or null; none said where no Filament answers here.
 * @param {Run} r @param {Say} say
 */
async function list(r, { table, when, ago }) {
  const g = await groupHere(r);
  const kept = readRemotes(r.dataDir);
  /** @param {Member | undefined} m */
  const said = (m) => (g ? { yours: m?.role ?? null, ...(m ? { mark: m.mark, shutOut: m.blocked, ...(m.last ? { last: m.last } : {}), ...(m.memories ? { memories: m.memories } : {}), ...(m.settings ? { settings: m.settings } : {}) } : {}) } : {});
  const json = [
    ...kept.map((x) => ({ ...shownRemote(x), ...said(g?.machines.find((/** @type {Member} */ m) => m.id === x.machine.id)) })),
    ...(g?.machines ?? []).filter((/** @type {Member} */ m) => !kept.some((x) => x.machine.id === m.id)).map((/** @type {Member} */ m) => ({ name: m.name, url: "", machine: m.id, device: null, scope: null, connectedAt: null, ...said(m) })),
  ];
  if (!json.length) return { json, lines: ["No other machine yet: `filament machines add <link> --mine` adds one of yours, and `filament connect <link>` connects this command line alone."] };
  /** @param {any} m */
  const yours = (m) => `${m.yours === "own" ? "yes" : m.yours === "rented" ? "rented" : "no"}${m.shutOut ? ", shut out here" : ""}`;
  const lines = [table([["name", ...(g ? ["yours"] : []), "address", "as", "since"], ...json.map((m) => [m.name, ...(g ? [yours(m)] : []), m.url || "-", m.device ? `${m.device} (${m.scope})` : "not connected", m.connectedAt ? when(m.connectedAt) : "-"])])];
  for (const m of g?.machines ?? []) if (m.asleep && !m.blocked) lines.push(`${m.name} went to sleep ${ago(Date.now() - m.asleep)} ago: filament machines wake ${/\s/.test(m.name) ? `"${m.name}"` : m.name}`);
    else if (m.last && !m.last.answered && !m.blocked) lines.push(`${m.name} did not answer ${ago(Date.now() - m.last.at)} ago: ${m.last.words}`);
  for (const m of g?.machines ?? []) if (m.memories?.words && !m.memories.off && !m.blocked && m.last?.answered !== false) lines.push(`${m.name}'s memories could not be read ${ago(Date.now() - (m.memories.at ?? 0))} ago: ${m.memories.words}`);
  if (g?.settings?.differs) lines.push(`${g.settings.differs} of your settings, skills and agents ${g.settings.differs === 1 ? "was" : "were"} set differently on your machines: filament machines same`);
  if (g?.strange) lines.push("Your other machines do not know the key this one signs with now: add one of them again (filament machines add), and the others hear of it.");
  // A server the person rents is told no address of theirs, and opens none; and while the app runs, its window opens them.
  const open = g?.person === "app" ? null : (g?.machines ?? []).find((/** @type {Member} */ m) => m.ways.length && !m.blocked && !kept.some((x) => x.machine.id === m.id && x.device.scope !== "agent"));
  if (open) lines.push(`filament connect ${quoted(open.name)} connects this command line to one of yours, with no code.`);
  return { json, lines };
}
/** What may be the same on the person's machines, by what GET /group calls it. */
const SAME = Object.freeze({ memories: "Memories", settings: "Settings, skills and agents" });
/** Where one of them is the same, and where not yet, in a line. @param {any} g @param {keyof typeof SAME} what @returns {string[]} */
function sameLine(g, what) {
  if (!g[what]) return [];
  if (g[what].kept) return [`${SAME[what]}: this machine keeps its own. ${g[what].kept === "switched off" ? `Switched off: filament settings set server.same.${what} true` : g[what].kept}`];
  const said = g.machines.filter((/** @type {Member} */ m) => m.role === "own" && !m.blocked).map((/** @type {Member} */ m) => {
    const s = m[what] ?? {};
    return `${m.name} ${s.asking ? "(taking them in now)" : s.off ? "(keeps its own)" : s.same ? "(the same)" : s.left ? `(could not take ${s.left} of them: filament machines same there says why)` : m.last?.answered === false ? "(not reached)" : s.words ? `(could not be read: ${s.words})` : s.at ? "(has yet to take in what is new)" : "(an older Filament that shares none)"}`;
  });
  return said.length ? [`${SAME[what]}: ${said.join(", ")}`] : [];
}
/** One of what differs, as a table names it: a setting by its path, a skill, an agent by its tag. @param {any} d */
const thingOf = (d) => (d.kind === "skill on" ? `skill ${d.name}, on in every chat` : d.kind === "skill" ? `skill ${d.name}` : d.name);

/**
 * What is the same on the person's machines and what was set differently before they met; `use` picks whose stands.
 * @param {any} client @param {any} g @param {string[]} words @param {Record<string, string | true>} flags @param {Say} say
 */
async function same(client, g, words, flags, { table }) {
  if (!g.settings) throw new CliError("that Filament shares no settings: it is a server you rent, or an older one (filament update)", EXIT.failed);
  if (!words.length) {
    const { differs } = g.settings.differs ? await client.get("/group/differs") : { differs: [] };
    const lines = [...sameLine(g, "settings"), ...sameLine(g, "memories")];
    if (!lines.length || !g.machines.some((/** @type {Member} */ m) => m.role === "own")) lines.splice(0, lines.length, "None of your machines is beside this one yet: filament machines add <link> --mine");
    if (differs.length) {
      const names = [...new Set(differs.flatMap((/** @type {any} */ d) => d.there.map((/** @type {any} */ t) => t.machine)))];
      lines.push("", "Set differently before your machines met, and each keeps its own until you pick:");
      lines.push(table([["what", "here", ...names], ...differs.map((/** @type {any} */ d) => [thingOf(d), d.here || "its own", ...names.map((n) => d.there.find((/** @type {any} */ t) => t.machine === n)?.words ?? "")])]));
      lines.push("", `filament machines same use ${quoted(differs[0].name)} --here | --from ${quoted(String(names[0]))} says whose stands on all of them; --all for everything.`);
    }
    for (const x of g.settings.left) lines.push(`Not taken from ${x.machine}: ${x.name}: ${x.why}`);
    for (const x of g.settings.held ?? []) lines.push(`Stays on this machine: ${x.name}: ${x.why}`);
    return { json: { settings: { ...g.settings, machines: g.machines.filter((/** @type {Member} */ m) => m.settings).map((/** @type {Member} */ m) => ({ name: m.name, mark: m.mark, ...m.settings })) }, differs }, lines };
  }
  const usage = "machines same use <what> --here | --from <machine>";
  const [verb, ...named] = words;
  if (verb !== "use") throw new CliError(`usage: filament ${usage}`, EXIT.usage);
  const from = flagValue(flags, "from");
  if ((flags.here === true) === !!from) throw new CliError("say whose stands: --here, this machine's, or --from <machine>", EXIT.usage);
  const { differs } = await client.get("/group/differs");
  const what = flags.all === true ? "" : need(named.join(" ").trim(), usage);
  const m = from ? memberNamed(g, from) : null;
  const mine = differs.filter((/** @type {any} */ d) => (!what || d.key === what || d.name === what || `@${what}` === d.name) && (!m || d.there.some((/** @type {any} */ t) => t.mark === m.mark)));
  if (!mine.length) throw new CliError(what ? `nothing named "${what}" differs${m ? ` on ${m.name}` : ""}: ${differs.length ? `what does is ${differs.map((/** @type {any} */ d) => d.name).join(", ")}` : "your machines have the same"}` : `nothing differs${m ? ` on ${m.name}` : ""}`, EXIT.usage);
  const did = await client.post("/group/differs", { keys: mine.map((/** @type {any} */ d) => d.key), from: m?.mark ?? null });
  const whose = m ? `${m.name}'s` : "this machine's";
  const lines = did.used ? [`${mine.filter((/** @type {any} */ d) => !did.not.some((/** @type {any} */ x) => x.key === d.key)).map(thingOf).join(", ")}: ${whose} on all of your machines.`] : [];
  for (const x of did.not) lines.push(`Not taken: ${x.key.slice(x.key.indexOf(":") + 1)}: ${x.why}`);
  if (did.differs.length) lines.push(`${did.differs.length} still differ${did.differs.length === 1 ? "s" : ""}: filament machines same`);
  return { json: did, lines };
}

/** A name as it is typed. @param {string} name */
const quoted = (name) => (/\s/.test(name) ? `"${name}"` : name);

/**
 * A machine added from here: connected as `filament connect` does where a code is given, then introduced to this one.
 * @param {Run} r @param {string[]} words
 */
async function add(r, words) {
  const usage = "machines add <link | machine> --mine | --rented";
  const word = need(words[0], usage);
  if ((r.flags.mine === true) === (r.flags.rented === true)) throw new CliError("say what it is to you: --mine, a machine of yours (each opens the other, and your other machines), or --rented, a server you rent or share (your machines open it, and it opens none of them)", EXIT.usage);
  const as = r.flags.rented === true ? "rented" : "own";
  if (machineOf(r.flags)) throw new CliError("a machine is added on the one you are at: run it there, without --machine or FILAMENT_MACHINE", EXIT.usage);
  const here = askOf(await connect(r.dataDir, { signal: r.signal }));
  // Asked before a code is spent: whether this machine may add one from here at all.
  const may = await here("/group/introduction", { method: "POST", body: {} });
  if (may.status !== 200) throw new CliError(refusal(may), EXIT.failed, may.json);
  const typed = flagValue(r.flags, "code") || words[1] || "";
  const name = words.join(" ");
  /** Whether a code comes with it: one connected already is added by its name, of one word or more. */
  const coded = (() => {
    if (readRemotes(r.dataDir).some((x) => nameKey(x.name) === nameKey(name))) return false;
    try {
      return !!pairingOf(word, typed).code;
    } catch {
      return false;
    }
  })();
  const row = coded ? await connectTo(r.dataDir, word, { code: typed, name: flagValue(r.flags, "name"), fingerprint: flagValue(r.flags, "fingerprint") }) : remoteNamed(r.dataDir, name);
  const there = askOf(await connectRemote(r.dataDir, row.machine.id, { signal: r.signal }));
  const [mine, theirs] = [await here("/group"), await there("/group")];
  if (mine.status !== 200) throw new CliError(refusal(mine), EXIT.failed);
  if (theirs.status === 404) throw new CliError(`${row.name} runs a Filament from before machines were one group: update it there (filament update), then add it`, EXIT.failed);
  if (theirs.status !== 200) throw new CliError(`${row.name} did not say which machines are yours: ${refusal(theirs)}`, EXIT.failed);
  const had = new Map(mine.json.machines.map((/** @type {Member} */ m) => [m.mark, m]));
  const same = had.get(theirs.json.mark);
  // Where the others do not know this machine's key, one of them is added once more.
  if (same?.role === as && !mine.json.strange) return { json: { name: row.name, mark: same.mark, yours: as, added: false }, lines: [`${row.name} is ${as === "own" ? "one of your machines" : "a server you rent"} already.`] };
  const done = await introduce({ here, there, as, name: row.name, mark: theirs.json.mark, gone: mine.json.gone });
  if (!done.ok) throw new CliError(done.words, EXIT.failed);
  const brings = theirs.json.machines.filter((/** @type {Member} */ m) => m.mark !== mine.json.mark && !had.has(m.mark)).map((/** @type {Member} */ m) => m.name);
  const lines = [as === "own" ? `${row.name} is one of your machines now: each of them opens it, and it opens them.` : `${row.name} is a server you rent: your machines open it, and it opens none of them.`];
  if (brings.length) lines.push(`With it: ${brings.join(", ")}.`);
  if (as === "own" && !mine.json.ways?.length) lines.push("Your other machines do not reach this one yet: `filament settings set server.lan.enabled true` opens it to them on your network (Settings › Machines says more).");
  return { json: { name: row.name, mark: done.mark, yours: as, added: true, brings }, lines };
}

/**
 * One of the person's machines opened by this command line with no code typed, by their key here: connected as a code's
 * claim is. Null where the word names none of theirs.
 * @param {Run} r @param {string} word
 */
export async function connectYours(r, word) {
  const g = await groupHere(r);
  const m = g ? memberOf(g, word) : null;
  if (!m) return null;
  const client = await connect(r.dataDir, { signal: r.signal });
  const got = await client.post(`/group/machines/${encodeURIComponent(m.mark)}/open`);
  return connectTo(r.dataDir, got.url, { code: got.code, fingerprint: got.fingerprint, name: flagValue(r.flags, "name") });
}

/**
 * The machines this command line opens that are ones of the person's, by their ids: those that go as these do. One of
 * their own by the id it said; a server they rent, which may say any machine's, where it shows its key at the address.
 * @param {Run} r @param {readonly Member[]} machines @returns {Promise<string[]>}
 */
async function openedOf(r, machines) {
  const ids = await Promise.all(
    readRemotes(r.dataDir).map(async (x) => {
      const m = x.device.scope === "agent" ? null : machines.find((y) => y.id === x.machine.id);
      if (!m) return [];
      const is = m.role === "own" || (await connectRemote(r.dataDir, x.machine.id, { signal: r.signal }).then((there) => isMachine(m.mark, askOf(there))).catch(() => false));
      return is ? [x.machine.id] : [];
    }),
  );
  return ids.flat();
}

/**
 * `filament machines …`, but for --load. → the lines to say, and the answer for --json.
 * @param {Run} r @param {Say & { ready: () => Promise<{ client: any }> }} o
 *   `ready`: the Filament the command names, another machine's with --machine
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runMachines(r, { ready, ...say }) {
  const [sub = "list", ...words] = r.words;
  if (sub === "list") return list(r, say);
  if (sub === "add") return add(r, words);
  if (!["remove", "shut-out", "let-in", "wake", "same", "leave"].includes(sub)) throw new CliError(`no machines command "${sub}" — usage: filament ${MACHINES_USAGE}`, EXIT.usage);
  const { client } = await ready();
  const g = await client.get("/group");
  const here = g.machine?.name || "this machine";
  if (sub === "same") return same(client, g, words, r.flags, say);
  if (sub === "leave") {
    const opened = client.remote ? [] : await openedOf(r, g.machines);
    const { unheard = [] } = await client.post("/group/leave");
    // Each of them ended this command line's own way there as it heard.
    for (const id of opened) await disconnect(r.dataDir, id).catch(() => null);
    return { json: { left: g.machines.length, ...(unheard.length ? { unheard } : {}) }, lines: [
      g.machines.length ? `${here} left your machines: none of them opens it any more, and it opens none.` : `${here} is on its own already.`,
      ...(unheard.length ? [`None of them was reached to hear it: on ${unheard.join(" or ")}, run  filament machines remove "${here}"${unheard.length > 1 ? "  — one is enough, it tells the others" : ""}.`] : []),
    ] };
  }
  const m = memberNamed(g, need(words.join(" ").trim(), `machines ${sub} <machine>`));
  const at = `/group/machines/${encodeURIComponent(m.mark)}`;
  if (sub === "wake") {
    await client.post(`${at}/wake`);
    // Known to be awake only once it answers: Filament looks for it meanwhile, and says when it gave up.
    for (;;) {
      await sleep(WAKE_LOOK_MS);
      const is = (await client.get("/group")).machines.find((/** @type {Member} */ x) => x.mark === m.mark);
      if (is?.waking && !is.waking.failed) continue;
      if (is?.last?.answered) return { json: { name: m.name, mark: m.mark, awake: true }, lines: [`${m.name} is awake.`] };
      throw new CliError(`${m.name} was asked to wake, and did not: its network adapter or its system may be set not to, or its Wi-Fi may let no such call through`, EXIT.failed);
    }
  }
  if (sub !== "remove") {
    const on = sub === "shut-out";
    await client.post(`${at}/block`, { on });
    return { json: { name: m.name, mark: m.mark, shutOut: on }, lines: [on ? `${m.name} is shut out of ${here}: it opens nothing there any more. Your other machines still let it in.` : `${m.name} is let in on ${here} again.`] };
  }
  const lost = r.flags.lost === true;
  const too = m.brought.map((x) => x.name).join(", ");
  const [goes, stays] = [r.flags["with-brought"] === true, r.flags["keep-brought"] === true];
  if (goes && stays) throw new CliError("--with-brought and --keep-brought say two things: one of them", EXIT.usage);
  // Whoever has a lost machine may have added one of their own on it: which they are is for the person to say.
  if (lost && m.brought.length && !goes && !stays) throw new CliError(`${too} ${m.brought.length === 1 ? "was" : "were"} added on ${m.name}, and whoever has it may have added a machine of their own: --with-brought removes ${m.brought.length === 1 ? "it" : "them"} too, --keep-brought keeps ${m.brought.length === 1 ? "it" : "them"}. Nothing was removed.`, EXIT.usage);
  const opened = client.remote ? [] : await openedOf(r, [m]);
  await client.del(at, { lost, also: goes ? m.brought.map((x) => x.mark) : [] });
  // This command line's own way there goes with it: that machine lets no one of these in once it hears.
  for (const id of opened) await disconnect(r.dataDir, id).catch(() => null);
  const lines = [`${m.name} is removed from your machines: none of them opens it any more, and it opens none. What it copied before stays on it.`];
  if (lost) lines.push("Also sign out its coding agents and change the providers' keys it held: Filament cannot do that from here.");
  if (m.brought.length && goes) lines.push(`${too} went with it.`);
  else if (m.brought.length) lines.push(`${m.brought.map((x) => x.name).join(", ")} came by way of it and ${m.brought.length === 1 ? "stays" : "stay"}: filament machines remove ${quoted(m.brought[0].name)} removes ${m.brought.length === 1 ? "it" : "one"} too.`);
  return { json: { name: m.name, mark: m.mark, removed: true, lost, ...(goes ? { went: m.brought.map((x) => x.name), stays: [] } : { stays: m.brought.map((x) => x.name) }) }, lines };
}
