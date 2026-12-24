// @ts-check
// Archive, as the left bar's chat menu, the header's and the Threads pane's offer it (the owner's design of 11-30, "Left
// bar, limits and threads", screen 8): a chat whose agent started threads asks first whether they go with it — Only this
// chat, or Archive all — in the words lib/thread-archive.js gives; a chat with none archives at once, with no dialog.
// The server archives each and puts away the folder Filament made for each thread, its branch kept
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
 * A chat archived, asking first where threads it has are not archived yet: what archiving it would do read
 * (GET /sessions/:id/archive), the dialog where it names threads, then the archive itself (POST). → the server's
 * answer and the plan it was asked with, or null where the person closed the dialog; a refusal throws, in the server's
 * words.
 * @param {{ id: string, name: string }} chat  `name`: as the page names it
 * @param {(path: string, init?: any) => Promise<any>} [call]  the admin API: the page's, or a pane's own
 * @returns {Promise<{ done: any, plan: any } | null>}
 */
export async function archiveAsking(chat, call = api) {
  const at = `/sessions/${encodeURIComponent(chat.id)}/archive`;
  const plan = await call(at);
  const ask = archiveAsk(chat.name, plan);
  const threads = ask ? await chooseThreads(ask) : false;
  if (threads === null) return null;
  const done = await call(at, { method: "POST", body: { threads } });
  return { done, plan };
}

/**
 * Archive a chat, asking first where it has threads. → whether it was archived; a failure is toasted, as the menus did.
 * @param {{ id: string, name: string }} chat  `name`: as the left bar names it
 * @param {(text: string, kind?: string) => void} toast
 * @param {(path: string, init?: any) => Promise<any>} [call]  as `archiveAsking`'s
 * @returns {Promise<boolean>}
 */
export async function archiveChat(chat, toast, call) {
  try {
    const r = await archiveAsking(chat, call);
    if (!r) return false;
    toast(archivedWords(r.done, r.plan));
    return true;
  } catch (e) {
    toast(String(/** @type {any} */ (e)?.message || e), "err");
    return false;
  }
}
