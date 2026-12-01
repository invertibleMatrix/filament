// @ts-check
// The page's one way onto the clipboard, and the one place that touches `navigator.clipboard`: `copyText` puts text
// there and always says how it went — the pressed icon button shows a check for a moment, any other copy a toast that
// names what was copied (never the text: a key or a secret stays off the screen), and a copy that did not happen a
// toast that says why. Where the browser gives the page no clipboard (a page served over plain http to another
// computer) or refuses it, the text is copied through a selection of its own, as a press of Ctrl+C copies.
// `clipboardText` reads it back, for the terminal's paste.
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
  const why = await written(String(text ?? ""));
  if (why) {
    toast(`Could not copy ${what}: ${why}${instead ? `. ${raised(instead)}` : ""}`, "err");
    return false;
  }
  if (el) showCheck(el);
  if (!el || next) toast(`Copied ${what}${next ? `: ${next}` : ""}`);
  return true;
}

/** The clipboard's text, for the terminal's paste; "" where the browser lets the page read none. @returns {Promise<string>} */
export async function clipboardText() {
  try {
    return String((await globalThis.navigator?.clipboard?.readText?.()) ?? "");
  } catch {
    return "";
  }
}

/** `text` put on the clipboard: "" once it is there, else why not, in words. @param {string} text @returns {Promise<string>} */
async function written(text) {
  if (!text) return "it is empty";
  const board = globalThis.navigator?.clipboard;
  /** @type {any} */
  let refused = null;
  if (typeof board?.writeText === "function") {
    try {
      await board.writeText(text);
      return "";
    } catch (e) {
      refused = e || new Error("the browser did not say why");
    }
  }
  if (bySelection(text)) return "";
  if (refused) return refusedWords(refused);
  return globalThis.isSecureContext === false
    ? "the browser lets a page copy only over https or on this computer, and this one is open over plain http"
    : "this browser gives the page no clipboard";
}

/** Why the browser refused a copy, in words. @param {any} e */
function refusedWords(e) {
  if (e?.name === "NotAllowedError") {
    return globalThis.document?.hasFocus?.() === false ? "the page was not in focus: click in it and try again" : "the browser did not allow it";
  }
  return String(e?.message || e).replace(/\.$/, "");
}

/**
 * The text selected in a field of its own and copied as a press of Ctrl+C copies, then the person's own selection and
 * focus put back; browsers allow this on a press where they give the page no clipboard. @param {string} text
 * @returns {boolean} whether the browser copied it
 */
function bySelection(text) {
  const doc = globalThis.document;
  if (typeof doc?.execCommand !== "function" || !doc.body) return false;
  const focused = /** @type {HTMLElement | null} */ (doc.activeElement);
  const sel = doc.getSelection?.() || null;
  const ranges = sel ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)) : [];
  const field = /** @type {HTMLTextAreaElement} */ (doc.createElement("textarea"));
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.style.cssText = "position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none";
  doc.body.append(field);
  let ok = false;
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    ok = doc.execCommand("copy");
  } catch {
    // Refused by the browser: said as not copied.
  } finally {
    field.remove();
    if (sel) {
      sel.removeAllRanges();
      for (const r of ranges) sel.addRange(r);
    }
    if (typeof focused?.focus === "function") focused.focus({ preventScroll: true });
  }
  return ok;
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
