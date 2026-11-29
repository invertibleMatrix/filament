// @ts-check
// What moves forever on the page changes at most 30 times a second, and never moves an <svg> element itself (the
// performance pass of 11-29; harness.css says why, by `@keyframes spin`). A smooth loop has the window draw every frame
// its screen shows — 120 a second on a 120 Hz screen — and every loop on screen shares those frames, so one smooth loop
// costs what all of them do: a bare Electron page read one 14 px spinner at 7% of the GPU process's core smooth, 3%
// stepped to 30. An animation on an svg element is the page's own work each frame: perf-drive read one turning icon at
// 18.4% of the page's CPU, the same turn on its HTML box at 1.3%.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const UI = fileURLToPath(new URL("../src/ui/", import.meta.url));
/** SVG's own elements, as a selector names them. */
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "use", "text", "tspan", "symbol"]);
/** The most a forever animation may change in a second. */
const MOST_A_SECOND = 30;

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

/** The blocks of `s` at its top level: each one's head and body. @param {string} s */
function blocks(s) {
  /** @type {{ head: string, body: string }[]} */
  const out = [];
  let i = 0;
  for (let open = s.indexOf("{", i); open >= 0; open = s.indexOf("{", i)) {
    let depth = 1, j = open + 1;
    for (; j < s.length && depth; j++) depth += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
    out.push({ head: s.slice(i, open).split(";").at(-1)?.trim() || "", body: s.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

/**
 * A stylesheet read for its motion: its style rules, those inside @media, @supports, @container and @layer too, and its
 * keyframes by name, each with its stops' offsets (0 to 1) and declarations. A rule nested in another's body is refused:
 * this reader does not know nesting.
 * @param {string} css
 */
function read(css) {
  /** @type {{ selector: string, body: string }[]} */
  const rules = [];
  /** @type {Map<string, { at: number[], decls: string }[]>} */
  const keyframes = new Map();
  /** @param {string} s */
  const walk = (s) => {
    for (const { head, body } of blocks(s)) {
      const kf = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(head);
      if (kf) keyframes.set(kf[1], blocks(body).map((b) => ({
        at: splitTop(b.head, (c) => c === ",").map((o) => (o === "from" ? 0 : o === "to" ? 1 : parseFloat(o) / 100)),
        decls: b.body.replace(/\s+/g, " ").trim(),
      })));
      else if (/^@(media|supports|container|layer)\b/.test(head)) walk(body);
      else if (!head.startsWith("@")) {
        assert.ok(!body.includes("{"), `a rule nested in "${head}": teach this reader nesting`);
        rules.push({ selector: head, body });
      }
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  return { rules, keyframes };
}

/** A rule's declarations, by property. @param {string} body @returns {[string, string][]} */
const declsOf = (body) => splitTop(body, (c) => c === ";").map((d) => {
  const [prop, ...rest] = d.split(":");
  return [prop.trim().toLowerCase(), rest.join(":").trim()];
});

/** The animations a rule's `animation` shorthand runs forever, each read whole. @param {string} body */
const foreverOf = (body) => declsOf(body).filter(([p]) => p === "animation").flatMap(([, v]) => splitTop(v, (c) => c === ","))
  .map((one) => splitTop(one, (c) => c === " "))
  .filter((tokens) => tokens.includes("infinite"))
  .map((tokens) => {
    const time = tokens.find((t) => /^[\d.]+m?s$/.test(t));
    const timing = tokens.find((t) => /^(steps\(|cubic-bezier\(|linear\(|linear$|ease|step-(start|end)$)/.test(t)) || "ease";
    const KEYWORDS = /^(infinite|normal|reverse|alternate(-reverse)?|none|forwards|backwards|both|running|paused)$/;
    const name = tokens.find((t) => t !== time && t !== timing && !KEYWORDS.test(t) && !/^[\d.]+(m?s)?$/.test(t));
    return { name: name || "", seconds: time ? parseFloat(time) / (time.endsWith("ms") ? 1000 : 1) : 0, timing };
  });

/** How many times a timing function changes its value across one span: steps' count, or every frame. @param {string} timing */
const changesOf = (timing) => {
  const steps = /^steps\(\s*(\d+)/.exec(timing);
  return steps ? Number(steps[1]) : timing === "step-start" || timing === "step-end" ? 1 : Infinity;
};

/**
 * The most an animation changes in a second: across each span between two of its stops whose values differ, its timing
 * function's changes over the span's time (a stop's own timing function runs its span). A span to or from a stop the
 * keyframes leave to the element changes as any other.
 * @param {{ name: string, seconds: number, timing: string }} a @param {Map<string, { at: number[], decls: string }[]>} keyframes
 */
function mostASecond(a, keyframes) {
  const stops = keyframes.get(a.name);
  assert.ok(stops, `no @keyframes ${a.name} in the page's own sheets`);
  assert.ok(a.seconds > 0, `${a.name} runs forever with no duration`);
  /** @type {Map<number, string>} */
  const at = new Map();
  for (const s of stops) for (const o of s.at) at.set(o, `${at.get(o) || ""}${s.decls}`);
  const offsets = [...new Set([0, 1, ...at.keys()])].sort((x, y) => x - y);
  let most = 0;
  for (let i = 1; i < offsets.length; i++) {
    const from = at.get(offsets[i - 1]), to = at.get(offsets[i]);
    if (from != null && from === to) continue;
    const own = from && /animation-timing-function\s*:\s*([^;]+)/.exec(from)?.[1].trim();
    most = Math.max(most, changesOf(own || a.timing) / ((offsets[i] - offsets[i - 1]) * a.seconds));
  }
  return most;
}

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

/**
 * What in `css` breaks the rule, with `keyframes` the page's: a forever animation on an svg element, by its selector; one
 * faster than 30 changes a second, by its selector and rate; and a forever loop or its timing set apart from its
 * `animation`, whose rate this reader cannot read.
 * @param {string} css @param {Map<string, { at: number[], decls: string }[]>} [keyframes]
 */
function breaches(css, keyframes) {
  const sheet = read(css);
  const known = new Map([...(keyframes || []), ...sheet.keyframes]);
  /** @type {string[]} */
  const out = [];
  for (const r of sheet.rules) {
    for (const [p, v] of declsOf(r.body)) {
      if ((p === "animation-iteration-count" && /\binfinite\b/.test(v)) || (p === "animation-timing-function" && !/^steps\(/.test(v))) out.push(`${r.selector}: ${p} apart from its animation`);
    }
    const forever = foreverOf(r.body);
    if (!forever.length) continue;
    for (const s of splitTop(r.selector, (c) => c === ",")) if (picksSvg(s)) out.push(`${s}: on an svg element`);
    for (const a of forever) {
      const most = mostASecond(a, known);
      if (most > MOST_A_SECOND + 1e-6) out.push(`${r.selector}: ${a.name} ${Number.isFinite(most) ? `${Math.round(most * 10) / 10} a second` : "every frame"}`);
    }
  }
  return out;
}

test("the reader finds what moves an svg forever, however the selector reaches it, and what changes faster than 30 a second (fails before: no — it is new)", () => {
  const spin = "@keyframes spin { to { transform: rotate(360deg); } } ";
  assert.deepEqual(breaches(spin + ".live-spin svg { width: 16px; animation: spin 1s steps(30) infinite; }"), [".live-spin svg: on an svg element"]);
  assert.deepEqual(breaches(spin + "@media (min-width: 1px) { .a > path { animation: spin 2s steps(10) infinite; } }"), [".a > path: on an svg element"]);
  assert.deepEqual(breaches(spin + ".a, :is(.b svg, .c) { animation: spin 1s steps(4) infinite; }"), [":is(.b svg, .c): on an svg element"]);
  assert.deepEqual(breaches(spin + ".a svg { animation: none; } .b svg { animation: spin 520ms both; } .svg-ish { animation: spin 1s steps(30) infinite; }"), []);
  // Smooth is every frame; steps count over each span between differing stops; a still span changes nothing.
  assert.deepEqual(breaches(spin + ".a { animation: spin 1s linear infinite; }"), [".a: spin every frame"]);
  assert.deepEqual(breaches(spin + ".a { animation: spin 1s steps(31) infinite; }"), [".a: spin 31 a second"]);
  assert.deepEqual(breaches(spin + ".a { animation: spin 1.1s steps(33) infinite; } .b { animation: spin 700ms steps(21) infinite; }"), []);
  const flow = "@keyframes flow { 0% { background-position: 100% 0; } 50%, 100% { background-position: 0% 0; } } ";
  assert.deepEqual(breaches(flow + ".a { animation: flow 4s steps(60) infinite; }"), []);
  assert.deepEqual(breaches(flow + ".a { animation: flow 2s steps(60) infinite; }"), [".a: flow 60 a second"]);
  const breathe = "@keyframes breathe { 25%, 75% { opacity: 0.7; } 50% { opacity: 0.4; } } ";
  assert.deepEqual(breaches(breathe + ".a { animation: breathe 1.6s steps(12) infinite; }"), []);
  assert.deepEqual(breaches(breathe + ".a { animation: breathe 1.6s ease-in-out infinite; }"), [".a: breathe every frame"]);
  // A loop written apart from its animation cannot be read for its rate.
  assert.deepEqual(breaches(spin + ".a { animation: spin 1s; animation-iteration-count: infinite; } .b { animation-timing-function: ease; }"),
    [".a: animation-iteration-count apart from its animation", ".b: animation-timing-function apart from its animation"]);
  assert.throws(() => read(".a { .b svg { animation: spin 1s infinite; } }"), /nesting/);
  assert.throws(() => breaches(".a { animation: gone 1s steps(2) infinite; }"), /no @keyframes gone/);
});

test("no stylesheet of the page's moves an svg element forever or changes anything faster than 30 times a second forever (fails before: yes — every spinner turned smooth, 13 of them its svg; the breathing dots, pulses and slides eased smooth)", () => {
  const files = sheets(UI);
  /** @type {Map<string, { at: number[], decls: string }[]>} */
  const keyframes = new Map();
  for (const f of files) for (const [name, stops] of read(readFileSync(f, "utf8")).keyframes) keyframes.set(name, stops);
  const found = files.flatMap((f) => breaches(readFileSync(f, "utf8"), keyframes).map((b) => `${relative(UI, f).replaceAll("\\", "/")}: ${b}`));
  assert.deepEqual(found, []);
});
