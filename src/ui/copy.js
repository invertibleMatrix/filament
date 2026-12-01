// @ts-check
// Clipboard and secret-display widgets. Shared by Settings, Setup, Destinations.

import { putOnClipboard } from "./lib/clipboard.js";
import { h } from "./lib/dom.js";
import { ui } from "./runtime.js";

const COPY = {
  copy: "Copy",
  copied: "Copied",
  notCopied: "Could not copy",
  show: "Show the key",
  hide: "Hide the key",
};

/** Shell chrome. index.html carries the same words as a no-JS fallback; boot overwrites from here. */
export const CHROME = {
  connecting: "connecting…",
  unsaved: "Unsaved changes",
  discard: "Discard",
  discardTitle: "Throw away the unsaved edits and show the saved configuration again",
  save: "Save changes",
  saved: "Saved",
  appearance: "Appearance",
  collapseNav: "Collapse sidebar",
  expandNav: "Expand sidebar",
};

/**
 * A Copy button (ui/lib/clipboard.js): copied, it says so in place for a moment; not copied, a toast says why.
 * @param {string | (() => string)} text  what it copies, or what reads it at the press
 * @param {string} [label]
 */
export function copyBtn(text, label = COPY.copy) {
  return h(
    "button",
    {
      class: "sm ghost",
      title: "Copy to clipboard",
      onclick: async (/** @type {MouseEvent} */ e) => {
        const b = /** @type {HTMLElement} */ (e.currentTarget);
        const why = await putOnClipboard(typeof text === "function" ? text() : text);
        if (why) return void ui.toast(`${COPY.notCopied}: ${why}`, "err");
        b.textContent = COPY.copied;
        setTimeout(() => (b.textContent = label), 1200);
      },
    },
    label,
  );
}

/**
 * Text a command copies, with no button to show it (the palette's Copy base URL): a toast says it, naming what — never
 * the text, a key among them — or why it was not copied. @param {string} text @param {string} what  "base URL"
 */
export async function copySaid(text, what) {
  const why = await putOnClipboard(text);
  if (why) ui.toast(`${COPY.notCopied} ${what}: ${why}`, "err");
  else ui.toast(`${COPY.copied} ${what}`);
}

export function copyline(text, cls = "") {
  return h("span", { class: "copyline" }, h("code", { class: cls }, text), copyBtn(text));
}

function eyeIcon(open) {
  return h("span", {
    html: open
      ? '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z"/><circle cx="10" cy="10" r="2.4"/><path d="M4 16L16 4"/></svg>'
      : '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z"/><circle cx="10" cy="10" r="2.4"/></svg>',
  });
}

export function secretLine(text) {
  const { state } = ui;
  const t = String(text || "");
  const masked =
    t.length > 10 ? `${t.slice(0, 6)}${"•".repeat(Math.min(18, t.length - 6))}` : "•".repeat(Math.max(6, t.length));
  const code = h("code", { class: "secret" }, state.keyShown ? t : masked);
  const eye = h(
    "button",
    {
      class: "sm ghost eye-btn",
      title: state.keyShown ? COPY.hide : COPY.show,
      "aria-label": "show or hide the key",
      onclick: () => {
        state.keyShown = !state.keyShown;
        code.textContent = state.keyShown ? t : masked;
        eye.replaceChildren(eyeIcon(state.keyShown));
        eye.title = state.keyShown ? COPY.hide : COPY.show;
      },
    },
    eyeIcon(state.keyShown),
  );
  return h("span", { class: "copyline" }, code, eye, copyBtn(t));
}
