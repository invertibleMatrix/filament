// @ts-check
// Where a ```mermaid diagram is drawn (lib/diagrams.js): inside a frame of the page's own, out of sight, whose policy
// loads nothing but this file and mermaid. A diagram may name a picture or a stylesheet of another site, and mermaid
// fetches it as it draws: here it cannot, and one that would load it once shown is not handed over.
import { h } from "../../lib/dom.js";
import * as dist from "../vendor/mermaid/mermaid.mjs";

const mermaid = /** @type {any} */ (dist).default ?? dist;
/** What a diagram that loads something of another site is refused with. */
const FROM_OUTSIDE = "It loads something from another site";
/** A stylesheet's words that load from anywhere but the diagram itself, as the browser writes them back. */
const LOADS = /url\((?!\s*["']?\s*(?:#|data:|\)))|@import|image-set\((?!\s*(?:url\(\s*)?["']?data:)/i;
/** The elements that load what they name, and the attributes they name it by. */
const LOADERS = "img, image, feImage, use, source, video, audio, track, iframe, object, embed, link, script, input";
const NAMES = Object.freeze(["src", "href", "xlink:href", "srcset", "data", "poster"]);
/** The attributes read as a stylesheet's values. */
const STYLED = Object.freeze(["fill", "stroke", "filter", "mask", "clip-path", "cursor", "marker", "marker-start", "marker-mid", "marker-end", "background"]);

/** Whether what was drawn would load anything from outside itself. @param {Element} root */
function loadsOutside(root) {
  for (const el of /** @type {any} */ (root.querySelectorAll("*"))) {
    if (el.matches(LOADERS) && NAMES.some((n) => el.hasAttribute(n) && !/^\s*(?:#|data:|$)/i.test(el.getAttribute(n)))) return true;
    if (LOADS.test(el.style?.cssText || "")) return true;
    if (STYLED.some((n) => LOADS.test(el.getAttribute(n) || "") || /\\/.test(el.getAttribute(n) || ""))) return true;
    if (el.localName === "style" && [...(el.sheet?.cssRules || [])].some((r) => LOADS.test(r.cssText))) return true;
  }
  return false;
}

let theme = "";
/**
 * A diagram's svg. Throws the words mermaid refuses its source with, or that it loads from outside.
 * @param {string} id @param {string} src @param {string} look  mermaid's theme @returns {Promise<string>}
 */
async function draw(id, src, look) {
  if (look !== theme) mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: (theme = look) });
  /** @type {string} */
  let svg;
  try {
    svg = (await mermaid.render(id, src)).svg;
  } catch (/** @type {any} */ e) {
    // A picture this frame may not load is one it cannot decode.
    throw e?.name === "EncodingError" ? new Error(FROM_OUTSIDE) : e;
  }
  const shown = document.body.appendChild(h("div", { html: svg }));
  try {
    if (loadsOutside(shown)) throw new Error(FROM_OUTSIDE);
  } finally {
    shown.remove();
  }
  return svg;
}
/** @type {any} */ (globalThis).drawDiagram = draw;
