#!/usr/bin/env node
// @ts-check
// What a release says of itself, in plain words, from CHANGELOG.md (the owner's of 12-11: each release's notes say
// what was added or changed, "not too technical but simple and easy to grasp for anyone"): the part under
// `## <version>`, up to the next version's. The Build workflow checks a tag's version has one before any build, and
// puts it at the top of the release's notes. Node's own modules alone: the release job checks out this file and
// CHANGELOG.md, nothing else.
//   node scripts/release-notes.mjs 0.9.91    the version's part, or why there is none (exit 1)
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CHANGELOG = new URL("../CHANGELOG.md", import.meta.url);

/** Whether Node was asked to run this file, by real paths (as check-memory-bundle.mjs `isMain`). */
const isMain = () => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

/**
 * The words under `## <version>` in a changelog's `text`, up to the next `## ` heading, trimmed: empty where the
 * version has no heading, or nothing under it.
 * @param {string} text @param {string} version
 */
export function notesOf(text, version) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((l) => l.trimEnd() === `## ${version}`);
  if (at < 0) return "";
  const next = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  return lines
    .slice(at + 1, next < 0 ? undefined : next)
    .join("\n")
    .trim();
}

/**
 * `text` with each paragraph and list item on one line, as a release's notes need it: GitHub breaks a release's lines
 * where its text does, and CHANGELOG.md is wrapped to its width. Headings, blank lines and code blocks stay as they are.
 * @param {string} text
 */
export function unwrapped(text) {
  /** @type {string[]} */
  const out = [];
  let fenced = false;
  // Whether the last line kept goes on in the next one's words.
  let open = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const s = line.trim();
    const fence = s.startsWith("```");
    if (fence) fenced = !fenced;
    const starts = fence || fenced || !s || /^(?:#|[-*+] |\d+\. |>|\|)/.test(s);
    if (open && !starts) out[out.length - 1] += ` ${s}`;
    else out.push(line);
    open = !fence && !fenced && !!s && !s.startsWith("#") && !s.startsWith("|");
  }
  return out.join("\n");
}

if (isMain()) {
  const version = String(process.argv[2] || "").trim();
  const notes = version ? unwrapped(notesOf(readFileSync(CHANGELOG, "utf8"), version)) : "";
  if (notes) process.stdout.write(`${notes}\n`);
  else {
    process.stderr.write(
      version
        ? `CHANGELOG.md says nothing of ${version}: write its part, under "## ${version}", in plain words (docs/releasing.md).\n`
        : "Name the version: node scripts/release-notes.mjs <version>\n",
    );
    process.exitCode = 1;
  }
}
