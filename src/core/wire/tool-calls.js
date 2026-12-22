// @ts-check
// Tool calls across providers: which call a streamed piece belongs to, and call ids each provider accepts.
import { createHash } from "node:crypto";

/** @param {string} text */
const isJson = (text) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * Numbers a streamed reply's tool calls in the order they begin. Some servers give every call index 0, or none: a
 * piece that names a function under another id, or once the call before it is whole, begins a call of its own.
 */
export function createCallNumbers() {
  /** @type {Map<number, { n: number, id: string, name: string, args: string }>} */
  const calls = new Map();
  let count = 0;
  let last = 0;
  /** @param {any} tc */
  const slotOf = (tc) => tc.index ?? last;
  return {
    /** The number of the call a piece goes on from, or null before its first. @param {any} tc @returns {number | null} */
    going: (tc) => calls.get(slotOf(tc))?.n ?? null,
    /** @param {any} tc @returns {number} */
    of(tc) {
      last = slotOf(tc);
      const id = tc.id || "";
      const name = tc.function?.name || "";
      const args = tc.function?.arguments || "";
      let call = calls.get(last);
      const another = call && name && (id && call.id ? id !== call.id : !id && !call.id && (name !== call.name || isJson(call.args)));
      if (!call || another) calls.set(last, (call = { n: count++, id: "", name: "", args: "" }));
      call.id ||= id;
      call.name ||= name;
      if (!call.id && typeof args === "string") call.args += args;
      return call.n;
    },
  };
}

/** @param {string} id @param {number} use */
const digest = (id, use) => createHash("sha256").update(use > 1 ? `${id}\n${use}` : id).digest();
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** What each provider accepts as a call id, and how one it refuses is written for it. */
const ID_RULES = {
  // Anthropic refuses an id used twice, too.
  anthropic: {
    fits: (/** @type {string} */ id) => /^[a-zA-Z0-9_-]+$/.test(id),
    write: (/** @type {string} */ id, /** @type {number} */ use) => `${id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40)}_${digest(id, use).toString("hex").slice(0, 12)}`,
  },
  mistral: {
    fits: (/** @type {string} */ id) => /^[a-zA-Z0-9]{9}$/.test(id),
    write: (/** @type {string} */ id, /** @type {number} */ use) => [...digest(id, use).subarray(0, 9)].map((b) => ALNUM[b % ALNUM.length]).join(""),
  },
};

/**
 * The messages with every call id the provider would refuse written as one it accepts, the call's result with it. The
 * same history always gets the same ids, so a cached prompt prefix holds. The messages themselves when all ids fit.
 * @param {any[]} messages @param {keyof typeof ID_RULES} provider
 */
export function fitCallIds(messages, provider) {
  const { fits, write } = ID_RULES[provider];
  /** Each id's calls so far, as they are written, and whether each has its result. @type {Map<string, { id: string, answered: boolean }[]>} */
  const seen = new Map();
  /** @param {any} raw */
  const call = (raw) => {
    const id = String(raw);
    const uses = seen.get(id) || [];
    const written = !uses.length && fits(id) ? id : write(id, uses.length + 1);
    seen.set(id, [...uses, { id: written, answered: false }]);
    return written;
  };
  /** @param {any} raw */
  const result = (raw) => {
    const id = String(raw);
    const uses = seen.get(id);
    if (!uses) return fits(id) ? id : write(id, 1);
    const use = uses.find((u) => !u.answered) || uses[uses.length - 1];
    use.answered = true;
    return use.id;
  };
  /** @param {any} o @param {string} key @param {(id: any) => string} to */
  const fitted = (o, key, to) => {
    if (o?.[key] == null) return o;
    const id = to(o[key]);
    return id === o[key] ? o : { ...o, [key]: id };
  };
  /** @param {any[]} list @param {(o: any) => any} fn */
  const each = (list, fn) => {
    const next = list.map(fn);
    return next.some((o, i) => o !== list[i]) ? next : list;
  };
  return each(messages, (m) => {
    if (!m) return m;
    if (Array.isArray(m.tool_calls)) {
      const tool_calls = each(m.tool_calls, (tc) => fitted(tc, "id", call));
      return tool_calls === m.tool_calls ? m : { ...m, tool_calls };
    }
    if (m.role === "tool") return fitted(m, "tool_call_id", result);
    if (!Array.isArray(m.content)) return m;
    const content = each(m.content, (b) => (b?.type === "tool_use" ? fitted(b, "id", call) : b?.type === "tool_result" ? fitted(b, "tool_use_id", result) : b));
    return content === m.content ? m : { ...m, content };
  });
}

const MISTRAL_HOSTS = /^https?:\/\/([a-z0-9-]+\.)*mistral\.ai(?=[/:]|$)/i;

/**
 * Fits a shaped body's call ids to the provider it goes to, and says so. @param {any} body
 * @param {string} format @param {string} baseUrl @param {string[]} changes
 */
export function applyCallIds(body, format, baseUrl, changes) {
  const provider = format === "anthropic" ? "anthropic" : MISTRAL_HOSTS.test(String(baseUrl || "")) ? "mistral" : null;
  if (!provider || !Array.isArray(body?.messages)) return;
  const messages = fitCallIds(body.messages, provider);
  if (messages === body.messages) return;
  body.messages = messages;
  changes.push("tool call ids rewritten to the form this provider accepts");
}
