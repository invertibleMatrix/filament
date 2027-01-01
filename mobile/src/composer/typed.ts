// What is typed in the box, by the desktop's rules for it (composer/composer.js, lib/labels.js): the word a list opens on,
// what a pick of it puts in its place, and the chats tagged in a message, whose names alone the box shows.
import { CHAT_LINK } from "../../../src/ui/harness/lib/labels.js";
import type { Row } from "../../../src/ui/harness/lib/slash-rows.js";
import { leadingTags } from "../../../src/ui/harness/lib/tag-words.js";

export type Sign = "/" | "@" | "#" | "$";
/** `from`: where its sign stands. `first`: nothing but tags is before it, where one is whom the message is for. */
export type Token = { sign: Sign; query: string; from: number; first: boolean };
export type Written = { text: string; at: number };

/** The word the cursor stands after, where a list opens on it. */
export function tokenAt(text: string, at: number): Token | null {
  const upTo = text.slice(0, at);
  const [, sign, query] = /(?:^|\s)([/@#$])([^\s]*)$/.exec(upTo) ?? [];
  if (!sign) return null;
  const from = upTo.length - query!.length - 1;
  return { sign: sign as Sign, query: query!, from, first: !leadingTags(text.slice(0, from)).question };
}

/** Puts a pick where its word was typed, and the cursor after it: a space that stands there already is the one it brings. */
export function put({ text, at }: Written, { insert, prefixLine }: Pick<Row, "insert" | "prefixLine">): Written {
  const from = tokenAt(text, at)?.from ?? at;
  const after = text.slice(at);
  const spaced = insert.endsWith(" ") && /^\s/.test(after);
  let next = text.slice(0, from) + (spaced ? insert.slice(0, -1) : insert) + after;
  if (prefixLine && !next.split("\n").includes(prefixLine)) next = `${prefixLine}\n${next.replace(/^\n+/, "")}`;
  return { text: next, at: next.length - after.length + (spaced ? 1 : 0) };
}
/** A list's sign where the cursor is, a word of its own. */
export function sign({ text, at }: Written, what: Sign): Written {
  const before = text.slice(0, at);
  const head = before + (before && !/\s$/.test(before) ? " " : "") + what;
  return { text: head + text.slice(at), at: head.length };
}

/** Where the cursor is once `was` became `now` under it: what stands after it is as it was. */
export function cursorAfter(was: string, now: string) {
  let same = 0;
  const most = Math.min(was.length, now.length);
  while (same < most && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
  return now.length - same;
}

/** The chats tagged in a box, each by the name it shows there: two of one name are told apart. */
export type Tags = Map<string, string>;
const nameIn = (tag: string) => `#${tag.slice(1, tag.lastIndexOf("](chat:")).replace(/\\(.)/g, "$1")}`;
/** The name a tag goes by, one of its own among `tags`. */
function named(tags: Tags, tag: string) {
  for (const [name, one] of tags) if (one === tag) return name;
  const own = nameIn(tag);
  let name = own;
  for (let n = 2; tags.has(name); n++) name = `${own} ${n}`;
  tags.set(name, tag);
  return name;
}
/** A message as the box shows it. */
export const shown = (text: string, tags: Tags) => text.replace(CHAT_LINK, (tag) => named(tags, tag));
/** What the box shows as the message holds it: a name changed in there is a word like any other. */
export function meant(text: string, tags: Tags) {
  if (!tags.size || !text.includes("#")) return text;
  const names = [...tags.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(`(?:${names.join("|")})(?![\\p{L}\\p{N}_])`, "gu"), (name) => tags.get(name)!);
}
