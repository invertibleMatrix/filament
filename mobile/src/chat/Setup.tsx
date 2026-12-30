// What the open chat's next message runs on, as its machine says it: read as the chat is opened and whenever a turn of
// it moves, and changed from the composer's sheets.
import { useEffect, useMemo, type ReactNode } from "react";
import { clearChange, pickChange } from "../../../src/ui/harness/lib/meta-switch.js";
import type { Place } from "../acts/changes";
import { settingsAt, type Change } from "../acts/settings";
import { ACCOUNTS } from "../around/limits";
import { useDesk, useLists, useView } from "../chats/desk";
import type { Desk } from "../chats/types";
import { bookOf, ownMode, picks, picksOf, setupOf, slows, tunes, untunes, type Book, type Setup } from "../composer/setup";
import type { RanOn } from "../look/Mark";
import { useMine, type Mine } from "../machines/mine";
import { useToast } from "../parts/Toast";
import { derive, once, steady, type Reads } from "../store/store";
import { TalkProvider, type Talk, type TalkActs } from "./talk";

/** What a machine says its chats can run on. */
const BOOK = ["/models", ACCOUNTS, "/upstreams", "/agents"] as const;
const NOTHING: RanOn = { model: "" };

/** Each machine's, worked out once for all of its chats. */
const books = new WeakMap<Mine["said"], (machine: string) => { book: Book; picks: Talk["picks"]; why: string }>();
function booksOf(said: Mine["said"]) {
  const made = new Map<string, ReturnType<typeof make>>();
  const make = () => once((...[models, accounts, upstreams, agents]: readonly any[]) => {
    const book = bookOf(models, accounts, upstreams, agents);
    return { book, picks: models ? picksOf(book) : null };
  });
  return (machine: string) => {
    const work = made.get(machine) ?? make();
    made.set(machine, work);
    const all = BOOK.map((path) => said.of(machine, path));
    return { ...work(...all.map(({ body }) => body)), why: all[0]!.body ? "" : all[0]!.why };
  };
}
const bookAt = (said: Mine["said"], machine: string) => {
  const of = books.get(said) ?? booksOf(said);
  books.set(said, of);
  return of(machine);
};

function talkOf({ said, docs }: Pick<Mine, "said" | "docs">, desk: Reads<Desk>, key: string, { machine, chain }: Place): Reads<Talk> {
  const doc = docs(machine, settingsAt(chain));
  const setup = once((ran: RanOn, now: ReturnType<typeof doc.now.get>, book: Book): Setup => setupOf(ran, now, book, Date.now()));
  return derive<Talk>([desk, said.now, doc.now], (was) => {
    const { book, picks, why } = bookAt(said, machine);
    const next = { setup: setup(desk.get().chats[key]?.on ?? was?.setup.on ?? NOTHING, doc.now.get(), book), facts: was?.facts ?? {}, picks, book, why: said.of(machine, settingsAt(chain)).body ? why : said.of(machine, settingsAt(chain)).why };
    return was && (Object.keys(next) as (keyof Talk)[]).every((part) => Object.is(was[part], next[part])) ? was : next;
  });
}
const NOWHERE = { machine: "", chain: "" };
/** What a button of the composer's opens with a later part of this app. */
const LATER = { add: "Files, pictures and commands come", changes: "What it changed comes", place: "Where it works comes" };

export function ChatSetup({ children }: { children: ReactNode }) {
  const say = useToast();
  const { acts: does, docs, said, waits } = useMine();
  const { desk } = useLists();
  const opened = useView((view) => view.chat);
  // One that went on on another machine is set there.
  const chat = useDesk((now) => now.chats[opened]);
  const [key, machine, chain, at] = [chat?.key ?? "", chat?.machine ?? NOWHERE.machine, chat?.chain ?? NOWHERE.chain, chat?.at];
  const talk = useMemo(() => talkOf({ said, docs }, desk, key, { machine, chain }), [chain, desk, docs, key, machine, said]);
  useEffect(() => { if (machine) for (const path of BOOK) if (!said.of(machine, path).body) void said.ask(machine, path); }, [machine, said]);
  useEffect(() => { if (machine) void docs(machine, settingsAt(chain)).ask(); }, [at, chain, docs, machine]);
  const acts = useMemo<TalkActs>(() => {
    const doc = docs(machine, settingsAt(chain));
    const setup = () => talk.get().setup;
    const no = (why: Error) => say(why.message);
    const change = (what: Change | null, then?: () => unknown) => void (what && doc.write(what).then(then, no));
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
        if (now) void does.judged({ machine, chain }, now, waits({ machine, chain }).get()).catch(no);
      }),
      model: (family) => slowed(family ? picks(setup(), family) : { unset: ["model.name"] }),
      card: (card) => change((card ? pickChange(card.raw, setup().settings) : clearChange(setup().settings)) as Change),
      forget: (rule) => void does.forget({ machine, chain }, rule).then(({ words, settings }) => {
        said.keep(machine, settingsAt(chain), settings);
        say(words);
      }, no),
      ask: (what) => say(`${LATER[what]} with a later part`),
    };
  }, [chain, docs, does, machine, said, say, talk, waits]);
  const place = useMemo(() => ({ machine, chain }), [chain, machine]);
  return <TalkProvider place={place} talk={talk} acts={acts}>{children}</TalkProvider>;
}
