// @ts-check
// Rename… of a chat's row in the left bar: its name asked for, and written where the chat is.
import { h } from "../lib/dom.js";
import { dialog } from "./lib/ui.js";

/**
 * @param {string} name  as the bar names it now, "" for none
 * @param {(title: string) => Promise<unknown>} save  the new name written; one that fails is said, the dialog left open
 * @param {(words: string) => void} fail
 */
export function renameDialog(name, save, fail) {
  const input = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input", type: "text", value: name, placeholder: "the chat's name" }));
  const commit = async () => {
    const title = input.value.trim();
    if (!title || title === name) return d.close();
    try {
      await save(title);
      d.close();
    } catch (e) {
      fail(String(/** @type {any} */ (e)?.message || e));
    }
  };
  const d = dialog({
    title: "Rename chat",
    body: h("div", { class: "flex flex-col gap-2" }, input),
    actions: [
      { label: "Cancel", variant: "outline", onClick: () => d.close() },
      { label: "Rename", onClick: () => void commit() },
    ],
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    }
  });
  input.focus();
}
