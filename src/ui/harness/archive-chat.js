// @ts-check
// Archive, as the left bar's chat menu and the header's offer it (the owner's design of 11-30, "Left bar, limits and
// threads", screen 8): a chat whose agent started threads asks first whether they go with it — Only this chat, or
// Archive all — in the words lib/thread-archive.js gives; a chat with none archives at once, with no dialog. The
// server archives each and puts away the folder Filament made for each thread, its branch kept
// (POST /sessions/:id/archive); the toast says what stayed.
import { h } from "../lib/dom.js";
import { api } from "./lib/api.js";
import { dialog } from "./lib/ui.js";
import { archiveAsk, archivedWords } from "./lib/thread-archive.js";

/**
 * The person's choice on the dialog: true for Archive all, false for Only this chat, null where they closed it.
 * @param {NonNullable<ReturnType<typeof archiveAsk>>} ask @returns {Promise<boolean | null>}
 */
function chooseThreads(ask) {
  return new Promise((resolve) => {
    let done = false;
    /** @param {boolean} all */
    const pick = (all) => {
      done = true;
      d.close(true);
      resolve(all);
    };
    const d = dialog({
      title: ask.title,
      description: ask.text,
      body: ask.kept.length ? h("div", { class: "archive-kept" }, ...ask.kept.map((k) => h("p", { class: "zc-dialog-desc" }, k))) : null,
      actions: [
        { label: ask.only, variant: "outline", onClick: () => pick(false) },
        { label: ask.all, variant: "default", onClick: () => pick(true) },
      ],
      onClose: () => {
        if (!done) resolve(null);
      },
    });
  });
}

/**
 * Archive a chat, asking first where it has threads. → whether it was archived; a failure is toasted, as the menus did.
 * @param {{ id: string, name: string }} chat  `name`: as the left bar names it
 * @param {(text: string, kind?: string) => void} toast
 * @returns {Promise<boolean>}
 */
export async function archiveChat(chat, toast) {
  const at = `/sessions/${encodeURIComponent(chat.id)}/archive`;
  try {
    const plan = await api(at);
    const ask = archiveAsk(chat.name, plan);
    const threads = ask ? await chooseThreads(ask) : false;
    if (threads === null) return false;
    const done = await api(at, { method: "POST", body: { threads } });
    toast(archivedWords(done, plan));
    return true;
  } catch (e) {
    toast(String(/** @type {any} */ (e)?.message || e), "err");
    return false;
  }
}
