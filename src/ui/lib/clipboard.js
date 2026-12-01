// @ts-check
// The browser's clipboard for every page Filament serves — the harness, the console and its own artifact pages — and
// the one module of them that touches it; each page says on top, in its own way, how a copy went. `putOnClipboard`
// puts text there and answers why not where it could not, in words; where the browser gives the page no clipboard (a
// page served over plain http to another computer) or refuses it, the text is copied through a selection of its own,
// as a press of Ctrl+C copies. `clipboardText` reads it back, for a terminal's paste. An artifact page's download joins
// this file into its one script (core/artifacts.js `TYPE_MODULES`), so it imports nothing, reads the page only when
// called, and its names are its own.

/**
 * `text` put on the clipboard; never throws. @param {string} text
 * @returns {Promise<string>} "" once it is there, else why not, as a sentence goes on after "Could not copy it: "
 */
export async function putOnClipboard(text) {
  const t = String(text ?? "");
  if (!t) return "it is empty";
  const board = globalThis.navigator?.clipboard;
  /** @type {any} */
  let refused = null;
  if (typeof board?.writeText === "function") {
    try {
      await board.writeText(t);
      return "";
    } catch (e) {
      refused = e || new Error("the browser did not say why");
    }
  }
  if (copyBySelection(t)) return "";
  if (refused) return refusalWords(refused);
  return globalThis.isSecureContext === false
    ? "the browser lets a page copy only over https or on this computer, and this one is open over plain http"
    : "this browser gives the page no clipboard";
}

/** The clipboard's text, for a terminal's paste; "" where the browser lets the page read none. @returns {Promise<string>} */
export async function clipboardText() {
  try {
    return String((await globalThis.navigator?.clipboard?.readText?.()) ?? "");
  } catch {
    return "";
  }
}

/** Why the browser refused a copy, in words. @param {any} e */
function refusalWords(e) {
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
function copyBySelection(text) {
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
