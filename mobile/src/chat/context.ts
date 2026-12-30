// What the Context sheet says of an open chat, by the desktop's own rules for its popover (widgets/context.js,
// lib/context-figures.js, lib/room-ways.js): what fills the window, where it counts as full, and how room is made. Pure.
import { drawnParts } from "../../../src/ui/harness/lib/agent-parts.js";
import {
  LINE_STOPS, agentCountNote, agentPointOf, lineSentence, lineWindowOf, moveSentence, roomChoices, roomSaid, stopOffered, windowAsk, windowFacts, windowParts,
} from "../../../src/ui/harness/lib/context-figures.js";
import { prettyModel } from "../../../src/ui/harness/lib/families.js";
import { agentWindowWords, verdictWords, windowSourceWords } from "../../../src/ui/harness/lib/labels.js";
import { WAYS, isClientView, sessionKind } from "../../../src/ui/harness/lib/room-ways.js";
import { ago, pct, tok } from "../../../src/ui/lib/figures.js";
import { roomWords } from "../../../src/ui/lib/context-words.js";
import type { Book, Setup } from "../composer/setup";
import type { Tone } from "../look/colors";
import type { Share } from "../parts/Shares";
import type { Figures } from "./figures";

/** The tone the desktop's color stands for; "" for what is not itemised. */
export const toneIn = (color: string) => (/sys-(\w+)/.exec(color)?.[1] ?? "") as Tone | "";

/**
 * @param windows who it was written in, of an outside client's chat @param inside what fills a coding agent's window, as
 * its machine says it @param record its newest turn's, in a chat of Filament's own agent @param asks its turn waits for
 * the person's answer
 */
export function contextOf({ view, live, agent, who, face }: Figures, { setup, book, windows, inside, record, asks }: { setup: Setup; book: Book; windows?: readonly any[]; inside: any; record: any; asks: boolean }) {
  const { settings } = view;
  const client = isClientView(view) ? String(windows?.find((one) => one.window !== "harness")?.clientLabel || "Its client") : "";
  const { tokens: held, known, window, next, fill, tone } = face;
  const facts = windowFacts(view, live);
  const running = live.streaming;
  const nameOf = (id: string) => String(book.models.find((one) => one.id === id)?.label || prettyModel(id));
  const knob = (name: string, or: unknown = null): unknown => settings?.flat?.[`context.compaction.${name}`] ?? settings?.effective?.context?.compaction?.[name] ?? or;
  const askFirst = String(knob("mode", "ask")) !== "auto";
  const line = client ? null : next ? next.line : face.line;
  const uncounted = fill === null && !known && agent;
  const point = agentPointOf(view, live);

  const { move } = live;
  const from = !move?.from ? null : move.fromAgent ? String(move.from) : nameOf(move.from);
  const moving = move && !move.pending ? moveSentence(move, { to: move.to ? (move.loop ? nameOf(move.to) : String(move.to)) : setup.name, from }) : "";
  const says = client ? `${client} compacts by itself; its own model writes the summary.`
    : !line || uncounted || moving || next ? roomSaid(view, live, { ask: askFirst, moving })
    : lineSentence({ held, line, ask: askFirst, agent, who, point, running });

  const loop = !agent && record ? windowParts(record) : null;
  const all: { label: string; tokens: number; color: string }[] = fill === null ? [] : agent ? drawnParts(inside).map(({ label, tokens, color }) => ({ label: label(who), tokens, color })) : loop?.parts ?? [];
  const sum = all.reduce((n, { tokens }) => n + tokens, 0);
  /** Each by how much of the window it takes. */
  const parts: Share[] = all.map(({ label, tokens, color }) => ({ label, words: tok(tokens), share: pct(tokens, window || sum), far: ((fill ?? 0) * tokens) / sum, tone: toneIn(color) }));
  const left = line && !next && (!agent || parts.length) ? Math.max(0, line.tokens - held) : null;

  // The model its window is of: the one that runs, or that answered last where the next message moves the chat.
  const model = String(settings?.window?.model || setup.model || "");
  const ranOn = String(live.facts?.model || "");
  const of = (running && live.model) || (move ? ranOn : model);
  const its = of ? nameOf(of) : from ?? "";
  const sent = String(settings?.window?.sent || model);
  const cut = inside?.last;
  const offer = stopOffered({ held, line, agent, running, point });
  const wayId = WAYS.some(({ id }) => id === knob("agent")) ? String(knob("agent")) : "suggested";
  const wayName = (id: string) => WAYS.find((one) => one.id === id)!.name(who);
  const kind = sessionKind(view) ?? (knob("model", "") ? "side" : "same");

  const said = agent ? agentCountNote(live, face, { who, carry: String(settings?.effective?.context?.carry || "plain") }).note : "";
  const own = agent && facts.source === "agent" && sent && ranOn.toLowerCase() === sent.toLowerCase()
    ? agentWindowWords({ who, model: sent, runs: facts.window, set: settings?.window?.tokens, add: settings?.window?.add }) : null;
  const notes: { words: string; tone?: "needs" | "err" }[] = [
    ...(!agent && !parts.length && known ? [{ words: "The last request isn’t itemised: the figure is the turn’s own." }] : []),
    ...(loop?.heldBack ? [{ words: `${tok(loop.heldBack)} of older history is kept off the wire by a fold or the tool-result policy.` }] : []),
    ...(!agent && live.facts?.afterCompaction ? [{ words: "Measured after the compaction: the next request as Filament composes it now. Its parts are itemised once it is sent." }] : []),
    ...(said ? [{ words: said }] : []),
    ...(facts.verdict && facts.verdict !== "fits" && !running ? [{ words: `Last request: ${verdictWords(facts.verdict, facts.usable)}.`, tone: facts.verdict === "over" ? "err" as const : "needs" as const }] : []),
    ...(own ? [{ words: own, tone: "needs" as const }] : []),
  ];

  const wants = settings?.window;
  const modelName = model ? nameOf(model) : "this model";
  const asksWindow = client ? null : windowAsk(wants, { agent, named: facts.source === "agent", modelName });
  const wide = !client && wants?.settable && wants?.tokens && !asksWindow && facts.source !== "agent" && facts.source !== "session";
  return {
    title: window ? `${its ? `${its} · ` : ""}${tok(window)} window` : agent ? "The agent hasn’t named its window" : "Window unknown for this model",
    figure: fill !== null ? face.text : uncounted ? "Not counted yet" : tok(held),
    of: fill !== null ? `${tok(held)} of ${tok(window ?? 0)}` : uncounted ? "" : "tokens held",
    fill, tone: client ? "" as const : tone, says, notes, parts,
    left: left === null ? null : { words: tok(left), share: window ? pct(left, window) : "" },
    /** Where the chat counts as full, in the window its next message is read in: `on` names whose that is, where another's than the figure's. */
    line: line && { percent: line.percent, tokens: line.tokens, far: line.f, words: `${tok(line.tokens)} · ${line.percent}%`, on: next ? setup.name : "", window: lineWindowOf(view, live).window ?? 0 },
    stops: LINE_STOPS,
    askFirst: client ? null : askFirst,
    way: client ? null : {
      id: agent ? wayId : kind, name: agent ? wayName(wayId) : roomWords(kind)?.name ?? kind,
      ways: roomChoices({ wayName }, agent),
    },
    /** Its agent's last compaction: the count before and after, and what came back. */
    cut: cut ? {
      when: [cut.turn ? `turn ${cut.turn}` : "", ago(cut.at)].filter(Boolean).join(" · "), figures: `${tok(cut.before)} → ${tok(cut.after)}`,
      words: [cut.summary ? `its summary ${tok(cut.summary)}` : "", cut.back ? `Filament put back ${tok(cut.back)}` : "Filament put nothing back"].filter(Boolean).join(" · "),
    } : null,
    /** The model's window: nobody knows it, the person said it, or another did. */
    window: asksWindow ?? (wide ? { state: "known" as const, words: `${modelName}’s window is ${Number(wants.tokens).toLocaleString("en-US")} tokens (${windowSourceWords(facts.source)}). Say another and every chat on this model takes yours.` } : null),
    windowOf: { name: modelName, words: wants?.tokens ? tok(wants.tokens) : "Not known" },
    does: client ? null : {
      /** Why no room can be made now, "" where it can. */
      compact: asks ? "Your agent’s turn waits for your answer: answer it first." : agent && running && !offer ? `${who} compacts its own context as it works. Compact now opens once its turn ends.` : "",
      /** Its running turn cannot act on the line by itself: to stop it is what makes room. */
      stop: offer ? "instead" as const : running ? "beside" as const : null,
      reset: agent && !running && !asks,
    },
    agent, running,
  };
}
export type Context = ReturnType<typeof contextOf>;
