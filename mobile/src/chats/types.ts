import type { Tone } from "../look/colors";
import type { Badge, RanOn } from "../look/Mark";
import type { IconName } from "../look/shapes";

export type Machine = { id: string; name: string; icon: IconName; tone: Tone };
export type Project = { id: string; name: string; tone: Tone; chats: number };

/** A chat as a row shows it. `key` names it across machines: m:<machine>/chat:<id>. */
export type Chat = {
  key: string;
  title: string;
  machine: string;
  project: string;
  on: RanOn;
  /** When its newest turn moved. */
  at: number;
  running?: boolean;
  badge?: Badge;
  /** What it says of itself in Now: its step, what it asks, why it failed. */
  fact?: string;
  branch?: string;
  ahead?: number;
  lead?: string;
  threads?: readonly string[];
  /** Its threads that are done and looked at: one line stands for them. */
  finished?: number;
};

export type Group = "needs" | "works" | "done";
/** A family in Now: a chat and those of its threads that are at work or wait. */
export type NowRow = { chat: string; group: Group; under: readonly string[] };

/** What the left bar is drawn from. */
export type Desk = {
  chats: Readonly<Record<string, Chat>>;
  machines: Readonly<Record<string, Machine>>;
  now: readonly NowRow[];
  pinned: readonly string[];
  projects: readonly (Project & { rows: readonly string[] })[];
  spaces: readonly { id: string; name: string }[];
  library: readonly { id: string; name: string; icon: IconName; n: number }[];
  /** How much of each account's nearest limit is used, in percent. */
  limits: readonly number[];
};
/** What a person set on this phone. `machine` "" is all of them; `chat` is the one on the third page. */
export type View = { machine: string; chat: string; nowOpen: boolean; open: readonly string[]; projects: readonly string[] };
