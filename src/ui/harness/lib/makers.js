// @ts-check
// Whose model a chat or a sub-agent runs on, as the left bar and Now show it (ui-marks, the owner's design of 12-01):
// the company that made the model its newest turn runs or ran on, and that company's mark. The model is the one its
// coding agent said answered, else the one it was sent; where neither names a model Filament knows the maker of, a coding
// agent that names none ("default", "auto") is its own maker's; where no maker is known, the model's first letter stands
// in a frame, and where nothing names a model, the chat's glyph. DOM-free: the marks are built with the page's `h`. They
// are vendor/makers' (scripts/vendor-makers.mjs), each its company's trademark, shown only to say whose model is meant.
import { MARKS } from "../vendor/makers/marks.mjs";
import { VENDORS, prettyModel, vendorOf } from "./families.js";
import { ICONS } from "./icons.js";

/**
 * What a chat's or a sub-agent's newest turn ran on, as the server says it (services/memory/brain.js `ranOnRow`,
 * app/agent/subagents.js `publicOf`): the model it was sent, the model its coding agent said answered, which agent.
 * @typedef {{ model?: string | null, agentModel?: string | null, agent?: string | null, upstream?: string | null }} RanOn
 */
/**
 * A maker as its mark is drawn: its key (families.js `VENDORS`'; `other` for none known), its name, its hue, its mark's
 * paths (null where Filament has none: its letter is drawn) and the model in words.
 * @typedef {{ key: string, name: string, hue: string, letter: string, paths: readonly string[] | null, model: string }} Maker
 */
/**
 * A mark's one badge: waits for you, failed, new since you looked, finished.
 * @typedef {"needs" | "err" | "unr" | "done"} Badge
 */

/** Each coding agent Filament knows (core/catalogues.js `agentKey`) that runs its own maker's models. */
const AGENT_MAKERS = Object.freeze({ "claude-code": "anthropic", codex: "openai", "antigravity-acp": "google", "grok-build": "xai", cursor: "cursor", "glm-acp-agent": "zhipu" });
/** A maker named as its mark is: GLM's is Z.ai's. */
const MARK_NAMES = Object.freeze({ zhipu: "Z.ai" });
/** A model name that names no model: a coding agent's own choice ("default", Cursor's "auto"), or none. */
const UNSAID = /^(?:|default|auto|<synthetic>)$/i;

/** A model's name where it names one, else "". @param {unknown} name */
const said = (name) => {
  const s = typeof name === "string" ? name.trim() : "";
  return UNSAID.test(s.split("/").pop() || "") ? "" : s;
};

/**
 * A known maker, by its key. @param {string} key @param {string} model
 * @returns {Maker}
 */
const known = (key, model) => ({
  key,
  name: /** @type {Record<string, string>} */ (MARK_NAMES)[key] || VENDORS[key].name,
  hue: VENDORS[key].hue,
  letter: VENDORS[key].mark,
  paths: /** @type {Record<string, readonly string[]>} */ (MARKS)[key] || null,
  model: model ? prettyModel(model) : "",
});

/**
 * Whose model it is: the first of the model its coding agent said answered and the model it was sent whose maker is
 * known; where neither names a model, the coding agent's own maker; else none known, the first named model's letter
 * (or the agent's, or none) in a neutral frame. A name alone is read as the model sent.
 * @param {RanOn | string | null | undefined} on
 * @returns {Maker}
 */
export function makerOf(on) {
  const o = typeof on === "string" ? { model: on } : on || {};
  const names = [said(o.agentModel), said(o.model)].filter(Boolean);
  for (const n of names) {
    const v = vendorOf(n);
    if (v.key !== "other") return known(v.key, n);
  }
  const agent = typeof o.agent === "string" ? o.agent : "";
  if (!names.length && Object.hasOwn(AGENT_MAKERS, agent)) return known(/** @type {Record<string, string>} */ (AGENT_MAKERS)[agent], "");
  const letter = names.length ? vendorOf(names[0]).mark : (/[\p{L}\p{N}]/u.exec(agent || String(o.upstream || ""))?.[0] || "").toUpperCase();
  return { key: "other", name: "", hue: VENDORS.other.hue, letter, paths: null, model: names.length ? prettyModel(names[0]) : "" };
}

/** The hue of a provider that makes no models of its own. */
const PROVIDER_HUE = "#5e5ce6";

/** A provider's mark: its maker's where it sells its own models, else its letter. @param {string} id @param {string} [name]  as the page spells it */
export function providerMaker(id, name = id) {
  const own = makerOf(id);
  return own.key !== "other" ? own : { ...makerOf({ upstream: name }), hue: PROVIDER_HUE };
}

/** A maker in words, for a mark's hover: "Claude Opus 5.5 · Anthropic". @param {Maker} mk */
export const makerWords = (mk) => [mk.model, mk.model.toLowerCase().includes(mk.name.toLowerCase()) ? "" : mk.name].filter(Boolean).join(" · ");

/** A mark's paths as the svg the page sets: the vendored paths are path data alone, checked as they were copied. @param {readonly string[]} paths */
const svgOf = (paths) => `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${paths.map((d) => `<path d="${d}"/>`).join("")}</svg>`;

/** What a badge says, in a mark's words. */
const BADGE_WORDS = Object.freeze({ needs: "waits for you", err: "failed", unr: "new since you looked", done: "finished" });

/** Whether a maker says anything of whose model it is: its mark, else its letter. @param {Maker} mk */
export const makerNamed = (mk) => !!(mk.paths || mk.letter);

/**
 * A maker's mark as a row of the left bar or a line under Now's row wears it: one tone, the row's; its letter in a frame
 * where Filament has no mark of its maker's, the chat's glyph where nothing names a model; at work (`run`), smaller in a
 * turning ring; one badge in its corner — a finished one's mark faded. `small`: a line's. `title`: what its state says,
 * after the model in its hover. `tip: false`: no hover of its own, where its row's card says it (lib/chat-card.js); its
 * label says it all the same.
 * @param {(tag: string, attrs?: any, ...kids: any[]) => any} m @param {Maker} mk
 * @param {{ small?: boolean, run?: boolean, badge?: Badge | null, title?: string | null, tip?: boolean }} [o]
 */
export function makerMark(m, mk, o = {}) {
  const words = makerWords(mk);
  const state = o.badge ? BADGE_WORDS[o.badge] : o.run ? "working" : "";
  const letter = !mk.paths && !!mk.letter;
  return m("span", {
    class: ["mk", o.small ? "sm" : "", o.run ? "run" : "", letter ? "ltr" : ""].filter(Boolean).join(" "),
    "data-maker": mk.key,
    "data-b": o.badge || null,
    role: "img",
    "aria-label": [words || "model not known", (o.tip === false && o.title) || state].filter(Boolean).join(", "),
    title: o.tip === false ? null : [words, o.title || state].filter(Boolean).join("\n") || null,
  }, letter ? m("span", { class: "mk-g" }, mk.letter) : m("span", { class: "mk-g", html: mk.paths ? svgOf(mk.paths) : ICONS.messageSquare }));
}

/**
 * A maker's mark in a tile of its caller's own class, size and hue (`attrs`: Now's rows, the model picker's and the
 * composer chip's `.mp-tile`, a team's seats, the Changes pane's agents): the mark where Filament has its maker's, else
 * its letter — one tone, the tile's, white on the hue its caller gives it. A maker that says nothing (`makerNamed`) is
 * its caller's glyph's tile.
 * @param {(tag: string, attrs?: any, ...kids: any[]) => any} m @param {Maker} mk @param {Record<string, any>} attrs
 */
export function makerGlyph(m, mk, attrs) {
  const a = { ...attrs, "data-maker": mk.key };
  return mk.paths ? m("span", { ...a, html: svgOf(mk.paths) }) : m("span", a, mk.letter);
}

/**
 * A maker's tile on a row of Now: its mark in white on its hue, its letter where Filament has none of its maker's (a
 * maker that says nothing, `makerNamed`, is the row's glyph's tile: its caller's). `tip: false`: no hover of its own,
 * where a card says it.
 * @param {(tag: string, attrs?: any, ...kids: any[]) => any} m @param {Maker} mk @param {{ tip?: boolean }} [o]
 */
export function makerTile(m, mk, o = {}) {
  return makerGlyph(m, mk, { class: `now-tile t-maker${mk.paths ? "" : " ltr"}`, style: `--tile:${mk.hue}`, title: o.tip === false ? null : makerWords(mk) || null });
}

/**
 * What a sub-agent's newest turn ran on, as its row says it (app/agent/subagents.js `publicOf`): the model its calls
 * went to, else the one it was launched on; its coding agent, and the model that agent said answered; the upstream its
 * calls go to, whose account it spends (library/accounts.js).
 * @param {any} r @returns {RanOn}
 */
export const subagentOn = (r) => ({
  model: String(r?.upstreamModel || r?.model || ""),
  ...(r?.agentModel ? { agentModel: String(r.agentModel) } : {}),
  ...(r?.agent ? { agent: String(r.agent) } : {}),
  ...(r?.upstream ? { upstream: String(r.upstream) } : {}),
});

/**
 * What one of a coding agent's own agents runs on (app/agent-guests.js): the model its agent says, alone. Its `agent` is
 * the kind its agent gives it ("Explore") and its `of` that agent's name as its run says it, neither a coding agent's
 * key, so one that names no model wears no mark.
 * @param {any} g @returns {RanOn}
 */
export const guestOn = (g) => ({ model: String(g?.model || "") });

/**
 * What a chat's turn at work runs on, as its run says it (services/runs.js `meta`): the model it was sent, with its
 * coding agent where one runs it (app/acp-turn.js `agentKey`) — the loop's own names its model alone (app/agent/turn.js).
 * Null where it names neither.
 * @param {any} run @returns {RanOn | null}
 */
export const runOn = (run) => {
  const m = run?.meta || {};
  const model = typeof m.model === "string" ? m.model : "";
  const agent = typeof m.agentKey === "string" ? m.agentKey : "";
  return model || agent ? { model, ...(agent ? { agent } : {}), ...(typeof m.upstream === "string" && m.upstream ? { upstream: m.upstream } : {}) } : null;
};

/** A RanOn as a key: what a list's key reads of it. @param {RanOn | null | undefined} on */
export const onKey = (on) => (on ? [on.model || "", on.agentModel || "", on.agent || "", on.upstream || ""].join("|") : "");
