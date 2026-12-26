// @ts-check
// The app's program as one text, for a test that reads what it says: app.js with each of its parts (harness/app/*.js)
// written in at the line that makes it, as if it stood there.
import { readFileSync } from "node:fs";

/** @param {string} path */
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** One part's imports, and its own code: what `createX(page)` holds, at app.js's own indent, a name of the page's by itself. @param {string} name */
function partOf(name) {
  // A path is said as app.js says it.
  const text = read(`src/ui/harness/app/${name}.js`).replace(/(\bfrom |\bimport\()"\.\.\//g, '$1"./');
  const [head, body] = text.split(/^export function \w+\(page\) \{\n/m);
  const inner = body.replace(/^ {2}const \{[^}]*\} = page;\n\n?/, "").replace(/(\n {2}return \{[^}]*\};)?\n\}\n$/, "\n");
  return { imports: head.match(/^import .*;$/gm)?.join("\n") ?? "", code: inner.replace(/^ {2}/gm, "").replaceAll(/\bpage\.(?=\w)/g, "") };
}

/** @returns {string} */
export function appSource() {
  let text = read("src/ui/harness/app.js");
  for (const [line, make, name] of [...text.matchAll(/^import \{ (\w+) \} from "\.\/app\/([\w-]+)\.js";$/gm)]) {
    const part = partOf(name);
    text = text.replace(line, () => part.imports).replace(new RegExp(`^(const \\{[^}]*\\} = )?${make}\\(page\\);\\n`, "m"), () => part.code);
  }
  return text;
}

/** The page's own sheet and its parts, in the order the page links them. */
const SHEETS = Object.freeze(["src/ui/harness.css", "src/ui/harness/css/shell.css", "src/ui/harness/css/conversation.css", "src/ui/harness/css/composer.css", "src/ui/harness/css/overlays.css", "src/ui/harness/css/rows.css", "src/ui/harness/css/glass.css"]);
/** The page's own sheet as one text. @returns {string} */
export const harnessCss = () => SHEETS.map(read).join("\n");
/** Their links, for a page a test makes. */
export const HARNESS_SHEETS = SHEETS.map((f) => `<link rel="stylesheet" href="/${f.slice(4)}">`).join("");
