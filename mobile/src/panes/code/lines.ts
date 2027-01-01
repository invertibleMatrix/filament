// A file's lines and a diff's, as the list of them draws them.
import { inker, type Piece } from "./ink";

/** `no`: its number in the file as it is now, or as it was for one taken out. `sign`: "@" for what is left out before it. */
export type Row = { sign: "" | "+" | "-" | "@"; no: number | null; pieces: Piece[]; /** How many letters wide it is. */ wide: number };

/** A line longer than this is cut: it is no line anybody reads. */
const LONGEST = 1000;
/** Signs that take the room of two. */
const TWICE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\ud800-\udbff][\udc00-\udfff]/g;
const laid = (text: string) => {
  const line = text.replace(/\r$/, "").replace(/\t/g, "  ");
  return line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line;
};
const wideOf = (line: string) => line.length + (/^[\x20-\x7e]*$/.test(line) ? 0 : (line.match(TWICE) ?? []).filter((sign) => sign.length === 1).length);
const textRow = (sign: Row["sign"], no: number | null, line: string, pieces: Piece[]): Row => ({ sign, no, pieces, wide: wideOf(line) });

export function fileRows(text: string, path: string): Row[] {
  const ink = inker(path);
  return text.replace(/\n$/, "").split("\n").map((raw, i) => {
    const line = laid(raw);
    return textRow("", i + 1, line, ink(line));
  });
}

/** A patch of one file, without its head. Where it leaves lines out stands one that says where it goes on. */
export function diffRows(patch: string, path: string): Row[] {
  const rows: Row[] = [];
  let was = 0;
  let is = 0;
  let old = inker(path);
  let now = inker(path);
  let inside = false;
  for (const raw of patch.replace(/\n$/, "").split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(raw);
    if (hunk) {
      inside = true;
      was = Number(hunk[1]);
      is = Number(hunk[2]);
      old = inker(path);
      now = inker(path);
      const where = laid(hunk[3]!);
      if (rows.length || where) rows.push({ sign: "@", no: null, pieces: [{ ink: "", text: where || "⋯" }], wide: wideOf(where) });
      continue;
    }
    // "\ No newline at end of file" is said of the line before it, and is none.
    if (!inside || raw.startsWith("\\")) continue;
    const line = laid(raw.slice(1));
    if (raw[0] === "+") rows.push(textRow("+", is++, line, now(line)));
    else if (raw[0] === "-") rows.push(textRow("-", was++, line, old(line)));
    else {
      old(line);
      was++;
      rows.push(textRow("", is++, line, now(line)));
    }
  }
  return rows;
}
