// @ts-check
import { isDeepStrictEqual } from "node:util";
import { fallbackRows, onPreset, paidUseBlock } from "../../core/fallback-order.js";
import { placeOfName, readModelName } from "../../core/model-caps.js";
import { isAgentUpstream } from "../../core/schema.js";
import { localEndpoint } from "../../services/account-payments.js";
import { rowProblem } from "./fallback.js";

/** @typedef {{ upstream: string, current: () => boolean, release: () => void }} Pin */

/** The session owns one slot through every round. Calls crossing the loopback listener carry the chat on
 * Filament's private headers. A summary outside the turn has to take its own slot.
 * @param {{ config: () => any, payments: ReturnType<typeof import("../../services/account-payments.js").createAccountPayments>,
 *   marker: (id: string) => any, preset?: (id: string) => string | null | undefined }} deps  `preset`: the preset a chat is on */
export function createFallbackPins({ config, payments, marker, preset = () => null }) {
  const active = new Map();
  const base = (cfg, name) => readModelName(cfg, String(name).replace(/^agent\//, "")).base;
  /** @returns {Pin | null} */
  function take(id, row, turn) {
    const cfg = config();
    if (!row?.model) return null;
    // The order the chat is on as it starts here: a preset picked meanwhile is the next turn's.
    const on = preset(id);
    const up = placeOfName(cfg, base(cfg, row.model))?.up;
    if (isAgentUpstream(up) && up.id === row.upstream) return null;
    const { upstream } = row;
    const paid = !localEndpoint(up);
    /** What the pin holds to: the row still in the order, which may pay for it, and its model still leading to the same connection. */
    const wayIn = (c) => {
      const order = onPreset(c, on);
      if (!fallbackRows(order).some((r) => r.upstream === upstream && r.model === row.model) || rowProblem(c, row) || (paid && paidUseBlock(order, upstream))) return null;
      const place = placeOfName(c, base(c, row.model));
      return { up: place?.up, route: place?.route, sent: place?.sent };
    };
    const way = wayIn(cfg);
    const ready = !!way;
    let checked = cfg;
    const unchanged = () => {
      const cur = config();
      if (cur === checked) return true;
      if (!isDeepStrictEqual(wayIn(cur), way)) return false;
      checked = cur;
      return true;
    };
    const slot = ready && paid ? payments.reserve(upstream, "metered") : null;
    let released = false;
    const pin = {
      upstream,
      current: () => !released && ready && unchanged() && (!paid || !!slot?.current()),
      release() {
        released = true;
        slot?.release();
        if (active.get(id)?.pin === pin) active.delete(id);
      },
    };
    if (turn && pin.current()) active.set(id, { row, pin, cfg });
    return pin;
  }
  return {
    start: (id, row) => take(id, row, true),
    grant(id) {
      const { until, remainingMs } = payments.view(id);
      return until && remainingMs ? { until, remainingMs } : null;
    },
    /** @returns {Pin | null} */
    call(headers, name) {
      const id = headers["x-filament-chain"] || headers["x-filament-memory-for"];
      if (!id) return null;
      const held = active.get(id);
      const cfg = held?.cfg || config();
      const summary = headers["x-filament-memory-purpose"] === "compact" || headers["x-filament-fork"] === "compaction";
      if (!held && !summary && !headers["x-filament-fork"]) return null;
      const row = held?.row || marker(id)?.row;
      if (!row?.model) return null;
      if (base(cfg, name) === base(cfg, row.model) ||
          placeOfName(cfg, base(cfg, name))?.up?.id === row.upstream) {
        if (held) return { ...held.pin, release() {} };
        return take(id, row, false);
      }
      const writer = summary && fallbackRows(onPreset(cfg, preset(id))).find((r) => r.model && base(cfg, r.model) === base(cfg, name));
      return writer ? take(id, writer, false) : null;
    },
  };
}
