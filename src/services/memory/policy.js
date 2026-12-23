// @ts-check
// A session's own settings, read from and written to its settings document (services/session-settings.js), one
// store for every client (HarnessV3 Step 1): an outside client's chain and a harness chain
// resolve the same three layers, so a command typed in any chat, the dashboard and the facade all change the same
// knob. With no chain (memory off, or a global-only read) the document is the global layer alone, and the reads return
// the global answers. The goal stays on the chain's meta: it is state about the session, not a setting.
import { isDeepStrictEqual } from "node:util";
import { placeOfName, readModelName } from "../../core/model-caps.js";
import { listedWhole } from "../../core/routing.js";
import { writePromptSettings } from "./prompt-settings.js";
import { applyPatch, chainBeneath, flatten, globalLayer, resolveChainSettings, resolveSettings, sessionMetaOf } from "../session-settings.js";

/**
 * @param {{
 *   agentCards?: { find: (tag: string) => any } | null,
 *   archive: () => any,
 *   archiveWhy: () => string,
 *   config: () => any,
 *   now: () => number,
 * }} deps — read live: the archive opens and closes with memory, the config is the store's current object.
 */
export class SessionPolicies {
  constructor({ archive, archiveWhy, config, now, agentCards = /** @type {{ find: (tag: string) => any } | null} */ (null) }) {
    this.agentCards = agentCards;
    this.archive = archive;
    this.archiveWhy = archiveWhy;
    this.config = config;
    this.now = now;
  }

  /**
   * The chain's settings document, resolved; the global layer alone when there is no chain to resolve (memory off,
   * or a global read with no chain id). One resolver for every caller — the commands, the pipeline stages, the
   * dashboard — so they can never disagree about what a session's knobs say.
   * @param {string | null} chainId
   */
  docFor(chainId = null) {
    const cfg = this.config();
    const a = this.archive();
    return (chainId && a ? resolveChainSettings(a, cfg, String(chainId)) : null) || resolveSettings({ global: globalLayer(cfg) });
  }

  /**
   * The one writer: change the session's own layer of the settings document. `patch` sets knobs (nested or dotted),
   * `unset` returns them to the layers below. Validation problems come back as `errors` naming the offending keys
   * and nothing is written; only a missing archive or chain throws. Validation knows the layer (HarnessV3 Step 2
   * D3): a session's own layer accepts every knob. A server's credential written as the placeholder keeps the value
   * the session's own layer holds for it, else the one of the layers beneath that the session's document reads
   * (`chainBeneath`): what `/settings` and the pages showed of it.
   * @param {string} chainId @param {{ patch?: any, unset?: string[] }} change
   * @returns {{ layer: any, changes: { path: string, from: any, to: any, live: boolean }[], errors: string[] }}
   */
  patchSession(chainId, { patch = {}, unset = [] } = {}) {
    if (!this.archive()) throw new Error(`no archive: ${this.archiveWhy()}`);
    const ch = this.archive().getChain(String(chainId || ""));
    if (!ch) throw new Error("no such session");
    const head = this.archive().chainHead(ch.id);
    const cfg = this.config();
    const beneath = head ? chainBeneath(this.archive(), cfg, head) : null;
    const layer = this.archive().chainSettings(ch.id) || {};
    let r = applyPatch(layer, { patch, unset }, { at: "session", beneath });
    // No lower layer can set model.name. Take the new-chat choice at reset time, or keep this chat's last
    // model. A card's unset releases the pin to its own backing list.
    const reset = unset.includes("model.name") || r.changes.some((c) => c.path === "model.name" && !String(c.to || "").trim());
    if (!r.errors.length && head?.native && reset) {
      const tag = sessionMetaOf(r.layer);
      const backed = tag && this.agentCards?.find(tag)?.models?.length;
      const pick = String(cfg.ui?.newChatModel || "").trim();
      const inner = pick.replace(/^agent\//, "");
      const place = inner ? placeOfName(cfg, inner) : null;
      const offered = place?.up && place.route.listed !== false &&
        !place.up.hiddenModels?.some((id) => id.toLowerCase() === place.sent.toLowerCase()) &&
        (place.route.match === inner || listedWhole(cfg, readModelName(cfg, inner).base));
      const name = backed ? null : offered ? pick : layer.model?.name || ch.model;
      const set = flatten(patch);
      const gone = unset.filter((p) => p !== "model.name");
      if (name) set["model.name"] = name;
      else {
        delete set["model.name"];
        gone.push("model.name");
      }
      r = applyPatch(layer, { patch: set, unset: gone }, { at: "session", beneath });
    }
    // A chat that is another machine's has its settings there; how its row is shown here stays this machine's once it is gone.
    const away = r.errors.length || !r.changes.length ? null : this.archive().awayWhy(ch.id, { held: r.changes.every((c) => c.path.startsWith("display.")) });
    if (away) return { layer, changes: [], errors: [away] };
    if (!r.errors.length && r.changes.length)
      writePromptSettings(this.archive(), this.config(), ch.id, r.layer && Object.keys(flatten(r.layer)).length ? r.layer : null);
    return r;
  }

  // The goal (WP-I): one objective per session, on the chain meta, so it survives
  // compactions, client restarts and Filament restarts, and a fork carries it. Read as its one key of the meta, which
  // grows with the chat: the chain is not read whole for it.
  /** @param {string} chainId @returns {import("./goal.js").Goal | null} */
  goalFor(chainId) {
    try {
      return this.archive()?.metaOf(chainId, ["goal"])?.goal || null;
    } catch {
      return null;
    }
  }
  /** Pass the snapshot a command read to refuse a write if another turn changed the goal in the meantime.
   * @param {string} chainId @param {import("./goal.js").Goal | null} goal @param {import("./goal.js").Goal | null} [expected] */
  setGoal(chainId, goal, expected) {
    const archive = this.archive();
    if (!archive) throw new Error(`no archive: ${this.archiveWhy()}`);
    let written = false;
    const result = archive.updateMeta(chainId, (meta) => {
      if (expected !== undefined && !isDeepStrictEqual(meta.goal ?? null, expected)) return;
      if (goal) meta.goal = goal;
      else delete meta.goal;
      written = true;
    }, ["goal"]);
    if (!result) throw new Error("no such session");
    return written ? goal : null;
  }
}
