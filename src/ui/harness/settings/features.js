// @ts-check
// The Feature board (HarnessV2 §10.6): one row per feature — its global switch, its state in the open session, a
// number from the owner's own traffic, where the evidence lives. Every number is the server's (`GET /api/features`).
import { h } from "../../lib/dom.js";
import { fmt } from "../../lib/format.js";
import { shortWhen } from "../../lib/claims.js";
import { api } from "../lib/api.js";

/**
 * One feature as a row of the board: its switch's state in the server's words, with the config path as the line's
 * tooltip, as on the badge (HarnessV3-Launch LD-D10).
 * @param {any} f  a Feature (app/features.js)
 * @param {typeof h} [mk]
 */
export function featureRow(f, mk = h) {
  const sw = mk("span", { class: `zc-badge feature-switch ${f.switch.on ? "on" : "off"}`, title: f.switch.key }, f.switch.on ? "on" : "off");
  const sess = f.session
    ? mk("div", { class: "feature-session" },
        mk("span", { class: `dot ${f.session.on === true ? "on" : f.session.on === false ? "off" : "na"}` }),
        mk("span", {}, f.session.state),
        f.session.detail ? mk("div", { class: "muted small" }, f.session.detail) : null)
    : mk("span", { class: "muted small" }, "open a session to see its state");
  return mk("div", { class: "settings-row feature-row", "data-feature": f.id },
    mk("div", { class: "settings-row-text" },
      mk("div", { class: "settings-row-label" }, f.label, " ", sw),
      mk("div", { class: "settings-row-desc" }, f.what),
      mk("div", { class: "muted small", title: f.switch.key }, f.switch.value)),
    mk("div", { class: "feature-cells" },
      mk("div", { class: "feature-cell" }, mk("div", { class: "feature-cell-k" }, "in this session"), sess),
      mk("div", { class: "feature-cell" }, mk("div", { class: "feature-cell-k" }, "from your sessions"),
        mk("div", { class: "feature-count" }, fmt.n(f.count.value)),
        mk("div", { class: "muted small" }, `${f.count.what} (${f.count.source === "archive" ? "memory's archive" : "your traffic"})`)),
      mk("div", { class: "feature-cell feature-actions" },
        mk("a", { class: "ghost sm btn-link", href: f.evidence.href }, f.evidence.label))));
}

/**
 * The board's own line: where its numbers come from, and nothing the page's header already said (HarnessV3-Launch
 * LD-D18). Memory's archive is named only when the board read one.
 * @param {{ window: { records: number, oldest: string | null }, archive?: boolean }} board
 */
export function sourcesLine(board) {
  const n = board.window.records;
  if (!n) return board.archive ? "From memory's archive: your own traffic has no requests yet." : "Your own traffic has no requests yet.";
  const when = shortWhen(board.window.oldest);
  const traffic = n === 1 ? `the last request${when ? `, on ${when}` : ""}` : `the last ${fmt.n(n)} requests${when ? `, since ${when}` : ""}`;
  return `From your own traffic: ${traffic}${board.archive ? ", and memory's archive" : ""}.`;
}

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, getChain?: () => string | undefined }} cb
 * @param {{ api?: (path: string, o?: any) => Promise<any> }} [io]  the admin API (a test's stand-in)
 */
export async function renderFeatures(body, cb, io = {}) {
  const call = io.api || api;
  const chainId = cb.getChain?.() || null;
  body.replaceChildren(h("p", { class: "muted small" }, "loading the board…"));
  /** @type {any} */
  let board;
  try {
    board = await call(`/features${chainId ? `?session=${encodeURIComponent(chainId)}` : ""}`);
  } catch (/** @type {any} */ e) {
    body.replaceChildren(h("p", { class: "err" }, `the board could not be read: ${e?.message || e}`));
    return;
  }
  const intro = h("p", { class: "set-desc" }, sourcesLine(board));
  body.replaceChildren(intro, h("div", { class: "feature-board" }, ...board.features.map((f) => featureRow(f))));
}
