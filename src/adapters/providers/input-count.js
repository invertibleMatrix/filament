// @ts-check
import { hash } from "node:crypto";
import { providerFetch } from "./fetch.js";

const RESPONSES = ["model", "input", "instructions", "tools", "tool_choice", "parallel_tool_calls", "reasoning", "text", "truncation"];
const MESSAGES = ["model", "messages", "system", "tools", "tool_choice", "thinking", "output_config", "cache_control", "speed", "context_management", "mcp_servers"];

/** Project the final wire body without changing the request that will be sent.
 * @param {"responses" | "anthropic"} wire @param {any} body */
export function countInput(wire, body) {
  if (typeof body?.model !== "string" || !body.model || body.previous_response_id || body.conversation || body.prompt || body.container) return null;
  if (wire === "responses") {
    if (!Array.isArray(body.input) && typeof body.input !== "string") return null;
  } else if (wire !== "anthropic" || !Array.isArray(body.messages)) return null;
  const fields = wire === "responses" ? RESPONSES : MESSAGES;
  return Object.fromEntries(fields.filter(k => body[k] !== undefined).map(k => [k, body[k]]));
}

const OPENAI = "https://api.openai.com/v1/responses";
const CLAUDE = "https://api.anthropic.com/v1/messages";

/** Only use the account and exact address of the prepared generation request.
 * @param {any} p */
export function countRequest(p) {
  const up = p?.upstream;
  if (!up?.apiKey || up.enabled === false || !p.headers || p.passthrough) return null;
  const openai = up.type === "openai" && p.upstreamFormat === "openai" && p.wireApi === "responses" && p.url === OPENAI;
  const claude = up.type === "anthropic" && p.upstreamFormat === "anthropic" && (p.url === CLAUDE || p.url === CLAUDE + "?beta=true");
  if (!openai && !claude) return null;
  const auth = openai ? "authorization" : "x-api-key";
  if (p.headers[auth] !== (openai ? "Bearer " : "") + up.apiKey || (claude && !p.headers["anthropic-version"])) return null;
  const input = countInput(openai ? "responses" : "anthropic", p.shaped?.body);
  if (!input) return null;
  const headers = /** @type {Record<string,string>} */ ({ "content-type": "application/json", [auth]: p.headers[auth] });
  for (const k of openai ? ["openai-organization", "openai-project", "openai-beta"] : ["anthropic-version", "anthropic-beta"])
    if (p.headers[k]) headers[k] = p.headers[k];
  const url = openai ? OPENAI + "/input_tokens" : CLAUDE + "/count_tokens" + (p.url.endsWith("?beta=true") ? "?beta=true" : "");
  const body = JSON.stringify(input);
  const account = hash("sha256", JSON.stringify([up.id, url, headers]), "hex");
  const key = hash("sha256", account + body, "hex");
  return { key, account, claude, url, headers, body };
}

/** Separate from generation slots, retries and health. @param {{ timeoutMs?: number, now?: () => number }} [options] */
export function createInputCounter({ timeoutMs = 3000, now = Date.now } = {}) {
  /** @type {Map<string,number>} */
  const cooling = new Map();
  let active = 0;
  /** @param {NonNullable<ReturnType<typeof countRequest>>} request @param {AbortSignal | null} signal */
  async function send({ account, url, headers, body }, signal) {
    const started = now();
    for (const [k, until] of cooling) if (until <= started) cooling.delete(k);
    if (signal?.aborted || active >= 4 || cooling.has(account)) return null;
    const timeout = AbortSignal.timeout(timeoutMs);
    const cut = signal ? AbortSignal.any([signal, timeout]) : timeout;
    active++;
    try {
      const r = await providerFetch(url, { method: "POST", headers, body, signal: cut });
      if (!r.ok) {
        void r.body?.cancel().catch(() => {});
        if ([401, 403, 429].includes(r.status) || r.status >= 500) cooling.set(account, now() + 30_000);
        return null;
      }
      const n = (await r.json())?.input_tokens;
      return !cut.aborted && Number.isSafeInteger(n) && n > 0 ? Number(n) : null;
    } catch {
      if (!signal?.aborted) cooling.set(account, now() + 30_000);
      return null;
    } finally {
      active--;
    }
  }
  /** @param {any} p */
  const ticket = p => {
    const request = countRequest(p);
    return request && { key: request.key, claude: request.claude, send: (/** @type {AbortSignal | null} */ signal) => send(request, signal) };
  };
  return { request: countRequest, send, ticket };
}
