// What waits for the person in a chat, as a card draws it: a command or a change that needs a yes, questions, a plan, a
// link, a secret, and what this app does not know yet. The words are the desktop's own (lib/turn-ask.js, lib/labels.js);
// the machine lists them (src/app/asks-waiting.js) in its feed, and with the chat those too long for it.
import { planBody } from "../../../src/ui/harness/lib/labels.js";
import { changeSaid, permissionSaid, questionSaid, replyProblem } from "../../../src/ui/harness/lib/turn-ask.js";
import type { Row } from "../store/disk";

/** `best`: the agent recommends it. `shows`: what it looks like, as its agent drew it. */
export type Choice = { id: string; label: string; line: string; best: boolean; shows: string };
/** `words`: what may be written instead of choosing, or beside it (`beside`); "" nothing. `asIs`: it is drawn as it was written. */
export type Question = {
  id: string; head: string; says: string; asIs: boolean; choices: readonly Choice[]; several: boolean;
  words: "" | "text" | "number" | "integer" | "secret"; beside: boolean; hint: string; required: boolean; chosen: readonly string[]; wrote: string;
};
export type Change = ReturnType<typeof changeSaid>;
/** What a yes may keep for later: `kept`, each of it whole; `body`, what makes it, or `item`, the memory that waits to be confirmed. */
export type Rule = { project: boolean; kept: readonly string[]; body: object; item: string };
/** A way on from a plan. `back`: it sends the plan back, with the person's words. `hears`: its agent reads them with it. */
export type Way = Choice & { back: boolean; hears: boolean };

type Of = {
  id: string;
  /** The chat it waits in, on its machine, and the agent of it that asks, null where the chat does. */
  machine: string;
  chain: string;
  agent: string | null;
  /** The agent that asks by its name, "" where the machine says none. */
  who: string;
  at: number;
  /** Where its feed left out what it asks: the ask with that, as the chat's own list has it. */
  part: ((said: { form?: unknown; judged?: unknown }) => Ask | null) | null;
  /** Why it is answered nowhere on this phone, "" where it is. */
  stuck: string;
};
/**
 * `words`: beside its Deny, they say why; `hears`: its agent reads them with it. `always`: its Allow lets every call like it run
 * from then on, as `only` says. `by`: who judges it again as its chat's mode moves — the chat's next turn, the run it was
 * asked in, the agent that asks —, "" for one that waits for Filament's own agent.
 */
export type Permission = Of & {
  kind: "permission"; tool: string; says: string; command: string; changes: readonly Change[]; more: string; words: boolean; hears: boolean; always: boolean; only: string; rule: Rule | null; by: "turn" | "run" | "agent" | "";
};
/** `form`: a coding agent's, answered as one. */
export type Questions = Of & { kind: "question"; form: boolean; says: string; detail: string; questions: readonly Question[] };
export type Plan = Of & {
  kind: "plan"; name: string; overview: string; text: string; todos: readonly { text: string; state: "done" | "doing" | "pending" }[]; says: string;
  question: string; ways: readonly Way[];
  /** A yes moves the chat's Read-only mode to Ask before changes: Read-only would refuse every edit it needs. */
  lifts: boolean;
};
/** `there`: it leads back to the machine itself, which this phone is not. */
export type Leads = Of & { kind: "link"; url: string; host: string; says: string; detail: string; there: boolean };
export type Secret = Of & { kind: "secret"; label: string; host: string; note: string; why: string; replaces: boolean };
export type Ask = Permission | Questions | Plan | Leads | Secret | (Of & { kind: "other"; says: string });

/** What answers one, as its chat's route takes it (src/http/admin/sessions.js). */
export type Answer = ({ choice: string; words?: string } | { words: string } | { outcome: string; answers?: Record<string, { chosen: readonly string[]; words?: string }>; reason?: string })
  & { /** Words that its agent does not read with it: they go to the chat as the person's next. */ next?: string };
export type Pick = { chosen: readonly string[]; words: string };

/** Whose it is, where no agent of the chat's asks. */
const THE_CHAT = ["chat", "coding-agent"];
const ASK_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
/** What a machine cut ends with this (core/redact.js): a part of what a yes would run. */
const CUT = /…\[truncated \d+ chars\]$/;
const BEST = /\s*\(recommended\)\s*$/i;
const UNKNOWN = "This app does not know this kind of question yet. Answer it on the computer.";

const text = (said: unknown) => (typeof said === "string" ? said : "");
const list = (said: unknown): any[] => (Array.isArray(said) ? said : []);

function choiceOf(one: any): Choice {
  const label = text(one.label) || text(one.id);
  return { id: String(one.id), label: label.replace(BEST, "") || label, line: text(one.description), best: BEST.test(label), shows: text(one.preview) };
}
function questionOf(q: any, sampled: boolean): Question {
  const choices = list(q.choices).map(choiceOf);
  const words = (["text", "number", "integer", "secret"] as const).find((kind) => kind === q.words) ?? "";
  return {
    id: String(q.id), head: text(q.header), says: text(q.prompt) || String(q.id), asIs: sampled, choices, several: q.several === true, words, beside: sampled || q.several === true,
    hint: choices.length ? (sampled ? "Why not, told to the server where you refuse" : "Answer in your own words") : words === "integer" ? "A whole number" : words === "number" ? "A number" : words === "secret" ? "Hidden as you type" : "Your answer",
    required: q.required === true, chosen: list(q.preset).map(String), wrote: text(q.presetWords),
  };
}
/** What Always would keep of a permission, in the project where it offers that, else in the chat. */
function ruleOf(said: ReturnType<typeof permissionSaid>): Rule | null {
  const { offer, keeps } = said;
  if (offer) {
    const what = offer.tool === "bash" ? offer.shape : `${offer.tool === "write" ? "Write" : "Edit"} ${offer.shape === "(no extension)" ? "files without an extension" : `${offer.shape} files`}`;
    return { project: true, kept: [what], body: { tool: offer.tool, shape: offer.shape }, item: offer.itemId == null ? "" : String(offer.itemId) };
  }
  return keeps ? { project: false, kept: keeps.commands, body: { keeps }, item: "" } : null;
}

/** An ask of a machine's feed, or of a chat's own list. Null for a row that says none. */
export function askOf(machine: string, { chain, ask: raw }: Row): Ask | null {
  if (!raw || typeof raw !== "object" || !ASK_ID.test(text(raw.id))) return null;
  const form = raw.form && typeof raw.form === "object" ? raw.form : null;
  const of: Of = {
    id: raw.id, machine, chain: String(chain), agent: THE_CHAT.includes(raw.from) ? null : String(raw.from), who: text(form?.agent), at: Number(raw.at) || 0, part: raw.formApart === true ? ({ form: long, judged }) => askOf(machine, { id: `ask:${raw.id}`, chain, ask: { ...raw, form: long, judged, formApart: false } }) : null,
    stuck: raw.loopOnly === true ? "It waits for Filament's own agent, and another one is the chat's model now. Switch the chat back to answer it." : "",
  };
  try {
    return asked(of, raw, form);
  } catch {
    // Not as this app knows it: said, and never answered from here.
    return { ...of, kind: "other", says: text(raw.question), stuck: UNKNOWN };
  }
}

function asked(of: Of, raw: any, form: any): Ask {
  const says = text(raw.question);
  const judged = raw.judged ?? form?.judged;
  // A coding agent hears them with its refusal where it says so.
  const hears = form && raw.from !== "chat" ? judged?.hears === true : raw.words === true;
  const pressed = list(raw.options).length === 2 && ["allow", "deny"].every((id) => raw.options.some((option: any) => option.id === id));
  if (raw.kind === "permission" && (pressed || judged || of.stuck || of.part)) {
    const said = permissionSaid({ paused: { ...judged, tool: raw.tool, command: raw.command, question: text(form?.title) || says } }, { inChat: true });
    return {
      ...of, kind: "permission", tool: said.tool, says: said.words, command: said.command, changes: said.changes, more: said.more, always: judged?.always === true, only: said.only, rule: ruleOf(said), by: raw.loopOnly === true ? "" : of.agent ? "agent" : form || of.part ? "run" : "turn",
      // Those the chat's own agent does not hear go to it as a message; a sub-agent would never read them.
      hears, words: hears || (!!form && !of.agent),
      stuck: of.stuck || (CUT.test(said.command) ? "Its command is longer than Filament shows. Read it on the computer before you allow it." : ""),
    };
  }
  if (form?.kind === "secret") {
    const { label, host, note, why, replaces } = form.secret;
    return { ...of, kind: "secret", label: text(label) || "A secret", host: text(host), note: text(note), why: text(why), replaces: replaces === true };
  }
  if (form?.kind === "link") {
    const url = new URL(form.link.url);
    const web = url.protocol === "https:" || url.protocol === "http:";
    const near = /^(localhost|127\.|\[?::1)/;
    return {
      ...of, kind: "link", url: text(form.link.url), host: url.host, says: text(form.title), detail: text(form.detail),
      there: near.test(url.hostname) || [...url.searchParams.values()].some((value) => near.test(value.replace(/^https?:\/\//, ""))),
      stuck: of.stuck || (web ? "" : "This address opens nothing on a phone. Open it on the computer."),
    };
  }
  if (form?.kind === "plan" || raw.kind === "plan" || raw.kind === "proposal") {
    const plan = form?.plan ?? {};
    const [one] = list(form?.questions);
    return {
      ...of, kind: "plan", name: text(plan.name), overview: text(plan.overview), text: planBody(plan), says: text(one?.prompt) || (form ? "" : says), question: String(one?.id ?? ""), lifts: raw.readOnly === true,
      todos: list(plan.todos).map((todo) => ({ text: text(todo.text), state: todo.status === "completed" ? "done" as const : todo.status === "in_progress" ? "doing" as const : "pending" as const })),
      ways: list(one?.choices).map((way) => ({ ...choiceOf(way), back: /^reject/i.test(text(way.kind)), hears: way.hears === true })),
      stuck: of.stuck || (form || of.part ? "" : UNKNOWN),
    };
  }
  if (form && list(form.questions).length) {
    const questions = list(form.questions).map((q) => questionOf(q, form.from === "mcp-sampling"));
    const title = text(form.title);
    return { ...of, kind: "question", form: true, says: questions.length === 1 && title === questions[0]!.says ? "" : title, detail: text(form.detail), questions };
  }
  if (raw.kind === "question" && !form) {
    const said = questionSaid({ paused: { question: says, options: list(raw.options) } });
    const choices = list(raw.options).map(choiceOf);
    const words = raw.words === true ? "text" as const : "" as const;
    return {
      ...of, kind: "question", form: false, says: "", detail: "",
      questions: [{ id: "", head: "", says: said.words, asIs: false, choices, several: false, words, beside: false, hint: said.hint.replace(/\.+$/, ""), required: true, chosen: [], wrote: "" }],
      stuck: of.stuck || (choices.length || words || of.part ? "" : UNKNOWN),
    };
  }
  return { ...of, kind: "other", says, stuck: of.stuck || (of.part ? "" : UNKNOWN) };
}

/** What stands chosen as a question comes: its form's own default, else what its agent recommends. */
export const firstPick = ({ chosen, wrote, choices, several }: Question): Pick => ({ chosen: chosen.length ? chosen : several ? [] : choices.filter((choice) => choice.best).slice(0, 1).map((choice) => choice.id), words: wrote });
/** Why this answers it not yet, "" where it does. */
export const problemOf = (q: Question, { chosen, words }: Pick) => replyProblem(q, chosen.length, words.trim());

/** The person's answers to every question of an ask, as its chat takes them. */
export function answerOf({ form, questions }: Questions, picks: Readonly<Record<string, Pick>>): Answer {
  if (!form) {
    const { chosen, words } = picks[""]!;
    return words.trim() ? { words: words.trim() } : { choice: chosen[0]! };
  }
  return {
    outcome: "answered",
    answers: Object.fromEntries(questions.flatMap(({ id }) => {
      const { chosen = [], words = "" } = picks[id] ?? {};
      return chosen.length || words.trim() ? [[id, { chosen, ...(words.trim() ? { words: words.trim() } : {}) }]] : [];
    })),
  };
}
/** A no to a call, and why. */
export const denied = ({ hears }: Permission, words: string): Answer => ({ choice: "deny", ...(hears ? { words } : { next: words }) });
/** The way taken from a plan, and the person's words where they sent it back. No way: it is accepted, or sent back. */
export function planAnswer({ question }: Plan, way: Way | "yes" | "no", words = ""): Answer {
  const said = words.trim();
  if (typeof way === "string") return { outcome: way === "yes" ? "accepted" : "rejected", ...(way === "no" && said ? { reason: said } : {}) };
  const [heard, next] = said && way.back ? (way.hears ? [{ words: said }, {}] : [{}, { next: said }]) : [{}, {}];
  return { outcome: "answered", answers: { [question]: { chosen: [way.id], ...heard } }, ...next };
}
