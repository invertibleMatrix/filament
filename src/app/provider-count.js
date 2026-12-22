// @ts-check
import { placeOfName, readModelName } from "../core/model-caps.js";
import { THINKING_MIN } from "../core/tokens.js";
import { mediaIn } from "../core/media.js";
import { maxInputAt } from "../core/routing.js";
import { withinFrontDoor } from "./internal-call.js";
import { preparedMedia, readsPdfs } from "./pipeline/dispatch/pdfs.js";

/** @typedef {{ whole: number, added: number, usable: number, window: number, maxInput?: number | null, uncertain?: boolean }} Projection */

/** The line is exclusive. The input ceiling and the space after reserving a reply are inclusive.
 * @param {Projection} p */
export function sizeRisk({ whole, added, usable, window, maxInput, uncertain }) {
  const hard = Math.min(window > 0 ? window - THINKING_MIN : Infinity, maxInput && maxInput > 0 ? maxInput : Infinity);
  const limit = Math.min(usable > 0 ? usable - 1 : Infinity, hard);
  const near = limit - whole < Math.max(2048, limit * 0.1, added);
  const reason = whole > limit ? "over" : near ? "near" : uncertain ? "changed" : added >= Math.min(4096, limit / 10) ? "large" : null;
  // The projection already includes the new block. Allow for density error on just that block.
  const heavy = whole + Math.ceil(added / 4);
  return { reason, limit, hard, heavy, unsafe: heavy > hard, past: whole > hard };
}

/** Claude documents small differences between counted and actual input.
 * @param {Reading} reading */
export const guardedTokens = ({ tokens, claude }) => tokens == null ? null : tokens + (claude ? Math.max(64, Math.ceil(tokens * 0.01)) : 0);

/** @param {Reading} reading @param {string} reason @param {number} projected */
export function countWords(reading, reason, projected) {
  const who = reading.claude ? "Claude" : "OpenAI";
  const how = reading.reused ? "reused" : reading.ms + " ms";
  return `input check (${reason}, ${how}) — local ≈${projected}, ${who} ${reading.tokens ?? "unavailable"}`;
}

/** Check the prepared wire after media conversion, memory and history protection, before a generation slot.
 * @param {Pick<CountScope, "check">} scope @param {any} p @param {Projection} projection @param {AbortSignal | null} signal @param {(reading: Reading, reason: string) => void} record */
export async function guardInput(scope, p, projection, signal, record) {
  const body = p.shaped.body;
  const maxInput = maxInputAt(p.upstream, body.model) || projection.maxInput;
  const risk = sizeRisk({ ...projection, maxInput });
  if (!risk.reason) return null;
  const reading = await scope.check(p, signal);
  if (signal?.aborted) return "Stopped while counting input.";
  if (!reading) return null;
  record(reading, risk.reason);
  const held = guardedTokens(reading);
  if (held == null) return risk.past ? "Input count unavailable. Too little room to send safely." : null;
  // The loop can hold at the compaction line after it has made all the room it can.
  if (held > risk.hard) return `Too many input tokens (${held} with the reply reserved separately, limit ${risk.hard}).`;
  const field = reading.claude ? "max_tokens" : "max_output_tokens";
  const left = projection.window - held;
  if (projection.window > 0 && body[field] > left) {
    if (body.thinking?.budget_tokens >= left) return "Too many input tokens to keep the thinking budget.";
    body[field] = left;
  }
  return null;
}

/**
 * @typedef {{ key: string, claude: boolean, send: (signal: AbortSignal | null) => Promise<number | null> }} Ticket
 * @typedef {{ tokens: number | null, claude: boolean, ms: number, reused: boolean }} Reading
 * @typedef {ReturnType<typeof providerCounts>} ProviderCounts
 * @typedef {ReturnType<ProviderCounts>} CountScope
 */

/** One scope per committed operation. Only fingerprints and readings survive a request.
 * @param {(p: any) => Ticket | null} ticket
 * @param {(o: any) => any} plan
 * @param {() => any} config */
export function providerCounts(ticket, plan, config) {
  return () => {
    /** @type {Map<string, Promise<Reading>>} */
    const readings = new Map();
    /** @param {any} p @param {AbortSignal | null} signal */
    async function check(p, signal) {
      if (signal?.aborted) return null;
      const request = ticket(p);
      if (!request) return null;
      const { key, claude } = request;
      const prior = readings.get(key);
      if (prior) return { ...await prior, reused: true };
      const start = performance.now();
      const reading = request.send(signal).then(tokens => ({
        tokens, claude, ms: Math.round(performance.now() - start), reused: false,
      }));
      readings.set(key, reading);
      return reading;
    }

    // With a choice of accounts, only dispatch knows which one will answer.
    /** @param {string} model @param {string | null} [reserved] */
    function selected(model, reserved = null) {
      const cfg = config();
      const place = placeOfName(cfg, model);
      if (!place?.up || !["openai", "anthropic"].includes(place.up.type)) return null;
      const { route } = place;
      if (reserved ? reserved !== route.upstream : route.fallbacks?.length) return null;
      return { route, requested: readModelName(cfg, model), candidate: { upstream: route.upstream, upstreamModel: route.upstreamModel } };
    }
    /** @param {any} body @param {AbortSignal | null} signal @param {Record<string, string>} [headers] @param {string | null} [reserved] */
    async function composed(body, signal, headers = {}, reserved = null) {
      const target = selected(body.model, reserved);
      if (!target || signal?.aborted) return null;
      const cfg = config();
      const prepare = (/** @type {any} */ input) => plan({ ...target, cfgX: cfg, format: "anthropic", body: input, inboundHeaders: headers, requestId: "" });
      let p = prepare(body);
      if (!p.error && mediaIn(body).length) {
        const front = await withinFrontDoor(body, Number(cfg.server?.maxBodyBytes) || 0);
        const model = p.shaped.body.model;
        const sent = await preparedMedia(front.notes.length ? JSON.parse(front.text) : body, {
          native: readsPdfs(p.upstreamFormat, model), model, upstream: p.upstream.id, anthropic: true,
        });
        if (config() !== cfg) return null;
        if (sent.body !== body) p = prepare(sent.body);
      }
      return p.error ? null : check(p, signal);
    }
    /** @param {any} body */
    function eligible(body) {
      const target = selected(body.model);
      if (!target) return false;
      const p = plan({ ...target, cfgX: config(), format: "anthropic", body, inboundHeaders: {}, requestId: "" });
      return !p.error && !!ticket(p);
    }
    return { check, composed, selected, eligible };
  };
}
