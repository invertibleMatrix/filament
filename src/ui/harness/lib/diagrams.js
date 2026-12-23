// @ts-check
// ```mermaid fences rendered as diagrams: the vendored single-file mermaid dist (MIT), loaded ONLY when a diagram
// actually appears — a chat without diagrams never loads the 3.5 MB —, in a frame that loads nothing from outside
// (lib/diagram-frame.js). A source mermaid cannot parse stays as its code block with the error said under it, never a blank box.
// The theme follows the page; a rendered diagram is cached by its source text.
import { prefs } from "../prefs.js";
import { h, setHtml } from "../../lib/dom.js";

/** @typedef {(id: string, src: string, look: string) => Promise<string>} Draw */
/** @type {Promise<Draw | null> | null} */
let drawing = null;
/** The frame's policy: this page's own scripts, a diagram's own styles, and nothing of any other address. */
const policy = () => `default-src 'none'; script-src ${location.origin}; style-src 'unsafe-inline'; img-src data:; font-src data:`;
const load = () =>
  (drawing ??= new Promise((done) => {
    const frame = document.createElement("iframe");
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    // As wide as the page, whose width some kinds of diagram take; never `display: none`, where nothing measures.
    frame.style.cssText = "position:fixed;left:-200vw;top:0;width:100vw;height:100vh;border:0;visibility:hidden;pointer-events:none";
    frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy()}"><body style="margin:0"><script type="module" src="${new URL("./diagram-frame.js", import.meta.url).href}"></script>`;
    frame.addEventListener("load", () => {
      const draw = /** @type {any} */ (frame.contentWindow)?.drawDiagram;
      if (!draw) {
        drawing = null;
        frame.remove();
      } else if (frame.contentDocument) frame.contentDocument.body.style.font = getComputedStyle(document.body).font; // what its lines are measured by
      done(draw || null);
    }, { once: true });
    document.body.append(frame);
  }));

const themeNow = () => (document.documentElement.classList.contains("theme-zai-light") ? "default" : "dark");

/** src → rendered svg (or an error string, distinguishable by the sentinel prefix), the one used longest ago first */
const cache = new Map();
/** The rendered diagrams kept hold at most this many characters, source and svg: past it the one used longest ago goes. */
export const KEPT_DIAGRAM_CHARS = 8_000_000;
let cachedChars = 0;
/** A diagram rendered (or failed) kept, the newest last, within the bound. @param {string} src @param {string} out */
const keep = (src, out) => {
  const was = cache.get(src);
  if (was !== undefined) {
    cache.delete(src);
    cachedChars -= src.length + was.length;
  }
  cache.set(src, out);
  cachedChars += src.length + out.length;
  for (const [k, v] of cache) {
    if (cachedChars <= KEPT_DIAGRAM_CHARS || cache.size === 1) break;
    cache.delete(k);
    cachedChars -= k.length + v.length;
  }
};
const ERR = "err:";

/**
 * Render every unrendered mermaid placeholder under `root`. Idempotent (`data-done`), source-cached.
 * @param {HTMLElement | Document} root
 */
export async function renderDiagrams(root) {
  const host = /** @type {any} */ (root);
  const targets = Array.from(host.querySelectorAll?.(".mermaid-block:not([data-done])") || []);
  if (!targets.length) return;
  const draw = await load();
  for (const el of targets) {
    el.setAttribute("data-done", "1");
    if (!draw) continue; // the source code block stays — the honest fallback
    const src = decodeURIComponent(el.getAttribute("data-src") || "");
    if (!src.trim()) continue;
    let out = cache.get(src);
    if (out === undefined) {
      try {
        out = await draw(`mmd-${Math.random().toString(36).slice(2, 8)}`, src, themeNow());
      } catch (/** @type {any} */ e) {
        out = ERR + String(e?.message || e).slice(0, 200);
      }
    }
    keep(src, out);
    if (out.startsWith(ERR)) {
      // h() sets the message as text — a mermaid error echoes source, so it never becomes markup.
      el.querySelector(".code-block")?.after(
        h("p", { class: "pane-note md-mermaid-err" }, `${out.slice(ERR.length)} — the diagram is shown as source above.`),
      );
      continue;
    }
    // securityLevel "strict" sanitizes the svg before it reaches the trusted sink.
    setHtml(el, `<div class="mermaid-svg">${out}</div>`);
  }
}

/** A theme switch re-renders every diagram on screen with the other palette. */
export function repaintDiagrams() {
  cache.clear();
  cachedChars = 0;
  document.querySelectorAll(".mermaid-block[data-done]").forEach((el) => el.removeAttribute("data-done"));
  document.querySelectorAll(".mermaid-block .mermaid-svg").forEach((el) => el.remove());
  renderDiagrams(document);
}

prefs.onChange((key) => {
  if (key === "theme") repaintDiagrams();
});
