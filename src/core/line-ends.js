// @ts-check
// A text's line ends as git has them on two machines. git keeps one form of a text and writes another, by the project's
// own words for the file (.gitattributes) and by the machine's settings: a file that goes from one to the other beside
// git, for nothing is committed of it yet or it comes home changed, is written as the git there would have written it.
// The rules are git's own (convert.c), told apart in `endsIn` and followed in `inEnds`.

/**
 * What a machine's git is told of line ends (adapters/git/line-ends.js). @typedef {{ platform: string, autocrlf: string | null, eol: string | null }} Machine
 * What the project says of a file, each word as git says it. @typedef {{ text?: string, crlf?: string, eol?: string, filter?: string, "working-tree-encoding"?: string }} Said
 * How a file's ends are written, and whether git looks first if it is a text at all (`auto`). @typedef {{ to: "crlf" | "lf", auto: boolean }} Ends
 * How a file goes from one machine to the other: as each writes it, null where one takes it as it is; `kept`: git keeps
 * it with CRLF in it. @typedef {{ from: Ends | null, to: Ends | null, kept?: boolean }} Rule
 */

/** @param {string | undefined} v @param {string[]} words */
const oneOf = (v, ...words) => (v && words.includes(v) ? v : null);
/** `core.autocrlf`, in one word. @param {Machine} m */
const autocrlf = ({ autocrlf: v }) => (v === "true" ? "true" : v?.toLowerCase() === "input" ? "input" : "false");
/** How a machine's git writes a text. @param {Machine} m @returns {"crlf" | "lf"} */
function endOf(m) {
  const auto = autocrlf(m);
  if (auto !== "false") return auto === "true" ? "crlf" : "lf";
  const own = m.eol?.toLowerCase();
  return own === "crlf" || own === "lf" ? own : m.platform === "win32" ? "crlf" : "lf";
}
/** Whether two machines' gits write every file the same. @param {Machine} a @param {Machine} b */
export const sameEnds = (a, b) => autocrlf(a) === autocrlf(b) && endOf(a) === endOf(b);

/** How a machine's git writes one file; null where it takes it as it is, or a filter's program has the say. @param {Machine} m @param {Said} said @returns {Ends | null} */
export function endsIn(m, said) {
  if ([said.filter, said["working-tree-encoding"]].some((v) => v && !oneOf(v, "unspecified", "unset"))) return null;
  const text = [said.text, said.crlf].map((v) => oneOf(v, "set", "unset", "auto", "input")).find(Boolean); // `crlf`: the older word for the same
  if (text === "unset") return null;
  const eol = /** @type {"crlf" | "lf" | null} */ (oneOf(said.eol, "crlf", "lf"));
  if (text === "auto") return { to: eol ?? endOf(m), auto: true };
  if (text || eol) return { to: eol ?? (text === "input" ? "lf" : endOf(m)), auto: false };
  const auto = autocrlf(m);
  return auto === "false" ? null : { to: auto === "true" ? "crlf" : "lf", auto: true };
}

const LF = 10;
const CR = 13;
/** What git counts in a file to tell a text by. @param {Uint8Array} b */
function counted(b) {
  let [crlf, lf, cr, plain, odd, nul] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === CR) {
      if (b[i + 1] === LF) {
        crlf++;
        i++;
      } else cr++;
    } else if (c === LF) lf++;
    else if (c === 127) odd++;
    else if (c < 32) {
      if (c === 8 || c === 9 || c === 12 || c === 27) plain++;
      else {
        if (!c) nul++;
        odd++;
      }
    } else plain++;
  }
  if (b.length && b[b.length - 1] === 26) odd--; // the mark old programs end a text with
  return { crlf, lf, cr, binary: cr > 0 || nul > 0 || plain >> 7 < odd };
}

/** A file's bytes with the line ends the other machine's git writes it with; null where they stay as they are. @param {Uint8Array} b @param {Rule} rule @returns {Buffer | null} */
export function inEnds(b, { from, to, kept = false }) {
  const n = counted(b);
  if (n.binary) return null; // whatever the project says: git keeps no other copy of one that is not in it yet
  // As git takes it in there…
  const strips = !!from && n.crlf > 0 && !(from.auto && kept);
  const [crlf, lf] = strips ? [0, n.lf + n.crlf] : [n.crlf, n.lf];
  // …and as git writes it here.
  const adds = to?.to === "crlf" && lf > 0 && !(to.auto && crlf > 0);
  if (!(strips || adds) || (strips && adds && !n.lf)) return null;
  const out = Buffer.allocUnsafe(b.length + (adds ? lf : 0) - (strips ? n.crlf : 0));
  let at = 0;
  for (let i = 0; i < b.length; i++) {
    const pair = b[i] === CR && b[i + 1] === LF;
    if (!pair && b[i] !== LF) {
      out[at++] = b[i];
      continue;
    }
    if (pair) i++;
    if (adds || (pair && !strips)) out[at++] = CR;
    out[at++] = LF;
  }
  return out;
}
