// @ts-check
// A model's tuning as a person sets it, pure, for the page's popover (composer/effort.js) and the phone's sheet: what a
// chat's settings have it at (`tuningSet`), what each choice asks for (`wantLevel`, `wantThinking`, `wantWindow`) with
// what goes with it, the options a model offers and what each means in words, and what of a tuning another model takes
// (`carried`). What a choice writes is lib/families.js `planWrite`'s.
import { LEVELS as WORDS, codexSpeedName, codexSpeedReport, fitLevel, levelWords, locate, needsThinking, speedCaption, tuningOf, windowAgainst, windowWords } from "./families.js";

/** @typedef {import("./families.js").Tuning} Tuning */
/** @typedef {import("./families.js").Family} Family */

export const LEVELS = [
  { id: "", label: "Default", bars: 0 },
  { id: "low", label: "Low", bars: 1 },
  { id: "medium", label: "Medium", bars: 2 },
  { id: "high", label: "High", bars: 3 },
  { id: "xhigh", label: "Extra high", bars: 4 },
  { id: "max", label: "Max", bars: 5 },
];

/** Nothing chosen: the model's own of everything. */
export const NO_TUNING = Object.freeze({ effort: null, speed: "standard", thinking: "off", window: 0 });

/**
 * A stored model name that ends in an effort level (`model-high`, as `/set model.name` may hold it): its base and
 * level, or null. A trailing level is a lane only when the catalogue doesn't know the name
 * whole without knowing its base — `qwen-max` is a model whose id merely ends like one — and never when a family
 * holds the name as one of its own ids (a provider's `qwen3-max` beside its `qwen3`, Cursor's `grok-4.7-high`).
 * @param {string} name @param {(id: string) => boolean} known  whether the model catalogue has this id
 * @param {Family[]} [families]  the catalogue's families, once the page has them
 * @returns {{ base: string, effort: string } | null}
 */
export function splitEffortLane(name, known, families = []) {
  const at = families.length ? locate(families, name) : null;
  if (at && !Object.keys(at.fromName).length) return null;
  const level = LEVELS.find((l) => l.id && String(name).toLowerCase().endsWith(`-${l.id}`));
  if (!level) return null;
  const base = String(name).slice(0, -(level.id.length + 1));
  return base && !(known(name) && !known(base)) ? { base, effort: level.id } : null;
}

/**
 * The tuning a chat's settings have a located model at. @param {NonNullable<ReturnType<typeof locate>>} at @param {any} eff  its model section
 * in force @param {{ effort: string } | null} [lane]  the level its name ends in (`splitEffortLane`)
 */
export const tuningSet = (at, eff, lane = null) => tuningOf(at, {
  effort: eff.effort || lane?.effort || null, codexSpeed: eff.codexSpeed, fast: eff.fast === true, flex: eff.flex === true,
  window: Number(eff.window) || null, thinkingBudget: Number(eff.thinking?.budget) || null,
});

/** A tuning as another model takes it: a level fitted to its levels, the rest where it offers the same. @param {Family} f @param {Tuning} before @returns {Tuning} */
export const carried = (f, before) => ({
  effort: f.effort ? fitLevel(f.effort.levels, before.effort) : null,
  speed: f.speed?.options?.includes(before.speed) ? before.speed : "standard",
  thinking: f.thinking ? before.thinking : "off",
  window: f.window?.options?.includes(before.window) ? before.window : 0,
});

/** What each level means, under the meter. */
const CAPTIONS = /** @type {Record<string, string>} */ ({
  none: "Answers straight away, without reasoning first.",
  minimal: "The lightest reasoning: the quickest replies.",
  low: "Quick reasoning: fast and inexpensive.",
  medium: "Balanced reasoning for everyday work.",
  high: "Deep reasoning for hard problems.",
  xhigh: "Extended reasoning for the hardest problems.",
  max: "Reasons as long as it needs: the slowest and most thorough.",
});
const SPEED_WORDS = /** @type {Record<string, string>} */ ({ standard: "Standard", fast: "Fast", flex: "Flex" });

/** Whether the model's own level can be asked for (Auto): never of a family every one of whose names says one. @param {Family} f */
export const autoOffered = (f) => f.effort.via === "setting" || !!f.effort.plain;

/** Whether a level runs capped as the model is tuned: picking it turns extended thinking on. @param {Family | null} f @param {Tuning} t @param {string | null} level */
export const isCapped = (f, t, level) => t.thinking !== "on" && needsThinking(f, level);

/** A level's name under its bar. @param {string} level */
export const levelShort = (level) => /** @type {any} */ (WORDS)[level]?.short || level;

/** The meter's words for a level (or Auto, null). @param {Family | null} f @param {Tuning} t @param {string | null} level */
export function levelCaption(f, t, level) {
  if (!level) return f?.effort?.default ? `The model decides how hard to think: its own default is ${levelWords(f.effort.default)}.` : "The model decides how hard to think.";
  const base = CAPTIONS[level] || levelWords(level);
  return isCapped(f, t, level) ? `${base} Needs extended thinking: choosing it turns thinking on.` : base;
}

/** A level picked, null for Auto: one that runs capped without thinking turns thinking on with it. @param {Family | null} f @param {Tuning} t @param {string | null} level @returns {Tuning} */
export const wantLevel = (f, t, level) => ({ ...t, effort: level, ...(isCapped(f, t, level) ? { thinking: "on" } : {}) });

/** What extended thinking is for on this model. @param {Family} f */
export function thinkingWords(f) {
  const above = (f.effort?.levels || []).filter((/** @type {string} */ l) => needsThinking(f, l)).map((/** @type {string} */ l) => levelWords(l));
  return above.length ? `${above.join(" and ")} need${above.length === 1 ? "s" : ""} it` : "Reasons step by step before it answers";
}

/** Thinking turned on or off. Off with a level it caps: the wire would send the cap anyway, so the meter says the level that runs. @param {Family} f @param {Tuning} t @param {boolean} on @returns {Tuning} */
export const wantThinking = (f, t, on) => ({
  ...t, thinking: on ? "on" : "off",
  ...(!on && f.effort?.capWithoutThinking && needsThinking(f, t.effort) ? { effort: f.effort.capWithoutThinking } : {}),
});

/** The speeds a model offers. @param {Family} f @returns {{ id: string, label: string }[]} */
export const speedOptions = (f) => (f.speed?.options || []).map((/** @type {string} */ id) => ({ id, label: SPEED_WORDS[id] || id }));

/** Why Codex cannot be asked for the speed chosen; "" where it can. @param {Family | null} f @param {Tuning} t */
export function codexSpeedWarning(f, t) {
  const offer = f?.codexSpeed;
  const speed = t.codexSpeed;
  if (!offer || (speed !== "fast" && speed !== "standard")) return "";
  if (!offer.supported) return `${codexSpeedName(speed)} is unverified. Choose Inherit or refresh models.`;
  return speed === "fast" && !offer.fast ? "Fast is unavailable. Choose Standard or Inherit." : "";
}

/**
 * Codex's speed: the choices with why one cannot be made, its words, and the last turn's as Codex said it.
 * @param {Family} f @param {Tuning} t @param {any} [last]
 * @returns {{ value: string, when: string, options: { id: string, label: string, disabled: boolean, title: string }[], caption: string, last: string | null } | null}
 */
export function codexSpeedOffer(f, t, last) {
  const offer = f.codexSpeed;
  if (!offer) return null;
  const said = codexSpeedReport(last);
  const unavailable = !offer.supported
    ? "Speed overrides are unverified. Refresh models in Settings › Coding agents or update Codex."
    : !offer.fast ? "Codex hasn’t offered Fast for this model on this account. Refresh models in Settings › Coding agents." : "";
  const remote = t.codexSpeed === "";
  const hint = remote ? "This chat will use the other machine’s default unless you pick a speed." : offer.default ? `Codex lists ${codexSpeedName(offer.default)} as the model default.` : "";
  return {
    value: t.codexSpeed ?? "inherit",
    when: remote ? "Machine’s default" : "From next turn",
    options: ["inherit", "standard", "fast"].map((id) => {
      const disabled = id === "fast" ? !offer.fast : id === "standard" && !offer.supported;
      return { id, label: codexSpeedName(id), disabled, title: disabled ? unavailable : "" };
    }),
    caption: [codexSpeedWarning(f, t), "This choice stays on for the chat. Inherit lets Codex choose.", hint, unavailable || "Fast can use more of your plan or credits. The exact rate is unknown."].filter(Boolean).join(" "),
    last: said ? `Last turn · ${said.title}` : null,
  };
}

/** What a speed costs and gives, in the model's words. @param {Family} f @param {Tuning} t */
export const speedWords = (f, t) => speedCaption(f, t.speed);

/**
 * The windows a model offers, the one in force and what it means; a window sold as a name of its own says what it costs
 * against the family's cheapest (Kimi's 1M at 2×).
 * @param {Family} f @param {Tuning} t
 * @returns {{ value: number, options: { id: number, label: string, title: string }[], caption: string }}
 */
export function windowOffer(f, t) {
  const std = Number(f.window.standard) || 0;
  const now = t.window || (f.window.via === "setting" ? std : 0);
  const shown = now || std;
  const x = (/** @type {number} */ n) => Number(f.window.multipliers?.[String(n)]) || 0;
  const against = windowAgainst(f);
  const dearer = x(now) > 1 ? ` It costs ${x(now)}× ${against}.` : "";
  return {
    value: now,
    options: (f.window.options || []).map((/** @type {number} */ n) => ({
      id: n,
      label: `${n ? windowWords(n) : std ? windowWords(std) : "Standard"}${x(n) > 1 ? ` · ${x(n)}×` : ""}`,
      title: `${n && n !== std ? `${n.toLocaleString("en-US")} tokens` : "The standard window"}${x(n) > 1 ? `, costing ${x(n)}× ${against}` : ""}`,
    })),
    caption: !shown ? "" : (shown > std && std ? `Room to ${windowWords(shown)} tokens before the session compacts.` : `The standard window: the session compacts as it nears ${windowWords(shown)} tokens.`) + dearer,
  };
}

/** A window picked; the model's standard one is no setting. @param {Family} f @param {Tuning} t @param {number} n @returns {Tuning} */
export const wantWindow = (f, t, n) => ({ ...t, window: n === (Number(f.window.standard) || 0) && f.window.via === "setting" ? 0 : n });

/** Where the level in force comes from, in words. @param {string | null} note */
export const footWords = (note) => (!note ? "This session" : note === "the new chat" ? "Held for the new chat" : /^from /i.test(note) ? `F${note.slice(1)}` : `From ${note}`);
