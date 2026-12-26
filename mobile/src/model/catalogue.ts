import type { Reply } from "../../modules/filament-transport";
import { record } from "./session";

const { familyName, prettyModel, priceLine, windowWords }: {
  familyName: (family: { id: string; label?: string }) => string;
  prettyModel: (id: string) => string;
  priceLine: (family: { billing?: string; codingAgent: boolean; price?: { input: number; output: number } }) => string;
  windowWords: (size: number) => string;
} = require("../../../src/ui/harness/lib/families.js");

export { prettyModel };

export type ModelChoice = {
  key: string;
  name: string;
  model: string;
  source: string;
  provider: string;
  agent?: string;
  detail?: string;
  ids: string[];
};

function words(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 256) : "";
}

function pricing(value: unknown) {
  if (!value) return;
  const { input, output } = record(value);
  if (typeof input === "number" && Number.isFinite(input) && input >= 0 &&
      typeof output === "number" && Number.isFinite(output) && output >= 0) return { input, output };
}

// View-only pairings can read the saved routes. A family can include hidden variants.
export function readCatalogue(reply: Reply): ModelChoice[] {
  if (reply.status !== 200 || reply.body.length > 4 * 1024 * 1024) throw new Error("Catalogue unavailable");
  const { models } = record(JSON.parse(reply.body));
  if (!Array.isArray(models)) throw new Error("Invalid catalogue");
  const rows = new Map<string, ModelChoice>();
  for (const item of models) {
    const family = record(item);
    const upstream = record(family.upstream);
    if (upstream.enabled !== true || !Array.isArray(family.members)) continue;
    const ids = family.members.map(record).filter((m) => m.hidden === false).map((m) => words(m.id)).filter(Boolean);
    const source = words(upstream.id);
    const model = words(family.id);
    if (!ids.length || !source || !model) continue;
    const key = JSON.stringify([source, model]);
    const codingAgent = upstream.agent === true;
    const size = family.contextWindow;
    const detail = [
      typeof size === "number" && size > 0 && Number.isSafeInteger(size) ? windowWords(size) : "",
      priceLine({ billing: words(family.billing), codingAgent, price: pricing(family.price) }),
    ].filter(Boolean).join(" · ");
    rows.set(key, {
      key, ids, source, model, name: familyName({ id: model, label: words(family.label) }),
      provider: words(upstream.name) || source, agent: codingAgent ? source : undefined, detail,
    });
  }
  return [...rows.values()];
}
