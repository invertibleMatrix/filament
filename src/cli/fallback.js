// @ts-check
import { CliError, EXIT } from "./client.js";
import { flagValue } from "./flows.js";
import { presetId } from "../core/fallback-order.js";
import { SUBAGENT_EFFORTS } from "../core/schema.js";

export const FALLBACK_USAGE = "fallback [show | preview <chat> | set <rows-json> | add <connection> [model [effort [window]]] | remove <row> | move <row> <to> | then next|ask | paid <connection> ask|skip | back on|off | continue on|off | presets [new <name> | rename <preset> <name> | delete <preset>] | use <preset|default> <chat> | chats] [--preset <preset>] [--yes]";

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

/** The preset a person names, by its id or its name. @param {any[]} presets @param {string} named */
function presetOf(presets, named) {
  const found = presets.find((p) => p.id === named) || presets.find((p) => p.name.toLowerCase() === named.toLowerCase());
  if (!found) throw new CliError(`No preset is called "${named}". ${presets.length ? `There is ${presets.map((p) => p.name).join(", ")}` : "Make one with filament fallback presets new <name>"}.`, EXIT.failed);
  return found;
}

/** @param {any[]} presets @param {string[]} args @param {any} order  the order a new one is a copy of */
function editPresets(presets, [action, named, ...rest], order) {
  if (action === "new" && named) {
    const name = [named, ...rest].join(" ");
    return [...presets, { ...structuredClone(order), id: presetId(name), name }];
  }
  if (action === "rename" && named && rest.length) {
    const was = presetOf(presets, named);
    return presets.map((p) => (p === was ? { ...p, name: rest.join(" ") } : p));
  }
  if (action === "delete" && named && !rest.length) {
    const was = presetOf(presets, named);
    return presets.filter((p) => p !== was);
  }
  throw usage();
}

/** @param {import("./flows.js").Ctx} ctx @param {string[]} args */
export async function fallbackOrder({ client, flags, out }, [action = "show", ...args]) {
  if ("preset" in flags && !flagValue(flags, "preset")) throw usage();
  if (action === "use") {
    const [named, chat] = args;
    if (!named || !chat || args.length !== 2) throw usage();
    const { presets } = await client.get("/fallback-order");
    const to = named === "default" ? null : presetOf(presets, named);
    const change = { patch: { model: { fallbackOrder: true, ...(to && { fallbackPreset: to.id }) } }, ...(!to && { unset: ["model.fallbackPreset"] }) };
    const saved = await approved(client, () => client.patch(`/sessions/${encodeURIComponent(chat)}/settings`, change));
    if (flags.json === true) out(JSON.stringify({ chat, preset: to?.id ?? null, applied: !!saved, ...(!saved && { needsPerson: true, review: NEEDS_APP }) }));
    else out(saved ? `Chat ${chat} uses ${to ? to.name : "the default order"}.` : NEEDS_APP);
    return saved ? undefined : EXIT.needsPerson;
  }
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
  const view = await client.get("/fallback-order");
  const { presets } = view;
  const on = "preset" in flags ? presetOf(presets, flagValue(flags, "preset")) : null;
  const was = on || view.order;
  const rows = on ? view.presetRows[on.id] : view.rows;
  const show = action === "show" || (action === "presets" && !args.length);
  if (action === "presets" && show) {
    if (flags.json === true) out(JSON.stringify({ presets }));
    else if (!presets.length) out("No presets. Make one with filament fallback presets new <name>.");
    else for (const p of presets) out(`${p.name} · ${p.id} · ${p.rows.map((row) => row.model || row.upstream).join(" → ") || "empty"}`);
    return;
  }
  if (show && args.length) throw usage();
  /** The whole list of presets as it would be saved, where the change is to it. */
  const list = action === "presets" ? editPresets(presets, args, was) : null;
  let order = show ? was : list ? list.find((p) => !presets.includes(p)) || presets.find((p) => !list.includes(p)) : edit(structuredClone(was), action, args);
  let applied = false;
  let review = "Repeat with --yes to save this order.";
  if (!show && flags.yes === true) {
    const body = list || on ? { was: presets, presets: list || presets.map((p) => (p === on ? order : p)) } : { was, order };
    const saved = await approved(client, () => client.put("/fallback-order", body));
    if (saved) order = list || on ? saved.presets.find((p) => p.id === order.id) || order : saved.order;
    else review = NEEDS_APP;
    applied = !!saved;
  }
  const needsPerson = !show && !applied;
  if (flags.json === true) out(JSON.stringify({ order, applied, needsPerson, ...(needsPerson && { review }), ...(show && { rows }) }));
  else {
    out(`${show ? "Current" : args[0] === "delete" && list ? (applied ? "Deleted" : "To delete") : applied ? "Saved" : "Proposed"} ${order.id ? `preset ${order.name}` : "order"} · ${order.then} · go back ${order.goBack ? "on" : "off"} · continue ${order.goOn ? "on" : "off"}`);
    order.rows.forEach((row, i) => out(`${i + 1}. ${words(row)} · paid ${order.paid?.[row.upstream] || "ask"}${show && rows[i].reason ? " · " + rows[i].reason : ""}`));
    if (!show) out(`This affects all chats on the ${order.id ? "preset" : "order"}. Payment requires separate approval.`);
    else if (!on && presets.length) out(`Presets · ${presets.map((p) => p.name).join(", ")}`);
    if (needsPerson) out(review);
  }
  if (needsPerson) return EXIT.needsPerson;
}
