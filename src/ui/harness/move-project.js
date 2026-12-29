// @ts-check
// One preview for the chat menu, dropping on a project and returning a chat to its previous folder. A chat dropped on
// another chat's row becomes its thread (the owner's of 12-19): in one project at once (`attach`), from another by this
// preview with the lead named, which moves it there and makes it the thread in one step.
import { h } from "../lib/dom.js";
import { api } from "./lib/api.js";
import { browseFolder } from "./lib/folder-browse.js";
import { ICONS } from "./lib/icons.js";
import { exactReturn, movable, moveCancelledWords, movedWords, moveEffects, moveItems, MOVE_CHANGED, moveTargets } from "./lib/project-move.js";
import { dialog, toast } from "./lib/ui.js";
import { state } from "./state.js";

/** @param {any} s @param {Set<string>} spaces */
const moveChoices = (s, spaces) => moveTargets(s, { projects: state.projects || [], outside: state.outsideProject, spaces });

const pending = "A message is waiting in this chat. Send or remove it before moving the chat.";
const post = (/** @type {string} */ id, /** @type {any} */ body) => api(`/memory/sessions/${encodeURIComponent(id)}/move`, { method: "POST", body });

/** @param {import("./lib/project-move.js").Piece} p */
const piece = (p) => (typeof p === "string" ? (p === "\n" ? h("br") : p) : "code" in p ? h("code", {}, p.code) : h("strong", p.warn === undefined ? {} : { class: p.warn ? "move-warn" : "" }, p.strong));
/** A line folded behind a head: a path by itself, else a paragraph. @param {import("./lib/project-move.js").Piece[]} line */
const folded = (line) => (line.length === 1 && typeof line[0] !== "string" ? piece(line[0]) : h("p", {}, ...line.map(piece)));
/** @param {any} plan */
const effects = (plan) => h("dl", {}, ...moveEffects(plan).flatMap(({ of, said, notes = [], more }) => [
  h("dt", {}, of),
  h("dd", {}, ...said.map(piece), ...notes.map((line) => h("p", {}, ...line.map(piece))), more ? h("details", {}, h("summary", {}, more.head), ...more.lines.map(folded)) : null),
]));

/**
 * @param {{ allowed: () => boolean, session: (id: string) => any, spaces: () => Set<string>,
 *   menu: (s: any, anchor: HTMLElement) => void, pending: (id: string) => boolean,
 *   moved: (r: any, submitted: any) => void, threadable?: (s: any) => boolean,
 *   leadProblem?: (s: any, lead: any) => string | null, attach?: (s: any, lead: any) => void }} o
 *   `threadable`: whether a chat may be dragged onto another to become its thread; `leadProblem`: why it would not
 *   become that one's, in the words its row says (lib/thread-drop.js `dropProblem`); `attach`: it dropped there.
 */
export function createProjectMoves(o) {
  let arrival = { id: "", project: "", until: 0 };
  const returning = new Set();
  /** A local chat of this machine's that a move may take, its links aside. @param {any} s */
  const eligible = (s) => o.allowed() && movable(s);
  /** Whether a row is dragged: to a project, or onto a chat. @param {any} s */
  const draggable = (s) => eligible(s) || (o.allowed() && !!o.threadable?.(s));

  /** @param {any} result @param {any} submitted @param {any} plan */
  function finish(result, submitted, plan) {
    if (result.queued) return toast(movedWords(result, plan), "", {
      action: { label: "Cancel", onClick: () => void cancel({ id: result.id, moveWaits: { name: result.name } }) },
    });
    arrival = { id: result.id, project: result.to, until: Date.now() + 2000 };
    o.moved(result, submitted);
    const live = o.session(result.id);
    if (live && live.project !== result.to) return toast(MOVE_CHANGED, "err");
    toast(movedWords(result, plan), "", result.undo ? {
      action: { label: "Undo", onClick: () => void undoNow(plan, result.undo) },
    } : {});
  }

  /** @param {any} plan @param {string} undo */
  async function undoNow(plan, undo) {
    const id = plan.id;
    if (returning.has(id)) return;
    const current = () => {
      const s = o.session(id);
      if (!eligible(s) || s.project !== plan.to || s.cwd !== plan.cwd || s.projectMove !== undo) throw new Error(MOVE_CHANGED);
      if (o.pending(id)) throw new Error(pending);
      return s;
    };
    returning.add(id);
    try {
      current();
      const back = await post(id, { undo, preview: true });
      const submitted = current();
      if (back.undo !== undo) throw new Error(MOVE_CHANGED);
      if (!exactReturn(plan, back)) return open(submitted, { undo, review: back });
      const result = await post(id, { undo });
      finish(result, submitted, back);
    } catch (/** @type {any} */ e) {
      toast(String(e?.message || e), "err");
    } finally {
      returning.delete(id);
    }
  }

  /**
   * @param {any} s
   * @param {{ target?: string, undo?: string, review?: any, lead?: any, at?: string }} [o]
   *   `lead`: the chat it becomes a thread of, in `target`, its project; `at`: the folder it starts with
   */
  function open(s, { target, undo, review: planned, lead, at = "" } = {}) {
    const id = String(s.id);
    const here = () => {
      const live = o.session(id);
      return eligible(live) && live.project === s.project && live.cwd === s.cwd && (!undo || live.projectMove === undo);
    };
    if (!here()) return toast(MOVE_CHANGED, "err");
    const choices = moveChoices(s, o.spaces());
    if (!undo && target !== undefined && !choices.some((p) => p.id === target)) return toast(MOVE_CHANGED, "err");
    let folder = at, closed = false;
    const dirs = h("div", { class: "browse-dirs hidden" });
    const select = h("select", { class: "set-select", "aria-label": "Destination project", onchange: () => {
      folder = "";
      dirs.classList.add("hidden");
      void preview();
    } },
      h("option", { value: "*", disabled: "" }, "Choose a project"),
      ...choices.map((p) => h("option", { value: p.id, label: p.cwd ? p.name + " · " + p.cwd : p.name }, p.name)));
    select.value = target ?? "*";
    const details = h("div", { class: "move-details", "aria-live": "polite" });
    const pick = path => {
      if (closed || saving || !path) return;
      folder = path;
      select.value = "*";
      void preview();
    };
    const browse = h("button", { class: "outline sm", type: "button", onclick: async () => {
      if (saving || closed || browse.disabled) return;
      const input = document.createElement("input");
      browse.disabled = true;
      try {
        const r = await browseFolder(input, dirs, msg => toast(msg, "err"), { choose: { words: "Choose this folder", onChoose: pick } });
        if (r === "picked") pick(input.value);
      } finally { browse.disabled = saving; }
    } }, "Choose a folder…");
    const body = h("div", { class: "move-body" }, ...(undo || lead ? [] : [select, browse, dirs]), details);
    let saving = false, request = 0;
    /** @type {any} */
    let ready = null;
    const sheet = dialog({
      title: undo ? "Undo move" : lead ? "Move and make a thread" : "Move to project", body, cls: "move-project",
      description: s.title || s.preview || "Untitled chat", glyph: h("span", { class: "move-glyph", html: ICONS.folder }),
      guard: () => !saving, onClose: () => { closed = true; request++; },
      actions: [
        { label: "Cancel", variant: "outline", onClick: () => sheet.close() },
        { label: undo ? "Undo move" : lead ? "Move and make a thread" : "Move chat", onClick: () => void apply() },
      ],
    });
    const confirm = /** @type {HTMLButtonElement} */ (sheet.el.querySelector(".zc-dialog-foot")?.lastElementChild);
    if (!undo && !lead) select.focus();
    const problem = (/** @type {any} */ e) => {
      ready = null;
      confirm.disabled = true;
      details.replaceChildren(h("p", { role: "alert" }, String(e?.message || e)));
      if (here() && (undo || folder || choices.length)) details.append(h("button", {
        type: "button", class: "outline", onclick: () => void preview(),
      }, "Refresh preview"));
    };
    async function preview(initial = null) {
      if (saving) return;
      const asked = ++request;
      ready = null;
      confirm.disabled = true;
      if (!here()) return problem(MOVE_CHANGED);
      if (!undo && !folder && select.value === "*") return details.replaceChildren();
      const choice = choices.find((p) => p.id === select.value);
      if (!undo && !folder && !choice) return problem("Choose a folder or project.");
      if (undo && o.pending(id)) return problem(pending);
      const input = undo ? { undo } : folder ? { folder } : choice?.outside ? { outside: true } : { to: choice?.id, ...(lead ? { lead: String(lead.id) } : {}) };
      details.replaceChildren(h("p", {}, "Checking the working folder…"));
      try {
        const plan = initial ?? await post(id, { ...input, preview: true });
        if (asked !== request) return;
        if (!here() || plan.id !== id || plan.from !== s.project || (undo ? plan.undo !== undo : choice?.id && plan.to !== choice.id) || (lead && plan.lead?.id !== String(lead.id)))
          return problem(MOVE_CHANGED);
        details.replaceChildren(effects(plan));
        ready = { plan, body: undo ? input : { ...input, version: plan.version } };
        confirm.disabled = false;
      } catch (e) {
        if (asked === request) problem(e);
      }
    }
    async function apply() {
      if (!ready || saving) return;
      if (!here()) return problem(MOVE_CHANGED);
      if (undo && o.pending(id)) return problem(pending);
      saving = true;
      confirm.disabled = select.disabled = browse.disabled = true;
      const submitted = o.session(id);
      let result;
      try {
        result = await post(id, ready.body);
      } catch (e) {
        saving = select.disabled = browse.disabled = false;
        return problem(e);
      }
      if (ready.body.outside && !state.outsideProject) state.outsideProject = { id: result.to, cwd: result.cwd };
      sheet.close(true);
      finish(result, submitted, ready.plan);
    }
    void preview(planned);
  }

  /** A queued move taken back, or the word that one was called off let go. @param {any} s */
  async function cancel(s) {
    try {
      const r = await post(String(s.id), { cancel: true });
      if (s.moveWaits) toast(moveCancelledWords(r));
    } catch (/** @type {any} */ e) {
      toast(String(e?.message || e), "err");
    }
  }

  /** @param {any} s */
  function items(s) {
    if (!eligible(s)) return [];
    return moveItems(s, { back: () => moveChoices(s, o.spaces()).find((p) => p.id === s.previousProject), cancel: () => void cancel(s), open: (to) => open(s, to) });
  }

  // Only a drag that started on a local chat in this bar may claim a drop. No file or chat text is put on the drag.
  const type = "application/x-filament-chat-move";
  const strip = h("div", { class: "project-drops hidden" });
  /** @type {{ source: any, ids: Set<string>, thread: boolean } | null} */
  let drag = null;
  /** @type {HTMLElement | null} */
  let lit = null;
  /**
   * The place under the drag marked: a project's drop lit, or a chat's row with whether the chat dragged becomes its
   * thread there (`data-drop`) and, where not, why (`data-drop-why`, which its row shows).
   * @param {HTMLElement | null} el @param {string | null} [why]
   */
  function highlight(el, why = null) {
    if (lit !== el) {
      lit?.classList.remove("move-over");
      lit?.removeAttribute("data-drop");
      lit?.removeAttribute("data-drop-why");
      lit = el;
    }
    if (!el) return;
    if (el.hasAttribute("data-move-to")) return void el.classList.add("move-over");
    el.setAttribute("data-drop", why ? "no" : "ok");
    if (why) el.setAttribute("data-drop-why", why);
    else el.removeAttribute("data-drop-why");
  }
  function end() {
    if (!drag) return;
    drag = null;
    for (const event of ["dragend", "drop", "pointerdown", "blur"]) removeEventListener(event, end);
    highlight(null);
    strip.classList.add("hidden");
    strip.replaceChildren();
  }
  /** @param {DragEvent} e */
  function over(e) {
    if (!drag || !e.dataTransfer?.types.includes(type)) return;
    const target = /** @type {HTMLElement} */ (e.target);
    const el = target?.closest?.("[data-move-to]");
    const to = el?.getAttribute("data-move-to");
    if (to != null && (to === "*" || drag.ids.has(to))) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      highlight(/** @type {HTMLElement} */ (el));
      if (e.type === "drop") {
        const source = drag.source;
        end();
        open(source, to === "*" ? {} : { target: to });
      }
      return;
    }
    // A chat's row: the chat dragged becomes its thread, or the row says why not.
    const row = drag.thread && to == null ? /** @type {HTMLElement | null} */ (target?.closest?.("[data-chain]")) : null;
    const lead = row ? o.session(String(row.getAttribute("data-chain"))) : null;
    if (!row || !lead || String(lead.id) === String(drag.source.id)) return highlight(null);
    const why = o.leadProblem?.(drag.source, lead) ?? null;
    highlight(row, why);
    if (why) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (e.type === "drop") {
      const source = drag.source;
      end();
      o.attach?.(source, lead);
    }
  }
  /** @param {string} id */
  function row(id) {
    const session = o.session(id);
    if (!draggable(session)) return null;
    return {
      attrs: {
        draggable: "true",
        "data-just-moved": arrival.id === id && session.project === arrival.project && Date.now() < arrival.until ? "" : null,
        ondragstart: (/** @type {DragEvent} */ e) => {
          end();
          const s = o.session(id);
          if (!draggable(s) || !e.dataTransfer) return e.preventDefault();
          const choices = eligible(s) ? moveChoices(s, o.spaces()) : [];
          const thread = o.allowed() && !!o.threadable?.(s);
          if (!eligible(s) && !thread) return e.preventDefault();
          e.dataTransfer.setData(type, "move");
          e.dataTransfer.effectAllowed = "move";
          drag = { source: s, ids: new Set(choices.map((p) => p.id)), thread };
          for (const event of ["dragend", "drop", "pointerdown", "blur"]) addEventListener(event, end);
          const outside = choices.find((p) => p.outside);
          if (eligible(s)) strip.append(h("div", { "data-move-to": "*" }, "Choose project…"));
          if (outside) strip.append(h("div", { "data-move-to": outside.id }, "No Project"));
          if (eligible(s)) strip.classList.remove("hidden");
        },
        ondragend: end,
      },
      // The menu's own button, where the row moved to a project before a drop could make it a thread.
      button: eligible(session) ? h("button", {
        type: "button", class: "ghost icon chat-more", "data-writes": "", "aria-label": "Chat actions", "aria-haspopup": "menu", html: ICONS.ellipsis,
        onkeydown: (/** @type {KeyboardEvent} */ e) => e.stopPropagation(),
        onclick: (/** @type {MouseEvent} */ e) => {
          e.stopPropagation();
          const s = o.session(id);
          if (s) o.menu(s, /** @type {HTMLElement} */ (e.currentTarget));
        },
      }) : null,
    };
  }
  /** @param {string} ref */
  function review(ref) {
    const [id, from, action] = ref.split("/");
    const s = o.session(id);
    if (!eligible(s) || s.project !== from) return toast(MOVE_CHANGED, "err");
    if (action.startsWith("undo-")) {
      if (!s.projectMove || s.projectMove !== action.slice(5)) return toast(MOVE_CHANGED, "err");
      return open(s, { undo: s.projectMove });
    }
    const target = moveChoices(s, o.spaces()).find((p) => p.outside ? action === "outside" : action === "to-" + p.id);
    if (!target) return toast(MOVE_CHANGED, "err");
    open(s, { target: target.id });
  }

  /**
   * A chat dropped on a chat of another project: this preview, the lead named, moves it there and makes it the thread.
   * @param {any} s @param {any} lead
   */
  const moveUnder = (s, lead) => open(s, { target: String(lead.project), lead });
  /** The preview for one folder, where the chat's agents work: null for a chat no move takes. @param {any} s */
  const toFolder = (s) => (eligible(s) ? (/** @type {string} */ at) => open(s, { at }) : null);
  return { row, items, eligible, draggable, review, strip, over, moveUnder, toFolder, leave: () => highlight(null) };
}
