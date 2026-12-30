// @ts-check
// The model picker (HarnessV3 §15 item 92): a macOS popover over the catalogue as models, not ids — the server's
// families (`/api/models` → `families`): one row per model with its variants folded in, the sources on the left, a
// search field that crosses them all, and a quiet line per row (what the model is, its window, its price). Picking a
// row writes the model with the tuning it keeps; the tuning itself is the chip beside this one (effort.js). ↑/↓ walk
// the rows, ←/→ the sources while the query is empty, Enter picks, Esc closes. A session started on an `agent/` name
// shows its base: the harness runs plain routes on the loop anyway. Each login of a coding agent has its own tab, with
// a chip from 80 % of its plan; a chat's picker opens on the login its next turn starts on (`orderStart`). A
// coding agent nobody is signed in to, or whose program isn't on this computer, has no tab (the owner's of 10-30): it
// comes back once its account says someone is — at a page's next read of the accounts, a turn it serves, Check now.
// Another machine's models (the remote-agents plan's m-ui) have a tab named for the machine, with a dot: green while it
// answers, amber while it was found offline or its listing failed, grey while that is not known (being asked, or never
// asked), the words why on its title and under its list. A machine whose models this Filament keeps has its tab before
// its listing has any (`setMachines`), saying why it lists nothing.
import { h, morphChildren, standing } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { popover } from "../lib/ui.js";
import { accountOrderDialog } from "../lib/account-order.js";
import { aloneWords, orderName, whereNext, whereWords } from "../lib/fallback-chat.js";
import { openFallbackPin } from "../lib/fallback-pin.js";
import { ordersOf, rowNames } from "../lib/fallback-words.js";
import { familyName, prettyModel, locate } from "../lib/families.js";
import { makerGlyph, makerNamed, makerOf } from "../lib/makers.js";
import { CUSTOM_SOURCE, ORCH_SOURCE, chipLabelOf, familyFacts, familyOn, familyTuning, orchestratorFacts, pickerOf, shownName, wentOnto } from "../lib/model-picks.js";
import { cardIcon, cardTone, tagOf } from "../lib/card-look.js";
import { connectLink } from "../lib/catalogue.js";
import { accountState, whoOf } from "../../lib/accounts.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../lib/fallback-chat.js").AccountChoice} AccountChoice */
/** @typedef {import("../lib/model-picks.js").PickTab} PickTab */
/** @typedef {ReturnType<typeof import("../lib/model-picks.js").machinesOf>} Machines */

/**
 * What the list says when it shows no row: a search that matched nothing, a source with no model, or no model at all
 * (HarnessV3-Launch LD-D4) — then the way to connect one.
 * @param {string} query  the search as typed ("" for none) @param {boolean} none  no model anywhere
 * @param {() => void} [onLeave]  the menu closes as Settings open @param {typeof h} [mk]
 */
export function emptyList(query, none, onLeave = () => {}, mk = h) {
  if (none && !query)
    return mk("div", { class: "mp-empty" },
      mk("span", { class: "mp-empty-ic", html: ICONS.sparkles }),
      mk("span", {}, "No models yet"),
      connectLink(mk, "mp-empty-link", ["Connect a model"], onLeave));
  return mk("div", { class: "mp-empty" }, mk("span", { class: "mp-empty-ic", html: ICONS.search }), query ? `No model matches “${query}”` : "No models here");
}

/**
 * The way back to the default, under the sources. None where no model is there to pick, nor for a caller with no default
 * to go back to (a row of a pool's list).
 * @param {{ none: boolean, title: string, onUseDefault: (() => void) | null }} o  `none`: no model anywhere; `title`: what the default is
 * @param {typeof h} [mk]
 */
export function defaultButton({ none, title, onUseDefault }, mk = h) {
  if (none || !onUseDefault) return null;
  return mk("button", { class: "mp-default", type: "button", title, onclick: onUseDefault },
    mk("span", { class: "mp-default-ic", html: ICONS.rotateCcw }), "Use the default");
}

/**
 * A model's tile, a rounded square like an app icon: its maker's mark in white on its hue, as the left bar and Now draw
 * it (lib/makers.js) — its letter where Filament has no mark of its maker's, a coding agent's glyph where nothing names
 * one. `on`: its name, or what it runs on (`familyOn`): a model that names none ("default", "auto") is its coding
 * agent's maker's. `class`: the tile's own beside `mp-tile` (a team's seat, the Changes pane's agent).
 * @param {import("../lib/makers.js").RanOn | string} on @param {{ size?: "sm" | "md", class?: string }} [o] @param {typeof h} [mk]
 */
export function modelTile(on, o = {}, mk = h) {
  const maker = makerOf(on);
  const attrs = { class: ["mp-tile", o.size === "sm" ? "is-sm" : "", o.class || ""].filter(Boolean).join(" "), style: `--tile:${maker.hue}`, "aria-hidden": "true" };
  return makerNamed(maker) ? makerGlyph(mk, maker, attrs) : mk("span", { ...attrs, html: ICONS.bot });
}

/** The Providers tab over several providers, each a tab under it. */
const PROVIDERS = "__providers__";

/**
 * The rounded app-icon tile of the card a chat runs as: its card's glyph on its system colour — an orchestrator's, or a
 * worker card's as a Custom agent (`meta: false`); a tag whose card is not read yet wears the orchestrators' crown.
 * @param {{ tag?: string, from?: string | null, meta?: boolean } | null | undefined} card
 * @param {{ size?: "sm" | "md", class?: string }} [o] @param {typeof h} [mk]
 */
export function orchestratorTile(card, o = {}, mk = h) {
  const shown = card?.meta === false ? card : { ...card, meta: true };
  const icon = cardIcon(shown);
  const tone = cardTone(shown);
  const attrs = {
    class: ["mp-tile is-orch", o.size === "sm" ? "is-sm" : "", o.class || ""].filter(Boolean).join(" "),
    style: `--tile:var(--color-sys-${tone})`,
    "aria-hidden": "true",
    html: /** @type {any} */ (ICONS)[icon] || ICONS.crown,
  };
  return mk("span", attrs);
}

/**
 * @param {{ accountChoice?: () => AccountChoice | null, fallback?: () => { upstream: string, model?: string | null, from: string, why: string } | null, onPick?: (family: any, member: any) => void, onChange?: (name: string) => void, onUseDefault?: () => void, defaultDesc?: string,
 *   blank?: string, align?: "start" | "end", includeOrchestrators?: boolean,
 *   onPickMeta?: (card: any) => void, onClearMeta?: () => void, onOpenWorkers?: () => void }} [cb]
 *   `onPick` writes the family (the composer plans the write with the tuning in force); a caller without families
 *   takes `onChange` with the picked id; `blank`: the chip's words while no model is chosen ("Your chat's model");
 *   `align`: the popover's edge against the chip's — its right (the composer's, at the box's right) unless `start`;
 *   `accountChoice`: a chat's place in the Fallback order: its foot, and the login the picker opens on;
 *   `includeOrchestrators`: opt-in Orchestrators tab and active-orchestrator banner (chat composer only, never Settings or Library pickers)
 * @returns {{ el: HTMLElement, name: () => string, set: (name: string) => void, setModels: (models: any[]) => void, setFamilies: (families: any[]) => void, setNote: (note: string | null) => void, setLocked: (reason: string | null, only?: readonly string[] | null) => void, setRunning: (line: string | null) => void,
 *   setAccounts: (rows: AgentRow[]) => void, setMachines: (list: Machines) => void,
 *   setOrchestrators: (cards: any[], read?: boolean) => void, setCustom: (cards: any[]) => void, setMeta: (tag: string | null) => void, meta: () => string | null,
 *   openAccounts: (agent?: string, toast?: (msg: string) => void) => void, open: (query?: string, o?: { onClose?: () => void }) => void, matches: (query: string) => boolean, family: () => any | null }}
 */
export function createModelSelect(cb = {}) {
  /** @type {any[]} */
  let models = [];
  /** @type {any[]} */
  let families = [];
  let current = "";
  /** @type {any[]} orchestrator cards (`meta: true`), populated only when `cb.includeOrchestrators` is true */
  let orchestrators = [];
  /** @type {any[]} worker cards the chat can run as a Custom agent, shown with the orchestrators (`cb.includeOrchestrators`) */
  let custom = [];
  /** @type {string | null} active orchestrator tag, or null */
  let metaTag = null;
  /** The cards were read once: a tag none of them holds is gone from Library, not merely unread. */
  let orchRead = false;
  /** @type {string | null} */
  let note = null;
  /** @type {string | null} why the chip shows a model nobody may change here, while it does */
  let locked = null;
  /** The models that may still be picked while it is `locked`: one alone leaves nothing to pick, null is every model. @type {readonly string[] | null} */
  let only = [];
  const shut = () => !!locked && !!only && only.length < 2;
  /** @type {string | null} what a turn running in the chat runs on, and when a change picked here reaches it */
  let running = null;
  /** The coding agents' accounts (HarnessV3-ACP AC3-6): an agent's tab carries its plan, and one nobody is signed in to
   *  has none. @type {AgentRow[]} */
  let accounts = [];
  /** @type {(() => void) | null} */
  let refreshMenu = null;
  /** @type {ReturnType<typeof accountOrderDialog> | undefined} */
  let refreshOrder;
  /** The machines whose models this Filament keeps (`machinesOf`): each has its tab, listed or not yet. @type {Machines} */
  let machines = [];
  const tileBox = h("span", { class: "model-chip-tile" });
  const blank = cb.blank || "Choose a model";
  const label = h("span", { class: "model-name" }, blank);
  const chip = h("button", { class: "model-chip", type: "button", title: "Model", "aria-haspopup": "dialog" },
    tileBox, label, h("span", { class: "mode-caret", html: ICONS.chevronsUpDown }));

  /** What it offers, of what the page told it so far; the cards where they are opted in, never beside a fixed model. */
  const picks = () => {
    const cards = !!cb.includeOrchestrators && !locked;
    return pickerOf({ models, families, accounts, machines, orchestrators: cards ? orchestrators : [], custom: cards ? custom : [], only: locked ? only : null });
  };
  /** The family and member the chip's name belongs to (a name no family knows is shown as it is). */
  const located = () => (current ? locate(picks().listed(), shownName(current)) : null);
  const accountContext = (here = located()) => {
    const choice = cb.accountChoice?.();
    if (!choice || here?.family.onMachine || metaTag) return null;
    const show = (pin = false, preview = /** @type {Promise<any> | undefined} */ (undefined)) => {
      if (pin) return void openFallbackPin(chip, { choice, accounts, models, families, preview, onEdit: () => show(false, preview), onClose: () => chip.focus() });
      refreshOrder = accountOrderDialog(accounts, { choice, preview, onClose: () => { refreshOrder = undefined; } });
    };
    return { choice, show };
  };
  /**
   * The card the chat runs as — an orchestrator, or a Custom agent —, else a stand-in for its tag: while the cards are
   * unread, the tag alone; once they are read, a tag none holds is gone from Library.
   */
  const activeMeta = () => {
    if (!cb.includeOrchestrators || !metaTag) return null;
    const card = orchestrators.find((c) => c.tag === metaTag) || custom.find((c) => c.tag === metaTag);
    if (card) return card;
    return { tag: metaTag, name: orchRead ? `${metaTag} (not in Library)` : metaTag, models: [], workers: null };
  };
  const paint = () => {
    const at = located();
    const meta = activeMeta();
    const backing = current ? (at ? familyName(at.family) : prettyModel(shownName(current))) : "";
    const active = current ? cb.fallback?.() : null;
    const names = rowNames({ accounts, models, families });
    label.textContent = chipLabelOf(locked && !shut() ? null : meta, backing, blank) + wentOnto(active, names);
    // Painted at every view of the chat: the tile drawn in place, under a resting pointer the element that stood.
    morphChildren(tileBox, [
      current ? modelTile(at ? familyOn(at.family, accounts) : shownName(current), { size: "sm" })
        : meta ? orchestratorTile(meta, { size: "sm" })
        : h("span", { class: "mp-tile is-sm is-empty", html: ICONS.sparkles }),
    ]);
    chip.title = shut() ? String(locked) : (active ? `${active.from} → ${current} · ${active.why}` : meta
      ? [`${meta.meta === false ? "Custom agent" : meta.meta ? "Orchestrator" : "Runs as"}: ${meta.name}`, `Backing: ${[shownName(current), note].filter(Boolean).join(" · ") || "Model"}`, running].filter(Boolean).join("\n")
      : [[shownName(current), note].filter(Boolean).join(" · ") || "Model", running].filter(Boolean).join("\n"));
    chip.toggleAttribute("disabled", shut());
    chip.classList.toggle("is-locked", shut());
    chip.classList.toggle("is-meta", !!meta || !!active);
  };

  const isCards = (/** @type {PickTab} */ t) => t.kind === "orchestrators" || t.kind === "custom";
  /** A source's tile on its tab; none for a provider's, whose tabs stand under one of their own. @param {PickTab} t */
  const tileOf = (t) => (t.on ? modelTile(t.on, { size: "sm" })
    : t.kind === "provider" ? null
    : h("span", { class: "mp-tile is-sm is-plain", "aria-hidden": "true", html: t.kind === "machine" ? ICONS.laptop : t.kind === "custom" ? ICONS.bot : ICONS.crown }));

  /** Whether words find a model (or an orchestrator or a Custom agent when opted in), as the picker's search finds them. @param {string} query */
  const matches = (query) => picks().find(query).length > 0;

  /**
   * `query`: words already in its search, its first match highlighted (the message box's /opus, the Designer's of
   * 10-28); `onClose`: where the focus goes back once it closes, picked or not.
   * @param {string} [query] @param {{ onClose?: () => void }} [o]
   */
  const openMenu = (query = "", o = {}) => {
    if (shut()) return;
    const search = h("input", { class: "mp-search-input", type: "text", placeholder: "Search models", title: `A name, a maker, or what it can do: fast, thinking, 1M${cb.includeOrchestrators ? ", or an orchestrator or agent of yours" : ""}`, "aria-label": "Search models", spellcheck: "false", role: "combobox", "aria-expanded": "true", "aria-controls": "mp-list" });
    /** @type {any} */ (search).value = String(query || "");
    const nav = h("div", { class: "mp-tabs", role: "tablist", "aria-label": "Sources" });
    const list = h("div", { class: "mp-list", id: "mp-list", role: "listbox", "aria-label": "Models" });
    let here = located();
    let start = here?.family || null;
    const meta = activeMeta();
    let active = start ? start.upstream : meta?.meta === false && custom.length ? CUSTOM_SOURCE : meta && orchestrators.length ? ORCH_SOURCE : null;
    // A model its provider does not list opens on that provider's tab, never the first one's, as if it ran there (the
    // owner's of 12-22).
    const homeless = here ? null : picks().sourceOf(current);
    active ||= homeless;
    let hi = 0;
    let rowSeq = 0;
    /** The rows as this draw made them; the list is drawn in place, so the one on the page is `standing(el)`. @type {{ el: HTMLElement, id: string, isCurrent: boolean, pick: () => void }[]} */
    let rows = [];

    /** @param {string} id @param {boolean} isCurrent @param {() => void} onPickRow @param {{ cls?: string, title: string, tile: HTMLElement | null, name: string, sub?: string, facts: { text: string, title?: string, said?: true }[] }} o */
    const row = (id, isCurrent, onPickRow, o) => ({
      id, isCurrent, pick: onPickRow,
      el: h("button", {
        class: ["mp-row", o.cls || "", isCurrent ? "is-current" : ""].filter(Boolean).join(" "), type: "button", role: "option", id: `mp-row-${++rowSeq}`, "data-key": id,
        "aria-selected": isCurrent ? "true" : "false",
        title: o.title,
        onclick: onPickRow,
        // One highlight, the way a macOS list keeps it: the pointer and the arrow keys move the same one.
        onpointermove: () => { const i = rows.findIndex((r) => r.id === id); if (i >= 0 && i !== hi) { hi = i; paintHi(false); } },
      },
        o.tile,
        h("span", { class: "mp-row-text" },
          h("span", { class: "mp-row-name" }, o.name),
          o.sub ? h("span", { class: "mp-row-sub" }, o.sub) : null,
          h("span", { class: "mp-row-facts" }, ...o.facts.map((x) => h("span", { class: `mp-fact${x.said ? " is-said" : ""}`, ...(x.title ? { title: x.title } : {}) }, x.text)))),
        isCurrent ? h("span", { class: "mp-row-check", html: ICONS.check }) : null),
    });
    /** @param {any} f @param {boolean} tiled  the rows beside it are other makers' */
    const rowOf = (f, tiled) => row(`row:${f.upstream}:${f.id}`, start?.upstream === f.upstream && start?.id === f.id, () => pick(f), {
      title: [f.kind === "variants" ? `${f.id} — ${f.members.length} variants` : f.id, f.note, familyTuning(f)].filter(Boolean).join("\n"),
      tile: tiled ? modelTile(familyOn(f, accounts)) : null, name: familyName(f), facts: familyFacts(f),
    });
    const orchRowOf = (/** @type {any} */ c) => row(`orch:${c.tag}`, metaTag === c.tag, () => pickMeta(c), {
      cls: "is-orch", title: [c.name, c.goodFor || ""].filter(Boolean).join("\n"), tile: orchestratorTile(c), name: c.name, sub: c.goodFor, facts: orchestratorFacts(c, picks().listed()),
    });
    /** The height the list has had: it never shrinks while the menu stands, which would move the tabs under the pointer. */
    let tall = 0;
    /** @type {ReturnType<typeof popover> | undefined} */
    let d;

    // Drawn again at each word typed and each source chosen: in place, the tab just pressed and the rows under the
    // pointer the elements that stood (the owner's of 11-01: buttons blinking under a resting pointer, clicks lost).
    const draw = (keep = "") => {
      const offer = picks();
      const all = offer.tabs();
      // Where nothing chose a tab (the model in force is in no family), a source of models, never Orchestrators or
      // Custom: the picker is for a model first.
      const on = all.find((t) => t.key === active) || all.find((t) => t.key === start?.upstream) || all.find((t) => !isCards(t)) || null;
      active = on?.key || null;
      const q = search.value.trim().toLowerCase();
      const go = (/** @type {string} */ key) => { active = key; search.value = ""; hi = 0; draw(); search.focus(); };
      /** @param {PickTab} t @param {{ under?: boolean, tile?: HTMLElement | null }} [o] */
      const tabOf = (t, { under = false, tile = tileOf(t) } = {}) => h("button", {
        class: ["mp-source", under ? "is-sub" : "", t.key === active && !q ? "is-on" : ""].filter(Boolean).join(" "), type: "button", role: "tab", "data-key": t.key,
        "aria-selected": t.key === active && !q ? "true" : "false",
        ...(t.title ? { title: t.title } : {}),
        onclick: () => go(t.key),
      },
        under ? null : tile,
        h("span", { class: "mp-source-name" }, t.name),
        t.machine ? h("span", { class: `mp-source-dot is-${t.machine.dot}`, "aria-hidden": "true" }) : null,
        t.chip ? h("span", { class: `mp-source-chip is-${t.chip.tone}` }, t.chip.figure) : null);
      const providers = all.filter((t) => t.kind === "provider");
      const cable = () => h("span", { class: "mp-tile is-sm is-providers", "aria-hidden": "true", html: ICONS.cable });
      const open = providers.some((t) => t.key === active);
      morphChildren(nav, all.flatMap((t) => {
        if (t.kind !== "provider") return [tabOf(t)];
        if (providers.length < 2) return [tabOf({ ...t, name: "Providers", title: t.name }, { tile: cable() })];
        if (t !== providers[0]) return open ? [tabOf(t, { under: true })] : [];
        return [
          h("button", { class: `mp-source${open && !q ? " is-open" : ""}`, type: "button", "data-key": PROVIDERS, "aria-expanded": open ? "true" : "false", onclick: () => go(open ? /** @type {string} */ (active) : t.key) },
            cable(), h("span", { class: "mp-source-name" }, "Providers")),
          ...(open ? [tabOf(t, { under: true })] : []),
        ];
      }));
      /** @type {HTMLElement[]} */
      const out = [];
      rows = [];
      /** The list shows no row and has said why already: a machine's whose listing has none. */
      let saidWhy = false;
      if (q) {
        // Each group keeps its source's name as a header.
        const found = offer.find(q, start?.upstream);
        const tiled = offer.mixed(found.flatMap((g) => (isCards(g.tab) ? [] : g.hits)));
        for (const { tab: t, hits } of found) {
          out.push(h("div", { class: "mp-group", "data-key": `group:${t.key}` }, t.name));
          for (const x of hits) { const r = isCards(t) ? orchRowOf(x) : rowOf(x, tiled); rows.push(r); out.push(r.el); }
        }
      } else if (on) {
        // A model its provider does not list: said over the list it is not in.
        if (homeless && on.key === homeless) out.push(h("div", { class: "mp-own", role: "note", "data-key": "own" }, `${prettyModel(shownName(current))} · not in ${on.name}'s list`));
        const tiled = !isCards(on) && offer.mixed(on.items);
        if (on.kind === "provider" && providers.length < 2) out.push(h("div", { class: "mp-group", "data-key": `group:${on.key}` }, on.name));
        for (const x of on.items) { const r = isCards(on) ? orchRowOf(x) : rowOf(x, tiled); rows.push(r); out.push(r.el); }
        // A machine found offline: why, under its models — a chat on one reaches it again once it answers. One whose
        // listing has no model yet says why in the list's place.
        const machine = on.machine;
        if (machine?.offline) out.push(h("div", { class: "mp-source-note", role: "note", "data-key": `note:${on.key}` }, `Offline: ${machine.offline}`));
        else if (machine?.empty) out.push(h("div", { class: "mp-empty", role: "note", "data-key": `empty:${on.key}` }, h("span", { class: "mp-empty-ic", html: ICONS.sparkles }), machine.empty));
        saidWhy = !!machine?.empty;
      }
      if (!rows.length && !saidWhy) out.push(emptyList(search.value.trim(), !all.length, () => d?.close()));
      morphChildren(list, out);
      if (keep) hi = Math.max(0, rows.findIndex((r) => r.id === keep));
      if (hi >= rows.length) hi = Math.max(0, rows.length - 1);
      paintHi(false);
      settle();
    };
    /** The list's height held, and the menu placed by it. */
    const settle = () => {
      if (list.offsetHeight > tall) {
        tall = list.offsetHeight;
        list.style.minHeight = `${tall}px`;
      }
      d?.place?.();
    };
    const paintHi = (scroll = true) => {
      rows.forEach((r, i) => standing(r.el).classList.toggle("is-hi", i === hi));
      if (rows[hi]) search.setAttribute("aria-activedescendant", standing(rows[hi].el).id);
      else search.removeAttribute("aria-activedescendant");
      if (scroll && rows[hi]) standing(rows[hi].el).scrollIntoView({ block: "nearest" });
    };
    const pick = (/** @type {any} */ f) => {
      d?.close();
      if (cb.onPick) return cb.onPick(f, f.members[0]);
      current = f.members[0].id;
      paint();
      cb.onChange?.(current);
    };
    const pickMeta = (/** @type {any} */ c) => {
      d?.close();
      cb.onPickMeta?.(c);
    };
    search.oninput = () => { hi = 0; draw(); };
    search.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (rows.length) { hi = (hi + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length; paintHi(); }
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !search.value) {
        e.preventDefault();
        const all = picks().tabs();
        if (!all.length) return;
        const at = all.findIndex((t) => t.key === active);
        active = all[(at + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length]?.key || active;
        hi = 0;
        draw();
      } else if (e.key === "Enter") {
        const r = rows[hi];
        if (r) { e.preventDefault(); r.pick(); }
      }
    });
    draw();
    // Open on the current model's (or active orchestrator's) row; on words searched, on their first match.
    const at = query ? -1 : rows.findIndex((r) => r.isCurrent);
    if (at >= 0) { hi = at; paintHi(); }
    // The card the chat runs as, over the list: an orchestrator's with its Workers…, a Custom agent's without (its
    // sub-agents are the chat's own), each with the way back to a standard agent.
    const asCustom = meta?.meta === false;
    const orchBanner = meta && !locked
      ? h("div", { class: "mp-orch-banner", role: "region", "aria-label": asCustom ? "Active agent" : "Active orchestrator" },
          orchestratorTile(meta, { size: "sm" }),
          h("div", { class: "mp-orch-text" },
            h("div", { class: "mp-orch-head" }, h("span", { class: "mp-orch-name" }, meta.name)),
            h("span", { class: "mp-orch-sub" }, "Picking a model below switches only the backing model")),
          h("div", { class: "mp-orch-acts" },
            cb.onOpenWorkers && !asCustom ? h("button", { class: "mp-orch-btn", type: "button", title: "Configure worker models for this chat", onclick: () => { d?.close(); cb.onOpenWorkers?.(); } }, "Workers…") : null,
            cb.onClearMeta ? h("button", { class: "mp-orch-btn", type: "button", title: `Leave this ${asCustom ? "agent" : "orchestrator"} and continue as a standard agent on the same backing model`, onclick: () => { d?.close(); cb.onClearMeta?.(); } }, "Standard agent") : null))
      : null;
    const back = defaultButton({
      none: !picks().sources().length,
      title: cb.defaultDesc || (meta?.models?.length
        ? `Unset this session's own model: ${meta.name}'s backing models apply`
        : "Use the model new chats start on, or keep this chat’s model if no default is available"),
      onUseDefault: cb.onUseDefault ? () => { d?.close(); cb.onUseDefault?.(); } : null,
    });
    const accountFoot = h("div");
    let accountKey = "";
    const refreshAccount = () => {
      const context = accountContext(here);
      if (!context) {
        if (accountKey) accountFoot.replaceChildren();
        accountFoot.classList.remove("mp-foot");
        accountKey = "";
        return;
      }
      const { choice } = context;
      const key = JSON.stringify([choice, accounts.map((r) => {
        const pay = r.priority?.payment;
        return [r.upstream, r.label, r.priority?.policy, accountState(r), whoOf(r), pay?.billing, pay?.busy, pay?.until, pay?.reason,
          r.account?.windows?.map((w) => [w.id, w.state, w.usedPercent])];
      })]);
      if (key === accountKey) return;
      accountKey = key;
      const book = { accounts, models, families };
      const marked = (/** @type {import("../lib/fallback-chat.js").Marked} */ said) => said.map((x) => (typeof x === "string" ? x : h("b", {}, x.b)));
      const words = h("span", { class: "mp-foot-note" }, ...(choice.onOrder ? ["Reading where it runs…"] : marked(aloneWords(choice, book, Date.now()))));
      const preview = choice.onOrder ? whereNext(accounts, choice, api) : undefined;
      accountFoot.classList.add("mp-foot");
      const focused = accountFoot.contains(document.activeElement);
      const show = (/** @type {boolean} */ pin) => {
        d?.close();
        chip.focus();
        context.show(pin, preview);
      };
      const button = h("button", { class: "mp-account", type: "button", "data-writes": "", "aria-haspopup": "dialog", onclick: () => show(true) },
        h("span", { class: "mp-account-name" }, orderName(choice, book)), h("span", { class: "mp-account-caret", "aria-hidden": "true", html: ICONS.chevronDown }));
      accountFoot.replaceChildren(h("span", {}, "Fallback"), button, words, h("button", { class: "mp-edit-order", type: "button",
        "data-writes": "", onclick: () => show(false) }, "Edit…"));
      if (focused) button.focus();
      void preview?.then(async (where) => {
        const orders = where?.now ? [] : ordersOf(await api("/fallback-order"));
        const order = (orders.find((x) => x.id === choice.preset) || orders[0])?.rows || [];
        if (!words.isConnected || key !== accountKey) return;
        words.replaceChildren(...marked(whereWords(where, order, book, Date.now())));
        d?.place?.();
      }).catch((e) => { words.replaceChildren(e instanceof Error ? e.message : String(e)); });
    };
    refreshAccount();
    const box = h("div", { class: "mp" },
      h("div", { class: "mp-search" }, h("span", { class: "mp-search-ic", html: ICONS.search }), search),
      orchBanner,
      h("div", { class: "mp-body" }, h("div", { class: "mp-sources" }, nav, back), list),
      accountFoot);
    d = popover(chip, box, {
      side: "top", align: cb.align || "end", width: 580, label: "Choose a model",
      onClose: () => { refreshMenu = null; o.onClose?.(); },
    });
    if (!d.el.isConnected) return;
    let pending = false;
    refreshMenu = () => {
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        if (!d?.el.isConnected) return;
        here = located();
        start = here?.family || null;
        refreshAccount();
        draw(rows[hi]?.id);
      });
    };
    d.el.classList.add("aq-pop", "is-raised", "is-model-picker");
    settle();
    search.focus();
  };
  chip.onclick = (/** @type {Event} */ e) => { e.stopPropagation(); openMenu(); };
  paint();

  return {
    el: chip,
    name: () => current,
    /** @param {string} name */
    set(name) { current = name || ""; paint(); if (cb.accountChoice) refreshMenu?.(); },
    /** @param {any[]} list */
    setModels(list) { models = list || []; paint(); refreshMenu?.(); },
    /** @param {any[]} list */
    setFamilies(list) { families = Array.isArray(list) ? list : []; paint(); refreshMenu?.(); },
    /** Whose model the chip is showing (the session's words: "this session"…), for its title. */
    setNote(n) { note = n || null; paint(); },
    /** Fixed to the model it shows, the reason on its title (a fork runs on the main agent's), or to the models of `only` where it names more than one, or to no orchestrator but any model where that is null — or free again with no reason. @param {string | null} reason @param {readonly string[] | null} [models] */
    setLocked(reason, models = []) { locked = reason || null; only = models; paint(); refreshMenu?.(); },
    /** A turn runs in the chat: what it runs on and when a change picked here reaches it (the owner's of 12-05), on the
     *  chip's title and over the picker's foot as it opens; none with null. The chip itself names the setting. */
    setRunning(line) { running = line || null; paint(); },
    /** @param {AgentRow[]} rows */
    setAccounts(rows) { accounts = Array.isArray(rows) ? rows : []; paint(); refreshMenu?.(); refreshOrder?.(accounts); },
    /** The machines whose models this Filament keeps (`machinesOf`): a tab for each, before its listing has a model too (the next open draws them). @param {Machines} list */
    setMachines(list) { machines = Array.isArray(list) ? list : []; },
    /** Orchestrator presets (`meta: true` cards) shown under the Orchestrators tab when `includeOrchestrators` is true. @param {any[]} list */
    setOrchestrators(list, read = true) {
      orchestrators = Array.isArray(list) ? list.filter((c) => !!c?.meta) : [];
      orchRead = !!read;
      paint();
    },
    /** The worker cards (`meta` false) shown under the Custom tab when `includeOrchestrators` is true: each one the chat
     *  can run as its own agent. @param {any[]} list */
    setCustom(list) {
      custom = Array.isArray(list) ? list.filter((c) => c && !c.meta) : [];
      paint();
    },
    /** The tag of the card the chat runs as (`model.meta`: an orchestrator or a Custom agent), or null for a standard agent. @param {string | null} tag */
    setMeta(tag) { metaTag = tagOf(tag) || null; paint(); },
    /** The tag of the card the chat runs as, or null. */
    meta: () => metaTag,
    openAccounts(_agent, toast) {
      const context = accountContext();
      if (context) context.show();
      else refreshOrder = accountOrderDialog(accounts, { toast, onClose: () => { refreshOrder = undefined; } });
    },
    open: (query, o) => openMenu(query, o),
    matches,
    /** The located family of the model in force, or null. */
    family: () => located()?.family || null,
  };
}
