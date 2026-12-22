// @ts-check
// Token usage as each wire format reports it → Filament's one shape { input, output, cacheRead, cacheWrite,
// cacheWrite30m, cacheWrite1h, cacheWrite12h, thinking, providerCost }. Lifetime counts are shares of cacheWrite.
// A cache count is set only where the usage carried one, at 0 too: a usage with neither `cacheRead` nor `cacheWrite`
// is one whose provider said nothing of its cache (core/cache-facts.js `saysCache`).

export function usageFromAnthropic(u, into = {}) {
  if (!u || typeof u !== "object") return into;
  if (u.input_tokens != null) into.input = u.input_tokens;
  if (u.output_tokens != null) into.output = u.output_tokens;
  if (u.cache_read_input_tokens != null) into.cacheRead = u.cache_read_input_tokens;
  if (u.cache_creation_input_tokens != null) into.cacheWrite = u.cache_creation_input_tokens;
  // Of those writes, the ones an hour's cache holds (Anthropic's `cache_creation` split): they cost twice the input
  // price, not the 1.25× of five minutes'.
  if (u.cache_creation?.ephemeral_1h_input_tokens != null) into.cacheWrite1h = u.cache_creation.ephemeral_1h_input_tokens;
  if (u.output_tokens_details?.thinking_tokens != null)
    into.thinking = u.output_tokens_details.thinking_tokens;
  return into;
}

/** Keep a real zero distinct from a missing counter. @param {unknown} value */
const count = value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/**
 * Responses counts cache reads and writes in the prompt. The optional lifetime breakdown can also be
 * the only write count supplied. Bound each share by its total so a bad split cannot increase the bill.
 * The same details travel through the loop's intermediate Chat Completions representation.
 * @param {any} into @param {any} details
 */
function takeWrites(into, details) {
  const split = details?.cache_write_tokens_details;
  const short = count(split?.ttl_30m_tokens);
  const long = count(split?.ttl_12h_tokens);
  const total = count(details?.cache_write_tokens);
  if (total == null && short == null && long == null) return;
  const wrote = Math.min(into.input ?? Infinity, total ?? ((short ?? 0) + (long ?? 0)));
  if (into.input != null) into.input -= wrote;
  into.cacheWrite = wrote;
  if (short != null) into.cacheWrite30m = Math.min(wrote, short);
  if (long != null) into.cacheWrite12h = Math.min(Math.max(0, wrote - (short || 0)), long);
}

/** The write fields only, to carry the reported split across wire conversions. @param {any} tokens */
export function cacheWriteDetails(tokens) {
  if (tokens.cacheWrite == null) return {};
  return {
    cache_write_tokens: tokens.cacheWrite,
    ...(tokens.cacheWrite30m != null || tokens.cacheWrite12h != null ? {
      cache_write_tokens_details: {
        ...(tokens.cacheWrite30m != null ? { ttl_30m_tokens: tokens.cacheWrite30m } : {}),
        ...(tokens.cacheWrite12h != null ? { ttl_12h_tokens: tokens.cacheWrite12h } : {}),
      },
    } : {}),
  };
}

/**
 * Reasoning tokens a Chat Completions usage counts beside `completion_tokens`, not in it: xAI names them in the details,
 * Gemini only in the total. 0 where the total is prompt and completion, or the rest of it is something else.
 * @param {any} u
 */
function reasoningApart(u) {
  if (count(u.prompt_tokens) == null || count(u.completion_tokens) == null) return 0;
  const rest = (count(u.total_tokens) ?? 0) - u.prompt_tokens - u.completion_tokens;
  if (rest <= 0) return 0;
  const reasoning = count(u.completion_tokens_details?.reasoning_tokens);
  if (reasoning != null) return rest === reasoning ? reasoning : 0;
  const cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  const wrote = u.prompt_tokens_details?.cache_write_tokens ?? 0;
  return rest === cached || rest === wrote || rest === cached + wrote ? 0 : rest;
}

export function usageFromOpenAI(u, into = {}) {
  if (!u || typeof u !== "object") return into;
  if (u.prompt_tokens != null) into.input = u.prompt_tokens;
  if (u.completion_tokens != null) into.output = u.completion_tokens;
  if (u.prompt_tokens_details?.cached_tokens != null) {
    into.cacheRead = u.prompt_tokens_details.cached_tokens;
    into.input = Math.max(0, (u.prompt_tokens || 0) - into.cacheRead);
  }
  if (u.prompt_cache_hit_tokens != null) {
    into.cacheRead = u.prompt_cache_hit_tokens;
    // The hits are part of the prompt: a server that says no misses leaves them to be taken out of it.
    into.input =
      u.prompt_cache_miss_tokens ?? (u.prompt_tokens != null ? Math.max(0, u.prompt_tokens - into.cacheRead) : into.input);
  }
  takeWrites(into, u.prompt_tokens_details);
  if (u.completion_tokens_details?.reasoning_tokens != null)
    into.thinking = u.completion_tokens_details.reasoning_tokens;
  const apart = reasoningApart(u);
  if (apart) {
    into.output += apart;
    into.thinking = apart;
  }
  if (typeof u.cost_in_usd_ticks === "number") into.providerCost = u.cost_in_usd_ticks / 1e10; // xAI states what it charged (1 tick = 1e-10 USD)
  return into;
}

// A Responses object's usage. Only uncached, unwritten tokens count as ordinary input.
export function usageFromResponses(u, into = {}) {
  if (!u || typeof u !== "object") return into;
  const prompt = count(u.input_tokens);
  const cached = count(u.input_tokens_details?.cached_tokens);
  if (prompt != null) into.input = Math.max(0, prompt - (cached || 0));
  if (cached != null) into.cacheRead = Math.min(prompt ?? Infinity, cached);
  takeWrites(into, u.input_tokens_details);
  if (u.output_tokens != null) into.output = u.output_tokens;
  if (u.output_tokens_details?.reasoning_tokens != null)
    into.thinking = u.output_tokens_details.reasoning_tokens;
  if (typeof u.cost_in_usd_ticks === "number") into.providerCost = u.cost_in_usd_ticks / 1e10; // xAI states what it charged (1 tick = 1e-10 USD)
  return into;
}

/**
 * The service tier a provider says it served (xAI and OpenAI name it on every chunk: `"service_tier":"priority"`),
 * read off the raw upstream bytes — the stream the client gets may be translated and carry it no more. The last one
 * named wins. A tier quoted inside a model's own text arrives escaped (`\"service_tier\"`) and never matches.
 */
export function createTierSniffer() {
  let tail = "";
  /** @type {string | null} */
  let tier = null;
  return {
    /** @param {string} text */
    feed(text) {
      const s = tail + String(text || "");
      for (const m of s.matchAll(/"service_tier"\s*:\s*"([A-Za-z0-9_-]{1,32})"/g)) tier = m[1];
      tail = s.slice(-64);
    },
    /** @returns {string | null} */
    get tier() {
      return tier;
    },
  };
}
