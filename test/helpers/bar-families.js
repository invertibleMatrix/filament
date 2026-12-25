// @ts-check
// What each machine's Filament says of the families in test/fixtures/bar-families.json, as its admin API answers
// (desk-bar.js `Filament`): the chats that run on it, a copy of each that moved on from it, and beside a lead there a
// stand-in for each thread of it that runs on another machine (src/app/remote-threads.js). For the desktop's tests and
// the phone apps' (mobile/), so it imports nothing.

export const T = Date.now();
export const MIN = 60_000;
/** @param {string} id @param {string} title @param {number} minutes @param {Record<string, any>} [o] */
export const chat = (id, title, minutes, o = {}) => ({ id, title, kind: "interactive", when: new Date(T - minutes * MIN).toISOString(), lastAt: T - minutes * MIN, pinned: false, unread: false, ranOn: { model: "claude-opus-5-5" }, ...o });
/** @param {string} id @param {string} chain @param {string} status @param {number} minutes */
export const turn = (id, chain, status, minutes) => ({ id, kind: "agent-turn", status, startedAt: T - (minutes + 1) * MIN, endedAt: status === "running" ? null : T - minutes * MIN, events: 1, meta: { chain, model: "claude-opus-5-5" } });

/** @typedef {{ id: string, on: string, title: string, minutes: number, project?: string, of?: string, under?: string, ofName?: string, pinned?: boolean, unread?: boolean, archived?: boolean, run?: string, left?: { machine: string, minutes: number, at: number, to?: string }[], held?: { to: string, at: number } }} Member */
/** @typedef {{ name: string, hidden?: string[], byMachine?: boolean, chats: Member[], now?: any[], rows: any[] }} FamilyCase */

/** @param {readonly Member[]} chats @param {string} at  the machine's id @returns {import("./desk-bar.js").Filament} */
export function recordsOf(chats, at) {
  const of = new Map(chats.map((c) => [c.id, c]));
  /** @type {any[]} */
  const sessions = [];
  /** @type {any[]} */
  const runs = [];
  for (const c of chats) {
    const project = c.project || "app";
    const said = { project, projectName: project, cwd: `/w/${project}`, remoteKey: `github.com/o/${project}`, turns: 2 };
    const lead = c.of ? of.get(c.of) : undefined;
    const has = (/** @type {Member | undefined} */ m) => !m || m.on === at || !!m.left?.some((l) => l.machine === at);
    const led = !c.of ? {} : has(lead) ? { threadOf: c.of, ...(c.under ? { threadUnder: c.under } : {}), ...(c.ofName || lead?.archived ? { threadOfName: c.ofName || lead?.title } : {}) } : { fromAgents: { name: lead?.on, machineId: lead?.on, lead: { chat: c.of, title: lead?.title } } };
    const away = (/** @type {string} */ to, /** @type {number} */ min, standing = "given") => ({ away: { standing, transfer: `t-${c.id}`, to: { id: to, name: to }, at: T - min * MIN } });
    const copy = c.left?.find((l) => l.machine === at);
    if (c.on === at) {
      sessions.push(chat(c.id, c.title, c.minutes, { ...said, ...led, pinned: !!c.pinned, unread: !!c.unread, archived: !!c.archived, ...(c.held ? away(c.held.to, c.held.at, "held") : {}) }));
      if (c.run) runs.push(turn(`r-${c.id}`, c.id, c.run, c.minutes));
    } else if (copy) sessions.push(chat(c.id, c.title, copy.minutes, { ...said, ...led, ...away(copy.to || c.on, copy.at) }));
    else if (lead && lead.on === at) sessions.push(chat(`far-${c.id}`, `${c.title}, as briefed`, c.minutes + 5, { ...said, threadOf: c.of, there: { machine: { id: c.on, name: c.on }, chat: c.id, state: c.run === "paused" ? "asks" : c.run === "running" ? "works" : "rests" } }));
  }
  sessions.sort((a, b) => b.lastAt - a.lastAt);
  const projects = [...new Set(sessions.map((s) => s.project))].map((id) => ({ id, name: id, cwd: `/w/${id}`, remoteKey: `github.com/o/${id}`, last_seen: T - 600 * MIN }));
  return { sessions, projects, runs };
}
