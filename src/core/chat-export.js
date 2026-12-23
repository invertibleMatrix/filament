// @ts-check
// A chat as another program keeps a readable copy of it: its words, the steps between them, its sub-agents, questions
// and cost, in plain fields (docs/GUIDE.md, "The feed to your website"). From a turn's run events as they come
// (`runItems`), and from its turns as the archive holds them (`chatCopy`). Of a step's input it has what the chat's own
// row names (`subject`), and nothing of its result.

/** The run events a copy is made of. */
export const COPY_EVENTS = Object.freeze(["round-text", "tool-end", "subagent-start", "subagent-end", "ask", "ask-end", "steer-read", "visual", "artifact", "run-end"]);

/** The words of a message's content. @param {unknown} content @returns {string} */
export const wordsOf = (content) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n\n")
      : "";

/**
 * What a turn's sender wrote: its message past the blocks Filament set ahead of it (`deliveries`, sub-agents' reports
 * and commands' ends), and none for a turn Filament began (`by`). @param {any} t  a turn as the transcript has it
 */
export const saidIn = (t) => {
  if (t.by) return { by: "filament", text: "" };
  const content = t.user?.content;
  let ahead = Array.isArray(content) ? Number(t.deliveries) || 0 : 0;
  return { by: "person", text: wordsOf(ahead ? content.filter((/** @type {any} */ b) => b?.type !== "text" || ahead-- <= 0) : content) };
};

/** The pictures a message's content carries whole. @param {unknown} content @returns {{ mediaType: string, data: string }[]} */
export const picturesOf = (content) =>
  Array.isArray(content)
    ? content.filter((b) => b?.type === "image" && b.source?.type === "base64" && b.source.data).map((b) => ({ mediaType: String(b.source.media_type || "image/png"), data: String(b.source.data) }))
    : [];

/** @param {any} card @param {string} name */
const cardFields = (card, name) => ({ tool: name, kind: String(card?.kind || ""), title: String(card?.title || name), subject: String(card?.subject || "") });
/** The pictures a step's result showed, by name. @param {any} images */
const shown = (images) => {
  const pictures = (Array.isArray(images) ? images : []).filter((x) => x?.ref).map((x) => ({ ref: String(x.ref), mediaType: String(x.mediaType || "image/png") }));
  return pictures.length ? { pictures } : {};
};
/** @param {any} options */
const choices = (options) => {
  const labels = (Array.isArray(options) ? options : []).map((o) => String(typeof o === "string" ? o : (o?.label ?? o?.name ?? ""))).filter(Boolean);
  return labels.length ? { options: labels } : {};
};

/**
 * What one event of a chat's turn adds to its copy, or null for none.
 * @param {any} e  a run event of COPY_EVENTS @param {(id: string) => any} noteOf  a note of the person's by its id
 *   (`{ text, images? }`), null for one that is none of theirs
 * @returns {Record<string, any>[]}
 */
export function runItems(e, noteOf) {
  switch (e?.type) {
    case "round-text":
      return e.text ? [{ type: "message", by: "agent", id: `${e.round}.${e.block ?? 0}`, text: String(e.text) }] : [];
    case "tool-end":
      return [{ type: "step", id: String(e.id ?? `${e.round}.${e.name}`), ...cardFields(e.card, String(e.name || "")), ok: e.ok !== false, ms: Number(e.ms) || 0, ...shown(e.images) }];
    case "subagent-start":
      return [{ type: "agent", id: String(e.agentId || e.parent || ""), name: String(e.card?.name || e.agent || ""), about: String(e.description || ""), state: "running", ...(e.model ? { model: String(e.model) } : {}) }];
    case "subagent-end":
      return [{ type: "agent", id: String(e.agentId || e.parent || ""), state: String(e.status || (e.ok === false ? "failed" : "done")), ms: Number(e.ms) || 0, ...(e.model ? { model: String(e.model) } : {}), ...(e.spentUsd != null ? { usd: Number(e.spentUsd) || 0 } : {}), ...(e.report ? { report: String(e.report) } : {}) }];
    case "ask":
      return [{ type: "question", id: String(e.id ?? e.n), kind: String(e.kind || "question"), text: String(e.question || ""), ...choices(e.options), state: "open" }];
    case "ask-end":
      return [{ type: "question", id: String(e.id), state: "closed", outcome: String(e.outcome || ""), ...(e.words ? { words: String(e.words) } : {}) }];
    case "steer-read":
      return (Array.isArray(e.ids) ? e.ids : []).flatMap((id) => {
        const note = noteOf(String(id));
        return note ? [{ type: "message", by: "person", id: String(id), note: true, text: String(note.text || ""), ...shown(note.images) }] : [];
      });
    case "visual":
      return [{ type: "made", id: String(e.id), kind: "visual", title: String(e.title || "") }];
    case "artifact":
      return [{ type: "made", id: String(e.name), kind: "artifact", title: String(e.title || e.name) }];
    case "run-end":
      return [{ type: "turn", state: String(e.status || "done") }];
    default:
      return [];
  }
}

/** One model's figures in a spend ledger, as `costOf` says them. @param {any} m */
const figures = (m) => ({
  usd: Number(m.usd) || 0,
  listUsd: Number(m.listUsd) || 0,
  requests: Number(m.requests) || 0,
  unpriced: Number(m.listUnpricedRequests) || 0,
  input: Number(m.inputTokens) || 0,
  output: Number(m.outputTokens) || 0,
  cacheRead: Number(m.cacheReadTokens) || 0,
  cacheWrite: Number(m.cacheWriteTokens) || 0,
});

/**
 * A chat's cost since it began, as its ledger stands (services/spend.js `usageOf`): what was paid, the same at list
 * price, and how many requests had no price (`unpriced`: their cost is in neither). `agents`: its sub-agents' part;
 * `by`: each agent's on each model, the chat's own with no tag.
 * @param {any} usage
 */
export const costOf = (usage) => ({
  usd: usage.usd,
  listUsd: usage.listUsd,
  requests: usage.requests,
  unpriced: usage.listUnpriced,
  agents: { usd: usage.agents?.usd || 0, listUsd: usage.agents?.listUsd || 0, requests: usage.agents?.requests || 0 },
  models: Object.fromEntries(Object.entries(usage.byModel || {}).map(([model, m]) => [model, figures(m)])),
  by: Object.entries(usage.byAgent || {}).flatMap(([agent, models]) => Object.entries(models).map(([model, m]) => ({ agent: agent || null, model, ...figures(m) }))),
});

/**
 * A chat's turns as the archive holds them (sessions/service.js `transcript`, their work whole), readable: each with the
 * person's message, then the agent's words and steps in their order.
 * @param {any[]} turns @param {(p: { mediaType: string, data: string }) => string | null} keep  a picture kept, by its name
 */
export function chatCopy(turns, keep) {
  /** @param {unknown} content */
  const pictures = (content) => shown(picturesOf(content).map((p) => ({ ref: keep(p), mediaType: p.mediaType })));
  return turns.map((t) => {
    const steps = new Map((t.tools || []).map((/** @type {any} */ s) => [String(s.id), s]));
    /** @type {Record<string, any>[]} */
    const parts = [];
    for (const m of [...(t.work || []), ...(t.final ? [t.final] : [])]) {
      if (m?.role !== "assistant") continue;
      const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : Array.isArray(m.content) ? m.content : [];
      for (const b of blocks)
        if (b?.type === "text" && b.text) parts.push({ type: "message", by: "agent", text: String(b.text) });
        else if (b?.type === "tool_use") {
          const s = steps.get(String(b.id));
          parts.push({ type: "step", id: String(b.id), ...cardFields(s?.card, String(b.name || "")), ok: s?.isError !== true });
        }
    }
    return {
      turn: t.n,
      runs: t.requestIds || [],
      at: t.startedAt ?? null,
      endedAt: t.endedAt ?? null,
      open: t.open === true,
      ...(t.failed ? { failed: String(t.failed.cause || "") || "It failed" } : {}),
      ...(t.rewound ? { undone: true } : {}),
      message: { ...saidIn(t), ...(t.by ? {} : pictures(t.user?.content)) },
      parts,
    };
  });
}
