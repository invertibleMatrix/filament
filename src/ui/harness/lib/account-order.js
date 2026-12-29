// @ts-check
// The Fallback order's sheet (the design's boards 1C and 2D): one list for every chat on this machine, saved as it
// changes, each change with an Undo. A row says who it is, how much of its plan is used, how a chat goes on there and
// how it is paid. Adding one is add-fallback.js; pinning one chat to a row is fallback-pin.js.
import { h } from "../../lib/dom.js";
import { hasRoom, paymentExpiry, untilWords, whenWords } from "../../lib/accounts.js";
import { sourceNames } from "../../lib/providers.js";
import { state as page } from "../state.js";
import { addFallback } from "./add-fallback.js";
import { modelChip } from "./fallback-model.js";
import { api } from "./api.js";
import { briefCarry, carryLines, identityWords, leftWords, ordersOf, rowNames, sameRow, usageOf, waitsFor } from "./fallback-words.js";
import { ICONS } from "./icons.js";
import { makerGlyph } from "./makers.js";
import { changePaidUse, dollars } from "./paid-use.js";
import { kbd, pill, segments, switchRow, tile, words } from "./parts.js";
import { dialog, toast as pageToast } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../../lib/accounts.js").AccountOrder} AccountOrder */
/** @typedef {import("../composer/model.js").AccountChoice} AccountChoice */
/** @typedef {{ upstream: string, model?: string | null, effort?: string | null, window?: number | null }} Row */
/** @typedef {{ rows: Row[], then: "ask" | "next", goOn: boolean, goBack: boolean, paid: Record<string, "ask" | "skip"> }} Order */

/** @param {AgentRow} row @param {AccountChoice} choice @param {AccountOrder | null} was @param {typeof api} [call] */
export function previewAccounts(row, choice, was, call = api) {
  const { session, model, effort, codexSpeed, preset } = choice;
  // The accounts carry their place in the default order alone: a preset is previewed as it stands.
  return call(`/account-priorities/${encodeURIComponent(row.agent)}/preview`, {
    method: "POST", body: session ? { session, model, preset: preset || null, ...(!preset && { was }) } : { model, effort, codexSpeed, ...(preset ? { preset } : { was }) },
  });
}

/**
 * Where a chat on the order runs now and where its next turn would go, by the preview its send uses. `stays`: the next
 * turn runs where the last did, and `to` is the row after it; else `to` is where it goes, null with nowhere left.
 * @param {AgentRow[]} group @param {AccountChoice} choice @param {typeof api} [call] @param {boolean} [each]  with how every row would take the chat over
 * @returns {Promise<{ now: Row | null, to: Row | null, stays: boolean, view: any } | null>}
 */
export async function whereNext(group, choice, call = api, each = false) {
  const view = choice.session ? await call(`/sessions/${encodeURIComponent(choice.session)}/fallback${each ? "?each=1" : ""}`) : null;
  if (view?.current) {
    const stays = view.kind === "stay";
    return { now: view.current, stays, view, to: stays ? view.rows.find((/** @type {any} */ r) => !r.reason && !r.unknown && !sameRow(r, view.current)) || null : view.row };
  }
  const account = group.find((r) => r.agent === choice.automatic && (choice.preset || r.priority?.policy));
  if (!account) return null;
  const result = await previewAccounts(account, choice, account.priority?.policy || null, call);
  if (result.error) throw new Error(result.error);
  const row = (/** @type {string | null | undefined} */ id) => (id ? { upstream: id, model: null } : null);
  const next = result.chosen?.upstream;
  const now = result.current || next;
  return { now: row(now), stays: !!next && next === now, to: row(next === now ? result.backup : next), view: result };
}

/** Approves an hour of paid use for the row a send stopped at (`fallbackQuestion.next`). @param {any} q @param {ReturnType<typeof rowNames>} names @param {any} [io] */
export async function approveFallback(q, names, io = {}) {
  const match = ordersOf(await (io.api || api)("/fallback-order")).flatMap((o) => o.rows).find((/** @type {any} */ r) => sameRow(r, q.next));
  if (!match) throw new Error("The order changed. Review it before sending.");
  const row = { upstream: q.next.upstream, label: names.full(q.next), priority: { payment: match.payment } };
  return changePaidUse(/** @type {AgentRow} */ (/** @type {unknown} */ (row)), false, { ...io, facts: { model: names.model(q.next), cost: q.cost, month: match.month } });
}

/**
 * Opens the sheet. Returns the reader for the accounts as they change while it stands.
 * @param {AgentRow[]} group
 * @param {{ h?: typeof h, api?: typeof api, dialog?: typeof dialog, toast?: typeof pageToast, clock?: () => number,
 *   choice?: AccountChoice | null, preview?: Promise<any> | null, onClose?: () => void, popover?: any }} [io]
 */
export function accountOrderDialog(group, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const say = io.toast || pageToast;
  const clock = io.clock || Date.now;
  const { choice } = io;

  /** @type {Order | null} */
  let order = null;
  /** @type {any[]} */
  let info = [], models = [], families = [];
  let alone = 0;
  /** The orders saved under names of their own, and which one shows: null, the default. @type {any[]} */
  let presets = [];
  /** @type {string | null} */
  let shown = choice?.onOrder && choice.preset || null;
  /** How many chats are on each preset. @type {Record<string, number>} */
  let onEach = {};
  /** A name being typed: a new preset's, or the shown one's. @type {"new" | "rename" | null} */
  let naming = null;
  /** The row being moved: where it was and where it is now. @type {{ from: number, to: number } | null} */
  let lift = null;
  let dragged = -1;
  let checking = false, again = false;
  let closed = false, busy = false, conflict = false;
  /** The row whose actions show on a narrow window. @type {Row | null} */
  let expanded = null;
  /** @type {Awaited<ReturnType<typeof whereNext>>} */
  let where = null;
  /** @type {any} */
  let timer;
  /** The orders as last read. @type {any} */
  let read = null;

  const list = m("div", { class: "fb-panel" });
  const next = m("div", { class: "fb-next pt-grow", role: "status" });
  const state = m("span", { class: "fb-state pt-faint" });
  const live = m("span", { class: "pt-said", role: "status", "aria-atomic": "true" });
  const error = m("div", { class: "fb-error", role: "alert" });
  const body = m("div", { class: "fb-order" }, m("div", { class: "fb-scroll" }, list, error),
    m("div", { class: "fb-foot" }, next, state, pill(m, "Done", () => d.close()), live));
  const d = (io.dialog || dialog)({
    title: "Fallback order", cls: "fb-sheet",
    description: "A chat keeps the account it runs on. When that is out of room or fails, Filament goes on with the first row that has room. Save other orders as presets, and pick one for a chat in its model picker.",
    body,
    guard: () => {
      if (busy && order) return false;
      if (lift) { putBack(); return false; }
      return true;
    },
    onClose: () => { closed = true; clearTimeout(timer); io.onClose?.(); },
  });

  const names = () => rowNames({ accounts: group, models, families, rows: order?.rows });
  const payOf = (/** @type {string} */ id) => info.find((r) => r.upstream === id)?.payment ?? names().login(id)?.priority?.payment;
  const fail = (/** @type {any} */ e) => error.replaceChildren(String(e?.message || e));
  /** Finds again what the focus is on, once the sheet is drawn anew: a row by what it is, a choice by its pressed option. @returns {(() => HTMLElement | undefined | null) | null} */
  function focused() {
    const el = /** @type {HTMLElement | null | undefined} */ (globalThis.document?.activeElement);
    if (!el || !list.contains?.(el)) return null;
    const nameOf = (/** @type {Element} */ x) => x.getAttribute("aria-label") || x.textContent;
    const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ (Array.from(list.querySelectorAll(sel)));
    const { row } = el.dataset;
    if (row) return () => all("[data-row]").find((x) => x.dataset.row === row);
    const group = el.closest('[role="radiogroup"]');
    const want = nameOf(group || el);
    return group ? () => all('[role="radiogroup"]').find((x) => nameOf(x) === want)?.querySelector('[aria-checked="true"]') : () => all("button").find((x) => nameOf(x) === want);
  }
  /** @type {ReturnType<typeof focused>} */
  let back = null;
  const working = (/** @type {boolean} */ on) => {
    busy = on;
    list.toggleAttribute("inert", on || conflict);
    list.setAttribute("aria-busy", String(on));
  };

  /**
   * Reads where the chat's next turn goes, and says it in the foot and on that row: one reading at a time, read again
   * after where it was asked for meanwhile, and one of an order changed since is dropped.
   * @param {Promise<any> | null} [pending]
   */
  async function check(pending = null) {
    again = true;
    if (checking) return;
    checking = true;
    while (again && !closed) {
      again = false;
      const of = order;
      try {
        const found = ours() ? await (pending || whereNext(group, /** @type {AccountChoice} */ (choice), call, true)) : null;
        if (closed) break;
        if (!again && of === order) {
          where = found;
          drawNext();
          if (!lift && !busy) draw();
          again = !!(pending && found);
        }
      } catch (e) {
        if (!closed && !again) next.replaceChildren(e instanceof Error ? e.message : String(e));
      }
      pending = null;
    }
    checking = false;
  }
  /** Whether the chat the sheet was opened from is on the order that shows. */
  const ours = () => !!choice?.onOrder && (choice.preset || null) === shown;
  function drawNext() {
    if (!order) return;
    if (!where && ours()) return next.replaceChildren();
    const row = where ? (where.stays ? where.now : where.to) : order.rows.find((r) => {
      const a = names().login(r.upstream);
      return !info.find((x) => sameRow(x, r))?.reason && (!a || hasRoom(a));
    });
    if (!row) return next.replaceChildren(order.rows.length ? "No row has room now. A chat waits or asks." : "");
    const left = leftWords(names().login(row.upstream), clock(), true);
    next.replaceChildren(where ? "Next turn would use " : "A chat that runs out would go on with ", m("b", {}, names().full(row)), left ? ` · ${left}` : "");
  }

  /** @param {any} data */
  function accept(data) {
    if (!data?.order || !Array.isArray(data.order.rows)) throw new Error("Couldn’t read the Fallback order.");
    presets = data.presets || [];
    const at = ordersOf(data).find((o) => o.id === shown) || ordersOf(data)[0];
    shown = at.id;
    order = at.order;
    info = at.rows;
    read = data;
    conflict = false;
    error.replaceChildren();
  }
  async function load(first = false) {
    if (busy) return;
    working(true);
    try {
      const before = group;
      const [view, listed, chats, accounts] = await Promise.all([
        call("/fallback-order"), call("/models?all=1"), call("/fallback-order/chats").catch(() => null), first ? null : call("/agent-accounts"),
      ]);
      if (closed) return;
      if (group === before && Array.isArray(accounts?.agents)) group = accounts.agents;
      const called = sourceNames(page.config?.upstreams);
      models = (listed.models || []).filter((/** @type {any} */ r) => !r.machine && r.answers !== false).map((/** @type {any} */ r) => ({ ...r, upstreamName: r.upstreamName || called.get(r.upstream) }));
      families = listed.families || [];
      alone = chats?.alone || 0;
      onEach = chats?.presets || {};
      accept(view);
      lift = null;
      state.replaceChildren();
      draw();
      drawNext();
      void check(first ? io.preview : null);
    } catch (e) { fail(e); } finally { working(false); }
  }

  /** Saves the order as it now stands, and offers the way back. @param {Order} to @param {number} [focus] */
  async function save(to, focus = -1) {
    if (busy || conflict || closed || !order) return;
    const was = order;
    back = focused();
    order = to;
    lift = null;
    where = null;
    draw();
    working(true);
    state.replaceChildren("Saving…");
    try {
      const body = shown ? { was: presets, presets: presets.map((p) => (p.id === shown ? to : p)) } : { was, order: to };
      const data = await call("/fallback-order", { method: "PUT", body });
      if (closed) return;
      accept(data);
      state.replaceChildren("Saved");
      const said = JSON.stringify(was.rows) === JSON.stringify(to.rows) || !to.rows.length ? "Fallback order saved" : `Order saved: ${names().chain()}`;
      say(said, "", { action: { label: "Undo", onClick: () => void undo(body, data) } });
      drawNext();
      void check();
    } catch (e) {
      if (closed) return;
      conflict = true;
      fail(e);
      error.append(" ", pill(m, "Reload order", () => { conflict = false; void load(); }));
      state.replaceChildren("Not saved");
    } finally {
      working(false);
      if (!closed) draw(focus);
    }
  }
  /**
   * The toast's Undo outlives the sheet: with the sheet gone, what was saved goes back all the same. A later change is
   * never undone with it. @param {any} body  the save it takes back @param {any} saved  what the save answered
   */
  async function undo(body, saved) {
    const list = Object.hasOwn(body, "presets");
    const [stands, back] = list ? [saved.presets, { was: saved.presets, presets: body.was }] : [saved.order, { was: saved.order, order: body.was }];
    try {
      if (!closed && (busy || JSON.stringify(list ? read.presets : read.order) !== JSON.stringify(stands))) throw new Error("The order changed since, so nothing was undone.");
      working(true);
      const data = await call("/fallback-order", { method: "PUT", body: back });
      say("Change undone");
      if (closed) return;
      accept(data);
      state.replaceChildren("Saved");
      where = null;
      draw();
      drawNext();
      void check();
    } catch (e) { say(e instanceof Error ? e.message : String(e), "err"); } finally { working(false); }
  }
  /** Shows another of the orders. @param {string | null} id */
  function show(id) {
    if (busy || lift || id === shown) return;
    shown = id;
    where = null;
    expanded = null;
    naming = null;
    accept(read);
    state.replaceChildren();
    draw();
    drawNext();
    void check();
  }
  /** Saves the list of presets, showing `id` after, the last where none is said. @param {any[]} to @param {string | null | undefined} id @param {string} said */
  async function savePresets(to, id, said) {
    if (busy || conflict || closed) return;
    working(true);
    state.replaceChildren("Saving…");
    try {
      const body = { was: presets, presets: to };
      const data = await call("/fallback-order", { method: "PUT", body });
      if (closed) return;
      shown = id === undefined ? data.presets.at(-1).id : id;
      naming = null;
      where = null;
      accept(data);
      state.replaceChildren("Saved");
      say(said, "", { action: { label: "Undo", onClick: () => void undo(body, data) } });
      drawNext();
      void check();
    } catch (e) {
      if (closed) return;
      fail(e);
      state.replaceChildren("Not saved");
    } finally {
      working(false);
      if (!closed) draw();
    }
  }
  /** Names a new preset, a copy of the order that shows, or the one that shows. @param {string} typed */
  function named(typed) {
    const name = typed.trim();
    const was = presets.find((p) => p.id === shown);
    if (!name || !order || (naming === "rename" && name === was?.name)) { naming = null; return draw(); }
    if (naming === "rename") return void savePresets(presets.map((p) => (p === was ? { ...p, name } : p)), shown, `Preset renamed: ${name}`);
    const { rows, then, goBack, goOn, paid } = order;
    void savePresets([...presets, { name, rows, then, goBack, goOn, paid }], undefined, `Preset saved: ${name}`);
  }
  function deletePreset() {
    const was = presets.find((p) => p.id === shown);
    if (!was) return;
    const n = onEach[was.id] || 0;
    void savePresets(presets.filter((p) => p !== was), null, `${was.name} deleted${n ? ` · ${n} chat${n === 1 ? " uses" : "s use"} the default order now` : ""}`);
  }
  /** The orders by name, the one that shows pressed, and what can be done with it. */
  function presetsBar() {
    if (naming) {
      const field = m("input", { class: "fb-search fb-name-field", type: "text", maxlength: "40", placeholder: "Night", value: naming === "rename" ? presets.find((p) => p.id === shown)?.name || "" : "", "aria-label": naming === "rename" ? "The preset's name" : "The new preset's name",
        onkeydown: (/** @type {KeyboardEvent} */ e) => {
          if (e.key === "Enter") named(/** @type {any} */ (field).value);
          else if (e.key === "Escape") { naming = null; draw(); } else return;
          e.preventDefault();
          e.stopPropagation();
        } });
      return m("div", { class: "fb-presets" }, field, pill(m, naming === "rename" ? "Rename" : "Save", () => named(/** @type {any} */ (field).value)), pill(m, "Cancel", () => { naming = null; draw(); }, { class: "is-ghost" }),
        naming === "new" ? m("span", { class: "pt-d" }, "A copy of the order below, to change as you like.") : null);
    }
    return m("div", { class: "fb-presets" }, m("div", { class: "fb-names", role: "group", "aria-label": "Your orders" },
      ...[{ id: null, name: "Default" }, ...presets].map((p) => m("button", { type: "button", class: `pt-chip${p.id === shown ? " is-blue" : ""}`, "aria-pressed": String(p.id === shown), onclick: () => show(p.id) }, p.name)),
      m("button", { type: "button", class: "pt-chip fb-new", onclick: () => { naming = "new"; draw(); } }, "+ New preset")),
    shown ? m("span", { class: "fb-does" }, pill(m, "Rename", () => { naming = "rename"; draw(); }, { class: "is-ghost" }), pill(m, "Delete", deletePreset, { class: "is-ghost", label: `Delete · ${presets.find((p) => p.id === shown)?.name}` })) : null);
  }
  const change = (/** @type {Partial<Order>} */ part) => void (order && save({ ...order, ...part }));

  /** The rows as the move under way has them. @param {number} from @param {number} to */
  function moved(from, to) {
    const rows = (order?.rows || []).slice();
    rows.splice(to, 0, ...rows.splice(from, 1));
    return rows;
  }
  /** @param {number} from @param {number} to */
  function move(from, to) {
    if (!order || to < 0 || to >= order.rows.length || from === to || busy || conflict) return;
    live.replaceChildren(`${names().full(lift ? order.rows[lift.from] : order.rows[from])} moved to position ${to + 1} of ${order.rows.length}.`);
    if (!lift) return void save({ ...order, rows: moved(from, to) }, to);
    lift = { from: lift.from, to };
    draw(to);
  }
  /** Picks a row up, or puts it down where it is now. @param {number} i */
  function pick(i) {
    if (!order) return;
    if (lift) {
      const { from, to } = lift;
      if (from === to) return putBack();
      return void save({ ...order, rows: moved(from, to) }, to);
    }
    lift = { from: i, to: i };
    draw(i);
    live.replaceChildren(`${names().full(order.rows[i])} picked up. Arrow keys move it, Space puts it down, Escape puts it back.`);
  }
  function putBack() {
    const at = lift?.from ?? -1;
    lift = null;
    live.replaceChildren("Put back.");
    draw(at);
  }
  /** @param {number} i */
  function leaveOut(i) {
    if (!order || lift) return;
    void save({ ...order, rows: order.rows.filter((_, n) => n !== i) }, Math.min(i, order.rows.length - 2));
  }
  /** @param {KeyboardEvent} e @param {number} i */
  function keys(e, i) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Escape" && lift) putBack();
    else if (e.key === " " || e.key === "Enter") { if (!e.repeat) pick(i); }
    else if (e.key === "Delete" && !lift) leaveOut(i);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const to = i + (e.key === "ArrowUp" ? -1 : 1);
      if (lift || e.altKey) move(i, to);
      else /** @type {any} */ (list.querySelectorAll(".fb-row"))[to]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** @param {Row} row @param {number} i @param {number} count */
  function rowOf(row, i, count) {
    const n = names();
    const agent = n.login(row.upstream);
    const pay = payOf(row.upstream);
    const paid = pay?.billing === "extra" || pay?.billing === "metered";
    const reason = info.find((x) => sameRow(x, row))?.reason || where?.view?.rows?.find((/** @type {any} */ x) => sameRow(x, row) || (!row.model && x.upstream === row.upstream && !where?.view?.current?.model))?.reason;
    const used = usageOf(agent, clock());
    const current = !!where && sameRow(where.now, row);
    const carry = !where ? null : where.view.rows?.find((/** @type {any} */ x) => sameRow(x, row))?.carry || (!where.stays && sameRow(where.to, row) ? where.view.carry : null);
    const [how, line] = reason && !used?.words.includes("spent") ? ["Can't run now", reason] : carryLines(row, { current, carry });
    const held = lift?.to === i;
    const name = n.full(row);
    const ask = paid && order?.paid?.[row.upstream] === "skip" ? "skipped" : "ask me";
    const sub = agent ? (row.model ? null : identityWords(agent)) : paid || !pay ? "API key" : "Provider";
    const chip = (/** @type {string} */ cls) => !row.model ? null : modelChip({ h: m, popover: io.popover, class: cls, align: "start", row, name, models, families, keeps: !!agent, taken: (to) => !!order?.rows.some((r) => sameRow(r, to)),
      onPick: (to) => void (order && save({ ...order, rows: order.rows.map((r) => (sameRow(r, row) ? to : r)) }, i)) });
    const act = (/** @type {string} */ text, /** @type {() => void} */ press, off = false, cls = "") => pill(m, text, press, { label: `${text} · ${name}`, disabled: off, class: cls });
    return m("div", {
      class: `fb-row${held ? " is-held" : ""}${expanded && sameRow(expanded, row) ? " is-open" : ""}`, role: "listitem", tabindex: "0", draggable: "true", "data-row": `${row.upstream}|${row.model || ""}`,
      "aria-label": [`${name}, position ${i + 1} of ${count}`, held ? "picked up" : ""].filter(Boolean).join(", "),
      onkeydown: (/** @type {KeyboardEvent} */ e) => keys(e, i),
      ondragstart: (/** @type {DragEvent} */ e) => { dragged = i; e.dataTransfer?.setData("text/plain", name); },
      ondragend: () => { dragged = -1; },
      ondragover: (/** @type {DragEvent} */ e) => { if (dragged >= 0) e.preventDefault(); },
      ondrop: (/** @type {DragEvent} */ e) => { if (dragged < 0) return; e.preventDefault(); const from = dragged; dragged = -1; move(from, i); },
    },
      m("span", { class: "fb-n pt-faint" }, String(i + 1)),
      m("span", { class: "fb-grip", "aria-hidden": "true", html: ICONS.gripVertical }),
      tile(m, n.maker(row), makerGlyph),
      m("div", { class: "fb-who" }, m("div", { class: "fb-name" }, name), m("div", { class: "fb-short" }, n.place(row)), m("div", { class: "pt-d fb-sub" }, sub, chip("is-quiet"))),
      m("div", { class: "fb-use pt-d" },
        used ? m("span", {}, [used.words, used.resets].filter(Boolean).join(" · ")) : m("span", {}, agent && !paid ? "Usage not read yet" : "No plan limits: billed per call"),
        used?.share != null ? m("span", { class: `pt-meter${used.tone ? ` is-${used.tone}` : ""}`, role: "meter", "aria-label": `${name}: ${used.words}`, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(used.share) }, m("i", { style: `width:${used.share}%` })) : null),
      m("div", { class: "fb-carry pt-d" }, m("b", {}, how), m("div", {}, line)),
      m("span", { class: `fb-bill pt-chip${paid ? " is-amber" : pay?.billing === "plan" ? " is-green" : ""}` }, paid ? (pay.billing === "extra" ? "Extra" : "Paid") : pay?.billing === "plan" ? "Included" : "Not checked"),
      m("div", { class: "fb-brief pt-d" }, paid ? `paid · ${ask}` : used && !row.model ? used.words : row.model ? briefCarry(carry) : agent ? identityWords(agent) : reason || "Not connected"),
      m("button", { type: "button", class: "fb-out pt-x", title: "Leave out (Del)", "aria-label": `Leave out · ${name}`, tabindex: "-1", html: ICONS.x, onclick: () => leaveOut(i) }),
      m("button", { type: "button", class: "fb-more", "aria-label": `Actions for ${name}`, "aria-expanded": String(!!expanded && sameRow(expanded, row)),
        onclick: () => { expanded = sameRow(expanded, row) ? null : row; draw(); } }),
      m("div", { class: "fb-acts" }, chip(""), act("Move up", () => move(i, i - 1), i === 0), act("Move down", () => move(i, i + 1), i === count - 1), act("Leave out", () => leaveOut(i), false, "is-ghost")));
  }

  /** A login of an agent the order can use that is not in it. @param {AgentRow} a */
  const outRow = (a) => m("div", { class: "fb-row is-out", role: "listitem", "aria-label": `${names().full({ upstream: a.upstream })}, not in the order` },
    m("span", {}), m("span", { class: "fb-grip" }), tile(m, names().maker({ upstream: a.upstream }), makerGlyph),
    m("div", { class: "fb-who" }, m("div", {}, names().full({ upstream: a.upstream })), m("div", { class: "pt-d" }, `${identityWords(a)} · not in the order`)),
    pill(m, "Include", () => order && void save({ ...order, rows: [...order.rows, { upstream: a.upstream, model: null }] }, order.rows.length), { label: `Include ${names().full({ upstream: a.upstream })}`, class: "fb-include" }));

  /** What the order does when it reaches a connection that costs money. @param {string} id */
  function paidBlock(id) {
    const p = payOf(id);
    if (!p || (!p.until && !["extra", "metered"].includes(p.billing) && !order?.paid?.[id])) return null;
    const until = paymentExpiry(p, clock()) || 0;
    const allowed = until > clock();
    const name = names().full({ upstream: id });
    const mode = allowed ? "allow" : order?.paid?.[id] === "skip" ? "skip" : "ask";
    const row = info.find((r) => r.upstream === id);
    const pay = async (/** @type {boolean} */ off) => {
      const target = { ...names().login(id), upstream: id, label: names().login(id)?.label || name, priority: { payment: p } };
      const changed = await changePaidUse(/** @type {AgentRow} */ (/** @type {unknown} */ (target)), off, { ...io, h: m, facts: { model: row ? names().model(row) : "", month: row?.month } });
      if (!changed || closed) return false;
      info = info.map((r) => (r.upstream === id ? { ...r, payment: changed.payment } : r));
      say(changed.note);
      return true;
    };
    const choose = async (/** @type {string} */ to) => {
      if (busy || conflict || !order) return;
      busy = true;
      try {
        if (to === "allow" ? !await pay(false) : allowed && !await pay(true)) return;
      } catch (e) { return fail(e); } finally { busy = false; }
      if (to === "allow" ? order.paid?.[id] === "skip" : (order.paid?.[id] || "ask") !== to) return change({ paid: { ...order.paid, [id]: to === "skip" ? "skip" : "ask" } });
      draw();
      void check();
    };
    const spend = [where?.view?.lastTurn?.upstream === id && `Last turn ${dollars(where.view.lastTurn.cost)}`, row?.month != null && `this month ${dollars(row.month)}`].filter(Boolean).join(" · ");
    return m("section", { class: "fb-paid" }, m("div", { class: "pt-h" }, `Paid use · ${name}`), m("div", { class: "pt-grp" },
      m("div", { class: "pt-r" }, words(m, "When the order reaches it", allowed ? `Allowed until ${whenWords(until, clock())}, for every chat on the order` : p.review ? "" : p.reason)),
      m("div", { class: "pt-r" }, segments(m, { label: `Paid use of ${name}`, value: mode, onChange: (to) => void choose(to), options: [
        { id: "skip", label: "Skip it" }, { id: "ask", label: "Ask me" },
        { id: "allow", label: allowed ? `Allowed · ${untilWords(until - clock())} left` : "Allow for 1 hour", disabled: !allowed && !p.review, title: p.review ? "" : p.reason },
      ] })),
      spend ? m("div", { class: "pt-r" }, m("span", { class: "pt-d" }, spend[0].toUpperCase() + spend.slice(1))) : null));
  }

  async function useInAll() {
    if (busy) return;
    working(true);
    try {
      const { was, left = [] } = await call("/fallback-order/chats", { method: "POST", body: { all: true } });
      alone = left.length;
      const missed = (/** @type {any[]} */ kept) => (kept.length ? ` · ${kept.length} could not be changed` : "");
      say(`${was.length} chat${was.length === 1 ? " uses" : "s use"} the order now${missed(left)}`, "", { action: { label: "Undo", onClick: async () => {
        try {
          const undone = await call("/fallback-order/chats", { method: "POST", body: { chats: was } });
          alone = left.length + undone.was.length;
          if (!closed) draw();
          say(`Change undone${missed(undone.left)}`);
        } catch (e) { say(e instanceof Error ? e.message : String(e), "err"); }
      } } });
      if (!closed) draw();
    } catch (e) { fail(e); } finally { working(false); }
  }

  /** @param {number} [focus]  the row that takes the focus back */
  function draw(focus = -1) {
    if (!order) return;
    clearTimeout(timer);
    const stood = focused() || back;
    const rows = lift ? moved(lift.from, lift.to) : order.rows;
    const ids = [...new Set(rows.map((r) => r.upstream))];
    const ends = ids.map((id) => paymentExpiry(payOf(id), clock()) || 0).filter((t) => t > clock());
    // Drawn again as a minute of allowed paid use passes.
    if (ends.length) timer = setTimeout(() => { if (!closed && !busy && !lift) draw(); }, Math.min(60_000, Math.min(...ends) - clock() + 10));
    // The other logins of the agents whose rows keep the chat's model; every login while the order is empty.
    const agents = rows.filter((r) => !r.model).map((r) => names().login(r.upstream)?.agent);
    const out = group.filter((a) => a.priority && !a.off && !ids.includes(a.upstream) && (!rows.length || agents.includes(a.agent)));
    const paid = ids.map(paidBlock).filter(Boolean);
    const rule = (/** @type {"goBack" | "goOn"} */ key, /** @type {string} */ label, sub = "") => switchRow(m, { label, sub, on: order?.[key] === true, onChange: (on) => change({ [key]: on }), class: `fb-${key}` });
    const waits = rows.length ? waitsFor({ order, rows: info }, names(), clock()) : [];
    list.replaceChildren(...[
      presetsBar(),
      alone && rows.length && !shown ? m("div", { class: "pt-note fb-alone" }, m("span", { "aria-hidden": "true", html: ICONS.warning }),
        m("span", { class: "pt-grow" }, m("b", {}, `${alone} chat${alone === 1 ? " runs" : "s run"} on one account alone`), `, so ${alone === 1 ? "it won't" : "they won't"} fall back.`),
        pill(m, `Use the order in ${alone === 1 ? "it" : "them"}`, () => void useInAll())) : null,
      m("div", { class: "pt-h fb-order-h" }, "Order", rows.length ? m("span", { class: "pt-faint fb-hint" }, "Drag, or focus a row: ", kbd(m, "Space"), " picks up · ", kbd(m, "↑"), kbd(m, "↓"), " move · ", kbd(m, "Esc"), " puts back · ", kbd(m, "Del"), " leaves out") : null),
      rows.length || out.length ? m("div", { class: "pt-grp fb-rows", role: "list", "aria-label": "Fallback order" }, ...rows.map((r, i) => rowOf(r, i, rows.length)), ...out.map(outRow)) : null,
      rows.length ? null : m("p", { class: "pt-d" }, "No fallbacks yet. A chat stops when the account it runs on is out of room."),
      m("div", { class: "fb-add" }, pill(m, "+ Add a fallback…", () => order && addFallback({
        h: m, dialog: io.dialog, popover: io.popover, group, models, families, order, clock, onLeave: () => d.close(),
        onAdd: (row) => void (order && save({ ...order, rows: [...order.rows, row] }, order.rows.length)),
      }), { class: "is-outline" })),
      rows.length ? m("div", { class: `fb-waits pt-d${waits.length ? " is-amber" : ""}` }, waits.length ? "While you are away, a chat could stop here: " : "While you are away, a chat goes on by itself down this order.", waits.length ? `${waits.join(" · ")}.` : "") : null,
      m("div", { class: "fb-cols" },
        m("section", { class: "fb-rules" }, m("div", { class: "pt-h" }, "When one runs out"), m("div", { class: "pt-grp" },
          m("div", { class: "pt-r fb-then" }, words(m, "Then", "what a chat does when the row it runs on has no room"), segments(m, {
            label: "When a row has no room", value: order.then, onChange: (to) => change({ then: /** @type {"next" | "ask"} */ (to) }),
            options: [{ id: "next", label: "Go to the next" }, { id: "ask", label: "Stop and ask me" }],
          })),
          rule("goBack", "Go back to your pick when it has room", "at the start of the chat's next turn"),
          rule("goOn", "Go on in a new turn when a limit cuts a turn short", "by itself, also while you are away"))),
        paid.length ? m("div", { class: "fb-paids" }, ...paid) : null),
    ].filter(Boolean));
    if (naming) return /** @type {any} */ (list.querySelector(".fb-name-field"))?.focus();
    if (focus >= 0) /** @type {any} */ (list.querySelectorAll(".fb-row"))[focus]?.focus();
    else stood?.()?.focus();
    if (!busy) back = null;
  }

  void load(true);
  return (/** @type {AgentRow[]} */ rows) => {
    if (closed) return;
    group = rows;
    info = info.map((r) => { const payment = rows.find((a) => a.upstream === r.upstream)?.priority?.payment; return payment ? { ...r, payment } : r; });
    if (order && !busy && !conflict && !lift) {
      draw();
      void check();
    }
  };
}
