// @ts-check
// What a chat's MCP servers ask of its native turn (s6 g-asks): their roots, the folder they work in, said again to a
// server when a turn works in another (the chat moved, a worker's worktree); a question one asks in the middle of a
// call of its tools, put on that call's card and its answer sent back as MCP has it; that the chat's model write for it
// (MCP's sampling, g-sampling), put on the call's card the same way and written only on the person's yes; either asked
// outside any call, which no card can take, cancelled or refused.
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { fromElicitation, fromSampling, sampledBy, toElicitation } from "../../adapters/agents/asks.js";

/** @typedef {import("../../adapters/tools/mcp-client.js").McpHandlers} McpHandlers */
/** @typedef {NonNullable<McpHandlers["requests"]>} McpServed */
/** @typedef {import("../../adapters/agents/asks.js").AskForm} AskForm @typedef {import("../../adapters/agents/asks.js").AskAnswer} AskAnswer */
/**
 * A sampling request as Filament hands it to a model (`samplingAsked`): its system prompt, its messages in the Messages
 * API's shape, the most tokens it asks for, its stop sequences.
 * @typedef {{ system: string, messages: { role: "user" | "assistant", content: ({ type: "text", text: string } | { type: "image", source: { type: "base64", media_type: string, data: string } })[] }[], most: number, stops: string[] }} SamplingAsked
 */
/**
 * The chat's model as its servers' sampling reaches it: its name; a request weighed (`fit`: about how many tokens it
 * reads, and the most it can write past them in the model's window, null where none); and the call that writes it, on
 * the turn's routing (`write`: its words, the model that wrote them, why it stopped as MCP says it, the tokens it wrote
 * where its reply says, and what the front door left out of the request to get it through, said).
 * @typedef {{ model: string, fit: (asked: SamplingAsked) => { reads: number, room: number | null }, write: (asked: SamplingAsked, most: number, signal: AbortSignal) => Promise<{ text: string, model: string, stopReason: string, tokens: number | null, notes: string[] }> }} Sampler
 */

/** The selected repositories in their saved order, or a single working folder. @param {string | string[]} folders */
export const rootsOf = (folders) => ({
  roots: (Array.isArray(folders) ? folders : [folders]).map((folder) => ({ uri: pathToFileURL(folder).href, name: basename(folder) || folder })),
});

/** The pictures a model is handed, by their type. */
const PICTURES = /^image\/(png|jpeg|gif|webp)$/;

/**
 * What a server asks the chat's model to write (`sampling/createMessage`), read as Filament hands it on: words, and
 * pictures as their bytes in what the model is asked. Why it can't be handed on instead: no messages, a role or a part
 * no model is handed here (sound, a tool's call or its result, empty words, a picture in the model's own message), tools
 * it gives the model to use, a most that is no number of tokens. What it
 * says of models it prefers, of the context it would have, of its temperature and of its metadata is left aside: the
 * chat's model writes it, from these messages alone.
 * @param {any} params @returns {SamplingAsked | string}
 */
export function samplingAsked(params) {
  const raw = Array.isArray(params?.messages) ? params.messages : [];
  if (!raw.length) return "it asks nothing to be written";
  if (Array.isArray(params?.tools) && params.tools.length) return "it gives the model tools to use";
  /** @type {SamplingAsked["messages"]} */
  const messages = [];
  for (const m of raw) {
    const role = m?.role;
    if (role !== "user" && role !== "assistant") return `a message's role is ${JSON.stringify(role ?? null)}`;
    /** @type {SamplingAsked["messages"][number]["content"]} */
    const content = [];
    for (const c of Array.isArray(m.content) ? m.content : [m.content]) {
      if (c?.type === "text" && typeof c.text === "string") {
        if (!c.text.trim()) return "a message holds empty words";
        content.push({ type: "text", text: c.text });
      } else if (c?.type === "image" && typeof c.data === "string" && PICTURES.test(String(c.mimeType))) {
        if (role === "assistant") return "the model's own message holds a picture";
        content.push({ type: "image", source: { type: "base64", media_type: String(c.mimeType), data: c.data } });
      } else return `a message holds ${c?.type === "image" ? `a picture of ${String(c.mimeType)}` : c?.type ? `a part of the kind ${String(c.type)}` : "a part of no kind"}`;
    }
    if (!content.length) return "a message holds nothing";
    messages.push({ role, content });
  }
  const most = Number(params?.maxTokens);
  if (!Number.isInteger(most) || most < 1) return `the most it asks for is no number of tokens (${JSON.stringify(params?.maxTokens ?? null)})`;
  const stops = Array.isArray(params?.stopSequences) ? params.stopSequences.filter((/** @type {unknown} */ s) => typeof s === "string" && s) : [];
  return { system: typeof params?.systemPrompt === "string" ? params.systemPrompt : "", messages, most, stops };
}

/** A sampling request refused: MCP's error, its words the server's to read. @param {string} words @param {number} code */
const refusal = (words, code) => Object.assign(new Error(words), { code });
/** MCP's code for a request the person refused. */
const REFUSED = -1;

/**
 * A turn's handlers for its servers' connections: their roots, and a question or a sampling request asked outside any
 * call, cancelled or refused, and said (`said`, a line for the turn's changes). `asks: false` (a worker's servers of
 * its own, whose questions nobody answers yet): neither is said to be served at all, so a server that carries on
 * without asking does.
 * @param {string | string[]} folder @param {(line: string) => void} said @param {{ asks?: boolean }} [o] @returns {McpHandlers}
 */
export function turnHandlers(folder, said, { asks = true } = {}) {
  return {
    requests: {
      "roots/list": async () => rootsOf(folder),
      ...(asks
        ? {
            "elicitation/create": async (/** @type {any} */ params) => {
              said(`agent: an MCP server asked “${String(params?.message || "a question").slice(0, 80)}” outside any call of its tools, where no card can take it: cancelled`);
              return { action: "cancel" };
            },
            "sampling/createMessage": async () => {
              said("agent: an MCP server asked the chat's model to write for it outside any call of its tools, where no card can take it: refused");
              throw refusal("Filament has the chat's model write for a server only in the middle of a call of its tools, on the person's yes on that call's card; this request came outside any call.", REFUSED);
            },
          }
        : {}),
    },
  };
}

/**
 * What a call of an MCP tool serves of its server's requests: a question — its form, or a link to open — put on the
 * call's card (`ask`), and the person's answer sent back as MCP has it — none, cancelled; one the card cannot draw is
 * declined, said. Where the chat's model can write for it (`sampler`), a request that it write, put on the card too —
 * one its window cannot hold with an answer refused before it —: on the person's yes the model writes it, at most what
 * the server asked for and its window holds, and the server gets what it wrote; else it is refused in words — the
 * person's, or why nobody said yes. Each said on the turn's changes.
 * @param {string} server @param {(form: AskForm, gone: AbortSignal) => Promise<AskAnswer | null>} ask
 * @param {(line: string) => void} said @param {Sampler | null} [sampler] @returns {McpServed}
 */
export function callServes(server, ask, said, sampler = null) {
  return {
    "elicitation/create": async (params, { signal: gone }) => {
      const form = fromElicitation(params, { agent: server });
      if (typeof form === "string") {
        said(`agent: the MCP server ${server} asked “${String(params?.message || "a question").slice(0, 80)}” in a way the card cannot draw (${form}): declined`);
        return { action: "decline" };
      }
      form.detail = "an MCP server, asking in the middle of its tool's call";
      return toElicitation(form, (await ask(form, gone)) ?? { outcome: "cancelled" });
    },
    ...(sampler
      ? {
          "sampling/createMessage": async (/** @type {any} */ params, /** @type {{ signal: AbortSignal }} */ { signal: gone }) => {
            const asked = samplingAsked(params);
            if (typeof asked === "string") {
              said(`agent: the MCP server ${server} asked ${sampler.model} to write for it in a way Filament does not hand a model (${asked}): refused`);
              throw refusal(`Filament does not hand this sampling request to a model: ${asked}.`, -32602);
            }
            const { reads, room } = sampler.fit(asked);
            if (room == null) {
              said(`agent: the MCP server ${server} asked ${sampler.model} to write for it, past what its window holds (about ${reads.toLocaleString("en-US")} tokens to read): refused`);
              throw refusal(`${sampler.model}'s window cannot hold this request (about ${reads.toLocaleString("en-US")} tokens) and an answer.`, -32602);
            }
            const most = Math.min(asked.most, room);
            const word = sampledBy(await ask(fromSampling(asked, { agent: server, model: sampler.model, reads, most }), gone));
            if (!word.yes) {
              said(`agent: the MCP server ${server} asked ${sampler.model} to write for it, and was told: ${word.words}`);
              throw refusal(word.words, REFUSED);
            }
            let out;
            try {
              out = await sampler.write(asked, most, gone);
            } catch (/** @type {any} */ e) {
              if (gone.aborted) throw e;
              said(`agent: ${sampler.model} could not write for the MCP server ${server}: ${String(e?.message || e).slice(0, 200)}`);
              throw refusal(`${sampler.model} could not write it: ${String(e?.message || e)}`, -32603);
            }
            said(`agent: ${out.model} wrote ${out.tokens == null ? "an answer" : `${out.tokens.toLocaleString("en-US")} tokens`} for the MCP server ${server}, on the person's yes${out.notes.length ? ` (${out.notes.join("; ")})` : ""}`);
            return { role: "assistant", content: { type: "text", text: out.text }, model: out.model, stopReason: out.stopReason };
          },
        }
      : {}),
  };
}

/**
 * Each live connection told its roots changed where the folder it was last given (`told`) is not this turn's. One
 * this turn made (`fresh`) asks for them as it needs them: it is only noted. One made otherwise — behind an earlier
 * turn, from that turn's folder — is told too, as nobody knows which folder it was given.
 * @param {WeakMap<object, string>} told
 * @param {{ conn: { alive: () => boolean, notify?: (method: string, params?: any) => Promise<void> } | null, fresh: boolean }[]} servers
 * @param {string | string[]} folders
 */
export function tellRoots(told, servers, folders) {
  const folder = Array.isArray(folders) ? JSON.stringify(folders) : folders;
  for (const { conn: c, fresh } of servers) {
    if (!c?.alive() || !c.notify) continue;
    const was = told.get(c);
    told.set(c, folder);
    if (was === undefined ? !fresh : was !== folder) void c.notify("notifications/roots/list_changed").catch(() => {});
  }
}
