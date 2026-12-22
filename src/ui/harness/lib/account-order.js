// @ts-check
import { h } from "../../lib/dom.js";
import { accountState, fullestOf, gaugeOf, glanceOf, maskEmail, paymentExpiry, percentWords, planTag, readsAs, toneOf, whenWords, whoOf, windowName } from "../../lib/accounts.js";
import { api } from "./api.js";
import { changePaidUse } from "./paid-use.js";
import { ICONS } from "./icons.js";
import { makerOf, makerTile } from "./makers.js";
import { routeFor } from "./router.js";
import { dialog } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../../lib/accounts.js").AccountOrder} AccountOrder */
/** @typedef {import("../composer/model.js").AccountChoice} AccountChoice */

/** @param {AgentRow} row @param {AccountChoice} choice @param {AccountOrder | null} was @param {typeof api} [call] */
export function previewAccounts(row, choice, was, call = api) {
  const { session, model, effort, codexSpeed } = choice;
  return call(`/account-priorities/${encodeURIComponent(row.agent)}/preview`, {
    method: "POST", body: session ? { session, model, was } : { model, effort, codexSpeed, was },
  });
}

/** @param {AgentRow[]} group @param {any} result */
export function accountSummary(group, result) {
  const label = (/** @type {string} */ id) => group.find((r) => r.upstream === id)?.label || id;
  return [
    result.current && `Current · ${label(result.current)}`,
    result.chosen ? `Next turn · ${label(result.chosen.upstream)}` : "No eligible account",
    result.backup && `Backup · ${label(result.backup)}`,
  ].filter(Boolean).join("   ");
}

/** @param {AgentRow} row */
function details(row) {
  const state = accountState(row);
  if (state !== "in") return { off: "Off", signing: "Signing in", out: "Signed out", unknown: "Sign-in unverified" }[state];
  const id = whoOf(row);
  return [id?.organization || (id?.email && maskEmail(id.email)), planTag(id)].filter(Boolean).join(" · ");
}

/** The same fullest window and warning state as Accounts & limits.
 * @param {typeof h} m @param {AgentRow | undefined} row @param {string} billing @param {number} now
 */
function usage(m, row, billing, now) {
  const a = row && accountState(row) === "in" ? row.account : null;
  const w = fullestOf(a);
  if (a?.spent && w?.state !== "spent")
    return m("div", { class: "fb-usage is-error" }, glanceOf(a).figure || "At limit");
  if (!w || w.state === "reset")
    return m("div", { class: "fb-usage" }, billing === "metered" ? "Billed per call" : "Usage unavailable");
  const state = readsAs(a, w);
  const tone = toneOf(state);
  const share = gaugeOf(a);
  const value = share == null || !Number.isFinite(share) ? null : Math.min(100, Math.max(0, Math.round(share * 100)));
  const text = state === "covered" ? `${w.label} · extra usage` : state === "spent" ? `${w.label} spent` :
    value != null ? `${percentWords(w)} of ${windowName(w)} used` :
    state === "warning" ? `${w.label} near its limit` : "Usage unavailable";
  return m("div", { class: `fb-usage${tone ? ` is-${tone}` : ""}` },
    m("span", {}, text, w.resetsAt && w.resetsAt > now ? ` · resets ${whenWords(w.resetsAt, now)}` : ""),
    value == null ? null : m("span", { class: "acl-wb", role: "meter", "aria-label": w.label, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(value), "aria-valuetext": text },
      m("span", { class: "acl-wf", style: `width:${value}%` })));
}

/** @typedef {{ upstream: string, model?: string | null, effort?: string | null }} Row */
/** @typedef {{ rows: Row[], then: "ask" | "next", goOn: boolean, goBack: boolean, paid: Record<string, "ask" | "skip"> }} Order */

export async function approveFallback(next, io = {}) {
  const { rows } = await api("/fallback-order");
  const match = rows.find(r => r.upstream === next.upstream && r.model === next.model);
  if (!match) throw new Error("The order changed. Review it before sending.");
  const row = { upstream: next.upstream, label: next.upstream, priority: { payment: match.payment } };
  return changePaidUse(/** @type {AgentRow} */ (row), false, io);
}

export function carryWords(move) {
  if (!move) return "";
  if (move.way === "resume") return "Continues its session";
  if (move.way === "handoff" || move.way === "side") return move.by ? `Summary by ${move.by}` : "Hands over a summary";
  if (move.way === "fold") return "Hands over a folded copy";
  return "Hands over the active conversation";
}

/**
 * What stopped a send for the person's word on the next row of the order (`fallbackQuestion`): who ran out, who is
 * next, and what goes there with the message.
 * @param {any} q @param {(row: { upstream: string }) => string} name
 */
export const nextWords = (q, name) => [
  q.ranOut?.reason ? `${name(q.ranOut)} is out of room${q.until ? " until " + whenWords(q.until, Date.now()) : ""}.` : "",
  `Next in your order · ${[name(q.next), q.next.model].filter(Boolean).join(" · ")}.`,
  carryWords(q.carry),
].filter(Boolean).join(" ");

/** The button that answers it. @param {any} q @param {(row: { upstream: string }) => string} name */
export const goOnWords = (q, name) => (q.next.paid && !q.next.allowed ? `Review paid use on ${name(q.next)}…` : `Go on with ${name(q.next)}`);

/** @param {AgentRow[]} group @param {AccountChoice} choice @param {typeof api} [call] */
export async function nextAccount(group, choice, call = api) {
  const account = group.find(r => r.agent === choice.automatic && r.priority?.policy);
  const out = choice.session ? await call(`/sessions/${encodeURIComponent(choice.session)}/fallback`) : null;
  if (out?.current) {
    const label = r => [group.find(a => a.upstream === r?.upstream)?.label || r?.upstream, r?.model].filter(Boolean).join(" · ");
    const next = out.kind === "stay" ? out.rows.find(r => !r.reason && !r.unknown && (r.model !== out.current.model || r.upstream !== out.current.upstream)) : out.row;
    return { out, words: [`Now · ${label(out.current)}`, next ? `Next · ${label(next)}` : !out.row ? "No eligible account" : "", carryWords(out.carry)].filter(Boolean).join("   ") };
  }
  if (!account?.priority?.policy) return null;
  const result = await previewAccounts(account, choice, account.priority.policy, call);
  if (result.error) throw new Error(result.error);
  return { out: result, words: [accountSummary(group, result), ...(result.rows || []).map(r => r.reason)].filter(Boolean).join(" · ") };
}

/** @param {AgentRow[]} group @param {{ h?: typeof h, api?: typeof api, dialog?: typeof dialog, pin?: boolean,
 * toast?: (msg: string) => void, clock?: () => number, choice?: AccountChoice, preview?: Promise<any>, onEdit?: () => void, onClose?: () => void }} [io] */
export function accountOrderDialog(group, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const { choice } = io;
  const clock = io.clock || Date.now;
  const open = io.dialog || dialog;
  const pins = !!io.pin && !!choice;
  const initialPolicy = group.find(a => a.agent === choice?.automatic)?.priority?.policy || null;
  const body = m("div", { class: "acl-order fb-order" });
  const panel = m("div", { class: "fb-panel" });
  const result = m("div", { class: "acl-result", role: "status" });
  const status = m("div", { class: "acl-announcement", role: "status", "aria-atomic": "true" });
  const error = m("div", { class: "cag-error", role: "alert" });
  const btn = (text, onclick, label = "", disabled = false, cls = "") =>
    m("button", { type: "button", class: `zc-btn zc-btn-v-outline zc-btn-s-sm ${cls}`.trim(), onclick,
      ...(label && { "aria-label": label }), ...(disabled && { disabled: "" }) }, text);
  /** @type {Order} */
  let order;
  /** @type {Order | null} */
  let undo = null;
  /** @type {any[]} */
  let info = [], models = [], families = [];
  let lifting = -1, start = -1, dragged = -1, reading = 0, closed = false, busy = false, conflict = false;
  /** @type {Row | null} */
  let expanded = null;
  let preview = null;
  let timer;
  const login = id => group.find(a => a.upstream === id);
  const upstream = id => login(id)?.label || models.find(x => x.upstream === id)?.upstreamName || id;
  const connection = id => {
    const name = upstream(id);
    if (!order.rows.some(r => r.upstream !== id && upstream(r.upstream) === name)) return name;
    const agent = login(id)?.agentName;
    return `${agent ? agent + " · " : ""}${name} (${id})`;
  };
  const label = row => [connection(row.upstream), row.model, row.effort].filter(Boolean).join(" · ");
  const same = (a, b) => a.upstream === b.upstream && (a.model || null) === (b.model || null);
  const again = btn("Check again", () => { if (!busy && !conflict) void load(); });
  const revert = btn("Undo", () => { if (undo) void save(undo, -1, true); });
  const detail = m("div", { class: "fb-bottom" }, choice ? result : null, again);
  body.append(panel, detail, error, m("div", { class: "fb-bottom" }, status, revert));
  const d = open({
    title: pins ? "This chat runs on" : "Fallback order", cls: `acl-sheet fb-sheet${pins ? " fb-pins" : ""}`,
    description: pins ? "Choose the order or keep this chat on one connection." :
      "When a model runs out of room, Filament checks the next available row. Changes apply to every chat on the order.",
    body, guard: () => {
      if (busy && order) return false;
      if (lifting >= 0) { cancel(); return false; }
      return true;
    },
    onClose: () => { closed = true; clearTimeout(timer); io.onClose?.(); },
    actions: [{ label: "Done", onClick: () => d.close() }],
  });
  const fail = e => error.replaceChildren(String(e?.message || e));
  function updating(value) {
    busy = value;
    panel.toggleAttribute("inert", value || conflict);
    panel.setAttribute("aria-busy", String(value));
    again.toggleAttribute("disabled", busy || conflict);
    revert.toggleAttribute("disabled", busy || conflict);
    revert.toggleAttribute("hidden", !undo || pins);
  }
  /** @param {Promise<any> | null} [pending] */
  async function check(pending = null) {
    if (!choice) return;
    const ticket = ++reading;
    try {
      const p = await (pending || nextAccount(group, choice, call));
      if (closed || ticket !== reading) return;
      preview = p?.out;
      result.replaceChildren(p?.words || (choice.onOrder ? "Checks availability before sending." : "This chat uses one connection."));
    } catch (e) {
      if (ticket === reading && !closed) result.replaceChildren(e instanceof Error ? e.message : String(e));
    }
  }
  function accepted(data) {
    order = data.order;
    info = data.rows || [];
    if (!order || !Array.isArray(order.rows)) throw new Error("Couldn’t read the Fallback order.");
    conflict = false;
    error.replaceChildren();
  }
  async function load(initial = false) {
    if (busy) return;
    updating(true);
    try {
      const before = group;
      const [v, listed, accounts] = await Promise.all([
        call("/fallback-order"), call("/models?all=1"), initial ? null : call("/agent-accounts"),
      ]);
      if (closed) return;
      if (group === before && Array.isArray(accounts?.agents)) group = accounts.agents;
      models = (listed.models || []).filter(r => !r.machine && r.answers !== false);
      families = listed.families || [];
      accepted(v);
      undo = null;
      lifting = start = -1;
      draw();
      status.replaceChildren();
      void check(initial ? io.preview : null).then(() => { if (!closed) hints(); });
    } catch (e) {
      fail(e);
    } finally { updating(false); }
  }
  async function save(next, focus = -1, back = false) {
    if (busy || conflict || closed) return;
    const was = order;
    order = next;
    lifting = start = -1;
    preview = null;
    draw();
    updating(true);
    status.replaceChildren("Saving…");
    try {
      const value = await call("/fallback-order", { method: "PUT", body: { was, order: next } });
      if (closed) return;
      accepted(value);
      undo = back ? null : was;
      status.replaceChildren(back ? "Change undone" : "Order saved");
      void check().then(() => { if (!closed) hints(); });
    } catch (e) {
      if (closed) return;
      conflict = true;
      fail(e);
      error.append(btn("Reload order", () => void load()));
      status.replaceChildren("Not saved");
    } finally {
      updating(false);
      if (!closed) draw(focus);
    }
  }
  const change = delta => save({ ...order, ...delta });
  function cancel() {
    const index = start;
    lifting = start = -1;
    status.replaceChildren("Move cancelled");
    draw(index);
  }
  function moved(from, to) {
    const rows = order.rows.slice();
    rows.splice(to, 0, ...rows.splice(from, 1));
    return rows;
  }
  function move(from, to) {
    if (to < 0 || to >= order.rows.length || from === to || busy || conflict) return;
    if (lifting >= 0) {
      lifting = to;
      draw(to);
    } else void save({ ...order, rows: moved(from, to) }, to);
    status.replaceChildren(`${label(order.rows[lifting >= 0 ? start : to])} moved to position ${to + 1} of ${order.rows.length}.`);
  }
  function keys(e, i) {
    if (e.key === "Escape" && lifting >= 0) cancel();
    else if (e.key === " " || e.key === "Enter") { if (!e.repeat) pick(i); }
    else if (e.key === "Delete" && lifting < 0) remove(i);
    else if ((lifting === i || e.altKey) && ["ArrowUp", "ArrowDown"].includes(e.key)) move(i, i + (e.key === "ArrowUp" ? -1 : 1));
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function pick(i) {
    if (lifting === i) {
      if (i !== start) void save({ ...order, rows: moved(start, i) }, i);
      else cancel();
    } else {
      lifting = start = i;
      draw(i);
      status.replaceChildren(`${label(order.rows[i])} picked up. Escape cancels.`);
    }
  }
  function remove(i) {
    if (lifting >= 0) return;
    void save({ ...order, rows: order.rows.filter((_, n) => n !== i) }, Math.min(i, order.rows.length - 2));
  }
  const hintsAt = [];
  function hints() {
    for (const { span, row } of hintsAt) {
      const r = preview?.rows?.find(x => same(x, row));
      const next = preview?.row && same(row, preview.row);
      const reason = r?.reason || info.find(x => same(x, row))?.reason;
      span.replaceChildren(reason || (next && carryWords(preview.carry)) || (row.model ? "Hands over the active conversation" : "Keeps this agent’s model and effort"));
    }
  }

  const payOf = id => info.find(r => r.upstream === id)?.payment ?? login(id)?.priority?.payment;
  function payment(id) {
    const p = payOf(id);
    if (!p || (!p.until && !["extra", "metered"].includes(p.billing) && !order.paid?.[id])) return null;
    const until = paymentExpiry(p, clock());
    const active = !!until && until > clock();
    const set = mode => void change({ paid: { ...order.paid, [id]: mode } });
    const mode = order.paid?.[id] || "ask";
    const name = connection(id);
    const toggle = async (e) => {
      const control = e?.currentTarget;
      if (busy || conflict) return;
      updating(true);
      try {
        const row = { ...login(id), upstream: id, label: upstream(id), priority: { payment: p } };
        const changed = await changePaidUse(/** @type {AgentRow} */ (row), active, io);
        if (!changed || closed) return;
        const fresh = await call("/fallback-order");
        if (closed) return;
        if (JSON.stringify(fresh.order) !== JSON.stringify(order)) { await check(); throw new Error("The order changed. Check again."); }
        accepted(fresh);
        info = [...info.filter(r => r.upstream !== id), { upstream: id, payment: changed.payment }];
        status.replaceChildren(changed.note);
        draw();
        void check();
      } catch (e) { fail(e); } finally {
        updating(false);
        if (!closed) (control?.isConnected ? control : again).focus();
      }
    };
    return m("div", { class: "acl-paid fb-setting" }, m("div", { class: "acl-who" },
      m("strong", {}, `Paid use · ${name}`),
      m("p", { class: "acl-quiet" }, active ? `Approved until ${whenWords(until, clock())}` : p.reason || "Approval is separate for this connection.")),
      m("div", { class: "acl-row-actions" },
        btn("Skip it", () => set("skip"), `Skip it · ${name}`, mode === "skip"), btn("Ask me", () => set("ask"), `Ask me · ${name}`, mode === "ask"),
        (active || p.review) ? btn(active ? "Revoke" : "Allow paid use…", toggle, `${active ? "Revoke" : "Allow"} paid use for ${name}`, false, "acl-paid-action") : null));
  }
  function add() {
    const source = m("div", { class: "fb-tabs" });
    const area = m("div", { class: "fb-choices" });
    const query = /** @type {HTMLInputElement} */ (m("input", { type: "search", placeholder: "Search models and accounts", class: "fb-search", "aria-label": "Search fallback models" }));
    const agents = [...new Set(group.filter(a => a.priority).map(a => a.agent))];
    const tabs = [...agents, ""];
    let tab = tabs[0];
    const present = row => order.rows.some(r => same(r, row));
    const include = row => {
      if (present(row)) return;
      box.close();
      void save({ ...order, rows: [...order.rows, row] }, order.rows.length);
    };
    function list() {
      const filter = query.value?.trim().toLowerCase() || "";
      const opts = [];
      for (const a of group.filter(a => a.agent === tab && a.priority)) {
        const row = { upstream: a.upstream, model: null };
        if (!label(row).toLowerCase().includes(filter)) continue;
        opts.push(m("div", { class: "acl-qr" }, m("div", { class: "acl-who" }, m("strong", {}, a.label),
          m("div", { class: "acl-quiet" }, "This agent’s current model")),
          btn(present(row) ? "✓ In the order" : "Add", () => include(row), `Add ${a.label}`, a.off || present(row))));
      }
      for (const model of models) {
        const id = model.upstream;
        if (!id || (login(id)?.agent || "") !== tab || ![model.id, upstream(id)].join(" ").toLowerCase().includes(filter)) continue;
        const f = families.find(f => f.upstream === id && f.members?.some(v => v.id === model.id));
        if (f?.kind === "other") continue;
        const row = { upstream: id, model: model.id };
        const levels = f?.effort?.via === "setting" ? f.effort.levels : [];
        const effort = levels?.length ? /** @type {HTMLSelectElement} */ (m("select", { "aria-label": `Effort for ${model.id}` },
          m("option", { value: "" }, "Default effort"), ...levels.map(x => m("option", { value: x }, x)))) : null;
        opts.push(m("div", { class: "acl-qr" }, m("div", { class: "acl-who" },
          m("strong", {}, upstream(id)), m("div", { class: "acl-quiet" }, model.id)),
          effort, btn(present(row) ? "✓ In the order" : "Add", () => include({ ...row, ...(effort?.value && { effort: effort.value }) }), `Add ${model.id}`, present(row))));
      }
      area.replaceChildren(...(opts.length ? opts : [m("p", { class: "acl-quiet" }, "No matching models.")]));
    }
    function nav() {
      source.replaceChildren(...tabs.map(id => btn(group.find(a => a.agent === id)?.agentName || "Providers", () => { tab = id; nav(); list(); }, "", id === tab)));
    }
    const go = (section, title) => m("a", { href: routeFor("settings", { section }), onclick: () => { box.close(); d.close(); } }, title);
    const box = open({ title: "Add a fallback", cls: "acl-sheet fb-add", body: m("div", { class: "acl-order" },
      source, query, area, m("div", { class: "fb-bottom" }, go("agents", "Sign in…"), go("providers", "Add a provider…"))) });
    query.oninput = list;
    nav();
    list();
    query.focus();
  }
  /** @param {Row | null} row */
  async function choose(row = null) {
    if (!choice || busy || closed) return;
    updating(true);
    try {
      const latest = await call("/fallback-order");
      if (closed) return;
      if (!row && choice.automatic) {
        const a = group.find(a => a.agent === choice.automatic && a.priority?.policy);
        if (a?.priority?.policy && !order.rows.some(r => r.model)) {
          const verified = await previewAccounts(a, choice, a.priority.policy, call);
          if (verified.error) throw new Error(verified.error);
        }
      }
      if (JSON.stringify(latest.order) !== JSON.stringify(order)) throw new Error("The order changed. Check again.");
      const target = row && pinModel(row);
      if (row && !target) throw new Error("This account does not offer the chat’s model.");
      const policy = initialPolicy;
      if (!await choice.save(row ? null : choice.automatic || "order", !row && !!choice.recovery, policy, target || undefined))
        throw new Error("The chat or model changed. Open the picker again.");
      d.close(true);
    } catch (e) { fail(e); } finally { updating(false); }
  }
  function pinModel(row) {
    if (row.model) return row;
    const here = models.find(x => x.id === choice?.model?.replace(/^agent\//, ""));
    if (row.upstream === here?.upstream || row.upstream === choice?.upstream) return { ...row, model: choice?.model };
    if (!here || !login(here.upstream)?.agent || login(here.upstream)?.agent !== login(row.upstream)?.agent) return null;
    const sent = x => x.upstreamModel || x.id.slice(x.id.indexOf("/") + 1);
    const matching = models.find(x => x.upstream === row.upstream && sent(x) === sent(here));
    return matching && { ...row, model: matching.id };
  }
  function drawPins() {
    const rows = order.rows.slice();
    if (choice?.upstream && !rows.some(r => r.upstream === choice.upstream && (!r.model || r.model === choice.model)))
      rows.unshift({ upstream: choice.upstream, model: choice.model });
    const edit = () => { d.close(true); io.onEdit?.(); };
    panel.replaceChildren(
      btn(`${choice?.onOrder ? "✓ " : ""}Fallback order`, () => void choose(), "", false, "fb-pin"),
      m("p", { class: "acl-quiet" }, order.rows.map(label).join(" → ") || "Add a fallback to get started."),
      ...rows.map(r => btn(`Only ${label(r)}`, () => void choose(r), "", !!info.find(x => same(x, r))?.reason || !pinModel(r) || login(r.upstream)?.off, "fb-pin")),
      btn("Edit fallback order…", edit));
  }
  function draw(focus = -1) {
    clearTimeout(timer);
    if (pins) return drawPins();
    const grips = [], expanders = [];
    const rows = lifting >= 0 ? moved(start, lifting) : order.rows;
    const list = m("div", { class: "acl-quiets", role: "list", "aria-label": "Fallback order" });
    hintsAt.length = 0;
    rows.forEach((row, i) => {
      const id = row.upstream;
      const name = label(row);
      const agent = login(id);
      const hint = m("div", { class: "fb-carry" });
      hintsAt.push({ span: hint, row });
      const grip = m("button", { type: "button", class: "cag-icon acl-grip", draggable: "true",
        "aria-label": `Reorder ${name}, position ${i+1} of ${rows.length}`, "aria-pressed": String(lifting === i),
        onclick: () => pick(i), onkeydown: e => keys(e, i),
        ondragstart: e => { dragged = i; e.dataTransfer?.setData("text/plain", name); },
        ondragend: () => { dragged = -1; } }, m("span", { class: "cag-glyph", html: ICONS.gripVertical }));
      grips.push(grip);
      const expand = m("button", { type: "button", class: "fb-expand", "aria-label": `Actions for ${name}`,
        "aria-expanded": String(!!expanded && same(expanded, row)), html: ICONS.chevronDown,
        onclick: () => {
          expanded = expanded && same(expanded, row) ? null : row;
          expanders.forEach((b, index) => b.setAttribute("aria-expanded", String(!!expanded && i === index)));
        } });
      expanders.push(expand);
      const p = payOf(id);
      const billing = p?.billing;
      const paid = billing === "extra" || billing === "metered";
      const badge = billing === "plan" ? "Included" : billing === "extra" ? "Extra usage" : paid ? "Paid" : "Unverified";
      const identity = agent ? [!name.includes(agent.agentName) && agent.agentName, details(agent)] : [paid ? "API key" : "Provider"];
      const until = paymentExpiry(p, clock());
      const approval = until && until > clock() ? `Approved until ${whenWords(until, clock())}` : p?.review ? "Needs approval" : "";
      const note = [row.model, row.effort, ...identity, approval].filter(Boolean).join(" · ");
      const arrow = n => btn(m("span", {},
        m("span", { class: "fb-direction" }, n < 0 ? "↑" : "↓"),
        m("span", { class: "fb-move" }, n < 0 ? "Move up" : "Move down")), () => move(i, i + n), `Move ${name} ${n < 0 ? "up" : "down"}`, i + n < 0 || i + n >= rows.length || lifting >= 0);
      list.append(m("div", { class: "acl-qr acl-rank", role: "listitem",
        ondragover: e => { if (dragged >= 0) e.preventDefault(); },
        ondrop: e => { if (dragged < 0) return; e.preventDefault(); move(dragged, i); dragged = -1; } },
        m("span", { class: "fb-index" }, String(i + 1)), grip, expand,
        makerTile(m, makerOf({ agent: agent?.agent, model: agent ? "" : row.model || "", upstream: id })),
        m("div", { class: "acl-who" }, m("div", { class: "acl-name" }, connection(id)),
          note ? m("div", { class: "acl-quiet" }, note) : null),
        usage(m, agent, billing, clock()), hint,
        m("span", { class: `fb-billing acl-tag${paid ? " is-warn" : billing === "plan" ? " is-included" : ""}` }, badge),
        m("div", { class: "acl-row-actions" }, arrow(-1), arrow(1), btn("Leave out", () => remove(i), `Remove ${name}`, lifting >= 0))));
    });
    hints();
    const rule = (key, text, cls) => {
      const check = /** @type {HTMLInputElement} */ (m("input", { type: "checkbox", role: "switch", class: cls }));
      check.checked = order[key] === true;
      check.onchange = () => void change({ [key]: check.checked });
      return m("label", { class: "fb-rule" }, m("span", {}, text), check);
    };
    const then = order.then === "ask";
    const ids = [...new Set(rows.map(r => r.upstream))];
    const left = ids.map(id => paymentExpiry(payOf(id), clock()) || 0).filter(t => t > clock()).sort((a,b) => a - b)[0];
    if (left) timer = setTimeout(() => { if (!closed && !busy) draw(); }, Math.max(1, left - clock() + 10));
    const paid = ids.map(payment).filter(Boolean);
    panel.replaceChildren(m("div", { class: "fb-bottom" }, m("strong", {}, "Order"), btn("+ Add a fallback…", add)),
      m("p", { class: "acl-quiet fb-drag" }, "Drag or press Space, then ↑ or ↓. Esc cancels. Delete removes a row."),
      ...(rows.length ? [list] : [m("p", { class: "acl-quiet" }, "No fallbacks yet. Chats keep their current model.")]),
      m("div", { class: "fb-options" },
        m("div", { class: "fb-rules" },
          m("div", { class: "fb-setting" }, m("strong", {}, "When one runs out"),
            m("div", { class: "acl-row-actions" }, btn("Go to the next", () => change({ then: "next" }), "", !then), btn("Stop and ask me", () => change({ then: "ask" }), "", then))),
          rule("goBack", "Go back to the first when it has room", "acl-return"),
          rule("goOn", "Go on in a new turn after a verified limit interruption", "mp-recovery")),
        paid.length ? m("div", { class: "fb-payments" }, ...paid) : null),
      m("p", { class: "acl-quiet" }, "A fallback can receive this chat’s history. ", m("a", { href: routeFor("settings", { section: "experimental" }), onclick: () => d.close() }, "Handoff settings")));
    grips[focus]?.focus();
    expanders[focus]?.focus();
  }
  void load(true);
  return (/** @type {AgentRow[]} */ rows) => {
    if (closed) return;
    group = rows;
    info = info.map(r => login(r.upstream)?.priority?.payment ? { ...r, payment: login(r.upstream)?.priority?.payment } : r);
    if (order && !busy && !conflict && lifting < 0) {
      draw();
      void check().then(() => { if (!closed) hints(); });
    }
  };
}
