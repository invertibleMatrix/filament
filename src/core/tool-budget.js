// @ts-check
// An agent that keeps only so much of its MCP servers' tools (Antigravity: one budget for every server's tools a session
// takes whole and its own skills, filled the lightest first, the rest left out of the model's prompt without a word —
// read live on agy 1.5.15, the owner's chat of 11-25, where Filament's seven largest tools went missing beside a GitHub
// server): a tool weighed as its program weighs it, by what its probe measured (core/tool-limits.js `budget`). The
// session's split of that budget weighs each one so (core/tool-shape.js `shapeTools`, s6 g-agy), and so does the parity
// harness's play of what reaches its model (core/model-tools.js): one measure, so neither leaves room the other fills.
// Pure.

/**
 * A tool's weight in an agent's budget for its servers' tools, as its probe measured its program counts it: the bytes of
 * its name — as it was served (`name`) where the program counts it without its prefix (`prefixCounted` false), else as
 * the program declares it (`declared`), which errs heavy where a probe did not tell them apart —, of its words and of
 * its schema's JSON, and `overhead` bytes more (the most a probe found).
 * @param {NonNullable<import("./tool-limits.js").ToolLimits["budget"]>} budget
 * @param {{ name: string, declared: string, description: string, schema: unknown }} tool
 */
export function toolWeight(budget, { name, declared, description, schema }) {
  const s = `${budget.prefixCounted === false ? name : declared}${description}${JSON.stringify(schema ?? {})}`;
  return Buffer.byteLength(s, "utf8") + budget.overhead;
}
