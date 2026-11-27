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
 * A coding agent's steps as its updates show them (t-coder-quiet), each counted in `quiet` as the loop counts a reply
 * of its model: its program says no model call, but a reply's calls start together and the next reply's only once its
 * calls ended. So a call of its own that starts after one of its calls ended — the turn's first too — begins a step,
 * and the words it said to the person since the step before began (`said`: never its thoughts, nor a sub-agent's; a
 * question, a plan or a picture put before them too, as the loop's ask and show_visual) are that reply's: whether it
 * spoke. A call that starts while the step's calls so far all run is the same step's. A
 * reply whose calls its program runs one after another is counted a step a call, as the loop would count them, said
 * sooner. → `call`: whether it began a step, after which the stretch's line may be owed (`quiet.owes`); `spoke`:
 * whether the step under way spoke already — a line owed goes no more then, its stretch over at the next step.
 * @param {ReturnType<typeof createQuiet>} quiet
 */
export function createSteps(quiet) {
  let ended = true;
  let spoke = false;
  return {
    /** Words of its own to the person, or something else of its own put before them: a question, a plan, a picture. */
    said() {
      spoke = true;
    },
    spoke: () => spoke,
    /** A call of its own starts. @returns {boolean} */
    call() {
      if (!ended) return false;
      ended = false;
      quiet.reply(spoke);
      spoke = false;
      return true;
    },
    /** A call of its own ended. */
    end() {
      ended = true;
    },
  };
}
