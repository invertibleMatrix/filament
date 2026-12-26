// @ts-check
// The app's program as one text, for a test that reads what it says: app.js with each of its parts (harness/app/*.js)
// written in at the line that makes it, as if it stood there.
import { readFileSync } from "node:fs";

const HARNESS = new URL("../../src/ui/harness/", import.meta.url);

/** One part's imports, and its own code: what `createX(page)` holds, at app.js's own indent, a name of the page's by itself. @param {string} name */
function partOf(name) {
  // A path is said as app.js says it.
  const text = readFileSync(new URL(`app/${name}.js`, HARNESS), "utf8").replace(/(\bfrom |\bimport\()"\.\.\//g, '$1"./');
  const [head, body] = text.split(/^export function \w+\(page\) \{\n/m);
  const inner = body.replace(/^ {2}const \{[^}]*\} = page;\n\n?/, "").replace(/(\n {2}return \{[^}]*\};)?\n\}\n$/, "\n");
  return { imports: head.match(/^import .*;$/gm)?.join("\n") ?? "", code: inner.replace(/^ {2}/gm, "").replaceAll(/\bpage\.(?=\w)/g, "") };
}

/** @returns {string} */
export function appSource() {
  let text = readFileSync(new URL("app.js", HARNESS), "utf8");
  for (const [line, make, name] of [...text.matchAll(/^import \{ (\w+) \} from "\.\/app\/([\w-]+)\.js";$/gm)]) {
    const part = partOf(name);
    text = text.replace(line, () => part.imports).replace(new RegExp(`^(const \\{[^}]*\\} = )?${make}\\(page\\);\\n`, "m"), () => part.code);
  }
  return text;
}

/** The page's own sheets after harness.css, in the order it links them. */
const PARTS = Object.freeze(["shell", "conversation", "composer", "overlays", "rows", "glass"]);
/** The page's own sheet as one text: harness.css and its parts (harness/css/*.css), in the order the page links them. @returns {string} */
export const harnessCss = () => [new URL("../harness.css", HARNESS), ...PARTS.map((n) => new URL(`css/${n}.css`, HARNESS))].map((f) => readFileSync(f, "utf8")).join("\n");
/** Their links, for a page a test makes. */
export const HARNESS_SHEETS = ["harness.css", ...PARTS.map((n) => `harness/css/${n}.css`)].map((f) => `<link rel="stylesheet" href="/ui/${f}">`).join("");
