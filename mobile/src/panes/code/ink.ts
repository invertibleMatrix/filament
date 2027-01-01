// A file's lines in color, as one reads code on a phone: words of the language, texts, numbers, notes. It knows no grammar,
// reads a line at a time and carries over only what stays open at a line's end, so thousands of lines cost a few
// milliseconds.
export type Ink = "" | "key" | "text" | "number" | "note" | "call" | "type";
export type Piece = { ink: Ink; text: string };

const KEYS = new Set(
  "abstract and as assert async await begin bool break case catch char class const continue crate debugger def default defer del delete do done double elif else end enum esac except export extends extern final finally fi float fn for foreach from func function global go goto if impl implements import in inline instanceof int interface internal is lambda let long loop match mod module mut namespace native new nonlocal not operator or override package pass private protected protocol pub public raise readonly ref register return self short signed sizeof static string struct super switch synchronized template then this throw throws trait try type typedef typeof union unless unsafe unsigned until use using val var virtual void volatile when where while with yield".split(" "),
);
const SQL = new Set("select insert update values into create table alter drop delete from where and or not null join left right inner outer on as group order by having limit set primary foreign key references index view case when then else end is in exists distinct union all begin commit".split(" "));
const VALUES = new Set(["true", "false", "null", "undefined", "nil", "None", "True", "False", "NaN", "Infinity"]);

const TEXTS = String.raw`"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)`;
const REST = String.raw`\b\d[\w.]*|[A-Za-z_$@][\w$]*`;
/** How a family of languages marks what is no code. `opens`: what may stay open at a line's end, and what ends it. */
type Family = { reads: RegExp; notes: readonly string[]; opens: Readonly<Record<string, string>>; sql?: boolean };
const family = (note: string, notes: readonly string[], opens: Record<string, string> = {}, more = ""): Family =>
  ({ reads: new RegExp([note, more, TEXTS, REST].filter(Boolean).join("|"), "g"), notes, opens });
const SLASHES = family(String.raw`\/\/.*|\/\*.*?(?:\*\/|$)`, ["//", "/*"], { "/*": "*/", "`": "`" }, "`(?:\\\\.|[^`\\\\])*(?:`|$)");
const HASHES = family("#.*", ["#"], { '"""': '"""', "'''": "'''" }, `"""(?:.*?"""|.*$)|'''(?:.*?'''|.*$)`);
const DASHES = { ...family(String.raw`--.*|\/\*.*?(?:\*\/|$)`, ["--", "/*"], { "/*": "*/" }), sql: true };
const TAGS: Family = { reads: new RegExp(`<!--.*?(?:-->|$)|<\\/?[\\w:.-]+|\\/?>|[\\w:@.-]+(?==)|${TEXTS}`, "g"), notes: ["<!--"], opens: { "<!--": "-->" } };
const STYLES = family(String.raw`\/\*.*?(?:\*\/|$)`, ["/*"], { "/*": "*/" });
const FAMILIES: Readonly<Record<string, Family>> = Object.fromEntries((
  [
    [SLASHES, "js mjs cjs jsx ts mts cts tsx json jsonc json5 java c h cc cpp cxx hpp hh m mm cs go rs swift kt kts dart scala groovy gradle php proto glsl zig sol"],
    [HASHES, "py pyi rb sh bash zsh fish yml yaml toml ini conf env ps1 psm1 pl r jl ex exs tf cmake mk makefile dockerfile gitignore editorconfig"],
    [DASHES, "sql"], [TAGS, "html htm xml svg vue svelte xhtml plist"], [STYLES, "css scss less sass"],
  ] as const
).flatMap(([one, ends]) => ends.split(" ").map((end) => [end, one])));
const familyOf = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return FAMILIES[name.slice(name.lastIndexOf(".") + 1)] ?? null;
};

function inkOf(word: string, before: string, next: string, { notes, sql }: Family): Ink {
  if (notes.some((note) => word.startsWith(note))) return "note";
  if (/^["'`]/.test(word)) return /^\s*:/.test(next) ? "call" : "text";
  if (/^\d/.test(word) || VALUES.has(word)) return "number";
  if (word.startsWith("<") || word.endsWith(">")) return "key";
  if (next.startsWith("=") && /[-:@.]/.test(word)) return "type";
  if (sql ? SQL.has(word.toLowerCase()) : KEYS.has(word) && before !== ".") return "key";
  if (next.startsWith("(")) return "call";
  return /^[A-Z]/.test(word) ? "type" : "";
}

/** Reads a file's lines one after another. One of no language it knows comes back as it is. */
export function inker(path: string) {
  const known = familyOf(path);
  /** What is open from a line before, and how it is drawn. */
  let open: { end: string; ink: Ink } | null = null;
  return (line: string): Piece[] => {
    if (!known) return [{ ink: "", text: line }];
    const pieces: Piece[] = [];
    const add = (ink: Ink, text: string) => {
      if (!text) return;
      const last = pieces.at(-1);
      if (last?.ink === ink) last.text += text;
      else pieces.push({ ink, text });
    };
    let at = 0;
    if (open) {
      const end = line.indexOf(open.end);
      at = end < 0 ? line.length : end + open.end.length;
      add(open.ink, line.slice(0, at));
      if (end < 0) return pieces.length ? pieces : [{ ink: "", text: "" }];
      open = null;
    }
    known.reads.lastIndex = at;
    for (let found = known.reads.exec(line); found; found = known.reads.exec(line)) {
      const [word] = found;
      if (!word) break;
      const ink = inkOf(word, line[found.index - 1] ?? "", line.slice(found.index + word.length, found.index + word.length + 12), known);
      add("", line.slice(at, found.index));
      add(ink, word);
      at = found.index + word.length;
      const opener = Object.keys(known.opens).find((one) => word.startsWith(one));
      if (opener && at === line.length && (word.length < opener.length + known.opens[opener]!.length || !word.endsWith(known.opens[opener]!))) open = { end: known.opens[opener]!, ink };
    }
    add("", line.slice(at));
    return pieces.length ? pieces : [{ ink: "", text: "" }];
  };
}
