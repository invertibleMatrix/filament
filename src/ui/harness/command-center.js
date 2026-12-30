// @ts-check
// The command center (AgentPlanUX §5.11; Ctrl+K / Ctrl+Shift+P, the sidebar's Search row): quick actions, recent
// tasks (the archive's full-text search: title and content), the current task's recent changes (B2) and project
// files (B3), filtered as you type under scope tabs All · Actions · Settings · Chats · Files. Arrows move, Tab cycles
// the scope, Enter runs, Esc or a click outside closes. The last eight queries are kept as a search history. Each row
// wears its kind's tile and an action its shortcut, so the palette also teaches the keys. Since the design pass of
// 10-24 (UX7) a setting typed — "line 70", "ask", "max", "1m", "sonnet", "mem off", "may product" — is a
// row under This chat that changes it for this chat (lib/setting-intents.js), saying where it stands now and what the
// change does; the Settings scope shows what else to type, each example a press that types it. In the desktop app it
// finds chats on every other machine the left bar lists too (the remote desk of 11-22): one search a machine, through
// the app (the desk's `search`), each under its machine's name after this computer's own, opened there on Enter. Over a
// chat of another machine's shown in place, what it offers of "this chat" — its actions, settings and files — is that
// one's: its page is asked for them, and does them (lib/chat-ask.js).
import { h } from "../lib/dom.js";
import { listedProjectName } from "./state.js";
import { offWords, readDeskChats } from "./lib/desk.js";
import { api } from "./lib/api.js";
import { store } from "../lib/store.js";
import { dialog, pills } from "./lib/ui.js";
import { fileTag, sessionAge } from "./lib/labels.js";
import { awayRowWords } from "./lib/move-on.js";
import { ICONS } from "./lib/icons.js";
import { comboOf } from "./shortcuts.js";
import { newestOnRecord } from "./conversation/history.js";
import { WORDS } from "./lib/words.js";
import { settingRows, settingExamples, NOT_STARTED } from "./lib/setting-intents.js";
import { readChatFiles, readChatPart } from "./lib/chat-ask.js";

const HISTORY_KEY = "harness.searchHistory";
const SCOPES = [
  { id: "all", label: "All" },
  { id: "actions", label: "Actions" },
  { id: "settings", label: "Settings" },
  { id: "tasks", label: WORDS.chats },
  { id: "files", label: "Files" },
];

/** @typedef {{ label: string, run: () => void, detail?: string, snippet?: string, icon?: string, tone?: string, keys?: string, mono?: boolean, chat?: string }} CcRow  `chat`: the chat of this computer's list it opens, wherever that runs */
/**
 * @typedef {{ id: string, label: string, run: () => void, icon?: string, tone?: string, shortcut?: string, when?: () => boolean, of?: "chat" }} CcAction
 *   `shortcut` its id in the shortcut registry: the row shows the combo it answers to now; `when`, if it has one, says
 *   whether it is offered now (a session's views, while there is a session); `of`: it acts on the chat this page has open,
 *   so another machine's chat shown over it offers its own instead
 */

const TASK_TONE = "var(--color-sys-gray)";
/** The recent changes listed, and the files a search finds. */
const CHANGE_ROWS = 6;
const FILE_ROWS = 8;
/**
 * How long a paint waits for all its reads before it draws the parts that came: a slow one (a turn's first read after
 * a start walks its git) leaves the rest drawn, where the list stood empty until it came. Past the archive's search and
 * the files search (2–94 ms on the owner's machine, 11-18) with a remote link's way there and back, so a keystroke's
 * list is drawn once, whole, as it was.
 */
export const SLOW_PARTS_MS = 300;
/**
 * How long typing rests before the other machines are searched: each search there is a call over the network that
 * nothing lets go once sent, and the desk takes eight of a machine's at once. One goes to a machine at a time, the
 * newest words once it is back (`thereNewest`).
 */
export const THERE_WAIT_MS = 250;
/** The chats listed of each other machine. */
const THERE_ROWS = 6;
/** The longest words another machine is searched for: the desk's own cap (desktop/lib/desk.js `QUERY_MAX`). */
const THERE_QUERY_MOST = 200;
/** The parts of a paint before the other machines': what the chat shown in place offers, this computer's chats, the chat's changes, the files. */
const LOCAL_PARTS = 4;

/** The typed text marked in a row's label (the first match, case-insensitive). @param {string} label @param {string} q */
function marked(label, q) {
  const at = q ? label.toLowerCase().indexOf(q) : -1;
  if (at < 0) return [label];
  return [label.slice(0, at), h("mark", { class: "cc-mark" }, label.slice(at, at + q.length)), label.slice(at + q.length)].filter((x) => x !== "");
}

/** A combo as keycaps: "Ctrl+Shift+[" → Ctrl · Shift · [ (and "Ctrl++" → Ctrl · +). @param {string} combo */
export function comboKeys(combo) {
  const s = String(combo || "");
  return (s.endsWith("++") ? [...s.slice(0, -2).split("+"), "+"] : s.split("+")).filter(Boolean);
}

/** The last eight queries, newest first. */
export function searchHistory() {
  try {
    const v = JSON.parse(store.get(HISTORY_KEY) || "[]");
    return Array.isArray(v) ? v.filter((q) => typeof q === "string" && q.trim()).slice(0, 8) : [];
  } catch {
    return [];
  }
}
/** @param {string} q */
export function rememberSearch(q) {
  const t = String(q || "").trim();
  if (!t) return;
  store.set(HISTORY_KEY, JSON.stringify([t, ...searchHistory().filter((x) => x !== t)].slice(0, 8)));
}

/**
 * The first `n` code units of `s` with no character cut in two — an emoji at the cut goes whole or not at all — and
 * any lone half of one made U+FFFD: a request's address holds none (the hunt on s1h: one cut in two failed the search).
 * @param {string} s @param {number} n
 */
export const wholeCut = (s, n) => {
  const c = s.slice(0, n);
  return (/[\uD800-\uDBFF]$/.test(c) && /[\uDC00-\uDFFF]/.test(s.charAt(n)) ? c.slice(0, -1) : c).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");
};

/** The next scope id from the current one, Tab / Shift+Tab. @param {string} current @param {number} dir */
export function nextScope(current, dir) {
  const at = Math.max(0, SCOPES.findIndex((s) => s.id === current));
  return SCOPES[(at + dir + SCOPES.length) % SCOPES.length].id;
}

/** The actions offered for the typed text (lower-cased): those offered now whose label holds it. @param {CcAction[]} actions @param {string} q */
export const actionsFor = (actions, q) => actions.filter((a) => (!a.when || a.when()) && (!q || a.label.toLowerCase().includes(q)));

/** The desk's Ctrl+K can stay open while a different machine or chat comes forward.
 * @param {{ current: () => { chainId?: string | null, remote?: unknown, pastTeam?: unknown } | null, pin: () => void,
 *   recipes?: () => { key: string, name: string, shipped: boolean }[], openRecipe?: (key: string) => void,
 *   canCycle: () => boolean, cycle: (step: -1 | 1) => void }} cb
 * @returns {CcAction[]} */
export function chatActions(cb) {
  const chat = cb.current();
  if (!chat || chat.remote) return [];
  const id = chat.chainId;
  const here = () => cb.current() === chat && chat.chainId === id && !chat.remote;
  /** @type {CcAction[]} */
  const rows = [];
  if (id) rows.push({ id: "pin-chat", label: "Pin or unpin current chat", icon: "pin", run: () => { if (here()) cb.pin(); } });
  if (id && !chat.pastTeam && cb.openRecipe) {
    const open = cb.openRecipe;
    /** @param {string} key @param {string} label */
    const recipe = (key, label) => ({ id: "workflow-recipe-" + key, label, icon: "waypoints", run: () => { if (here() && !chat.pastTeam) open(key); } });
    rows.push(recipe("", "Browse workflow recipes…"));
    for (const s of cb.recipes?.() || []) if (s.shipped) rows.push(recipe(s.key, "Workflow recipe · " + s.name));
  }
  if (cb.canCycle()) rows.push(
    { id: "terminal-prev", label: "Previous terminal tab", icon: "squareTerminal", shortcut: "terminal-prev", run: () => { if (here()) cb.cycle(-1); } },
    { id: "terminal-next", label: "Next terminal tab", icon: "squareTerminal", shortcut: "terminal-next", run: () => { if (here()) cb.cycle(1); } },
  );
  return rows;
}

/**
 * The Settings part for what is typed: the rows that change this chat's settings, the lines that say why one is not
 * offered, and — in the Settings scope, or where nothing else matched — what else to type.
 * @param {string} raw @param {string} scope @param {import("./lib/setting-intents.js").SettingFacts | null} facts @param {number} found  the rows the other parts found
 */
export function settingsPart(raw, scope, facts, found) {
  return settingsShown(facts && settingsSaid(raw, facts), raw, scope, found);
}
/**
 * What a chat's page says of a setting typed: the rows that change it, why one is not offered, and all else to type.
 * @param {string} raw @param {import("./lib/setting-intents.js").SettingFacts} facts
 */
export const settingsSaid = (raw, facts) => ({ chat: facts.chat, ...settingRows(raw, facts), examples: settingExamples(facts) });
/** …and of that, what the list shows in a scope. @param {ReturnType<typeof settingsSaid> | null} said @param {string} raw @param {string} scope @param {number} found */
function settingsShown(said, raw, scope, found) {
  if (!said || (scope !== "all" && scope !== "settings")) return { rows: [], why: [], examples: [] };
  const why = !said.chat && scope === "settings" && !said.why.length ? [NOT_STARTED] : said.why;
  const examples = scope === "settings" || (raw && !said.rows.length && !why.length && !found) ? said.examples : [];
  return { rows: said.rows, why, examples };
}

/**
 * @param {{ actions: () => CcAction[], onOpenTask: (id: string) => void, getFolder?: () => string, onInsert?: (text: string) => void, getChat?: () => any, onOpenChanges?: (path: string) => void,
 *   settings?: () => import("./lib/setting-intents.js").SettingFacts | null, onSetting?: (row: import("./lib/setting-intents.js").SettingRow) => void,
 *   machines?: () => readonly import("./lib/desk.js").DeskMachine[], deskCall?: (p: any) => Promise<any>, onOpenThere?: (machine: string, chain: string, name: string) => void,
 *   liveOf?: (id: string) => import("./lib/desk.js").DeskChat | null, movedOn?: (machine: string, chain: string) => boolean,
 *   chatThere?: () => import("./lib/chat-ask.js").ChatThere | null }} cb
 *   `actions`: the list, or what lists them as they are each time it asks (the panes' doors follow what is open);
 *   `settings`: the open chat as Ctrl+K reads it to change its settings; `onSetting`: a setting row run;
 *   `machines`: the other machines whose chats the left bar lists (the remote desk), searched through `deskCall` (the
 *   app's `filamentMachines.call`); `onOpenThere`: one of their chats opened on its machine, named as its row named it;
 *   `liveOf`: where a chat of this computer's is now, on the machine it moved to; `movedOn`: whether a machine's chat is
 *   an older copy of one that moved on (sidebar.js) — a chat is found once, wherever it runs; `chatThere`: another
 *   machine's chat shown in place over this page's, whose page answers for "this chat" in its stead
 * @returns {{ open: () => void, refresh: () => void, answer: (p: any) => Promise<any> }}  `answer`: what the desk that
 *   shows this page's chat in place asks of it (lib/chat-ask.js)
 */
export function createCommandCenter(cb) {
  /** Each machine's search under way, by its id: one at a time a machine. @type {Map<string, Promise<unknown>>} */
  const searching = new Map();
  /**
   * A machine's chats that a search finds there, as rows, or the words for why none came. Every word of them is that
   * machine's, read as the left bar reads its chats (lib/desk.js `readDeskChats`).
   * @param {import("./lib/desk.js").DeskMachine} m @param {string} query
   * @returns {Promise<{ rows: CcRow[], why: string }>}
   */
  async function there(m, query) {
    const a = await cb.deskCall?.({ op: "search", machine: m.id, q: wholeCut(query.trim(), THERE_QUERY_MOST) }).catch(() => null);
    // Why none came, in the app's words — a call refused here, an error there, no answer in time —, else as it stands.
    const said = typeof a?.words === "string" ? a.words.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 300) : "";
    if (!a?.ok) return { rows: [], why: said || `${m.name} did not answer the search` };
    // A thread, or a team's on a chat's side, is none the left bar lists: its chat is (`aside`).
    return { why: "", rows: readDeskChats(a.json?.chats, m).filter((c) => !c.aside && !c.threadOf && !cb.movedOn?.(m.id, c.there.chain)).slice(0, THERE_ROWS).map((c) => ({
      ...(cb.liveOf?.(c.there.chain)?.machine.id === m.id ? { chat: c.there.chain } : {}),
      label: c.title,
      detail: [c.project, c.when ? sessionAge(new Date(c.when).toISOString()) : ""].filter(Boolean).join(" · "),
      icon: "messageSquare",
      tone: `var(--color-sys-${m.color})`,
      run: () => cb.onOpenThere?.(m.id, c.there.chain, m.name),
    })) };
  }
  /**
   * A machine searched for the newest words alone: one search of it at a time, a paint's waiting for the one before —
   * and none at all where a newer paint came meanwhile (`current`).
   * @param {import("./lib/desk.js").DeskMachine} m @param {string} query @param {() => boolean} current
   * @returns {Promise<{ rows: CcRow[], why: string }>}
   */
  async function thereNewest(m, query, current) {
    for (let before = searching.get(m.id); before; before = searching.get(m.id)) await before.catch(() => {});
    if (!current()) return { rows: [], why: "" };
    const p = there(m, query);
    searching.set(m.id, p);
    try {
      return await p;
    } finally {
      if (searching.get(m.id) === p) searching.delete(m.id);
    }
  }

  /** @param {string} query @param {AbortSignal} signal */
  async function tasks(query, signal) {
    try {
      const r = await api(`/memory/sessions?limit=20${query ? `&q=${encodeURIComponent(query)}` : ""}`, { signal });
      return r.sessions || [];
    } catch {
      return [];
    }
  }

  /**
   * The current task's changed files whose path holds `q`, from the newest finished turn's snapshots (B2): the server
   * cuts them (`?match=`), so a keystroke moves the few rows shown. A host that answers whole says no `match`: its
   * answer is held for the open, by the turn it is of, and cut here — not one that names a place git could not read, or
   * holds no list of files, which the next keystroke asks again.
   * @param {string} q  lower-cased @param {{ key: string, r: any }} held  this open's @param {AbortSignal} signal
   */
  async function changesHere(q, held, signal) {
    const chat = cb.getChat?.();
    const last = newestOnRecord((chat?.turns || []).filter((/** @type {any} */ t) => !t.past && t.status !== "streaming"));
    const n = last?.rec?.memory?.turn || 0;
    if (!chat?.chainId || !n) return [];
    const key = `${chat.chainId}\n${n}\n${chat.cwd || ""}`;
    try {
      const r = held.key === key
        ? held.r
        : await api(`/memory/sessions/${encodeURIComponent(chat.chainId)}/changes?turn=${n}&cwd=${encodeURIComponent(chat.cwd || "")}&match=${encodeURIComponent(q)}&take=${CHANGE_ROWS}`, { signal });
      if (!r?.match && Array.isArray(r?.files) && !r.errors?.length) Object.assign(held, { key, r });
      // A file in another place than the chat's folder is named by its whole path (HarnessV4_Git_Plan GW-D3).
      return (r?.files || []).map((/** @type {any} */ f) => ({
        path: f.place && r.folder && f.place !== r.folder ? `${f.place}/${f.path}` : String(f.path),
        status: String(f.status || ""),
        added: Number(f.added) || 0,
        removed: Number(f.removed) || 0,
      })).filter((/** @type {{ path: string }} */ f) => !q || f.path.toLowerCase().includes(q)).slice(0, CHANGE_ROWS);
    } catch {
      return [];
    }
  }

  /** The files of the current task's folder a search finds. @param {string} raw @param {AbortSignal} signal @returns {Promise<string[]>} */
  async function filesHere(raw, signal) {
    const folder = cb.getFolder?.() || "";
    if (!folder || !raw) return [];
    const r = await api(`/files/search?cwd=${encodeURIComponent(folder)}&q=${encodeURIComponent(raw)}&limit=${FILE_ROWS}`, { signal }).catch(() => null);
    return (r?.files || []).map((/** @type {any} */ f) => String(f.path));
  }
  /** What a desk asked before: a whole answer it is cut from (`changesHere`), and each read under way, which its next lets go. */
  const askedHeld = { key: "", r: null };
  /** @type {Map<string, AbortController>} */
  const askedReads = new Map();
  /** @param {string} op */
  const askedAnew = (op) => {
    askedReads.get(op)?.abort();
    const c = new AbortController();
    askedReads.set(op, c);
    return c.signal;
  };

  /** @type {(() => void) | null} */
  let refresh = null;
  return {
    refresh() { refresh?.(); },
    async answer(p) {
      const raw = String(p?.raw ?? "").trim();
      const mine = () => cb.actions().filter((a) => a.of === "chat" && (!a.when || a.when()));
      switch (p?.op) {
        case "part": {
          const facts = cb.settings?.() || null;
          return { actions: mine().map(({ id, label, icon, tone, shortcut }) => ({ id, label, icon, tone, shortcut })), settings: facts && settingsSaid(raw, facts) };
        }
        case "changes": return { files: await changesHere(raw.toLowerCase(), askedHeld, askedAnew("changes")) };
        case "files": return { files: (await filesHere(raw, askedAnew("files"))).map((path) => ({ path })) };
        case "act": return { done: mine().filter((a) => a.id === p.id).map((a) => a.run()).length > 0 };
        case "set":
          cb.onSetting?.(p.row);
          return { done: true };
        case "insert":
          cb.onInsert?.(String(p.text ?? ""));
          return { done: true };
        default: return null;
      }
    },
    open() {
      if (document.querySelector(".cc")) return; // one at a time; a second Ctrl+K must not stack another
      let scope = "all";
      const input = h("input", { class: "zc-input cc-input", type: "text", placeholder: "Search actions, chats, or files — or type a setting: line 70", "aria-label": "Search actions, settings, chats, or files" });
      const list = h("div", { class: "cc-list" });
      const scopePills = pills(SCOPES, { active: scope, onChange: (id) => { scope = id; paint(); } });
      let hi = 0;
      let seq = 0;
      /** @type {CcRow[]} */
      let rows = [];
      /** @type {HTMLElement[]} */
      let rowEls = [];
      let historyOpen = false;

      /** The highlight moves without a repaint: a repaint searches the archive again. */
      const paintHi = () => {
        rowEls.forEach((el, i) => el.classList.toggle("on", i === hi));
        rowEls[hi]?.scrollIntoView({ block: "nearest" });
      };

      /** This open's hold on a whole answer, from a host that does not cut it (`changesHere`). */
      const held = { key: "", r: null };
      /**
       * The reads of the paint under way, let go by a newer paint or the dialog closed: while a turn's walk runs, its
       * `?match=` answers wait on it, and each held one of the browser's six connections to Filament, so a few keystrokes
       * held every other read of the page behind them.
       * @type {AbortController | null}
       */
      let reading = null;

      const paint = async () => {
        const mine = ++seq;
        reading?.abort();
        const { signal } = (reading = new AbortController());
        const raw = input.value.trim();
        const q = raw.toLowerCase();
        /** @param {string} s */
        const want = (s) => scope === "all" || scope === s;
        // Another machine's chat shown in place: what is this chat's below is asked of its page, and done by it.
        const far = cb.chatThere?.() ?? null;
        /** What of the chat a row does, done by its page — while that is the chat shown still. @param {any} p */
        const doThere = (p) => void (cb.chatThere?.()?.key === far?.key && far?.act(p));
        /** @param {CcAction[]} list @returns {CcRow[]} */
        const actionRows = (list) => (want("actions") ? actionsFor(list, q) : []).map((a) => ({ label: a.label, run: a.run, icon: a.icon || "arrowRight", tone: a.tone, keys: a.shortcut ? comboOf(a.shortcut) : "" }));
        const actions = actionRows(cb.actions().filter((a) => !far || a.of !== "chat"));
        /** What its settings' part says there. @type {ReturnType<typeof settingsSaid> | null} */
        let farSaid = null;
        const insert = (/** @type {string} */ path) => (far ? doThere({ op: "insert", text: `${fileTag(path)} ` }) : cb.onInsert?.(`${fileTag(path)} `));
        // The other machines searched for what is typed, those that answer now: after this computer's own parts, so
        // none of theirs holds its rows back (a part is drawn below the ones that came), once typing rests.
        const listed = want("tasks") && raw && cb.deskCall ? cb.machines?.() || [] : [];
        const machines = listed.filter((m) => !offWords(m));
        // One that does not answer is said to be left out, but where the person disconnected it.
        const away = listed.filter((m) => offWords(m) && m.status !== "disconnected");
        const rested = machines.length ? new Promise((r) => setTimeout(r, THERE_WAIT_MS)).then(() => mine === seq) : Promise.resolve(false);
        /** Why a machine's search found nothing, by its id: said under its name. @type {Map<string, string>} */
        const thereWhy = new Map();
        // The reads side by side, each its section's rows; one that fails lists none.
        /** @type {Promise<CcRow[]>[]} */
        const parts = [
          !far ? Promise.resolve([]) : far.ask({ op: "part", raw }).then((a) => {
            const part = readChatPart(a);
            // An older Filament there takes nothing from here: said where a setting is looked for.
            farSaid = a || scope !== "settings" ? part.settings : { chat: true, rows: [], why: [`${far.name}'s Filament takes no settings from here until it is updated`], examples: [] };
            return actionRows(part.actions.map((x) => ({ ...x, run: () => doThere({ op: "act", id: x.id }) })));
          }),
          (want("tasks") ? tasks(raw, signal) : Promise.resolve([])).then((found) => found.slice(0, 8).map((/** @type {any} */ s) => ({ s, live: cb.liveOf?.(String(s.id)) || null })).map(({ s, live }) => ({
            // One that moved to another machine as it is there.
            chat: String(s.id),
            label: live?.title || s.title || s.preview || "(untitled chat)",
            detail: [listedProjectName(s) || (s.cwd ? String(s.cwd).split(/[\\/]/).pop() : ""), awayRowWords(s.away), sessionAge(live?.when ? new Date(live.when).toISOString() : s.when)].filter(Boolean).join(" · "),
            snippet: q && s.state && String(s.state).toLowerCase().includes(q) ? String(s.state) : undefined,
            icon: "messageSquare",
            tone: TASK_TONE,
            run: () => cb.onOpenTask(s.id),
          }))),
          (!want("files") ? Promise.resolve([]) : far ? far.ask({ op: "changes", raw }).then((a) => readChatFiles(a, CHANGE_ROWS)) : changesHere(q, held, signal)).then((changes) => changes.map((f) => ({
            label: f.path,
            detail: [f.status, f.added ? `+${f.added}` : "", f.removed ? `−${f.removed}` : ""].filter(Boolean).join(" "),
            icon: "fileDiff",
            tone: "var(--color-sys-green)",
            mono: true,
            run: () => (!far && cb.onOpenChanges ? cb.onOpenChanges(f.path) : insert(f.path)),
          }))),
          (!want("files") || !raw ? Promise.resolve([]) : far ? far.ask({ op: "files", raw }).then((a) => readChatFiles(a, FILE_ROWS).map((f) => f.path)) : filesHere(raw, signal))
            .then((paths) => paths.map((path) => ({ label: path, icon: "file", tone: "var(--color-sys-blue)", mono: true, run: () => insert(path) }))),
          ...machines.map((m) => rested.then(async (go) => {
            if (!go) return [];
            const got = await thereNewest(m, raw, () => mine === seq);
            if (got.why) thereWhy.set(m.id, got.why);
            return got.rows;
          })),
        ];
        /** Each part's rows once it came. @type {(CcRow[] | null)[]} */
        const came = parts.map(() => null);
        parts.forEach((p, k) => p.then((got) => void (came[k] = got)));
        await Promise.race([Promise.all(parts), new Promise((r) => setTimeout(r, SLOW_PARTS_MS))]);
        /**
         * The other machines' parts in the order they are drawn: each as it came, those that came together in the bar's
         * order, so a machine that answered is drawn at once whichever is still out (the hunt on s1h).
         * @type {number[]}
         */
        const order = [];
        // This computer's parts drawn up to the first still out, then each machine's as it comes, so a row only ever
        // comes below the ones drawn; the last draw is whole.
        for (;;) {
          if (mine !== seq) return; // a newer keystroke paints
          const localOut = came.slice(0, LOCAL_PARTS).indexOf(null);
          if (localOut < 0) machines.forEach((_, j) => void (came[LOCAL_PARTS + j] !== null && !order.includes(j) && order.push(j)));
          const facts = far ? null : cb.settings?.() || null;
          draw(raw, actions, came, localOut < 0 ? LOCAL_PARTS : localOut, { machines, away, thereWhy, order, said: far ? farSaid : facts && settingsSaid(raw, facts), onSet: far ? (row) => doThere({ op: "set", row }) : (row) => cb.onSetting?.(row) });
          if (localOut >= 0) {
            await parts[localOut];
            continue;
          }
          const left = parts.filter((_, k) => k >= LOCAL_PARTS && came[k] === null);
          if (!left.length) return;
          await Promise.race(left);
        }
      };

      /**
       * The list as the parts that came draw it, this computer's first `upto` of them: the empty line, the examples that
       * follow what was found and the history wait for the last.
       * `machines`: the other machines searched, whose parts follow this computer's, drawn in `order` once this
       * computer's are; `thereWhy` why one found nothing; `away` those not searched, each a line saying so. The history waits for this computer's parts alone; the empty
       * line and the examples wait for every machine too, and a machine still out is a line naming it. `said`: what the
       * chat says of a setting typed, once its part came; `onSet`: one of its rows run.
       * @param {string} raw @param {CcRow[]} own @param {(CcRow[] | null)[]} came @param {number} upto
       * @param {{ machines: readonly import("./lib/desk.js").DeskMachine[], away: readonly import("./lib/desk.js").DeskMachine[], thereWhy: ReadonlyMap<string, string>, order: readonly number[],
       *   said: ReturnType<typeof settingsSaid> | null, onSet: (row: import("./lib/setting-intents.js").SettingRow) => void }} o
       */
      const draw = (raw, own, came, upto, { machines, away, thereWhy, order, said, onSet }) => {
        const q = raw.toLowerCase();
        const [chatActs, taskRows, changeRows, fileRows] = came.slice(0, LOCAL_PARTS).map((got, k) => (k < upto && got) || []);
        const actions = [...own, ...chatActs];
        const whole = upto >= LOCAL_PARTS;
        /** The machines drawn, each with its rows, in their order. */
        const here = new Set(taskRows.map((r) => r.chat));
        const drawn = whole ? order.map((j) => ({ m: machines[j], rows: (came[LOCAL_PARTS + j] || []).filter((r) => !r.chat || !here.has(r.chat)) })) : [];
        const theirRows = drawn.flatMap((x) => x.rows);
        /** The machines whose search is still out. */
        const out = machines.filter((_, j) => came[LOCAL_PARTS + j] === null);
        const set = settingsShown(upto > 0 ? said : null, raw, scope, actions.length + taskRows.length + changeRows.length + fileRows.length + theirRows.length);
        // What else to type waits for every search: shown while one is out, it went as that machine's rows came.
        if (!whole || out.length) set.examples = [];
        /** @type {CcRow[]} */
        const setRows = set.rows.map((r) => ({ label: r.label, detail: r.now, snippet: r.effect || undefined, icon: r.icon, tone: r.tone, run: () => onSet(r) }));
        rows = [...actions, ...setRows, ...taskRows, ...changeRows, ...fileRows, ...theirRows];
        if (whole && (hi >= rows.length || hi < 0)) hi = 0;
        rowEls = [];
        let i = 0;
        /** @param {string} label @param {CcRow[]} xs */
        const section = (label, xs) => (xs.length ? [h("div", { class: "cc-label" }, label), ...xs.map((r) => item(r, i++, q))] : []);
        const hist = whole ? searchHistory() : [];
        list.replaceChildren(...[
          ...section("Quick actions", actions),
          ...section("This chat", setRows),
          // Why a setting typed is not offered: under its rows, or under the group's name where there is none.
          ...(set.why.length ? [setRows.length ? null : h("div", { class: "cc-label" }, "This chat"), ...set.why.map((w) => h("div", { class: "cc-why" }, w))] : []),
          ...section("Recent chats", taskRows),
          ...section("Recent changes", changeRows),
          ...section("Files", fileRows),
          // Each other machine's chats under its name, as they came; one that did not answer says so there, and those
          // still out are a line.
          ...drawn.flatMap(({ m, rows: theirs }) => (theirs.length || !thereWhy.has(m.id) ? section(`On ${m.name}`, theirs) : [h("div", { class: "cc-label" }, `On ${m.name}`), h("div", { class: "cc-why" }, thereWhy.get(m.id))])),
          out.length ? h("div", { class: "cc-why cc-there-wait", role: "status" }, `Searching ${out.map((m) => m.name).join(", ")}…`) : null,
          // Nothing typed in Settings is no search that failed: its examples alone.
          !whole || out.length || rows.length || set.why.length || (set.examples.length && !raw) ? null : h("div", { class: "cc-empty" }, "No related results"),
          ...(whole ? away.map((m) => h("div", { class: "cc-why" }, `Not searched: ${offWords(m)}`)) : []),
          set.examples.length
            ? h("div", { class: "cc-also" },
                h("div", { class: "cc-label" }, "Also type"),
                h("div", { class: "cc-try" }, ...set.examples.map((e) => h("button", {
                  class: "cc-try-chip", type: "button", title: `Type “${e.code}”`,
                  onclick: () => { input.value = e.code; hi = 0; paint(); input.focus(); },
                }, h("code", {}, e.code), e.words))))
            : null,
          hist.length && !raw
            ? h("div", { class: "cc-history" },
                h("button", { class: "cc-history-head", type: "button", onclick: () => { historyOpen = !historyOpen; paint(); } },
                  h("span", {}, "Search history"),
                  h("span", { class: "cc-history-chev", html: historyOpen ? ICONS.chevronUp : ICONS.chevronDown })),
                historyOpen
                  ? h("div", { class: "cc-history-body" },
                      ...hist.map((hq) => h("button", { class: "cc-row", type: "button", onclick: () => { input.value = hq; paint(); input.focus(); } }, hq)),
                      h("button", { class: "cc-row cc-clear", type: "button", onclick: () => { store.set(HISTORY_KEY, "[]"); paint(); } }, "Clear history"))
                  : null)
            : null].filter((x) => x != null));
      };

      /** @param {CcRow} row @param {number} i @param {string} q */
      const item = (row, i, q) => {
        const el = h("button", {
          class: `cc-row${i === hi ? " on" : ""}`,
          type: "button",
          onclick: () => { rememberSearch(input.value); d.close(); row.run(); },
          onpointermove: () => { if (hi !== i) { hi = i; paintHi(); } },
        },
          row.icon ? h("span", { class: "cc-ic", style: `--tone:${row.tone || TASK_TONE}`, html: /** @type {any} */ (ICONS)[row.icon] || "" }) : null,
          h("span", { class: "cc-main" },
            h("span", { class: "cc-title" }, h("span", { class: `cc-name${row.mono ? " mono" : ""}` }, ...marked(row.label, q)), row.detail ? h("span", { class: "cc-detail" }, row.detail) : null),
            row.snippet ? h("span", { class: "cc-snippet" }, row.snippet) : null),
          row.keys ? h("span", { class: "cc-keys", "aria-hidden": "true" }, ...comboKeys(row.keys).map((k) => h("kbd", {}, k))) : null,
          h("span", { class: "cc-enter", "aria-hidden": "true", html: ICONS.cornerDownLeft }));
        rowEls.push(el);
        return el;
      };

      input.addEventListener("input", paint);
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); hi = rows.length ? Math.min(rows.length - 1, hi + 1) : 0; paintHi(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); hi = Math.max(0, hi - 1); paintHi(); }
        else if (e.key === "Tab") { e.preventDefault(); scope = nextScope(scope, e.shiftKey ? -1 : 1); scopePills.setActive(scope); paint(); }
        else if (e.key === "Enter" && rows[hi]) { e.preventDefault(); rememberSearch(input.value); d.close(); rows[hi].run(); }
      });

      const field = h("label", { class: "cc-field" },
        h("span", { class: "cc-field-ic", "aria-hidden": "true", html: ICONS.search }),
        input,
        h("button", { class: "cc-esc", type: "button", title: "Close (Esc)", "aria-label": "Close", onclick: () => d.close() }, "esc"));
      const foot = h("div", { class: "cc-foot", "aria-hidden": "true" },
        h("span", {}, h("kbd", {}, "↑"), h("kbd", {}, "↓"), " to move"),
        h("span", {}, h("kbd", {}, "↵"), " to open"),
        h("span", {}, h("kbd", {}, "Tab"), " for the next scope"));
      const d = dialog({ title: "Command center", cls: "is-cc", body: h("div", { class: "cc" }, field, scopePills.el, list, foot), actions: [], onClose: () => {
        // Closed: no paint draws, and its reads go.
        refresh = null;
        seq++;
        reading?.abort();
      } });
      // A click on the dimmed window closes it, as Spotlight does; the dialog's own backdrop counts as inside it.
      d.el.addEventListener("pointerdown", (e) => { if (e.target === d.el) d.close(); });
      refresh = () => void paint();
      paint();
      input.focus();
    },
  };
}
