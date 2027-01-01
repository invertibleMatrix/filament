import type { ComeBack } from "../../../src/ui/harness/lib/come-back.js";
import { chatKey } from "../../../src/ui/rules/family.js";
import type { Tone } from "../look/colors";
import type { Badge, RanOn } from "../look/Mark";
import type { IconName } from "../look/shapes";

export type { ComeBack };

/** A machine as the lists show it. `away`: it does not answer, and its rows are as they last stood. */
export type Machine = { id: string; name: string; icon: IconName; tone: Tone; away: boolean };
/** Where a row's chat runs. `going`: it is on its way there. */
export type RunsOn = { name: string; icon: IconName; tone: Tone; off: boolean; going: boolean };

/** A chat as its row in a list shows it, or an agent of one that has a row in Now. */
export type Chat = {
  /** `m:<machine>/chat:<id>`, an agent's `m:<machine>/thread:<id>`, a flow's that asks `m:<machine>/flow:<id>`: its name across machines. */
  key: string;
  /** The machine whose record this is, the chat's id there, and the agent of it this is. */
  machine: string;
  chain: string;
  agent: string | null;
  title: string;
  project: string;
  on: RanOn;
  /** When it was last used. */
  at: number;
  running: boolean;
  badge?: Badge;
  /** Where it works beside its project, what that place holds not on main yet (`title`: in words), and whose agents started it. */
  where: string;
  apart: { text: string; title: string } | null;
  from: string;
  /** Null while one machine's chats are listed alone. */
  runs: RunsOn | null;
  /** The chat on another machine that this row of its lead's machine stands for; "" for the chat itself. */
  standsFor: string;
  thread: boolean;
  /** The chat whose agents started it, by its key, or the nearest over that one that is not archived; "" for none. */
  lead: string;
  pinned: boolean;
  archived: boolean;
  /** A round's or an agent's transcript, not a chat of the person's. */
  inside: "round" | "agent" | "";
};
/** The chat whose agent this is, or whose flow; itself for a chat. */
export const ownKey = ({ machine, chain }: Chat) => chatKey(machine, chain);
/** What a row in Now says beside that. `at`: when it came to be so. */
export type Told = { fact: string; tone: "" | "needs" | "err"; at: number; due?: ComeBack; running: boolean; badge?: Badge };

/**
 * A row of Now by itself, whichever machine's, drawn in Now or not: a chat's, an agent's of one (`agent`), or a flow's that
 * asks. `chat`: the chat it is of, by its key. `of`: whose thread that one is, in words.
 */
export type Alone = Pick<Chat, "key" | "machine" | "chain" | "agent" | "title" | "project" | "on" | "at"> & { chat: string; of: string; fact: string; failed: boolean };

export type Group = "needs" | "works" | "done";
/** A row under another: how many steps in, and whose thread it is where that is not the row above it. */
export type Under = { key: string; step: number; of?: string };
/** A chat with its threads as they are drawn: those that stand, then those finished and seen, behind one line. */
export type Family = {
  key: string;
  /** Whose thread it is, where it does not stand under that chat. */
  of: string;
  threads: readonly Under[];
  finished: readonly Under[];
  /** The threads whose marks its row wears while they are folded, and all of them in words. */
  stack: readonly string[];
  said: string;
};
export type NowRow = Pick<Family, "key" | "threads" | "finished"> & { group: Group };
/** A Space of the person's own. It wears the marks of its chats that wait or work; `more` are left out, and `said` is all of them in words. */
export type Space = { id: string; name: string; tone: Tone; stack: readonly string[]; more: number; said: string };
/** `on`: the machines that have it, where another project here has its name. It wears those marks while it is folded. `machine`: whose it is, where they are listed by machine. */
export type Project = Space & { chats: number; rows: readonly Family[]; on: readonly string[]; machine: string };

/** What the left bar is drawn from. */
export type Desk = {
  /** Every machine's, those too that are not listed now: one of them may be open. */
  chats: Readonly<Record<string, Chat>>;
  told: Readonly<Record<string, Told>>;
  /** Null until the phone knows which machines it is paired with. */
  machines: readonly Machine[] | null;
  /** Those whose chats it never heard: they say why. */
  unheard: readonly string[];
  now: readonly NowRow[];
  /** How many wait for you, folded or not, and how many are done past those shown. `quiet`: there is nothing in Now. */
  needs: number;
  earlier: number;
  quiet: boolean;
  /** What waits for you and what is done, each row by itself on every machine, and how many chats of each work: the Inbox's. */
  apart: { needs: readonly Alone[]; done: readonly Alone[]; works: Readonly<Record<string, number>> };
  pinned: readonly Family[];
  spaces: readonly Space[];
  projects: readonly Project[];
  /** Every chat that is not pinned, by when, where they are listed so. */
  times: readonly { name: string; rows: readonly Family[] }[];
  /** The machines whose projects stand under their names, where they are listed so, and why one has none there, or not all. */
  perMachine: readonly { machine: string; none: string }[];
  /** Why the lists hold nothing, or not all that was asked for. */
  none: string;
  library: readonly { id: string; name: string; icon: IconName; n: number | null }[];
};
/** What the person set on this phone. `machine` "" is all of them; `chat` is the one on the third page, by its key. */
export type View = {
  machine: string;
  chat: string;
  nowOpen: boolean;
  /** Every done chat, not the newest alone. */
  earlier: boolean;
  /** The chats whose threads stand open, and those whose finished ones do too. */
  open: readonly string[];
  finished: readonly string[];
  /** The projects opened or folded by hand: the first two stand open else. */
  projects: Readonly<Record<string, boolean>>;
  /** How many of a project's chats are shown, where more than the first were asked for. */
  older: Readonly<Record<string, number>>;
  group: "project" | "machine" | "time";
  sort: "updated" | "created";
  /** Now stands over the lists, or under them. */
  nowTop: boolean;
  /** The transcripts of rounds and agents beside the chats, and the archived ones in their place. */
  agents: boolean;
  archived: boolean;
};
export const FIRST_VIEW: View = { machine: "", chat: "", nowOpen: true, earlier: false, open: [], finished: [], projects: {}, older: {}, group: "project", sort: "updated", nowTop: true, agents: false, archived: false };
