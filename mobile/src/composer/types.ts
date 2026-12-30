import type { RanOn } from "../look/Mark";
import type { IconName } from "../look/shapes";
import type { Tone } from "../look/colors";

export type Mode = "read-only" | "edit" | "ask" | "auto";
/** `about`: what it means, under the steps. */
export type Level = { id: string; label: string; about?: string };
/** What the next message runs on, as the composer's bar shows it. */
export type Setup = {
  /** Whose mark its model wears; null for an orchestrator, which runs on several. */
  on: RanOn | null;
  model: string;
  name: string;
  /** Its name as the bar has room for it. */
  short: string;
  /** From the model's own choice, which is first, to its highest. Empty where it has nothing to tune. */
  levels: readonly Level[];
  level: string;
  fast?: boolean;
  /** Its context windows, where it has more than one. */
  windows?: readonly number[];
  window?: number;
  /** Until its machine says it, there is none to show. */
  mode?: Mode;
  /** The line under its name in the effort sheet: whose plan pays, and how much of it is used. */
  paid?: string;
};
/** What the composer says of its chat. */
export type Facts = {
  /** Agents and commands at work. */
  running?: number;
  /** How much of its context, in percent. */
  used?: number;
  branch?: string;
  added?: number;
  cache?: string;
  cost?: string;
};
/** What a press on one of the composer's buttons opens. */
export type Opens = "add" | "mode" | "context" | "model" | "effort" | "status" | "changes" | "so-far" | "place";

export type Choice = { id: string; name: string; detail: string; on: RanOn | null };
export type Source = { id: string; name: string; sub?: string; on?: RanOn; icon?: IconName; choices: readonly Choice[] };

/** The four modes, with the desktop's words (composer/mode.js). */
export const MODES: readonly { id: Mode; label: string; icon: IconName; tone: Tone; about: string }[] = [
  { id: "read-only", label: "Read-only", icon: "eye", tone: "blue", about: "Reads, searches and runs commands that only read. Edits and other commands are refused." },
  { id: "edit", label: "Edit automatically", icon: "shieldCheck", tone: "green", about: "Edits files in its folder and runs commands that only read on its own. Asks before other commands, and before writing outside its folder." },
  { id: "ask", label: "Ask before changes", icon: "hand", tone: "indigo", about: "Asks before every edit and every command, except commands that only read." },
  { id: "auto", label: "Full access", icon: "shieldAlert", tone: "red", about: "Edits and runs commands without asking." },
];
