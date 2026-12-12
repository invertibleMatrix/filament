// @ts-check
// Only a Save updates the project. A chat takes a separate selection of its verified members.
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { browseFolder } from "./folder-browse.js";
import { button, dialog } from "./ui.js";

/** @typedef {{revision: string, ids: string[], bases: Record<string, string>}} Repositories */

/** @param {string} cwd
 * @param {{selected?: Repositories, choose?: (selection: Repositories) => void, saved?: () => void}} [options] */
export function pickRepositories(cwd, { selected, choose, saved } = {}) {
  const content = h("div", { class: "repo-content" });
  const message = h("p", { class: "repo-message", role: "status" });
  const body = h("div", { class: "repo-picker" }, h("p", { class: "repo-path" }, cwd), content, message);
  const d = dialog({
    title: choose ? "Work in multiple repositories" : "Project repositories",
    description: "Save the folders this project uses. Removing a folder from the list leaves its files and existing chats in place.",
    body, wide: true, cls: "repo-manager",
    actions: [
      { label: "Cancel", variant: "ghost", onClick: () => d.close() },
      { label: "Save project list", variant: choose ? "outline" : "default", onClick: () => void save() },
      ...(choose ? [{ label: "Use for this chat", onClick: () => {
        const ids = members.filter((m) => picks.has(m.id) && !m.error).map((m) => m.id);
        if (dirty || !ids.length) return;
        d.close();
        choose({ revision, ids, bases: Object.fromEntries(ids.filter((id) => bases[id]).map((id) => [id, bases[id]])) });
      } }] : []),
    ],
  });
  const [, saveButton, use] = Array.from(/** @type {NodeListOf<HTMLButtonElement>} */ (d.el.querySelectorAll(".zc-dialog-foot button")));
  let revision = "", dirty = false;
  /** @type {any[]} */
  let members = [], suggestions = [];
  /** @type {Set<string>} */
  let folders = new Set(), excluded = new Set();
  const picks = new Set(selected?.ids);
  const bases = { ...selected?.bases };
  const input = /** @type {HTMLInputElement} */ (h("input", { class: "repo-input", type: "text", placeholder: "Full path to a repository", "aria-label": "Repository folder" }));
  const browse = h("div", { class: "hidden" });
  const warn = (/** @type {string} */ text) => { message.textContent = text; };

  function update() {
    saveButton.disabled = !dirty;
    if (use) use.disabled = dirty || !members.some((m) => !m.error && picks.has(m.id));
  }

  /** @param {string} folder @param {"add"|"remove"|"hide"|"show"} action */
  function change(folder, action) {
    if (!folder) return warn("Enter the full path to a repository.");
    if (action === "add") {
      folders.add(folder);
      excluded.delete(folder);
      input.value = "";
    } else if (action === "remove") folders.delete(folder);
    else if (action === "hide") excluded.add(folder);
    else excluded.delete(folder);
    dirty = true;
    draw();
    warn("Save the project list to check these folders.");
    saveButton.focus();
  }

  /** @param {string} label @param {() => void} onClick */
  const actionButton = (label, onClick) => button({ label, onClick, size: "sm", variant: "ghost" });
  function draw() {
    content.replaceChildren(h("strong", {}, choose ? "Include in this chat" : "In this project"));
    if (!folders.size) content.append(h("p", {}, "Add a suggested folder or browse for one."));
    for (const folder of folders) {
      const m = members.find((m) => m.folder === folder);
      const row = h("div", { class: "repo-row" });
      const label = h("label", { class: "repo-path" }, folder);
      if (choose && m) {
        const tick = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
        tick.disabled = !!m.error;
        tick.checked = !m.error && picks.has(m.id);
        label.prepend(tick);
        const base = /** @type {HTMLSelectElement} */ (h("select", { "aria-label": "Base branch for " + folder },
          h("option", { value: "" }, "Current commit · " + (m.current || m.head?.slice(0, 8) || "unavailable")),
          ...(m.branches || []).map((/** @type {string} */ name) => h("option", { value: name }, name))));
        base.value = bases[m.id] || "";
        base.disabled = !tick.checked;
        base.addEventListener("change", () => { bases[m.id] = base.value; });
        tick.addEventListener("change", () => {
          if (tick.checked) picks.add(m.id);
          else picks.delete(m.id);
          base.disabled = !tick.checked;
          update();
        });
        row.append(label, base);
      } else row.append(label);
      row.append(actionButton("Remove", () => change(folder, "remove")));
      if (m?.error) row.append(h("span", { class: "repo-error" }, m.error));
      content.append(row);
    }
    content.append(h("div", { class: "repo-row" }, input,
      actionButton("Browse…", () => void browseFolder(input, browse, warn)),
      actionButton("Add", () => change(input.value.trim(), "add"))), browse);
    const available = suggestions.filter((s) => !folders.has(s.folder) && !excluded.has(s.folder));
    if (available.length) content.append(h("strong", {}, "Suggestions"));
    for (const { folder, workspace } of available) {
      content.append(h("div", { class: "repo-row" },
        h("span", { class: "repo-path" }, folder, workspace ? h("small", {}, "Suggested by " + workspace) : null),
        actionButton("Add", () => change(folder, "add")), actionButton("Hide", () => change(folder, "hide"))));
    }
    if (excluded.size) content.append(h("details", {}, h("summary", {}, "Hidden suggestions (" + excluded.size + ")"),
      ...[...excluded].map((folder) => h("div", { class: "repo-row" }, h("span", { class: "repo-path" }, folder),
        actionButton("Show", () => change(folder, "show"))))));
    update();
  }

  async function load() {
    saveButton.disabled = true;
    if (use) use.disabled = true;
    content.replaceChildren();
    warn("Checking repositories…");
    try {
      const data = await api("/git/repositories?details=1&cwd=" + encodeURIComponent(cwd));
      if (!d.el.isConnected) return;
      revision = data.revision;
      folders = new Set(data.members.map((/** @type {any} */ m) => m.folder));
      excluded = new Set(data.excluded);
      suggestions = data.suggestions;
      const warnings = [...data.warnings];
      if (data.truncated) warnings.push("Only some suggestions are shown. You can add another folder by path.");
      for (const m of data.members) {
        if (m.error) picks.delete(m.id);
        else if (bases[m.id] && !m.branches.includes(bases[m.id])) {
          warnings.push("Choose a new base for " + m.folder + ". The previous branch is missing.");
          picks.delete(m.id);
          delete bases[m.id];
        } else if (!selected && !members.some((old) => old.id === m.id)) picks.add(m.id);
      }
      members = data.members;
      dirty = false;
      draw();
      warn(warnings.join(" "));
    } catch (/** @type {any} */ e) {
      warn(e.message);
      content.replaceChildren(actionButton("Try again", () => void load()));
    }
  }

  async function save() {
    if (!dirty || saveButton.disabled) return;
    saveButton.disabled = true;
    content.inert = true;
    warn("Saving repositories…");
    try {
      await api("/git/repositories", { method: "POST", body: { cwd, revision, folders: [...folders], excluded: [...excluded] } });
      saved?.();
      if (d.el.isConnected) await load();
    } catch (/** @type {any} */ e) {
      warn(e.message);
      update();
    } finally {
      content.inert = false;
    }
  }
  void load();
}
