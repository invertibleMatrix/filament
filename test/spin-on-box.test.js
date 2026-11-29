// @ts-check
// Nothing on the page animates an <svg> element forever (the performance pass of 11-29). Chromium cannot hand an
// animation on an svg element to the compositor, so while one runs the page is restyled every frame: perf-drive's busy
// blame read one turning icon at 10.9% of the page's CPU alone, the same turn on the HTML box around it at 0.6%. A
// spinner turns the box its icon fills (harness.css, by `@keyframes spin`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const UI = fileURLToPath(new URL("../src/ui/", import.meta.url));
/** SVG's own elements, as a selector names them. */
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "use", "text", "tspan", "symbol"]);

/** The page's own stylesheets under `dir`; vendored ones are their makers'. @param {string} dir @returns {string[]} */
function sheets(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "vendor" ? [] : sheets(join(dir, e.name))) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
}

/** `s` split where `at` holds outside parentheses and brackets. @param {string} s @param {(c: string) => boolean} at */
function splitTop(s, at) {
  /** @type {string[]} */
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (!depth && at(c)) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from));
  return out.map((p) => p.trim()).filter(Boolean);
}

/**
 * A stylesheet's style rules, those inside @media, @supports, @container and @layer too; @keyframes' steps are no rules
 * of an element. A rule nested in another's body is refused: this reader does not know nesting.
 * @param {string} css @returns {{ selector: string, body: string }[]}
 */
function rules(css) {
  /** @type {{ selector: string, body: string }[]} */
  const out = [];
  /** @param {string} s */
  const walk = (s) => {
    let i = 0;
    for (let open = s.indexOf("{", i); open >= 0; open = s.indexOf("{", i)) {
      let depth = 1, j = open + 1;
      for (; j < s.length && depth; j++) depth += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
      const head = s.slice(i, open).split(";").at(-1)?.trim() || "";
      const body = s.slice(open + 1, j - 1);
      if (/^@(media|supports|container|layer)\b/.test(head)) walk(body);
      else if (!head.startsWith("@")) {
        assert.ok(!body.includes("{"), `a rule nested in "${head}": teach this reader nesting`);
        out.push({ selector: head, body });
      }
      i = j;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  return out;
}

/** Whether a rule's declarations run an animation forever. @param {string} body */
const forever = (body) => splitTop(body, (c) => c === ";").some((d) => {
  const [prop, ...rest] = d.split(":");
  const value = rest.join(":").trim();
  const name = prop.trim().toLowerCase();
  return (name === "animation" || name === "animation-iteration-count") && /\binfinite\b/.test(value);
});

/**
 * Whether the element a selector picks is one of SVG's: its last compound's type, or an argument of its :is(),
 * :where() or :matches() that picks one.
 * @param {string} selector @returns {boolean}
 */
function picksSvg(selector) {
  const last = splitTop(selector, (c) => c === " " || c === ">" || c === "+" || c === "~").at(-1) || "";
  if (SVG_TAGS.has(/^[a-z][\w-]*/i.exec(last)?.[0]?.toLowerCase() || "")) return true;
  for (const m of last.matchAll(/:(?:is|where|matches)\(/g)) {
    let depth = 1, j = (m.index ?? 0) + m[0].length;
    const from = j;
    for (; j < last.length && depth; j++) depth += last[j] === "(" ? 1 : last[j] === ")" ? -1 : 0;
    if (splitTop(last.slice(from, j - 1), (c) => c === ",").some(picksSvg)) return true;
  }
  return false;
}

/** The rules of `css` that animate an svg element forever, by their selectors. @param {string} css */
const svgForever = (css) => rules(css).filter((r) => forever(r.body)).flatMap((r) => splitTop(r.selector, (c) => c === ",").filter(picksSvg));

test("the reader finds a forever animation on an svg element, however the selector reaches it (fails before: no — it is new)", () => {
  assert.deepEqual(svgForever(".live-spin svg { width: 16px; animation: spin 1s linear infinite; }"), [".live-spin svg"]);
  assert.deepEqual(svgForever("@media (min-width: 1px) { .a > path { animation-iteration-count: infinite; } }"), [".a > path"]);
  assert.deepEqual(svgForever(".a, :is(.b svg, .c) { animation: x 1s infinite; }"), [":is(.b svg, .c)"]);
  assert.deepEqual(svgForever(".live-spin { animation: spin 1s linear infinite; } .live-spin svg { width: 16px; }"), []);
  assert.deepEqual(svgForever(".a svg { animation: none; } .b svg { animation: tick 520ms both; }"), []);
  assert.deepEqual(svgForever("@keyframes spin { to { transform: rotate(360deg); } } .svg-ish { animation: spin 1s infinite; }"), []);
  assert.throws(() => rules(".a { .b svg { animation: spin 1s infinite; } }"), /nesting/);
});

test("no stylesheet of the page's turns or breathes an svg element forever: a spinner turns the box its icon fills (fails before: yes — `.live-spin svg`, `.turn-live-spin svg`, `.tg-mark… svg` and ten more, in five sheets)", () => {
  const found = sheets(UI).flatMap((f) => svgForever(readFileSync(f, "utf8")).map((s) => `${relative(UI, f).replaceAll("\\", "/")}: ${s}`));
  assert.deepEqual(found, []);
});
