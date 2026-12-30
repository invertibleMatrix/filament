// @ts-check
import { paymentExpiry, whenWords } from "../../lib/accounts.js";
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { paidQuestion, paidYes } from "./fallback-words.js";
import { dialog } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./fallback-words.js").PaidFacts} PaidFacts */

/** @param {AgentRow} row @param {typeof dialog} open @param {PaidFacts} facts @param {typeof h} m @returns {Promise<boolean>} */
function asked(row, open, facts, m) {
  const said = paidQuestion([row.agentName, row.label].filter(Boolean).join(" · ") || row.upstream, row.priority?.payment.billing === "metered", facts);
  return new Promise((resolve) => {
    const choose = (/** @type {boolean} */ yes) => { resolve(yes); d.close(); };
    const d = open({
      title: said.title,
      cls: "acl-sheet acl-consent",
      description: said.text,
      body: said.month && m("div", {}, m("div", { class: "pt-grp" }, m("div", { class: "pt-r" }, m("span", { class: "pt-d pt-grow" }, said.month.label), m("b", {}, said.month.spent)))),
      actions: [
        { label: "Not now", variant: "outline", onClick: () => choose(false) },
        { label: said.yes, onClick: () => choose(true) },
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
    : { method: "POST", body: paidYes(p) });
  const now = (io.clock || Date.now)();
  if (revoke ? payment?.until !== null : !Number.isSafeInteger(payment?.until) || payment.until <= 0)
    throw new Error("Couldn’t confirm paid use. Check Accounts & limits.");
  const note = revoke ? "Paid use is off again. A turn already sent may still cost money." : `Paid use is allowed until ${whenWords(Number(paymentExpiry(payment, now)), now)}.`;
  return { payment, note: `${row.label} · ${note}` };
}
