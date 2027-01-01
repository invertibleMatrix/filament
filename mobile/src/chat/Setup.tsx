// What the open chat's next message runs on, as its machine says it: read as the chat is opened and whenever a turn of
// it moves, and changed from the composer's sheets.
import { useEffect, useMemo, type ReactNode } from "react";
import { clearChange, pickChange } from "../../../src/ui/harness/lib/meta-switch.js";
import { sessionMethod } from "../../../src/ui/harness/lib/room-ways.js";
import type { Done } from "../acts/acts";
import type { Place } from "../acts/changes";
import { settingsAt, type Change, type SettingsDoc } from "../acts/settings";
import { clock, useDesk, useLists, useView } from "../chats/desk";
import type { Desk } from "../chats/types";
import { BOOK, bookAt } from "../composer/books";
import { ownMode, picks, setupOf, slows, tunes, untunes, type Book, type Setup } from "../composer/setup";
import type { RanOn } from "../look/Mark";
import { useMine, type Mine } from "../machines/mine";
import { useToast } from "../parts/Toast";
import { createStore, derive, once, steady, useStore, type Reads } from "../store/store";
import { createBeside } from "./beside";
import { DEFAULTS, NEW } from "./fresh";
import { createGauge } from "./gauge";
import type { Read } from "./reading";
import { factsFrom, stateFrom } from "./state";
import { createWeighing } from "./weigh";
import { TalkProvider, type Talk, type TalkActs } from "./talk";

const NOTHING: RanOn = { model: "" };

/** `path`: where its settings are read from. */
function talkOf(said: Mine["said"], doc: SettingsDoc, desk: Reads<Desk>, key: string, machine: string, path: string): Reads<Talk> {
  const setup = once((ran: RanOn, now: ReturnType<typeof doc.now.get>, book: Book): Setup => setupOf(ran, now, book, Date.now()));
  return derive<Talk>([desk, said.now, doc.now], (was) => {
    const { book, picks, why } = bookAt(said, machine);
    const next = { setup: setup(desk.get().chats[key]?.on ?? was?.setup.on ?? NOTHING, doc.now.get(), book), picks, book, why: said.of(machine, path).body ? why : said.of(machine, path).why };
    return was && (Object.keys(next) as (keyof Talk)[]).every((part) => Object.is(was[part], next[part])) ? was : next;
  });
}
const NOWHERE = { machine: "", chain: "" };
/** While no chat is open. */
const nothing = async () => null;
const NONE: Parameters<typeof stateFrom>[1] = {
  now: createStore<Read>({ state: "reading", turns: [], rest: {}, earlier: 0, older: "", why: "", live: null, moved: 0 }), gauge: createGauge().now,
  weighing: createWeighing(nothing), beside: createBeside({ ask: nothing, chain: "", folder: () => "" }), folder: () => "",
};

export function ChatSetup({ children }: { children: ReactNode }) {
  const say = useToast();
  const { acts: does, box, chats, docs, fresh, said, waits } = useMine();
  const { desk } = useLists();
  const opened = useView((view) => view.chat);
  // One that went on on another machine is set there.
  const chat = useDesk((now) => now.chats[opened]);
  const starts = useStore(fresh.now, (now) => now.machine);
  const begins = opened === NEW;
  const [key, machine, chain, at] = begins ? ["", starts, NEW, 0] : [chat?.key ?? "", chat?.machine ?? NOWHERE.machine, chat?.chain ?? NOWHERE.chain, chat?.at];
  const path = begins ? DEFAULTS : settingsAt(chain);
  const doc = useMemo(() => (begins ? fresh.doc(machine) : docs(machine, path)), [begins, docs, fresh, machine, path]);
  const talk = useMemo(() => talkOf(said, doc, desk, key, machine, path), [desk, doc, key, machine, path, said]);
  const [reads, state, facts] = useMemo(() => {
    const reads = chats.at(key);
    const state = stateFrom(talk, reads ?? NONE);
    return [reads, state, factsFrom(talk, state, reads ?? NONE, clock)];
  }, [chats, key, talk]);
  useEffect(() => { if (machine) for (const path of BOOK) if (!said.of(machine, path).body) void said.ask(machine, path); }, [machine, said]);
  useEffect(() => { if (machine) void doc.ask(); }, [at, doc, machine]);
  const acts = useMemo<TalkActs>(() => {
    const setup = () => talk.get().setup;
    const no = (why: Error) => say(why.message);
    const change = (what: Change | null, then?: () => unknown) => void (what && doc.write(what).then(then, no));
    const place = { machine, chain };
    /** Says what came of it, with its Undo, and has the chat read again. */
    const run = async (done: Promise<Done>): Promise<boolean> => {
      try {
        const { words, undo } = await done;
        if (words) say(words, undo && (() => void run(undo())));
        return true;
      } catch (why) {
        say((why as Error).message);
        return false;
      } finally {
        reads?.again();
        reads?.beside.look("agents", "commands", "goal", "switching");
        void doc.ask();
      }
    };
    const slowed = (what: Change | null) => change(what, () => { if (slows(what!)) say("This model doesn’t offer Fast. Speed set to Standard."); });
    return {
      look() {
        void doc.ask();
        for (const path of BOOK) void said.ask(machine, path);
      },
      tune(want, changed) {
        const { family } = setup();
        if (family) change(tunes(setup(), family, want, changed));
      },
      untune: () => change(untunes(setup())),
      mode: (mode) => change(mode ? { patch: { loop: { permissions: mode } } } : { unset: ["loop.permissions"] }, () => {
        // What waits for a yes is judged again under the mode in force now.
        const now = ownMode(setup());
        if (now && !begins) void does.judged(place, now, waits(place).get()).catch(no);
      }),
      model: (family) => slowed(family ? picks(setup(), family) : { unset: ["model.name"] }),
      card: (card) => change((card ? pickChange(card.raw, setup().settings) : clearChange(setup().settings)) as Change),
      forget: (rule) => void does.forget(place, rule).then(({ words, settings }) => {
        said.keep(machine, path, settings);
        say(words);
      }, no),
      run,
      set: change,
      compact: (how) => void run(does.compact(place, how)),
      compactAtStep(how) {
        const { turns = [], live = null } = reads?.now.get() ?? {};
        const turn = turns.findLast(({ status }) => status === "streaming");
        // It ended while the person chose: room is made between turns then.
        if (!turn && !live) void run(does.compact(place, how));
        else if (turn?.runId) void run(does.compactAtStep(place, turn.runId, sessionMethod({ settings: setup().settings }) === "fold"));
        else say("The turn hasn’t opened its run yet: try again in a few seconds.");
      },
      stopAndCompact() {
        void run(does.compact(place, {}, true));
        void box.stop(place).catch(no);
      },
      uncompact: (compaction) => void run(does.uncompact(place, compaction)),
      afresh: () => void run(does.afresh(place)),
      window: (tokens) => void does.window(place, tokens).then(({ words, settings }) => {
        said.keep(machine, path, settings);
        say(words);
      }, no),
      ask: () => say("What it changed comes with a later part"),
    };
  }, [begins, box, chain, doc, does, machine, path, reads, said, say, talk, waits]);
  const place = useMemo(() => ({ machine, chain }), [chain, machine]);
  return <TalkProvider place={place} chat={reads} talk={talk} state={state} facts={facts} acts={acts}>{children}</TalkProvider>;
}
