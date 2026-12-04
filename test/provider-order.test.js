// @ts-check
// Add a provider's order (the owner's of 12-05: "the first one should be Open AI Compatible, Second one should be
// Anthropic Compatible, Third one should be Open AI, fourth Anthropic, fifth Google key and then rest can be sorted by
// name"): the server sends the catalogue in it (GET /api/providers, which the command line's `filament keys add` lists
// from), and every page puts the compatible addresses first through its own copy of the order, held here to the core's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPATIBLE, LEAD_PROVIDERS, PROVIDERS, inAddOrder as coreOrder } from "../src/core/providers.js";
import { ADD_LEADS, CUSTOM, inAddOrder as pageOrder } from "../src/ui/lib/providers.js";

/** Names as the person reads them, compared as the order compares them. @param {{ name: string }[]} list */
const byName = (list) => list.map((p) => p.name).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

// (fails before: yes: the catalogue went out in the order it was written, Z.AI first)
test("the catalogue goes out with OpenAI, Anthropic and Google Gemini first, the rest by name; the catalogue itself keeps its order", () => {
  const out = coreOrder(PROVIDERS);
  assert.deepEqual(out.slice(0, 3).map((p) => p.id), ["openai", "anthropic", "gemini"]);
  assert.deepEqual(out.slice(3).map((p) => p.name), byName(PROVIDERS.filter((p) => !LEAD_PROVIDERS.includes(p.id))));
  assert.equal(out.length, PROVIDERS.length, "every provider, once");
  assert.equal(PROVIDERS[0].id, "zai", "its lookups read the catalogue as written");
});

// (fails before: yes: the compatible addresses came last, the console's two tiles and Settings' one Another address)
test("a page's tiles: OpenAI Compatible, Anthropic Compatible, OpenAI, Anthropic, Google Gemini, then the rest by name, Qoder among them", () => {
  const qoder = { id: "qoder-cloud", name: "Qoder" };
  const out = pageOrder([qoder, ...PROVIDERS, ...CUSTOM]);
  assert.deepEqual(out.slice(0, 5).map((p) => p.name), ["OpenAI Compatible", "Anthropic Compatible", "OpenAI", "Anthropic", "Google Gemini"]);
  assert.deepEqual(out.slice(5).map((p) => p.name), byName([qoder, ...PROVIDERS.filter((p) => !LEAD_PROVIDERS.includes(p.id))]));
  assert.deepEqual(CUSTOM.map((c) => c.type), ["openai-compatible", "anthropic-compatible"], "each tile the API it speaks");
});

// (fails before: yes: no copy to hold)
test("the page's leads are the compatible addresses, then the core's leads in the core's order; its compatible tiles are the core's", () => {
  assert.deepEqual(ADD_LEADS, [...CUSTOM.map((c) => c.id), ...LEAD_PROVIDERS]);
  assert.deepEqual(CUSTOM.map(({ type, name, example, blurb }) => ({ type, name, example, blurb })), COMPATIBLE.map((c) => ({ ...c })), "what the command line offers, word for word");
});
