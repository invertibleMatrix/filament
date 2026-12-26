import type { ModelChoice } from "./catalogue";
import { record } from "./session";

type Fields = Record<string, unknown>;
type Axis<T> = { via: "name" | "setting"; options: T[] };
export type Family = {
  id: string; upstream: string; kind: "model" | "variants"; members: { id: string }[];
  codingAgent?: boolean; label?: string; context_window?: number;
  effort?: { via: "name" | "setting"; levels: string[]; plain?: boolean };
  thinking?: Axis<string>; speed?: Axis<string>; window?: Axis<number> & { standard?: number };
  codexSpeed?: { supported: boolean; fast: boolean };
};
export type Tuning = { effort: string | null; thinking: string; speed: string; window: number; codexSpeed?: string };
export type Change = { patch?: { model?: Fields; loop?: Fields }; unset?: string[] };
type Located = { family: Family; member: { id: string } };
const { locate, familyName, priceLine, tuningOf, levelWords, planWrite, planReset, needsThinking, fitLevel, windowWords }: {
  familyName(f: Family): string;
  priceLine(f: Family): string;
  windowWords(size: number): string;
  locate(rows: Family[], name: string): Located | null;
  levelWords(level: string | null): string;
  fitLevel(levels: string[], level: string | null): string | null;
  tuningOf(at: Located, settings: Fields): Tuning;
  needsThinking(f: Family, level: string | null): boolean;
  planWrite(f: Family, want: Tuning, options: Fields): { patch: Change["patch"] | null };
  planReset(f: Family, options: Fields): { patch: Change["patch"] | null; unset: string[] };
} = require("../../../src/ui/harness/lib/families.js");
const { offered }: { offered(rows: Fields[], upstream: string): boolean } = require("../../../src/ui/lib/accounts.js");
const { sourceNames }: { sourceNames(rows: Fields[]): Map<string, string> } = require("../../../src/ui/lib/providers.js");
export { levelWords, windowWords };
export const words = (s: unknown) => typeof s === "string" ? s.trim() : "";
export const object = (x: unknown) => x == null ? {} : record(x);
const list = (x: unknown) => Array.isArray(x) ? x.map(record) : [];

export function settings(data: Fields, chain: string) {
  const effective = record(data.effective);
  if (data.chainId !== chain || !words(data.hash)) throw new Error("Unknown chat settings");
  const model = record(effective.model);
  const sources = object(data.sources);
  const name = words(model.name) || words(object(data.window).model);
  const permission = words(object(effective.loop).permissions);
  const pinned = data.readOnlyPinned === true;
  const layers = object(data.layers);
  const inherited = object(object(layers.project).loop).permissions ?? object(object(layers.global).loop).permissions ??
    object(object(data.knobs)["loop.permissions"]).default;
  const resetMode = sources["loop.permissions"] === "session" && layers.global && layers.project
    ? modes.find(([id]) => id === inherited)?.[1] : undefined;
  return {
    hash: words(data.hash), model, sources, permission, pinned, resetMode, name, meta: words(model.meta),
    context: Number(object(data.window).tokens) || 0, spend: object(data.usage).usd, usage: object(data.usage),
    cache: object(data.cache), order: words(data.orderAgent), engine: object(data.engine),
  };
}

export type Settings = ReturnType<typeof settings>;

function validFamily(f: Family) {
  const valid = (values: unknown, ok: (value: unknown) => boolean) =>
    Array.isArray(values) && values.length > 0 && values.length <= 64 && new Set(values).size === values.length && values.every(ok);
  const word = (value: unknown) => typeof value === "string" && !!value.trim();
  const tokenCount = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
  for (const axis of [f.effort, f.window, f.thinking, f.speed])
    if (axis != null && axis.via !== "name" && axis.via !== "setting") return false;
  return (!f.effort || valid(f.effort.levels, word)) && (!f.window || valid(f.window.options, tokenCount)) &&
    (!f.speed || valid(f.speed.options, word)) && (!f.thinking || valid(f.thinking.options, word)) &&
    (!f.context_window || tokenCount(f.context_window)) && (!f.codexSpeed || typeof f.codexSpeed.supported === "boolean");
}

export function catalogue(data: Fields, state: Fields, agents: Fields, accounts: Fields) {
  if (!Array.isArray(data.families) || !Array.isArray(accounts.agents)) throw new Error("Unavailable models");
  const upstreams = list(record(state.config).upstreams);
  const providers = sourceNames(upstreams);
  const logins = list(accounts.agents);
  const pack = object(state.pack);
  const locked = !!pack.lock && !!pack.agent;
  const cards = [...list(agents.shipped), ...list(agents.saved), ...list(agents.plugins)]
    .filter((card) => !!words(card.tag) && !card.always);
  const owner = locked && cards.find((c) => c.tag === pack.agent);
  const allowed = owner && Array.isArray(owner.models) ? owner.models : [];
  const families = new Map<string, Family>();
  const rows: ModelChoice[] = [];
  for (const item of data.families) {
    const f = record(item) as Family;
    if (!words(f.id) || !words(f.upstream) || !["model", "variants"].includes(f.kind) ||
      !Array.isArray(f.members) || !f.members.length || !f.members.every((m) => words(m.id))) continue;
    if (!validFamily(f)) throw new Error("Invalid model capabilities");
    if (locked && pack.lock !== "agent" && !allowed.includes(f.id) && !allowed.includes(f.members[0].id)) continue;
    const account = logins.find((r) => r.upstream === f.upstream);
    const up = upstreams.find((r) => r.id === f.upstream);
    if (!offered(logins, f.upstream) || account?.off || up?.enabled === false) continue;
    const key = JSON.stringify([f.upstream, f.id]);
    if (families.has(key)) throw new Error("Ambiguous model");
    const provider = providers.get(f.upstream) || f.upstream;
    const detail = [f.context_window ? windowWords(f.context_window) : "", priceLine(f)].filter(Boolean).join(" · ");
    families.set(key, f);
    rows.push({ key, name: familyName(f), model: f.id, source: f.upstream, provider, detail,
      ids: f.members.map((m) => m.id), agent: f.codingAgent ? f.upstream : undefined });
  }
  return { rows, families, cards: locked ? [] : cards, locked, logins: logins.filter((r) => !r.off) };
}

export type Catalogue = ReturnType<typeof catalogue>;

export function current(s: Settings, catalog: Catalogue) {
  const at = locate([...catalog.families.values()], s.name);
  const tuning = at && tuningOf(at, { ...s.model, thinkingBudget: object(s.model.thinking).budget });
  return { at, tuning };
}

export function pick(s: Settings, catalog: Catalogue, key: string, alone = false): Change {
  const f = catalog.families.get(key);
  if (!f) throw new Error("Unavailable model");
  const before = current(s, catalog).tuning;
  const want = {
    effort: f.effort ? fitLevel(f.effort.levels, before?.effort ?? null) : null,
    speed: before && f.speed?.options.includes(before.speed) ? before.speed : "standard",
    thinking: f.thinking ? before?.thinking ?? "off" : "off",
    window: before && f.window?.options.includes(before.window) ? before.window : 0,
  };
  const patch = planWrite(f, want, { eff: { ...s.model, name: s.name } }).patch;
  if (!alone) return patch ? { patch } : {};
  return { patch: { model: { ...patch?.model, fallbackOrder: false } }, unset: ["model.accountRecovery"] };
}

export function hasOrder(s: Settings, catalog: Catalogue) {
  const source = current(s, catalog).at?.family.upstream;
  const account = catalog.logins.find((login) => login.upstream === source);
  const order = object(object(account?.priority).policy).order;
  return !!s.order || (Array.isArray(order) && order.length > 0);
}

export function persona(s: Settings, card?: Fields): Change {
  const meta = words(card?.tag).replace(/^@/, "").toLowerCase();
  if (meta && Array.isArray(card?.models) && card.models.length)
    return { patch: { model: { meta } }, unset: ["model.name", ...(Object.keys(object(card.efforts)).length ? ["model.effort"] : [])] };
  const pins: Fields = {};
  for (const key of ["name", "effort"])
    if (s.sources["model." + key] === "orchestrator" && s.model[key]) pins[key] = s.model[key];
  return meta ? { patch: { model: { meta, ...pins } } } :
    { ...(Object.keys(pins).length ? { patch: { model: pins } } : {}), unset: ["model.meta"] };
}

export type Option = { section: string; title: string; chosen: boolean; change: Change; detail?: string };

export const modes = [
  ["read-only", "Read-only"], ["edit", "Edit automatically"], ["ask", "Ask before changes"], ["auto", "Full access"],
] as const;

export function adjustments(s: Settings, catalog: Catalogue) {
  const options: Option[] = [];
  const { at, tuning } = current(s, catalog);
  if (!at || !tuning) return options;
  const f = at.family;
  const eff = { ...s.model, name: s.name };
  function axis(key: keyof Tuning, section: string, values: (string | number | null)[]) {
    if (!tuning) return;
    for (const value of values) {
      const want = { ...tuning, [key]: value };
      const think = key === "effort" && needsThinking(f, want.effort);
      if (think) want.thinking = "on";
      if (key === "thinking" && value === "off" && needsThinking(f, want.effort)) {
        const levels = f.effort!.levels.filter((l) => !needsThinking(f, l));
        want.effort = fitLevel(levels, want.effort);
      }
      const plan = planWrite(f, want, { changed: key, eff });
      const label = String(value);
      const title = key === "effort" ? levelWords(want.effort) : key === "window"
        ? value ? windowWords(Number(value)) : "Default" : label[0].toUpperCase() + label.slice(1);
      options.push({ section, title, chosen: value === tuning[key] ||
        (key === "window" && !tuning.window && value === f.window?.standard),
        detail: think && tuning.thinking !== "on" ? "Turns on extended thinking" : undefined,
        change: plan.patch ? { patch: plan.patch } : {} });
    }
  }
  if (f.effort) axis("effort", "Effort", [
    ...(f.effort.via === "setting" || f.effort.plain ? [null] : []), ...f.effort.levels,
  ]);
  if (f.thinking) axis("thinking", "Extended thinking", f.thinking.options);
  if (f.codexSpeed?.supported) axis("codexSpeed", "Speed", ["inherit", "standard", ...(f.codexSpeed.fast ? ["fast"] : [])]);
  else if (f.speed) axis("speed", "Speed", f.speed.options);
  if (f.window) axis("window", "Context window", f.window.options);
  const own = new Set(Object.keys(s.sources).filter((k) => s.sources[k] === "session"));
  const reset = planReset(f, { eff, own });
  if (reset.patch || reset.unset.length) options.push({ section: "Defaults", title: "Use the defaults", chosen: false,
    change: { ...(reset.patch ? { patch: reset.patch } : {}), unset: reset.unset } });
  return options;
}
