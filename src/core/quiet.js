// @ts-check
// Keeping the person informed (n2, the parity contract's MT-23): a stretch of the agent's steps with no words to the
// person is said to the agent, once each `steps` of them and three times in a stretch at most, as Claude Code says it
// to its own model (its silent-turn reminder, read in claude.exe of claude-agent-sdk 0.3.300: five replies with no
// text and no tool that speaks to the user, again after five more, three a stretch). Words to the person, or the
// person's own words, begin a new stretch. The words are Filament's.

/** The most times a stretch is said, as Claude Code's. */
export const QUIET_MOST = 3;
/** The steps a stretch runs before it is said, where the setting names none (agentLoop.quietSteps), as Claude Code's. */
export const QUIET_STEPS = 5;

/** What the agent is told of a stretch of `n` steps with no words to the person. @param {number} n */
export const quietWords = (n) =>
  `[Filament: the person has seen no words from you for ${n} steps. Tell them in a few words where things stand — a finding, a change of plan — then go on.]`;
/** Words every stretch's line holds, whatever its count: what a reader looks for. */
export const QUIET_MARK = "steps. Tell them in a few words where things stand";

/**
 * Where a stretch stands: its steps since it was last said (`silent`), how many times it was said (`said`), and its steps
 * in all (`steps`).
 * @typedef {{ silent: number, said: number, steps: number }} QuietState
 */

/**
 * The stretch of one turn's steps. `reply`: a reply of the agent's model — `spoke` where it had words to the person —
 * counts as a step of the stretch, or begins a new one; `heard`: the person's words reached the turn, which begin a new
 * one; `due`: the line owed now, "" where none is — said, it counts toward the stretch's most, and the next is owed
 * `steps` steps on. Where the line goes later than it falls due (a coding agent's, at Filament's next words to it),
 * `owes` says whether one is owed, `line` its words as they stand, its steps counted to now, and `told` counts it said
 * once it went; words to or from the person before then begin a new stretch, which owes none. `state`: where it
 * stands, for a turn that pauses to go on from (`from`). `steps` 0 or less: never said.
 * @param {number} steps @param {QuietState | null} [from]
 */
export function createQuiet(steps, from = null) {
  const n = (/** @type {unknown} */ v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  let silent = n(from?.silent);
  let said = n(from?.said);
  let all = n(from?.steps);
  const owes = () => steps > 0 && silent >= steps && said < QUIET_MOST;
  const told = () => {
    silent = 0;
    said++;
  };
  return {
    /** @param {boolean} spoke */
    reply(spoke) {
      if (spoke) silent = said = all = 0;
      else (silent++, all++);
    },
    heard() {
      silent = said = all = 0;
    },
    due() {
      if (!owes()) return "";
      told();
      return quietWords(all);
    },
    owes,
    line: () => quietWords(all),
    told,
    /** @returns {QuietState} */
    state: () => ({ silent, said, steps: all }),
  };
}

/**
 * A coding agent's steps, each counted in `quiet` as the loop counts a reply of its model, by the best sign its program
 * gives of where one reply ends and the next begins: the reply's name on its calls (Claude Code's messages), the report
 * that ends it (`over`: Codex's token count, which follows all the calls of one reply, run one after another), or, from
 * a program that gives neither, that a call starts after another ended, as calls of one reply start together.
 * What it said since the step before began (`said`: words, a question, a plan, a picture) is that reply's: whether it
 * spoke. `spoke`: whether the step under way spoke already, so a line owed goes no more.
 * @param {ReturnType<typeof createQuiet>} quiet
 * @param {{ reports?: boolean }} [o]  `reports`: its program reports each reply as it ends
 */
export function createSteps(quiet, { reports = false } = {}) {
  /** @type {"calls" | "reports" | "names"} */
  let by = reports ? "reports" : "calls";
  /** The next call begins a step. */
  let next = true;
  let named = "";
  let spoke = false;
  const thought = () => {
    if (by === "reports") next = true;
  };
  return {
    /** Words of its own to the person, or something else of its own put before them: a question, a plan, a picture. */
    said() {
      thought();
      spoke = true;
    },
    /** Its model thinks: where no report came, a reply's thoughts still come ahead of its calls. */
    thought,
    spoke: () => spoke,
    /** A call of its own starts, `reply` the name of the reply that made it. @param {string} [reply] @returns {boolean} whether it began a step */
    call(reply = "") {
      if (reply) {
        // The first reply named may have begun its step already, with a call told ahead of its name.
        if (by === "names") next = reply !== named;
        by = "names";
        named = reply;
      } else if (by === "names") return false;
      if (!next) return false;
      next = false;
      quiet.reply(spoke);
      spoke = false;
      return true;
    },
    /** A call of its own ended. */
    end() {
      if (by === "calls") next = true;
    },
    /** Its program reported the end of a reply. */
    over() {
      by = "reports";
      next = true;
    },
  };
}
