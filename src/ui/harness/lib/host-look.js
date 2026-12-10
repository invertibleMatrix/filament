// @ts-check
// The look an IDE's page wears (the JetBrains plugin's theme task, 12-10): the host's colours, its UI font and its
// editor's font, carried in the page's address as it opens (`?look=`, lib/host-profile.js, so the first paint wears
// them) and sent again as the IDE's theme changes — a `filamenthost` event the host dispatches on the window, its
// `detail.look`. Its colours stand in for the Zai sheet's own (harness.css) on the page's root, and what the sheet
// derives from them follows; a colour the host leaves out keeps Filament's. The desktop app and a browser send none and
// keep Filament's own look.
import { hintTheme, setHostSizes } from "../theme.js";
import { repaintFences } from "./highlighter.js";

/**
 * The host's colours by name: `background` the page and its side bars, `panel` the main frame (the IDE's editor),
 * `input` fields, cards and menus, `text` and `muted` words, `line` borders, `accent` links and the focus, `selection`
 * a chosen row, `error` and `warning`.
 */
export const LOOK_COLORS = Object.freeze(["background", "panel", "input", "text", "muted", "line", "accent", "selection", "error", "warning"]);

/** A font as a host names it: its family, its size in CSS px. @typedef {{ family: string, size: number }} LookFont */
/**
 * A look as the page takes it: dark or light, the colours it gives (#rrggbb, or #rrggbbaa), its UI font and its code
 * font, each null where it gives none fit.
 * @typedef {{ dark: boolean, colors: Record<string, string>, font: LookFont | null, code: LookFont | null }} HostLook
 */

/** A font's family a page may name in CSS: letters, digits, spaces and `.-_`, no quote; one the system names by a dot (macOS's own) is none. @param {unknown} f */
const familyOf = (f) => {
  const s = String(f ?? "").trim();
  return /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(s) ? s : "";
};

/** @param {unknown} raw @returns {LookFont | null} */
const fontOf = (raw) => {
  const o = /** @type {any} */ (raw);
  const family = familyOf(o?.family);
  const size = Math.round(Number(o?.size));
  return family || (size >= 8 && size <= 32) ? { family, size: size >= 8 && size <= 32 ? size : 0 } : null;
};

/**
 * A look as a host sends it, taken where it holds: colours that are no #rrggbb(aa), and fonts no CSS could name, left
 * out. Null for anything that is no object with a `dark` of its own.
 * @param {unknown} raw @returns {HostLook | null}
 */
export function lookOf(raw) {
  const o = /** @type {any} */ (raw);
  if (!o || typeof o !== "object" || typeof o.dark !== "boolean") return null;
  /** @type {Record<string, string>} */
  const colors = {};
  for (const name of LOOK_COLORS) {
    const c = String(o.colors?.[name] ?? "");
    if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(c)) colors[name] = c.toLowerCase();
  }
  return { dark: o.dark, colors, font: fontOf(o.font), code: fontOf(o.code) };
}

/** `c` at `p` percent over nothing, as the sheet's own quiet tones are made. @param {string} c @param {number} p */
const faint = (c, p) => `color-mix(in oklab, ${c} ${p}%, transparent)`;

/**
 * The sheet's tokens a look sets, each with its value: the colours it gives, the tones the sheet makes from words'
 * colour, and the fonts. Pure: the page's root wears them (`wearHostLook`).
 * @param {HostLook} look @returns {Record<string, string>}
 */
export function lookVars(look) {
  const c = look.colors;
  /** @type {Record<string, string>} */
  const v = {};
  /** @param {string[]} names @param {string | undefined} value */
  const set = (names, value) => {
    if (value) for (const n of names) v[n] = value;
  };
  set(["--color-background", "--color-window", "--color-sidebar", "--color-tab-active"], c.background);
  set(["--color-panel", "--color-header", "--color-tab", "--color-popover-header"], c.panel || c.background);
  set(["--color-input", "--color-card", "--color-popover", "--color-menu", "--color-background-win-alt", "--color-toast", "--color-tooltip"], c.input);
  if (c.text) {
    set(["--color-foreground", "--color-tooltip-foreground"], c.text);
    set(["--color-foreground-subtlest"], faint(c.text, 30));
    set(["--color-hover", "--color-surface"], faint(c.text, 6));
    set(["--color-surface-hover"], faint(c.text, 10));
  }
  set(["--color-foreground-subtle"], c.muted || (c.text && faint(c.text, 60)));
  set(["--color-border", "--color-glass-border"], c.line);
  if (c.line) set(["--color-border-hover"], c.text ? `color-mix(in oklab, ${c.line} 75%, ${c.text})` : c.line);
  set(["--color-sys-blue", "--color-sys-blue-text", "--color-icon-blue"], c.accent);
  set(["--color-selected", "--color-terminal-selection"], c.selection);
  set(["--color-destructive", "--color-sys-red", "--color-sys-red-text"], c.error);
  set(["--color-warning", "--color-sys-orange", "--color-sys-orange-text"], c.warning);
  if (look.font?.family) v["--font"] = `"${look.font.family}", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  if (look.code?.family) v["--mono"] = `"${look.code.family}", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  return v;
}

/** The tokens the page's root wears from its host, so a look sent again takes away what the last one set. @type {string[]} */
let worn = [];

/**
 * The page wears `look`: its tokens on the root, its dark or light as a look given (theme.js `hintTheme`, which keeps
 * no theme and hides the theme's switch: the IDE's own sets it), and its font sizes where the person set none here.
 * @param {HostLook} look @param {HTMLElement} [root]
 */
export function wearHostLook(look, root = document.documentElement) {
  const vars = lookVars(look);
  for (const n of worn) if (!(n in vars)) root.style.removeProperty(n);
  for (const [n, value] of Object.entries(vars)) root.style.setProperty(n, value);
  worn = Object.keys(vars);
  setHostSizes(look.font?.size || 0, look.code?.size || 0);
  hintTheme(look.dark ? "dark" : "light");
}

/**
 * The host's look worn from the page's address (`first`, lib/host-profile.js), and again each time the host sends
 * one — its theme, its fonts changed in the IDE —, the code fences coloured anew as a theme switch does.
 * @param {unknown} first  the address's look, as the profile read it
 */
export function watchHostLook(first) {
  const look = lookOf(first);
  if (look) wearHostLook(look);
  window.addEventListener("filamenthost", (e) => {
    const sent = lookOf(/** @type {any} */ (e)?.detail?.look);
    if (!sent) return;
    wearHostLook(sent);
    repaintFences();
  });
}
