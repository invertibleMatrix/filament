// @ts-check
// The harness's way of saying how a copy went, over the pages' one clipboard module (ui/lib/clipboard.js, the copy
// itself, with its fallback and its reasons): `copyText` copies and always says how it went — the pressed icon button
// shows a check for a moment, any other copy a toast that names what was copied (never the text: a key or a secret
// stays off the screen), and a copy that did not happen a toast that says why.
import { putOnClipboard } from "../../lib/clipboard.js";
import { setHtml } from "../../lib/dom.js";
import { ICONS } from "./icons.js";
import { toast } from "./ui.js";

/** How a copy is said (`copyText`). @typedef {{ what: string, el?: Element | null, next?: string, instead?: string }} CopyHow */
/** What a part that copies is built with: `copyText`, or a test's stand-in, whose answer nothing reads. @typedef {(text: string, how: CopyHow) => Promise<unknown>} Copier */

/** How long a pressed icon button shows its check. */
export const CHECK_MS = 1200;

/** What each button showing its check held before, and the clock that puts it back. @type {WeakMap<Element, { kids: Node[], timer: ReturnType<typeof setTimeout> }>} */
const checked = new WeakMap();

/** A sentence's first letter raised: "the path" → "The path". @param {string} s */
const raised = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * Text onto the clipboard, saying how it went; never throws.
 * `what`: what is copied, as a sentence names it ("the session ID", "the path"), which the toasts say.
 * `el`: the icon button pressed — copied, it shows a check for a moment in place of the toast.
 * `next`: what to do with it, said after "Copied …" ("run it in a terminal"), in a toast even where `el` shows the check.
 * `instead`: what to do where it was not copied, said after why ("select it instead").
 * @param {string} text @param {CopyHow} how
 * @returns {Promise<boolean>} whether it is on the clipboard
 */
export async function copyText(text, { what, el = null, next = "", instead = "" }) {
  const why = await putOnClipboard(String(text ?? ""));
  if (why) {
    toast(`Could not copy ${what}: ${why}${instead ? `. ${raised(instead)}` : ""}`, "err");
    return false;
  }
  if (el) showCheck(el);
  if (!el || next) toast(`Copied ${what}${next ? `: ${next}` : ""}`);
  return true;
}

/**
 * The pressed button shows a check, then what it held before, the same nodes; pressed again meanwhile, the check stands
 * longer. A draw in place over the button meanwhile (dom.js `morph`) puts its own icon back at once. @param {Element} el
 */
function showCheck(el) {
  const was = checked.get(el);
  if (was) clearTimeout(was.timer);
  const kids = was ? was.kids : Array.from(el.childNodes);
  setHtml(/** @type {HTMLElement} */ (el), ICONS.check);
  el.classList.add("copied");
  const timer = setTimeout(() => {
    checked.delete(el);
    el.classList.remove("copied");
    el.replaceChildren(...kids);
  }, CHECK_MS);
  checked.set(el, { kids, timer });
}
