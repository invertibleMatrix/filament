// What the made-up machines' chats can run on and are set to: a recorded list of models, folded by the server's own
// rules (test/model-book.test.js), and each chat's own settings, which stand while the app runs.
import type { Row } from "../store/disk";
import { sampleFigures } from "./beside";
import book from "./models.json";

const on = (path: string, value: unknown) => path.split(".").reduceRight<unknown>((all, key) => ({ [key]: all }), value);
const isSection = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const merged = (was: any, more: any): any => (isSection(more) ? { ...(isSection(was) ? was : {}), ...Object.fromEntries(Object.entries(more).map(([key, value]) => [key, merged(was?.[key], value)])) } : more);
/** A machine's settings as its document has them beside their paths. */
export const nested = (flat: Record<string, unknown>) => ({
  effective: Object.entries(flat).filter(([, value]) => value !== undefined).reduce((all, [path, value]) => merged(all, on(path, value)), { model: { name: "claude-opus-5-6", effort: "high" } } as any),
  sources: Object.fromEntries(Object.keys(flat).map((path) => [path, "yours"])),
});
export const flatten = (patch: object, at = ""): [string, unknown][] =>
  Object.entries(patch).flatMap(([key, value]) => (isSection(value) ? flatten(value, `${at}${key}.`) : [[at + key, value] as [string, unknown]]));

const PAID = { billing: "metered", until: null as number | null, review: "sample", reason: "", busy: false };
const FIRST = { "loop.permissions": "ask", "model.effort": "high", "model.fallbackOrder": true, "context.compaction.thresholdPercent": 85, "context.compaction.mode": "ask", "context.compaction.agent": "suggested" };
/** The model a chat's row names without its source, as the list has it. */
const listed = ({ model, upstream }: { model: string; upstream?: string }) => {
  const all = book.answer.models.filter((one) => one.id === model || one.id.endsWith(`/${model}`));
  return (all.find((one) => one.upstream === upstream) ?? all.at(-1))?.id ?? model;
};

/** The machines' Fallback order and what their chats are set to, as the sheets leave them. */
export function createBook() {
  let order: any = { rows: [{ upstream: "claude", model: null }, { upstream: "codex", model: "codex/gpt-6.3-astra" }, { upstream: "openrouter", model: "openrouter/z-ai/glm-5.3" }], then: "next", goOn: true, goBack: true, paid: {} };
  let presets: any[] = [];
  let until: number | null = null;
  const rowsOf = ({ rows }: any): any[] => rows.map((row: any) => ({ ...row, ...(row.upstream === "openrouter" ? { payment: { ...PAID, until }, month: 3.4 } : { payment: { billing: "plan", until: null, review: null, reason: "" } }) }));
  const orders = () => ({ order, presets, rows: rowsOf(order), presetRows: Object.fromEntries(presets.map((one) => [one.id, rowsOf(one)])) });
  /** What each chat is set to that its machine's defaults do not say, and the rules it forgot. */
  const own = new Map<string, Record<string, unknown>>();
  /** The window the person said of a chat's model. */
  const windows = new Map<string, number>();
  const forgot = new Set<string>();
  function settingsOf(row: Row) {
    const mine = own.get(row.chain as string) ?? {};
    const flat: Record<string, unknown> = { "model.name": listed(row.ranOn as { model: string }), ...FIRST, ...mine };
    const figures = sampleFigures(row, String(flat["model.name"]));
    const said = windows.get(String(flat["model.name"]));
    return {
      ...figures, ...(said ? { window: { ...figures.window, tokens: said, source: "you", own: true } } : {}),
      flat, effective: Object.entries(flat).reduce((all, [path, value]) => merged(all, on(path, value)), {}), sources: Object.fromEntries(Object.keys(flat).map((path) => [path, path in mine ? "session" : "global"])),
      rulesInForce: [{ tool: "bash", pattern: "npm test", verdict: "allow", from: "chat" }, { tool: "bash", pattern: "rm *", verdict: "deny", from: "project" }].filter(({ pattern }) => !forgot.has(`${row.chain} ${pattern}`)),
      orderAgent: flat["model.fallbackOrder"] ? "claude-code" : null, hash: JSON.stringify(flat),
    };
  }
  /** What a machine answers of these; undefined for what is none of them. */
  return function answer(method: string, path: string, body: any, rows: readonly Row[]): unknown {
    if (path === "/api/models" || path === "/api/models?all=1") return book.answer;
    if (path === "/api/upstreams") return { upstreams: [...book.upstreams, { id: "deepseek", name: "DeepSeek", type: "openai-compatible", enabled: false }].map((one) => ({ ...one, key: { stored: true } })) };
    if (path === "/api/fallback-order/chats") return method === "GET" ? { alone: 0, presets: {} } : { was: [], left: [] };
    if (path === "/api/agent-accounts/openrouter/payment") return { payment: { ...PAID, until: until = method === "DELETE" ? null : Date.now() + 60 * 60_000 } };
    if (path === "/api/fallback-order") {
      if (method === "PUT" && body.order) order = body.order;
      if (method === "PUT" && body.presets) presets = body.presets.map((one: any) => ({ id: `${one.name}`.toLowerCase(), ...one }));
      return orders();
    }
    const [, chain = "", what] = /^\/api\/sessions\/([^/]+)\/(settings|fallback|window|rules\/forget)(?:$|\?)/.exec(path) ?? [];
    const row = rows.find((one) => one.id === `chat:${chain}`);
    if (!row || (what === "window" && method !== "PUT")) return;
    const now = settingsOf(row);
    if (what === "window") {
      const model = String(now.flat["model.name"]);
      if (body.tokens === null) windows.delete(model);
      else windows.set(model, body.tokens);
      return settingsOf(row);
    }
    if (what === "fallback") {
      const at = book.answer.models.find(({ id }) => id === now.flat["model.name"])?.upstream ?? "claude";
      const all = rowsOf(order);
      return { kind: "stay", current: all.find(({ upstream }) => upstream === at) ?? { upstream: at, model: null }, rows: all };
    }
    if (what === "rules/forget") forgot.add(`${chain} ${body.pattern}`);
    if (method === "PATCH") own.set(chain, Object.fromEntries(Object.entries({ ...own.get(chain), ...Object.fromEntries(flatten(body.patch ?? {})) }).filter(([at]) => !body.unset?.includes(at))));
    return settingsOf(row);
  };
}
