// @ts-check
import { CliError, EXIT } from "./client.js";
import { EFFORT_LEVELS } from "../core/schema.js";

export const FALLBACK_USAGE = "fallback [show | preview <chat> | set <rows-json> | add <connection> [model [effort]] | remove <row> | move <row> <to> | then next|ask | paid <connection> ask|skip | back on|off | continue on|off] [--yes]";

const usage = () => new CliError("filament " + FALLBACK_USAGE, EXIT.usage);
const words = (row) => [row.upstream, row.model || "keep model", row.effort].filter(Boolean).join(" · ");

function edit(order, action, args) {
  const [a, b, effort] = args;
  const index = (s) => {
    if (!/^[1-9]\d*$/.test(s) || Number(s) > order.rows.length) throw new CliError("Give a row number from filament fallback show.", EXIT.usage);
    return Number(s) - 1;
  };
  if (action === "set" && args.length === 1) {
    try { order.rows = JSON.parse(a); } catch { throw usage(); }
    if (!Array.isArray(order.rows) || order.rows.some((r) => !r || typeof r.upstream !== "string" ||
      (r.model != null && typeof r.model !== "string") || (r.effort != null && !EFFORT_LEVELS.includes(r.effort)))) throw usage();
  } else if (action === "add" && a && args.length <= 3 && (!effort || EFFORT_LEVELS.includes(effort)))
    order.rows.push({ upstream: a, model: b || null, ...(effort && { effort }) });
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
  const { order: was, rows } = await client.get("/fallback-order");
  const show = action === "show";
  if (show && args.length) throw usage();
  let order = show ? was : edit(structuredClone(was), action, args);
  let applied = false;
  let review = "Repeat with --yes to save this order.";
  if (!show && flags.yes === true) {
    try {
      order = (await client.put("/fallback-order", { was, order })).order;
      applied = true;
    } catch (/** @type {any} */ e) {
      if (client.remote || e.status !== 403 || !e.body?.press) throw e;
      review = "This change needs your approval in the desktop app.";
    }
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
