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
  /** Which speed its last answer came at, on Codex, where Codex said. */
  codexSpeed?: any;
};
/** What a press on one of the composer's buttons opens. */
export type Opens = "add" | "mode" | "context" | "model" | "effort" | "status" | "changes" | "so-far" | "place";
