type Data = Record<string, unknown>;
type Form = "plain" | "fold+2" | "fold" | "words";
export type Choice = {
  title: string; detail: string; recommended?: boolean;
  fallback?: { hash: string; upstream: string; model: string | null; effort: string | null };
  compact?: object; carry?: Form; sendAsIs?: true;
};
export type Handoff = { title: string; detail: string; choices: Choice[] };

const { switchPick, carryPick, transferTokens, transferFits }: {
  switchPick(q: Data, data: { forms?: Data }): string;
  carryPick(forms: Data, q: Data): string;
  transferTokens(form: unknown, own?: number): number | null;
  transferFits(tokens: number, q: Data): boolean;
} = require("../../../../src/ui/lib/card-picks.js");
const { CARRY_WORDS, roomWords }: {
  CARRY_WORDS: { id: Form; name: string; line: string }[];
  roomWords(id: string): { name: string; line: string } | null;
} = require("../../../../src/ui/lib/context-words.js");

function row(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const name = (value: unknown) => text(value) || text(row(value).name);
const methods = {
  "way:own": { way: "own" }, "way:self": { way: "self" },
  fold: { method: "fold" }, same: { method: "summary", once: { writer: "session" } },
  side: { method: "summary", once: { writer: "model" } },
};

export function handoff(body: Data): Handoff | undefined {
  if (body.fallbackQuestion) {
    const q = row(body.fallbackQuestion), next = row(q.next), check = row(q.confirm);
    const hash = text(check.hash), upstream = text(check.upstream);
    const model = text(check.model) || null, effort = text(check.effort) || null;
    if (!hash || !upstream || upstream !== next.upstream || model !== (next.model ?? null) ||
        effort !== (next.effort ?? null) || (next.paid && !next.allowed)) return;
    return {
      title: "Use the next account?",
      detail: [text(row(q.ranOut).reason), upstream, model, effort, next.paid && "Paid usage is enabled.",
        q.carry && "The new account may need a copy of this conversation."].filter(Boolean).join("\n"),
      choices: [{ title: "Go on with " + upstream, detail: "Use this account for the pending message. Usage may be billed.",
        fallback: { hash, upstream, model, effort } }],
    };
  }
  const switching = !!body.switchQuestion;
  const q = row(body.switchQuestion || body.resumeQuestion);
  const forms = row(body.forms);
  const from = name(q.from), to = name(q.to);
  const why = text(q.why);
  if (switching && (!from || !to || typeof q.resumes !== "boolean")) return;
  if (!switching && (!["cold", "lost", "changed", "model"].includes(why) || !Array.isArray(q.ways) ||
      (why === "model" && (!from || !to)))) return;
  const choices: Choice[] = [];
  const title = switching ? "How should the chat continue?" : why === "lost" ? "Start a fresh session"
    : why === "cold" ? "The session cache is cold" : why === "model" ? "The model changed" : "The context changed";
  const detail = [
    from && to && from + " → " + to, q.account && "Account change",
    q.resumes && "The returning agent will receive the turns it missed.",
    Number(q.held) > 0 && "Context · " + (q.estimated ? "≈" : "") + Number(q.held).toLocaleString() + " tokens",
    Number(q.usable) > 0 && "Usable · " + Number(q.usable).toLocaleString() + " tokens",
    text(q.range), text(q.moved), text(q.sealed) || (q.sealed === true && "Some turns are held only in the current session."),
    ...(Array.isArray(q.changes) ? q.changes.map(text) : []),
    ...(Array.isArray(body.struck) ? body.struck.map((r) => text(row(r).why)) : []),
  ].filter(Boolean).join("\n");
  const first = switching ? switchPick(q, { forms }) : why === "lost" ? carryPick(forms, q) : "send";
  if (switching ? q.loop === true : why !== "lost" || !Object.keys(forms).length) {
    choices.push({ title: "Send as it is", detail: "Use the conversation as it stands.", sendAsIs: true, recommended: first === "send" });
  } else {
    for (const form of [...CARRY_WORDS].reverse()) {
      const tokens = !q.resumes && transferTokens(forms[form.id], Number(q.own) || undefined);
      const size = tokens ? " · ≈" + tokens.toLocaleString() + " tokens" +
        (transferFits(tokens, q) ? "" : " · May need to make room") : "";
      choices.push({
        title: form.name, detail: form.line + size, carry: form.id,
        ...(!switching && { sendAsIs: true }), recommended: first === form.id,
      });
    }
  }
  function room(id: keyof typeof methods, label?: string, last = false, pick: string = id) {
    const words = roomWords(id);
    if (!words) return;
    choices.push({
      title: label || words.name, detail: words.line + (id === "fold" ? "" : " This may cost money."),
      recommended: first === pick, sendAsIs: true, compact: { ...methods[id], ...(last && { by: "last" }) },
    });
  }
  if (switching) {
    const previous = row(q.handoff);
    if (previous.way === "self" || previous.way === "summary")
      room(previous.way === "self" ? "way:self" : "same", "Summary by " + (text(previous.by) || from), true, "handoff");
    if (q.side) room("side", "Summary by " + (text(row(q.side).by) || "side model"));
    if (q.loop && q.fold) room("fold");
  } else {
    for (const id of Object.keys(methods) as (keyof typeof methods)[])
      if (Array.isArray(q.ways) && q.ways.includes(id)) room(id);
  }
  return { title, detail, choices };
}
