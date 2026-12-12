// @ts-check
// Project and chat views use the same saved progress. Inspect the checkouts on open
// and after a change, not on each checkpoint while Git is working.
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { button, confirmDialog, dialog, pageViewOnly } from "./ui.js";
import { pickRepositories } from "./repositories.js";

const actions = {
  discard: { title: "Discard", words: "Permanently remove this deleted chat’s worktrees and branches from all repositories. Only clean worktrees without new commits can be discarded." },
  archive: { title: "Archive", words: "Remove the clean worktrees and keep their branches. Restore them before working in this chat again." },
  restore: { title: "Restore", words: "Recreate the worktrees at their saved paths from their branches. Filament restores any archived parent worktrees first." },
  recover: { title: "Retry recovery", words: "Finish the interrupted cleanup. Any changed files that prevent cleanup will be left in place." },
};

/** @param {any} run */
function progress(run) {
  const done = run.members.filter((/** @type {any} */ m) => m.state === "ready").length;
  const field = h("section", { class: "repo-set" },
    h("strong", {}, run.branch + " · " + run.phase),
    h("p", {}, run.root),
    run.phase === "creating" || run.phase === "restoring"
      ? h("progress", { value: done, max: run.members.length, "aria-label": "Repositories ready" }) : null);
  for (const m of run.members) {
    field.append(h("div", { class: "repo-row" },
      h("span", { class: "repo-path" }, m.folder, h("small", {}, "→ " + m.dest)), h("span", {}, m.state),
      m.error ? h("span", { class: "repo-error" }, m.error) : null));
  }
  if (run.error) field.append(h("p", { class: "repo-error" }, run.error));
  return field;
}

/** @param {{cwd?: string, chain?: string, root?: string, changed?: () => void}} options */
export function worktreeSetsDialog({ cwd = "", chain = "", root = "", changed }) {
  let timer = 0, seq = 0, saving = false;
  const list = h("div", { class: "repo-content" });
  /** @type {any[]} */
  let shown = [];
  const status = h("p", { role: "status", class: "repo-message" }, root ? "Creating worktrees…" : "Checking worktrees…");
  const again = button({ label: "Refresh", size: "sm", variant: "ghost", onClick: () => void load() });
  const tools = h("div", { class: "repo-row" }, again);
  if (!chain && !root && !pageViewOnly()) {
    tools.prepend(button({ label: "Project repositories…", variant: "outline", size: "sm", writes: true, onClick: () => pickRepositories(cwd) }));
  }
  const d = dialog({
    title: root ? "Creating worktrees" : "Repository worktrees",
    body: h("div", { class: "repo-picker" }, root ? null : tools, status, list),
    wide: true, onClose: () => { seq++; clearTimeout(timer); },
  });

  /** @param {string} home @param {any} run @param {{title:string, words:string}} act */
  async function manage(home, run, act) {
    if (saving || pageViewOnly()) return;
    const description = run.phase === "applying" ? "Undo the interrupted apply. Files edited since it stopped will be left in place." : act.words;
    if (!await confirmDialog({ title: act.title + " “" + run.branch + "”?", description, confirmLabel: act.title })) return;
    if (saving || !d.el.isConnected || pageViewOnly()) return;
    saving = true;
    seq++;
    clearTimeout(timer);
    list.inert = true;
    status.textContent = act.title + "…";
    let error = "";
    try {
      await api("/git/worktree-sets", { method: "POST", body: { cwd: home, id: run.id, version: run.version, action: run.action } });
      changed?.();
    } catch (/** @type {any} */ e) {
      error = e.message || String(e);
    } finally {
      saving = false;
      list.inert = false;
    }
    if (d.el.isConnected) await load(true, error);
  }

  async function load(details = true, message = "") {
    if (saving || !d.el.isConnected) return;
    const mine = ++seq;
    clearTimeout(timer);
    const query = chain ? "chain=" + encodeURIComponent(chain) : "cwd=" + encodeURIComponent(cwd);
    try {
      const result = await api("/git/worktree-sets?" + query + (details && !root ? "&details=1" : ""));
      if (mine !== seq || !d.el.isConnected) return;
      const rows = result.sets.filter((/** @type {any} */ r) => !root || r.root === root);
      const busy = root || rows.some((/** @type {any} */ r) => r.busy);
      // Progress reads omit folder checks. Keep inspected rows and their keyboard focus
      // until the list changes or a checkout needs inspecting again.
      if (!root && !details) {
        if (!busy || rows.length !== shown.length || rows.some((/** @type {any} */ run, /** @type {number} */ i) =>
          run.id !== shown[i].id || run.busy !== shown[i].busy || (!run.busy && run.version !== shown[i].version))) return void load();
        for (const [i, run] of rows.entries()) {
          if (run.busy) list.children[i].replaceWith(progress(run));
        }
        timer = Number(setTimeout(() => void load(false), 800));
        return;
      }
      shown = rows;
      status.textContent = message || (rows.length ? "" : root ? "Preparing repositories…" : "No coordinated worktrees here.");
      list.replaceChildren();
      for (const run of rows) {
        const field = progress(run);
        const act = actions[/** @type {keyof typeof actions} */ (run.action)];
        if (!root && act && !run.busy && !pageViewOnly()) {
          field.append(h("div", {}, button({ label: act.title + "…", variant: "outline", size: "sm", writes: true,
            onClick: () => void manage(result.cwd, run, act) })));
          if (run.discardable) field.append(button({ label: "Discard…", variant: "outline", size: "sm", writes: true,
            onClick: () => void manage(result.cwd, { ...run, action: "discard" }, actions.discard) }));
        }
        list.append(field);
      }
      if (busy) timer = Number(setTimeout(() => void load(false), 800));
    } catch (/** @type {any} */ e) {
      if (mine === seq) status.textContent = e.message || String(e);
    }
  }
  void load();
  return d;
}

/** A quick start needs no extra request. Closing progress leaves the send running.
 * @template T @param {any} choice @param {Promise<T>} request */
export async function watchCheckout(choice, request) {
  if (!choice?.repositories || !choice.root) return request;
  const cwd = choice.folder, root = choice.root;
  /** @type {{dialog?: ReturnType<typeof worktreeSetsDialog>}} */
  const view = {};
  const timer = setTimeout(() => { view.dialog = worktreeSetsDialog({ cwd, root }); }, 500);
  try {
    return await request;
  } catch (/** @type {any} */ e) {
    view.dialog?.close();
    if (e.body?.setId) worktreeSetsDialog({ cwd });
    throw e;
  } finally {
    clearTimeout(timer);
    view.dialog?.close();
  }
}
