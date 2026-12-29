// @ts-check
import { CliError, EXIT } from "./client.js";
import { SUBAGENT_EFFORTS } from "../core/schema.js";

export const FALLBACK_USAGE = "fallback [show | preview <chat> | set <rows-json> | add <connection> [model [effort [window]]] | remove <row> | move <row> <to> | then next|ask | paid <connection> ask|skip | back on|off | continue on|off | chats] [--yes]";

const usage = () => new CliError("filament " + FALLBACK_USAGE, EXIT.usage);
const words = (row) => [row.upstream, row.model || "keep model", row.model && (row.effort ? row.effort === "model" ? "its own effort" : row.effort : "the chat's effort"), row.window && `${row.window} tokens`].filter(Boolean).join(" · ");

function edit(order, action, args) {
  const [a, b, effort, window] = args;
  const index = (s) => {
    if (!/^[1-9]\d*$/.test(s) || Number(s) > order.rows.length) throw new CliError("Give a row number from filament fallback show.", EXIT.usage);
    return Number(s) - 1;
  };
  if (action === "set" && args.length === 1) {
    try { order.rows = JSON.parse(a); } catch { throw usage(); }
    if (!Array.isArray(order.rows) || order.rows.some((r) => !r || typeof r.upstream !== "string" ||
      (r.model != null && typeof r.model !== "string") || (r.effort != null && !SUBAGENT_EFFORTS.includes(r.effort)))) throw usage();
  } else if (action === "add" && a && args.length <= 4 && (!effort || SUBAGENT_EFFORTS.includes(effort)) && (!window || /^\d+$/.test(window)))
    order.rows.push({ upstream: a, model: b || null, ...(effort && { effort }), ...(window && { window: Number(window) }) });
  else if (action === "remove" && args.length === 1) order.rows.splice(index(a), 1);
  else if (action === "move" && args.length === 2) {
    const to = index(b);
    order.rows.splice(to, 0, ...order.rows.splice(index(a), 1));
  } else if (action === "then" && args.length === 1 && ["next", "ask"].includes(a)) order.then = a;
  else if (action === "paid" && args.length === 2 && ["skip", "ask"].includes(b)) order.paid = { ...order.paid, [a]: b };
  else if (["back", "continue"].includes(action) && args.length === 1 && ["on", "off"].includes(a))
    order[action === "back" ? "goBack" : "goOn"] = a === "on";
  else throw usage();
  return order;
}

const NEEDS_APP = "This change needs your approval in the desktop app.";
/** What a change answers, or null where only the person may make it, in the app. @template T @param {any} client @param {() => Promise<T>} change */
async function approved(client, change) {
  try {
    return await change();
  } catch (/** @type {any} */ e) {
    if (client.remote || e.status !== 403 || !e.body?.press) throw e;
    return null;
  }
}

/** @param {import("./flows.js").Ctx} ctx @param {string[]} args */
export async function fallbackOrder({ client, flags, out }, [action = "show", ...args]) {
  if (action === "preview") {
    if (!args[0] || args.length !== 1) throw usage();
    const view = await client.get("/sessions/" + encodeURIComponent(args[0]) + "/fallback");
    if (flags.json === true) out(JSON.stringify(view));
    else if (!view) out("This chat has no model fallback to preview.");
    else {
      out(`Current · ${words(view.current)}`);
      out(`${view.kind} · ${view.row ? words(view.row) : view.current.reason || "No available row"}`);
      for (const row of view.rows) if (row.reason) out(`${row.upstream} · ${row.reason}`);
    }
    return;
  }
  if (action === "chats") {
    if (args.length) throw usage();
    const { alone } = await client.get("/fallback-order/chats");
    const chats = (n) => `${n} chat${n === 1 ? "" : "s"}`;
    const done = alone && flags.yes === true ? await approved(client, () => client.post("/fallback-order/chats", { all: true })) : null;
    if (!done) {
      const review = flags.yes === true ? NEEDS_APP : `Repeat with --yes to use the order in ${alone === 1 ? "it" : "them"}.`;
      if (flags.json === true) out(JSON.stringify({ alone, applied: false, needsPerson: alone > 0, ...(alone && { review }) }));
      else out(alone ? `${chats(alone)} ${alone === 1 ? "runs" : "run"} on one connection alone and won’t fall back. ${review}` : "Every chat uses the order.");
      return alone ? EXIT.needsPerson : undefined;
    }
    const { was, left } = done;
    if (flags.json === true) out(JSON.stringify({ alone: left.length, applied: true, was, left }));
    else {
      out(`${chats(was.length)} now use${was.length === 1 ? "s" : ""} the order.`);
      for (const { id, error } of left) out(`Not changed · ${id} · ${error}`);
    }
    return left.length ? EXIT.failed : undefined;
  }
  const { order: was, rows } = await client.get("/fallback-order");
  const show = action === "show";
  if (show && args.length) throw usage();
  let order = show ? was : edit(structuredClone(was), action, args);
  let applied = false;
  let review = "Repeat with --yes to save this order.";
  if (!show && flags.yes === true) {
    const saved = await approved(client, () => client.put("/fallback-order", { was, order }));
    if (saved) order = saved.order;
    else review = NEEDS_APP;
    applied = !!saved;
  }
  const needsPerson = !show && !applied;
  if (flags.json === true) out(JSON.stringify({ order, applied, needsPerson, ...(needsPerson && { review }), ...(show && { rows }) }));
  else {
    out(`${show ? "Current" : applied ? "Saved" : "Proposed"} order · ${order.then} · go back ${order.goBack ? "on" : "off"} · continue ${order.goOn ? "on" : "off"}`);
    order.rows.forEach((row, i) => out(`${i + 1}. ${words(row)} · paid ${order.paid?.[row.upstream] || "ask"}${show && rows[i].reason ? " · " + rows[i].reason : ""}`));
    if (!show) out("This affects all chats on the order. Payment requires separate approval.");
    if (needsPerson) out(review);
  }
  if (needsPerson) return EXIT.needsPerson;
}
