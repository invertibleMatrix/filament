// The chats this one's agents started, and theirs: how each stands, what it asks, which can be answered here, and the
// last it wrote to the chat that started it. Those that wait for the person come first, then those at work.
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { letterNote, startedRowWords } from "../../../../src/ui/harness/lib/thread-letters.js";
import { lastLetterFrom, NO_THREADS, STATE_WORDS, THERE_WORDS, THREADS_FOOT, threadsMark, thereState, type ThreadState } from "../../../../src/ui/harness/lib/threads-pane.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { useAge, useDesk, useLists } from "../../chats/desk";
import type { Chat, Desk } from "../../chats/types";
import { CardOf } from "../../inbox/Card";
import { useColors } from "../../look/Look";
import { makerOf, Mark, type RanOn } from "../../look/Mark";
import { digits, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Round } from "../../parts/Button";
import { Note } from "../../parts/Group";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { useStore } from "../../store/store";

/** A thread as the phone knows it: its own row, where a list has it, and what the machine of its lead says of it. */
export type Thread = { key: string; step: number; title: string; state: ThreadState; words: string; on: RanOn; at: number; branch: string; runs: string; chat: Chat | null; lead: string };
type Said = { id: string; title: string; state: string; branch: string | null; archived: boolean; remote?: any };
const RANK = { needs: 0, works: 1, failed: 2, done: 2 } as const;

const stateOf = ({ running, badge }: Chat): ThreadState => (badge === "needs" ? "needs" : running ? "works" : badge === "err" ? "failed" : "done");

/** Every thread of a chat, and theirs under each. */
export function threadsOf(chats: Desk["chats"], lead: string, said: readonly Said[] = []): Thread[] {
  const under = new Map<string, Chat[]>();
  for (const [key, chat] of Object.entries(chats)) if (key === chat.key && chat.lead && !chat.archived) under.set(chat.lead, [...(under.get(chat.lead) ?? []), chat]);
  const met = new Set([lead]);
  const machine = lead.slice(0, lead.indexOf("/"));
  const walk = (key: string, step: number): Thread[] => {
    const made = (under.get(key) ?? []).filter((chat) => !met.has(chat.key)).map((chat): Thread => {
      met.add(chat.key);
      const state = stateOf(chat);
      return { key: chat.key, step, title: chat.title, state, words: STATE_WORDS[state], on: chat.on, at: chat.at, branch: chat.where, runs: chat.runs?.name ?? "", chat, lead: key };
    });
    // The lists hold the newest chats: an older thread is known by its lead's machine alone.
    if (key === lead)
      for (const one of said) {
        const its = `${machine}/chat:${one.id}`;
        if (one.archived || met.has(its) || chats[its]?.archived) continue;
        met.add(its);
        const state = one.remote ? thereState(one.remote.state) : one.state === "asks" ? "needs" : one.state === "works" ? "works" : "done";
        made.push({ key: its, step, title: one.title, state, words: one.remote ? THERE_WORDS[one.remote.state as keyof typeof THERE_WORDS] : STATE_WORDS[state], on: {} as RanOn, at: 0, branch: one.branch ?? "", runs: one.remote?.machine?.name ?? "", chat: null, lead: key });
      }
    return made.map((one) => ({ one, kids: walk(one.key, step + 1) }))
      .map(({ one, kids }) => ({ one, kids, rank: Math.min(RANK[one.state], ...kids.map((kid) => RANK[kid.state])) }))
      .sort((a, b) => a.rank - b.rank || b.one.at - a.one.at)
      .flatMap(({ one, kids }) => [one, ...kids]);
  };
  return walk(lead, 1);
}
/** What the Panes page says of them. */
export function threadsSub(chats: Desk["chats"], lead: string): string {
  const all = threadsOf(chats, lead);
  const works = all.filter(({ state }) => state === "works").length;
  return !all.length ? "" : [threadsMark(all), works ? `${works} at work` : "", `${all.length} thread${all.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
}

export function ThreadsPage({ place }: { place: Place }) {
  const c = useColors();
  const { inbox, send } = useMine();
  const { acts } = useLists();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const key = chatKey(place.machine, place.chain);
  const chats = useDesk((desk) => desk.chats);
  const cards = useStore(inbox, ({ cards }) => cards);
  const at = chats[key]?.at;
  const [said, setSaid] = useState<readonly Said[]>([]);
  /** Each starter's letters and the threads its turns started. */
  const [told, setTold] = useState<Readonly<Record<string, { letters: any[]; started: any[] }>>>({});
  const threads = useMemo(() => threadsOf(chats, key, said), [chats, key, said]);
  // A chat's own letters move as it or one of its threads does.
  const moved = `${at} ${threads.map(({ key, state, at }) => `${key}:${state}:${at}`).join(" ")}`;
  const leads = [...new Set([key, ...threads.filter((one) => threads.some(({ lead }) => lead === one.key)).map(({ key }) => key)])].join(" ");
  useEffect(() => {
    let left = false;
    void send(place.machine, `/sessions/${encodeURIComponent(place.chain)}/threads`, { again: {} }).then(({ said }) => { if (!left) setSaid(said?.threads ?? []); }, () => {});
    for (const lead of leads.split(" ")) {
      const [, machine, chain] = /^m:([^/]+)\/chat:(.+)$/.exec(lead) ?? [];
      if (machine) void send(machine, `/sessions/${encodeURIComponent(chain)}/thread-cards`, { again: {} }).then(({ said }) => { if (!left) setTold((was) => ({ ...was, [lead]: { letters: said?.letters ?? [], started: (said?.started ?? []).flatMap((row: any) => row.threads) } })); }, () => {});
    }
    return () => { left = true; };
  }, [leads, moved, place, send]);
  const hand = useMemo(() => ({ open: (chat: string) => acts.ask("chat", chat), sure: () => true, sent: () => {} }), [acts]);
  return (
    <View testID="threads" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.whole}>
          <Words accessibilityRole="header" size={17} weight={600}>Threads</Words>
          {chats[key] ? <Words size={13} tone="l2" numberOfLines={1}>{chats[key].title}</Words> : null}
        </View>
      </View>
      <Scroll contentContainerStyle={{ padding: 14, paddingBottom: bottom + 40, gap: 10 }}>
        {threads.length ? threads.map((one) => {
          const id = one.key.slice(one.key.indexOf("/chat:") + 6);
          const its = cards.filter((card) => card.chat === one.key || (!!one.chat?.standsFor && card.chat === one.chat.standsFor));
          const from = told[one.lead];
          return (
            <View key={one.key} style={{ marginLeft: Math.min(one.step - 1, 2) * 18, gap: 8 }}>
              <Card thread={one} letter={lastLetterFrom(from?.letters ?? [], id)} started={from?.started.find((row) => String(row.id) === id)} onPress={() => acts.ask("chat", one.key)} />
              {its.map((card) => <CardOf key={card.id} card={card} hand={hand} />)}
            </View>
          );
        }) : <Words tone="l2" line={22} style={styles.none}>{NO_THREADS}</Words>}
        {threads.length ? <Note>{THREADS_FOOT}</Note> : null}
      </Scroll>
    </View>
  );
}

const TONES = { needs: "needs", works: "blue", failed: "err", done: "l2" } as const;
function Card({ thread: t, letter, started, onPress }: { thread: Thread; letter: ReturnType<typeof lastLetterFrom>; started?: any; onPress: () => void }) {
  const c = useColors();
  const age = useAge(t.at || letter?.at || 0);
  const on = t.chat ? t.on : started?.on ?? t.on;
  const { sub } = startedRowWords({ id: t.key, title: t.title, on, effort: started?.effort ?? null, mode: null }, "");
  const facts = [sub, t.runs ? `on ${t.runs}` : "", t.branch].filter(Boolean).join(" · ");
  const wrote = letter ? (letter.words ? String(letter.text || letter.subject || "").trim() : letterNote(letter)) : "";
  return (
    <Press label={[t.title, t.words, facts, wrote && `It wrote: ${wrote.slice(0, 300)}`].filter(Boolean).join(", ")} onPress={onPress} style={[styles.card, { backgroundColor: c.card, borderColor: c.hair }]}>
      <View style={styles.row}>
        <Mark maker={makerOf(on)} size={24} running={t.state === "works"} />
        <View style={styles.whole}>
          <Words size={15.5} weight={600} numberOfLines={2}>{t.title || "untitled"}</Words>
          <Words size={13} line={18} tone="l2"><Words size={13} weight={600} tone={TONES[t.state]}>{t.words}</Words>{facts ? ` · ${facts}` : ""}</Words>
        </View>
        {age ? <Words size={12.5} tone="l3" style={digits}>{age}</Words> : null}
      </View>
      {wrote ? <Words size={14} line={20} tone="l2" numberOfLines={4}>{wrote}</Words> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1 },
  none: { textAlign: "center", paddingTop: 140, paddingHorizontal: 24 },
  card: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 9 },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
});
