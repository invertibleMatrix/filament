/** What the composer says of its chat. */
export type Facts = {
  /** What goes on for it, by the desktop's status (`capsuleWords`); `title`: the same whole. */
  status?: { state: "idle" | "working" | "asks" | "room" | "stopped" | "later"; words: string; title: string };
  /** How full its context is: `fill` of the window, null where that is not known, and where its line is. */
  ring?: { text: string; fill: number | null; tone: "" | "warn" | "error"; line: number | null };
  /** Its branch and what it changed since it left its base. */
  branch?: string;
  files?: number;
  added?: number;
  removed?: number;
  /** How long its cache stays warm, or that it does no more (`cold`). */
  cache?: string;
  cold?: boolean;
  /** What it cost; at list price, a plan paying for all of it (`listed`). */
  cost?: string;
  listed?: boolean;
  /** Which speed its last answer came at, on Codex, where Codex said. */
  codexSpeed?: any;
};
/** What a press on one of the composer's buttons opens. */
export type Opens = "add" | "mode" | "context" | "model" | "effort" | "status" | "changes" | "so-far" | "place";
