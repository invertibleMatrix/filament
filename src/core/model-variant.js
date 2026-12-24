// @ts-check
// Pure: a catalogue id taken apart into its model and the variant words it carries, which is how one model listed under
// one id per level (grok-4.7-high-fast) folds back into one (model-families.js) and how a new level of a model is told
// from a new model (shown-models.js).

/** Every effort word a catalogue spells, as Filament's level (`extra-high` is Cursor's `xhigh`), longest match first. */
const EFFORT_TOKENS = /** @type {const} */ ([["extra-high", "xhigh"], ["xhigh", "xhigh"], ["minimal", "minimal"], ["medium", "medium"], ["none", "none"], ["high", "high"], ["low", "low"], ["max", "max"]]);
const SPEED_TOKENS = /** @type {const} */ ([["highspeed", "fast"], ["speed", "fast"], ["fast", "fast"], ["flex", "flex"]]);

/**
 * A catalogue id taken apart from its end: the base model and the variant words it carries, in any order
 * (`claude-opus-5-thinking-high-fast` → base claude-opus-5, thinking on, effort high, speed fast).
 * @param {unknown} id
 * @returns {{ base: string, effort: string | null, speed: "fast" | "flex" | null, thinking: "on" | "off" | null, window: number | null }}
 */
export function parseVariant(id) {
  let rest = String(id || "");
  /** @type {ReturnType<typeof parseVariant>} */
  const out = { base: rest, effort: null, speed: null, thinking: null, window: null };
  for (let guard = 0; guard < 5; guard++) {
    const low = rest.toLowerCase();
    const win = out.window == null ? /(?:\[(\d+(?:\.\d+)?)([km])\]|-(\d+(?:\.\d+)?)([km]))$/.exec(low) : null;
    if (win) {
      const n = Number(win[1] ?? win[3]);
      out.window = Math.round(n * ((win[2] ?? win[4]) === "m" ? 1_000_000 : 1000));
      rest = rest.slice(0, -win[0].length);
      continue;
    }
    const sp = out.speed == null ? SPEED_TOKENS.find(([w]) => low.endsWith(`-${w}`)) : null;
    if (sp) {
      out.speed = sp[1];
      rest = rest.slice(0, -(sp[0].length + 1));
      continue;
    }
    const ef = out.effort == null ? EFFORT_TOKENS.find(([w]) => low.endsWith(`-${w}`)) : null;
    if (ef) {
      out.effort = ef[1];
      rest = rest.slice(0, -(ef[0].length + 1));
      continue;
    }
    if (out.thinking == null) {
      const th = low.endsWith("-non-reasoning") ? ["-non-reasoning", "off"] : low.endsWith("-reasoning") ? ["-reasoning", "on"] : low.endsWith("-thinking") ? ["-thinking", "on"] : null;
      if (th) {
        out.thinking = /** @type {"on" | "off"} */ (th[1]);
        rest = rest.slice(0, -th[0].length);
        continue;
      }
    }
    break;
  }
  out.base = rest || String(id || "");
  return out;
}
