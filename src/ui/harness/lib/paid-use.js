// @ts-check
import { paymentExpiry, whenWords } from "../../lib/accounts.js";
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { dialog } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** What the question can say of the price: the model by name, what reading this chat there costs, and the month so far, in dollars. @typedef {{ model?: string, cost?: number | null, month?: number | null }} PaidFacts */

/** How long one yes to paid use lasts. */
const HOUR_MS = 3_600_000;

/** @param {number} n */
export const dollars = (n) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

/** @param {AgentRow} row @param {typeof dialog} open @param {PaidFacts} facts @param {typeof h} m @returns {Promise<boolean>} */
function asked(row, open, facts, m) {
  const metered = row.priority?.payment.billing === "metered";
  const who = [row.agentName, row.label].filter(Boolean).join(" · ") || row.upstream;
  const price = metered ? `${facts.model || "It"} bills per call${facts.cost ? `: about ${dollars(facts.cost)} to read this chat once` : ""}.`
    : "Its plan is used up. What runs there is extra usage, billed to that account.";
  return new Promise((resolve) => {
    const choose = (/** @type {boolean} */ yes) => { resolve(yes); d.close(); };
    const d = open({
      title: `Allow paid turns on ${who} for an hour?`,
      cls: "acl-sheet acl-consent",
      description: `${price} Every chat on the order may use it, with no spending cap. After the hour Filament asks again.`,
      body: facts.month == null ? null : m("div", {}, m("div", { class: "pt-grp" }, m("div", { class: "pt-r" }, m("span", { class: "pt-d pt-grow" }, `This month on ${who}`), m("b", {}, dollars(facts.month))))),
      actions: [
        { label: "Not now", variant: "outline", onClick: () => choose(false) },
        { label: "Allow for 1 hour", onClick: () => choose(true) },
      ],
      onClose: () => resolve(false),
    });
  });
}

/**
 * Allows paid use of a connection for an hour, once the person said yes, or takes it back. Undefined where they did not.
 * @param {AgentRow} row @param {boolean} revoke
 * @param {{ api?: typeof api, dialog?: typeof dialog, h?: typeof h, clock?: () => number, facts?: PaidFacts }} io
 */
export async function changePaidUse(row, revoke, io) {
  const p = row.priority?.payment;
  if (!p || (!revoke && (!p.review || !["extra", "metered"].includes(p.billing || "")))) return;
  if (!revoke && !await asked(row, io.dialog || dialog, io.facts || {}, io.h || h)) return;
  const { payment } = await (io.api || api)(`/agent-accounts/${encodeURIComponent(row.upstream)}/payment`, revoke
    ? { method: "DELETE" }
    : { method: "POST", body: { billing: p.billing, review: p.review, durationMs: HOUR_MS, uncapped: true } });
  const now = (io.clock || Date.now)();
  if (revoke ? payment?.until !== null : !Number.isSafeInteger(payment?.until) || payment.until <= 0)
    throw new Error("Couldn’t confirm paid use. Check Accounts & limits.");
  const note = revoke ? "Paid use is off again. A turn already sent may still cost money." : `Paid use is allowed until ${whenWords(Number(paymentExpiry(payment, now)), now)}.`;
  return { payment, note: `${row.label} · ${note}` };
}
