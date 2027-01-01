// A turn as the rows of the chat's list, by the desktop's own rules: what stands where in it (lib/turn-order.js), what is
// said of it (lib/turn-words.js, lib/turn-foot.js), and which of its calls fold into one line (lib/tool-groups.js).
import { cardStands, heldWords, isOwnDuring, ownRowOf } from "../../../src/ui/harness/conversation/history.js";
import { STATE_WORDS, waitWords } from "../../../src/ui/harness/lib/agent-words.js";
import { failureWords } from "../../../src/ui/harness/lib/failure.js";
import {
  askWaitWords, boxSteers, callRev, canTakeBack, chatTagWords, foldHeader, foldWords, isPicture, liveWords, openTurnWords, ownCompacted, pauseOf, picturesApart, replyTextOf, canResumeLimit, sentOnce, shimLineOf, splitNote, steerFromWords, steerWords,
  tookStop, websiteCardsFrom,
} from "../../../src/ui/harness/lib/labels.js";
import { cardKey, leftAfter } from "../../../src/ui/harness/lib/thread-letters.js";
import { archivedStubs, proposedOf, spaceCall, turnPictures } from "../../../src/ui/harness/lib/tool-calls.js";
import { groupRuns, shownCalls } from "../../../src/ui/harness/lib/tool-groups.js";
import { footSaid, treeSaid } from "../../../src/ui/harness/lib/turn-foot.js";
import { engineDividers, lineWords, memorySaid, orderRows, thoughtDuration, type Divider } from "../../../src/ui/harness/lib/turn-notes.js";
import {
  afterRound, archivedSegments, boxCell, boxesOf, boxSegment, compactedSegment, heldRounds, laidOut, placeBoxes, receiptKey, receiptsIn, roundsToDraw, threadCardsOf, turnFiles, underWork, unplaced,
  type Segment,
} from "../../../src/ui/harness/lib/turn-order.js";
import { afterSaid, capsuleOf, flowOffered, foldsSaid, messageMarks, planLeft, planOffered, sentOf, tallyOf, tallySaid, unusedWords, type FoldPart } from "../../../src/ui/harness/lib/turn-words.js";
import type { Reads } from "../store/store";
import { boundaryNote, compactedNote, dividerNote, letterOf, noticeNote, roundNotes, startedOf } from "./notes";
import { revOf, type Read, type Turn } from "./reading";
import { alike, standing, type Note, type Picture, type Row, type RowOf } from "./rows";
import { nameOf, type Moves } from "./running";

/** What of the chat a turn's rows are made with, besides the turn. */
type Around = {
  open: ReadonlySet<string>;
  divider: Divider | undefined;
  /** The card under its reply still waits for a choice. */
  stands: boolean;
  /** What the chat waits on, for its last turn. */
  paused: any;
};
/** Rows that are made once they are drawn: those of a closed fold never are. `steers`: the messages among them, by their ids. */
type Made = Segment & { rows: () => Row[]; steers?: readonly string[] };
/** The calls of some rounds as they were laid last. `rev`: NaN where more than its own rounds may move it. */
type Box = { rounds: readonly number[]; rev: number; rows: Row[]; made: Made[] | null };
/** What the laying of a turn leaves to its next one, so that a step of a long turn costs what moved in it. */
export type Left = { turn: Turn; live: boolean; boxes: Map<number, Box>; words: WeakMap<object, { row: RowOf<"text" | "thought">; name: string; ended: unknown }> };
const NONE: ReadonlySet<string> = new Set();

export const keyOf = (turn: Turn) => String(turn.requestIds?.[0] ?? turn.turnId);
const pictureOf = ({ src, alt }: { src: string; alt: string }): Picture => (src.startsWith("data:") ? { alt, data: src } : { alt, path: src });
/** What the agent proposed stands apart from its work, which folds. */
const standsApart = (call: any) => spaceCall(call) && !!proposedOf(call);
/**
 * The names of the rows that stand before a turn and after it. Each is named by what it tells, not by where it stands: the
 * turn that comes after it takes it over. Two alike are numbered.
 */
function betweenKeys({ boundaries, boundariesAfter }: Turn): Map<any, string> {
  const alike = new Map<string, number>();
  return new Map([...boundaries, ...boundariesAfter].map((b) => {
    const key = `between|${b.type}:${[b.event, b.id, b.agentId, b.exchange, b.afterTurn ?? b.beforeTurn, b.at].filter((one) => one != null).join(":")}`;
    const n = alike.get(key) ?? 0;
    alike.set(key, n + 1);
    return [b, n ? `${key} ${n}` : key];
  }));
}

/** `left`: by its last laying. `turned`: the parts opened and closed since. */
export function layTurn(turn: Turn, { open, divider, stands, paused }: Around, left?: Left, turned = NONE): { rows: Row[]; left: Left } {
  const of = keyOf(turn);
  const live = turn.status === "streaming" || turn.status === "paused";
  const { boxes, words: worded } = (left = left?.turn === turn && left.live === live ? left : { turn, live, boxes: new Map(), words: new WeakMap() });
  const lead = turn.engine?.kind === "team";
  const over = turn.status === "done" || turn.status === "stopped" || turn.status === "error";
  type Given<K extends Row["kind"]> = Omit<Extract<Row, { kind: K }>, "kind" | "key" | "turn">;
  const row = <K extends Row["kind"]>(kind: K, name: string, given: Given<K>) => ({ kind, key: `${of}|${name}`, turn, ...given }) as unknown as Row;
  const isOpen = (name: string) => open.has(`${of}|${name}`);
  const note = (name: string, said: Note, step: Row["step"] = 0) => row("note", name, { note: said, open: isOpen(name), step });
  const names = betweenKeys(turn);
  const noted = (b: any, said: Note, step: Row["step"]): Row => ({ kind: "note", key: names.get(b)!, turn, note: said, open: open.has(names.get(b)!), step });

  // ---- the turn's work, each part of it where it happened
  const al = turn.aligned;
  /** The agents its run started, as the run left them. */
  let agents: Map<string, any> | null = null;
  const agent = (id: string) =>
    (agents ??= new Map<string, any>([...al.byRound.values()].flatMap((c: any) => [...c.tools.values()]).flatMap(({ sub }: any) => (sub?.agentId ? [[String(sub.agentId), sub]] : [])))).get(id);
  const callRow = (call: any, step: Row["step"], round: unknown) =>
    row("call", `call:${call.id}`, { call, rev: String(callRev(call)), round: Number(call.round ?? round) || null, live, open: isOpen(`call:${call.id}`), step });
  function callRows(cell: any, step: Row["step"]): Row[] {
    const calls = shownCalls(cell).filter((call) => live || !al || !standsApart(call));
    const groups = new Map(groupRuns(calls).map((run) => [run.start, run]));
    const rows: Row[] = [];
    for (let i = 0; i < calls.length; ) {
      const run = groups.get(i);
      const some = calls.slice(i, i + (run?.length ?? 1));
      i += some.length;
      if (!run) {
        rows.push(callRow(some[0], step, cell.round));
        continue;
      }
      const name = `group:${some[0].id}`;
      rows.push(row("group", name, { calls: some, rev: some.map(callRev).join(), family: run.family, open: isOpen(name), step }));
      if (isOpen(name)) rows.push(...some.map((call) => callRow(call, 2, cell.round)));
    }
    return rows;
  }
  function boxRows(cell: any, name: string): Row[] {
    return [
      ...callRows(cell, 1),
      ...(cell.plan?.length ? [row("plan", `plan:${name}`, { items: cell.plan, live, step: 1 })] : []),
      ...roundNotes(cell, lead, agent).map(([kind, said]) => note(`${kind}:${name}`, said, 1)),
      ...heardIn(cell).map((s) => steerRow(s, 1)),
    ];
  }
  /** The messages a round read, drawn where it did. */
  const heardIn = (cell: any): any[] => (cell?.steers ?? []).filter((s: any) => s.read && (live || !tookStop(s)));
  function steerRow(s: any, step: Row["step"]) {
    const { text, state, tone, action } = steerWords(s, { settled: !live, stopped: turn.status === "stopped" });
    const pictures: Picture[] = [];
    const files: string[] = [];
    (s.files ?? []).forEach((name: string, i: number) => {
      const shot = s.shots?.[i];
      if (shot?.ref) pictures.push({ alt: name, ref: String(shot.ref) });
      else files.push(name);
    });
    return row("steer", `steer:${s.id}`, { said: { id: String(s.id), waits: canTakeBack(s, !live), left: tone === "unread" && !s.from && !!s.delivery, text: text || (files.length ? "(pictures)" : ""), state, tone, action, from: s.from ? steerFromWords(s) : "", files, pictures, answer: String(s.answer ?? "") }, step });
  }
  const pieceOf = (what: "drawing" | "page", id: string, title: string, round?: number, name = ""): Made => ({
    kind: what === "page" ? "artifact" : "visual", round, rows: () => [row("piece", `piece:${id}`, { piece: { what, id, title, name }, step: 0 })],
  });
  const boxNote = (name: string, said: Note, segment: Segment): Made => ({ ...segment, rows: () => [note(name, said, 1)] });

  const blocks: any[] = turn.coming ? turn.blocks : splitNote(turn.blocks, turn.note);
  const answers = blocks.findLastIndex((b) => b.type === "text");
  /** One that was followed has its name from then. The others' are counted from the end of what it said: its work, read later, comes before the answer. */
  const blockRow = (b: any, i: number, step: Row["step"]) => {
    const name = nameOf(b) ?? (i === answers ? "answer" : `end:${blocks.length - i}`);
    if (live && b === turn.coming?.block) return row("coming", name, { coming: turn.coming, open: isOpen(name), step });
    const words = String(b.text ?? "");
    const was = worded.get(b);
    if (was && was.name === name && was.ended === b.endedAt && was.row.step === step && was.row.words === words && !turned.has(was.row.key)) return was.row;
    const made = b.type === "thinking"
      ? row("thought", name, { words, took: b.startedAt && b.endedAt ? thoughtDuration(b.endedAt - b.startedAt) : "", open: isOpen(name), step })
      : row("text", name, { words, by: "agent", step });
    worded.set(b, { row: made as RowOf<"text" | "thought">, name, ended: b.endedAt });
    return made;
  };
  let segments: Segment[] = blocks.map((block, i) => ({ kind: "block", block, at: i }));
  const unread = heldWords(turn.held);
  /** What it did before it was tried again, while it is: its work is under way anew, and stands after it. */
  const tried: Segment[] = live && turn.held ? recorded(turn.held.parts.flatMap(({ block }: any) => (block ? [{ kind: "block", block, at: -1 }] : [])), turn.held.parts) : [];
  if (unread) (live ? tried : segments).push({ kind: "held", rows: () => [row("reading", "reading", { said: { words: unread.text, action: unread.action, more: !!unread.more || (!turn.held.next && !turn.held.reading && !turn.held.failed) }, step: 1 })] });

  /** The rows after the turn that stand in its work instead. */
  const here = new Set<string>();
  const inWork = new Set<any>();
  if (al) {
    segments = unplaced(segments);
    const { byRound, here: receipts } = receiptsIn(turn, al);
    for (const key of receipts) here.add(key);
    const drawn = roundsToDraw(byRound, live);
    const answered = (b: any) => b.state !== "waiting";
    const held = heldRounds(turn, al, answered);
    const threads = threadCardsOf(turn, al);
    const newest = [...al.byRound.values()].flatMap((c: any) => (c.compactions || []).filter(ownCompacted)).at(-1);
    const chatRow = ownRowOf(turn);
    const moves: Moves | null = turn.status === "streaming" ? turn.moves : null;
    const asRun = (rounds: readonly number[]) => byRound === al.byRound || rounds.every((r) => byRound.get(r) === al.byRound.get(r));
    placeBoxes(segments, al.byRound, boxesOf(segments, byRound, drawn, live, { held, threads }), (rounds) => {
      const rev = moves ? rounds.reduce((sum, r) => sum + (moves.rounds.get(r) ?? 0), moves.all) : revOf(turn);
      const was = boxes.get(rounds[0]!);
      if (was?.rev === rev && alike(was.rounds, rounds) && asRun(rounds) && !(turned.size && was.rows.some((one) => turned.has(one.key)))) return was.made;
      const { cell, own } = boxCell(rounds, byRound);
      const rows = standing(was?.rows, boxRows(cell, String(rounds.at(-1))));
      const alone = !own.length && !cell.reports?.length && asRun(rounds);
      const made = boxMade(rounds, cell, own, rows);
      boxes.set(rounds[0]!, { rounds, rev: alone ? rev : NaN, rows, made });
      return made;
    });
    function boxMade(rounds: number[], cell: any, own: any[], rows: Row[]): Made[] | null {
      const pieces = rounds.flatMap((r) => {
        const c: any = al.byRound.get(r);
        return [...(c?.visuals ?? []).map((v: any) => pieceOf("drawing", String(v.id), String(v.title ?? ""), r)), ...(c?.artifacts ?? []).map((a: any) => pieceOf("page", String(a.id), String(a.title ?? ""), r, String(a.name ?? "")))];
      });
      if (!rows.length && !pieces.length && !own.length) return null;
      return [
        ...(rows.length ? [{ ...boxSegment(rounds, al.byRound, byRound), rows: () => rows, steers: heardIn(cell).map((s) => String(s.id)) }] : []),
        ...pieces,
        ...own.map((k, i) => {
          if (chatRow) inWork.add(chatRow);
          return boxNote(`compacted:${rounds.at(-1)}:${i}`, compactedNote(k, k === newest ? chatRow : null), compactedSegment(k, Number(rounds.at(-1)) || 0));
        }),
      ];
    }
    for (const b of turn.boundariesAfter) {
      const round = b.type === "held" ? held.get(String(b.id)) : undefined;
      const at = round == null ? -1 : afterRound(segments, round);
      if (at < 0) continue;
      segments.splice(at, 0, { kind: "hold", round: round!, rows: () => [noted(b, boundaryNote(b, false)!, 1)] } as Made);
      inWork.add(b);
    }
    for (const card of threads) {
      if (card.row.type === "threads" && !card.row.threads.length) continue;
      segments.splice(afterRound(segments, card.round, true), 0, { kind: "thread", round: card.round, rows: () => cardRows(card.row, 1) });
      for (const key of card.holds) here.add(key);
    }
  }
  const apart: Row[] = al && !live ? [...al.byRound.values()].flatMap((c: any) => c.order.map((id: string) => c.tools.get(id)).filter(standsApart).map((call: any) => callRow(call, 0, c.round))) : [];
  // Its run is not read, or is kept no more: what the chat's own record holds of its calls stands in.
  if (!live && !segments.some((s) => s.kind === "cards" || s.kind === "compacted") && !apart.length) segments = recorded(segments, turn.held?.parts ?? [], (turn.visuals ?? []).filter((v: any) => !v.by));
  segments = [...tried, ...segments];
  function recorded(words: Segment[], parts: readonly any[], drew: readonly any[] = []): Segment[] {
    return archivedSegments(words, parts, {
      drew,
      box: (part, i) => ({
        kind: "cards", round: 0,
        rows: () => {
          const calls = archivedStubs(part.tools, { key: `${of}-${i}` });
          return callRows({ order: calls.map((c) => c.id), tools: new Map(calls.map((c) => [c.id, c])), plan: null }, 1);
        },
      }),
      visual: (v) => pieceOf("drawing", String(v.id), String(v.title ?? "")),
      page: (a) => pieceOf("page", String(a.call), String(a.title ?? ""), undefined, String(a.name ?? "")),
    }) ?? words;
  }
  function cardRows(b: any, step: Row["step"]): Row[] {
    if (b.type === "letter") return [row("letter", cardKey(b), { letter: letterOf(b), open: isOpen(cardKey(b)), step })];
    return b.threads?.length ? [row("threads", cardKey(b), { started: startedOf(b), step })] : [];
  }

  // ---- its folds, and what stands under them
  const said = { ...turn, segments } as Turn;
  const { lastText, earlier, lead: before, after, closing, parts, replies } = laidOut(said, { live });
  /** The messages drawn where they were read: a copy stands under the work of those in a closed fold, and of those never read. */
  const stood = new Set<string>();
  const rowsOf = (s: Segment, step: Row["step"]): Row[] => {
    if (s.kind === "block") return [blockRow(s.block, s.at, step)];
    for (const id of (s as Made).steers ?? []) stood.add(id);
    return (s as Made).rows();
  };
  const copied = (some: readonly any[]): Row[] => some.filter((s) => !stood.has(String(s.id))).map((s) => {
    stood.add(String(s.id));
    return steerRow(s, 0);
  });
  const all = (some: readonly Segment[], step: Row["step"]) => some.flatMap((s) => rowsOf(s, step));
  const { head, after: later } = foldsSaid(said, parts as never, replies);
  const out: Segment[] = [];
  function foldRows(name: string, words: string, counts: string, inside: readonly Segment[], bare: boolean): Row[] {
    const shown = isOpen(name) && !bare;
    const laid = picturesApart(inside, shown);
    out.push(...laid.out);
    return [row("fold", name, { said: { words, counts }, open: shown, bare, step: 0 }), ...(shown ? all(laid.inside, 1) : [])];
  }
  const own = foldHeader(turn, parts.head.filter((s) => !isPicture(s)).length);
  const tally = head ? head.tally : live ? al && tallyOf(al) : typeof turn.toolLegs === "number" ? { legs: turn.toolLegs, calls: Number(turn.toolCalls) || 0 } : null;
  const work: Row[] = [
    ...all(parts.before, 0),
    // Closed while it runs, it says what its agent does now: what stands in it cannot.
    ...(own.hidden || (live && own.bare) ? [] : foldRows("fold", live ? "The work so far" : head?.words ?? foldWords(turn).text, (live && !isOpen("fold") && al && liveWords(al)) || tallySaid(tally).words, parts.head, own.bare)),
    ...parts.after.flatMap((part, i) => {
      const fold: FoldPart | null | undefined = later[i];
      const words = fold && afterSaid(fold);
      return [
        ...(part.line ? rowsOf(part.line, 0) : []),
        // Where the agent had them; open, the fold before holds each among what it did.
        ...(part.heard == null ? [] : copied(heardIn(al?.byRound.get(Number(part.round))))),
        ...all(part.with ?? [], 0),
        ...(words ? foldRows(`fold:${i + 1}`, words.words, words.counts, part.segs, false) : all(part.segs, 0)),
      ];
    }),
  ];
  if (own.hidden) out.push(...parts.head.filter(isPicture));
  const pictures = al ? turnPictures(al) : [];
  const shots = pictures.length && !(isOpen("fold") && !parts.after.length) ? [row("pictures", "pictures", { pictures, step: 0 })] : [];

  const texts = replyTextOf(turn.blocks);
  const sites = over ? websiteCardsFrom(texts).map(({ url, title }) => ({ url, title })) : [];
  const changed = over ? turnTree(turn, al, live) : null;
  const memory = over ? memorySaid(turn.facts?.memory?.related) : null;
  const offer = offerIn(turn, stands);
  const unused = over ? unusedWords(turn as {}) : "";
  const waits = turn.waiting?.length ? askWaitWords(turn.waiting) : paused ? waitWords(pauseOf(paused)) : "";
  const foot = over ? footSaid(turn) : null;
  const under: Partial<Record<ReturnType<typeof underWork>[number], Row[]>> = {
    memory: memory ? [note("memory", { icon: "sparkles", words: memory.line })] : [],
    steers: copied(boxSteers([...(al?.steers.values() ?? [])], live, turn.steerMove)),
    lead: all(before, 0),
    pictures: all(out, 0),
    apart,
    earlier: all(earlier, 0),
    answer: lastText ? rowsOf(lastText as Segment, 0) : [],
    after: all(after, live ? 1 : 0),
    notices: (al?.notices ?? []).map((n: any, i: number) => note(`notice:${i}`, noticeNote(n))),
    orders: lead && al ? orderRows(al, []).map((o) => note(`order:${o.id}`, { icon: o.icon as never, head: o.word, words: o.task, facts: (STATE_WORDS as Record<string, string>)[o.state] ?? o.state })) : [],
    waits: waits ? [note("waits", { icon: "circleHelp", tone: "accent", words: waits.replace(/, below$/, "") })] : [],
    tree: changed ? [row("files", "files", { said: changed, open: isOpen("files"), step: 0 })] : [],
    shim: shimRows(),
    unused: unused ? [note("unused", { words: unused })] : [],
    offer: offer ? [row("offer", "offer", { offer, stands: stands || offer.what === "flow", step: 0 })] : [],
    closing: closing ? rowsOf(closing as Segment, 0) : [],
    foot: [...(sites.length ? [row("sites", "sites", { sites, step: 0 })] : []), ...(foot ? [row("foot", "foot", { said: foot, step: 0 })] : [])],
  };
  function shimRows(): Row[] {
    if (turn.status === "open" && turn.cutOff) return [note("shim", { icon: "scissors", tone: "warn", words: openTurnWords(turn as {}) })];
    if (turn.status === "error" && turn.error) return [row("fault", "fault", { said: failureWords({ error: turn.error, failure: turn.failure, detail: turn.errorDetail }), limit: (canResumeLimit(turn) && turn.facts?.limit) || null, again: !sentOnce(turn), open: isOpen("fault"), step: 0 })];
    const line = over ? shimLineOf(turn) : null;
    if (line?.kind === "command") return [row("text", "answer", { words: String(turn.commandText ?? ""), by: "filament", step: 0 })];
    return line ? [note("shim", { icon: line.warn ? "warning" : "info", tone: line.warn ? "warn" : undefined, words: line.text })] : [];
  }

  const rest = turn.boundariesAfter.filter((b) => !inWork.has(b) && !(inWork.size && isOwnDuring(b, turn.n) && inWork.has(ownRowOf(turn))) && !(b.type === "subagent" && here.has(receiptKey(b)))).flatMap((b) => leftAfter(b, here));
  const between = (b: any, side: "before" | "after"): Row[] => {
    if (b.type === "letter" || b.type === "threads") return cardRows(b, 0);
    const words = boundaryNote(b, side === "before" && !!divider);
    return words ? [noted(b, words, 0)] : [];
  };
  const rows = [
    ...turn.boundaries.flatMap((b) => between(b, "before")),
    ...(divider ? [note("divider", dividerNote(divider, turn.startedAt))] : []),
    ...headRows(),
    ...work,
    ...shots,
    ...underWork(live).flatMap((name) => under[name] ?? []),
    ...rest.flatMap((b) => between(b, "after")),
  ];
  return { rows, left };

  function headRows(): Row[] {
    if (turn.brief) return [row("brief", "brief", { said: { from: turn.brief.title || "another chat", chat: turn.brief.machine ? "" : String(turn.brief.from ?? ""), machine: turn.brief.machine?.name ?? "", text: String(turn.brief.text ?? "") }, open: isOpen("brief"), step: 0 })];
    const capsule = capsuleOf(turn);
    if (capsule) return [row("capsule", "capsule", { capsule, open: isOpen("capsule"), step: 0 })];
    const { pics, files, text } = sentOf(turn);
    return [row("mine", "mine", { said: { text: chatTagWords(text), files, pictures: pics.map(pictureOf), marks: messageMarks(turn).map((m) => m.words) }, step: 0 })];
  }
}

/** A turn in which something is not as this app knows it: what was asked and answered, and a line that says so. */
function plainTurn(turn: Turn): Row[] {
  const of = keyOf(turn);
  const words = (read: () => unknown) => {
    try {
      return String(read() ?? "");
    } catch {
      return "";
    }
  };
  const answer = words(() => replyTextOf(turn.blocks));
  return [
    { kind: "mine", key: `${of}|mine`, turn, step: 0, said: { text: words(() => turn.userText), files: [], pictures: [], marks: [] } },
    { kind: "note", key: `${of}|odd`, turn, step: 0, open: false, note: { icon: "warning", tone: "warn", words: "Something in this turn is not as this app knows it, so only its words are shown. Its computer shows it whole." } },
    ...(answer ? [{ kind: "text", key: `${of}|answer`, turn, step: 0, words: answer, by: "agent" } as Row] : []),
  ];
}

/** The files it changed: as its machine says them, else, where it keeps none, those its calls named. */
function turnTree(turn: Turn, al: any, live: boolean) {
  if (turn.tree) return treeSaid(turn);
  const files = turn.tree === null && al ? turnFiles(turn, al, live) : null;
  if (!files?.length) return null;
  const said = treeSaid({ tree: { totals: { files: files.length }, files: files.map((path) => ({ path, status: "" })) } });
  // Its calls say which, and not how much.
  return said && { ...said, added: "", removed: "", note: "", rows: said.rows.map((file) => ({ ...file, letter: "", added: "", removed: "" })) };
}

/** One at most, as the desktop has them. */
function offerIn(turn: Turn, stands: boolean): RowOf<"offer">["offer"] | null {
  const flow = flowOffered(turn);
  if (flow) return { what: "flow", words: flow };
  const plan = planOffered(turn, stands);
  if (plan) return { what: "plan", depth: plan.depth };
  const ended = turn.status === "done" || turn.status === "error" || (turn.status === "open" && turn.cutOff === true);
  if (turn.moveOffer && stands && ended && !turn.stopped) return { what: "move", words: turn.moveOffer.to?.name || "another machine" };
  const left = planLeft(turn);
  return left ? { what: "ready", words: left } : null;
}

/** The parts of each turn that stand unfolded, by the turn's name. */
function openIn(keys: ReadonlySet<string>): Map<string, string> {
  const by = new Map<string, string[]>();
  for (const key of keys) {
    const of = key.slice(0, key.indexOf("|"));
    by.set(of, [...(by.get(of) ?? []), key]);
  }
  return new Map([...by].map(([of, some]) => [of, some.sort().join("\n")]));
}

/** The parts that stand unfolded in one of the two and not in the other. */
function turnedIn(was: string, now: string): ReadonlySet<string> {
  if (was === now) return NONE;
  const [before, after] = [new Set(was.split("\n")), new Set(now.split("\n"))];
  return new Set([...[...before].filter((key) => !after.has(key)), ...[...after].filter((key) => !before.has(key))]);
}

/**
 * The chat's rows, each turn laid anew as it moves alone. A chat is read back through thousands of turns, and moves at
 * every one that nears the screen: the turns that stand cost no more than a look.
 */
export function createLaying(reading: Reads<Read>, open: Reads<{ keys: ReadonlySet<string> }>) {
  type Laid = { of: string; turn: Turn; sig: string; rows: Row[]; opens: string; left?: Left };
  let kept = new Map<string, Laid>();
  let last: { read: Read; keys: ReadonlySet<string>; laid: readonly Laid[]; rows: Row[] } | null = null;
  let opened = new Map<string, string>();
  return function rows(): Row[] {
    const read = reading.get();
    const { keys } = open.get();
    if (last?.read === read && last.keys === keys) return last.rows;
    if (last?.keys !== keys) opened = openIn(keys);
    const { turns, rest } = read;
    const dividers = engineDividers(turns as Turn[]);
    const laid: Laid[] = [];
    const lay = (of: string, turn: Turn, sig: string, make: (left: Left | undefined, turned: ReadonlySet<string>) => { rows: Row[]; left?: Left }) => {
      const was = kept.get(of);
      if (was?.turn === turn && was.sig === sig) return void laid.push(was);
      const opens = opened.get(of) ?? "";
      const { rows, left } = make(was?.left, turnedIn(was?.opens ?? "", opens));
      laid.push({ of, turn, sig, opens, left, rows: standing(was?.rows, rows) });
    };
    const lines = new Set<string>();
    const between = opened.has("between");
    turns.forEach((turn, i) => {
      const line = turn.rewound ? String(turn.rewound.line ?? "") : "";
      const name = `rewound:${line}`;
      const shows = !line || keys.has(name);
      // Over the first of its turns that is here: the ones before it are read as they are neared.
      if (line && !lines.has(line)) {
        lines.add(line);
        const words = lineWords(turn.rewound, turn.n).replace(/^↺ /, "");
        lay(name, turn, `${shows}\n${words}`, () => ({ rows: [{ kind: "note", key: name, turn, step: 0, open: shows, note: { icon: "rotateCcw", words, called: "them", under: " " } }] }));
      }
      if (!shows) return;
      const of = keyOf(turn);
      const divider = dividers.get(turn);
      const paused = i === turns.length - 1 ? rest.paused : null;
      const stands = !!(turn.planOffer || turn.moveOffer || turn.planReady) && cardStands(turns as Turn[], turn);
      const rows = between ? [...betweenKeys(turn).values()].filter((key) => keys.has(key)).join("\n") : "";
      lay(of, turn, [revOf(turn), divider?.words, stands, paused?.kind, opened.get(of), rows].join("\n"), (left, turned) => {
        try {
          return layTurn(turn, { open: keys, divider, stands, paused }, left, turned);
        } catch {
          return { rows: plainTurn(turn) };
        }
      });
    });
    const same = !!last && laid.length === last.laid.length && laid.every((one, i) => one === last!.laid[i]);
    kept = new Map(laid.map((one) => [one.of, one]));
    last = { read, keys, laid, rows: same ? last!.rows : laid.flatMap((one) => one.rows) };
    return last.rows;
  };
}
