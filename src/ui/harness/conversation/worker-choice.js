// @ts-check
import { h } from "../../lib/dom.js";
import { accountState } from "../../lib/accounts.js";
import { ICONS } from "../lib/icons.js";
import { WORKER_REMEMBER, WORKER_WAYS, previewWords, workerAccount, workerAnswered, workerFamilies, workerRole, workerWays } from "../lib/worker-ways.js";
import { createModelSelect } from "../composer/model.js";

/** @typedef {import("../lib/subagents.js").WorkerChoice} Worker */
/** @typedef {import("../../lib/accounts.js").AgentRow} Account */
/** @typedef {import("../lib/families.js").Family} Family */
/** @typedef {import("../lib/worker-ways.js").WorkerPreview} Preview */
/** @typedef {import("../lib/worker-ways.js").WorkerWay} Way */
/** @typedef {{ accounts: () => Account[], families: () => Family[], models: () => any[], signIn: (id: string) => void, share: (row: Account) => Promise<void>, check: (row: Account) => Promise<void>, refresh: () => Promise<void>, call: (path: string, init?: any) => Promise<any>, toast: (text: string, kind?: string) => void, focus: () => void }} Actions */

/** @param {Actions} io */
export function createWorkerDock(io) {
  const el = h("div", { class: "worker-dock hidden" });
  /** @type {Map<string, ReturnType<typeof workerCard>>} */
  const cards = new Map();
  let open = "";
  /** @param {string} id */
  function show(id) {
    open = id;
    for (const [key, card] of cards) card.expand(key === id);
    cards.get(id)?.focus();
  }
  /** @param {Worker[]} rows */
  function paint(rows) {
    const ids = new Set(rows.map((c) => c.id));
    for (const [id, card] of cards) {
      if (ids.has(id)) continue;
      card.remove();
      cards.delete(id);
      if (id === open) open = "";
    }
    el.classList.toggle("hidden", !rows.length);
    for (const row of rows) {
      let card = cards.get(row.id);
      if (!card) {
        if (!open) open = row.id;
        card = workerCard(row, io, () => show(row.id), () => { open = ""; });
        cards.set(row.id, card);
        el.append(card.el);
      }
      card.update(row, open === row.id);
    }
  }
  return { el, paint, show };
}

/** @param {Worker} initial @param {Actions} io @param {() => void} reopen @param {() => void} folded */
function workerCard(initial, io, reopen, folded) {
  let worker = initial;
  const base = "/sessions/" + encodeURIComponent(worker.chainId) + "/worker-choices/" + encodeURIComponent(worker.id);
  const role = workerRole(worker);
  let expanded = false;
  let removed = false;
  let busy = false;
  let generation = 0;
  let key = "";
  /** @type {Family[] | undefined} */
  let lastFamilies;
  /** @type {Way} */
  let mode = "private";
  /** @type {Map<string, string>} */
  const picks = new Map();
  const preference = "filament.worker-choice." + worker.upstream;
  const remember = h("input", { type: "checkbox" });
  const picker = createModelSelect({ align: "start", onChange: (id) => { picks.set(mode, id); draw(); picker.el.focus(); } });
  try {
    const previous = JSON.parse(localStorage.getItem(preference) || "null");
    if (previous?.account === worker.account && WORKER_WAYS.includes(previous.mode)) {
      mode = previous.mode;
      if (typeof previous.model === "string") picks.set(mode, previous.model);
    }
  } catch { /* A worker can always be chosen without browser storage. */ }
  const el = h("section", { class: "worker-card", "aria-label": role + " history" });
  const summary = h("button", { class: "worker-reopen pt-chip is-blue", type: "button", onclick: reopen });
  const options = h("div", { class: "pt-grp", role: "radiogroup", "aria-label": "Where should this sub-agent's thread go?" });
  const note = h("span", { class: "worker-note pt-d", role: "status" });
  const primary = h("button", { type: "button", class: "pt-btn is-blue is-primary", disabled: "" });
  const cancel = h("button", { type: "button", class: "pt-btn is-ghost worker-cancel", onclick: () => void answer(null) }, "Cancel sub-agent");
  const close = h("button", { type: "button", class: "pt-x", html: ICONS.x, "aria-label": "Collapse worker choices", title: "Fold (Esc)", onclick: fold });
  const lead = h("div", { class: "pt-d" });
  const body = h("div", { class: "worker-body pt-strip is-ask is-block" },
    h("div", { class: "worker-head" }, h("b", {}, role + " needs a Codex answer to start"),
      h("span", { class: "worker-task" }, worker.description, worker.writes ? " · can edit" : ""), close),
    lead,
    options,
    h("div", { class: "worker-actions" },
      h("label", { class: "worker-remember" }, remember, WORKER_REMEMBER + workerAccount(worker)),
      cancel, primary));
  body.classList.add("hidden");
  el.append(summary, body);
  body.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      fold();
    }
  });

  function fold() {
    folded();
    expand(false);
    summary.focus();
  }
  function focus() {
    (expanded ? options.querySelector("input:checked") || close : summary).focus();
  }
  /** @param {boolean} value */
  function expand(value) {
    if (expanded === value) return;
    expanded = value;
    body.classList.toggle("hidden", !expanded);
    summary.classList.toggle("hidden", expanded);
    draw();
  }
  /** @param {string} text @param {(() => void) | null} act */
  function action(text, act) {
    primary.textContent = text;
    primary.disabled = !act;
    primary.onclick = act;
  }
  /** @param {Preview | null} target */
  async function answer(target) {
    if (busy || removed || (target && worker.state !== "waiting")) return;
    busy = true;
    const focused = el.contains(document.activeElement);
    generation++;
    primary.disabled = cancel.disabled = remember.disabled = true;
    const save = remember.checked;
    const selected = mode;
    note.textContent = target ? "Checking the account…" : "Cancelling…";
    try {
      const payload = target ? { answer: "start", model: target.model, version: target.version } : { answer: "cancel" };
      const { choice } = await io.call(base, { method: "POST", body: payload });
      if (target && save) {
        try {
          localStorage.setItem(preference, JSON.stringify({ account: initial.account, mode: selected, model: target.model }));
        } catch { io.toast("The worker started, but this browser could not save the choice.", "err"); }
      }
      if (!removed) {
        if (focused && (el.contains(document.activeElement) || document.activeElement === document.body)) io.focus();
        io.toast(workerAnswered(worker, target ? choice : null));
      }
    } catch (e) {
      if (!removed) {
        io.toast(String(e instanceof Error ? e.message : e), "err");
        const row = target?.history && io.accounts().find((r) => r.upstream === target.upstream);
        if (row && /** @type {any} */ (e)?.status === 409) await io.check(row);
      }
    } finally {
      await io.refresh();
      busy = false;
      if (!removed) draw();
    }
  }

  /** @param {import("../lib/worker-ways.js").WorkerModel} on @param {number} ticket */
  async function preview(on, ticket) {
    note.textContent = "Checking " + on.id + "…";
    action("Checking…", null);
    try {
      const { target } = await io.call(base + "?model=" + encodeURIComponent(on.id));
      if (generation !== ticket) return;
      note.textContent = previewWords(target, on);
      action("Start", () => { if (ticket === generation) void answer(target); });
    } catch (e) {
      if (generation !== ticket) return;
      note.textContent = String(e instanceof Error ? e.message : e);
      action("Check again", draw);
    }
  }

  function draw() {
    const ticket = ++generation;
    if (removed || !expanded) return;
    const { lead: says, ways, models, pick, next } = workerWays(worker, { accounts: io.accounts(), families: io.families() }, { way: mode, model: picks.get(mode), busy });
    lead.textContent = says;
    const pending = worker.state !== "waiting" || busy;
    cancel.disabled = busy;
    remember.disabled = pending;
    const focused = options.contains(document.activeElement);
    const pickerFocused = document.activeElement === picker.el;
    /** @param {(typeof ways)[number]} way */
    const option = ({ id: value, label: heading, hint, best }) => {
      const selected = mode === value;
      const input = h("input", { type: "radio", name: worker.id, value, checked: selected ? "" : null,
        disabled: pending ? "" : null, onchange: () => { mode = value; draw(); } });
      const label = h("label", { class: "worker-radio" }, input, h("span", { class: "pt-radio", "aria-hidden": "true" }), h("span", { class: "pt-grow" },
        h("span", { class: "worker-name" }, heading, best ? h("span", { class: "pt-chip is-green" }, "Recommended") : null),
        selected || best ? h("span", { class: "pt-d" }, hint) : null, selected ? note : null));
      const box = h("div", { class: "pt-r worker-option" + (selected ? " is-picked" : "") }, label);
      if (selected && pick && models.length > 1) {
        picker.setAccounts(io.accounts());
        picker.setModels(io.models());
        picker.setFamilies(workerFamilies(models, io.families()));
        picker.set(pick.id);
        picker.setLocked(pending ? "Checking the account…" : null);
        box.append(picker.el);
      }
      return box;
    };
    options.replaceChildren(...ways.map(option));
    if (focused && !pending) (pickerFocused && options.contains(picker.el) ? picker.el : options.querySelector("input:checked"))?.focus();
    note.textContent = "note" in next ? next.note : "";
    if (next.does === "start") void preview(next.on, ticket);
    else action(next.label, next.does === "sign-in" ? () => io.signIn(next.upstream) : next.does === "share" ? () => void io.share(next.row) : null);
  }

  return {
    el, expand, focus,
    /** @param {Worker} next @param {boolean} visible */
    update(next, visible) {
      worker = next;
      const stamp = JSON.stringify([worker.state, io.accounts().map((r) => [r.upstream, r.label, r.off, r.workerHistory, r.here, accountState(r)])]);
      summary.textContent = role + " · " + worker.description + " · " + (worker.state === "paused" ? "paused" : "needs a Codex answer");
      if (stamp === key && visible === expanded && lastFamilies === io.families()) return;
      key = stamp;
      lastFamilies = io.families();
      if (expanded === visible) draw();
      else expand(visible);
    },
    remove() {
      removed = true;
      generation++;
      el.remove();
    },
  };
}
