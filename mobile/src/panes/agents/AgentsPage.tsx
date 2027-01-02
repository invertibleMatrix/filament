// Every agent that works or worked for a chat: those that need the person first, then those at work, then those that are
// done, by the desktop's own groups and words (views/side.js). Each opens its page; a saved one is asked from here too.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isGuest, needsYou, sideGroups, sideRow, whoTag } from "../../../../src/ui/harness/lib/side-row.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import type { Beside } from "../../chat/beside";
import { useDesk, useLists } from "../../chats/desk";
import { askingToo } from "../../composer/agents";
import { useBook } from "../../composer/books";
import { useColors } from "../../look/Look";
import { makerOf, Mark, Tile } from "../../look/Mark";
import { digits, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Round } from "../../parts/Button";
import { Item, Label, Note, Well } from "../../parts/Group";
import { Scroll } from "../../parts/Scroll";
import { Sheet, SheetScroll, useSheet } from "../../parts/Sheet";
import { useStore } from "../../store/store";
import { besideNone } from "../browser/words";

/** While one works, what its machine's feed does not tell of is asked for this often. */
const LOOK_MS = 5000;
const NONE = "Nobody works for this chat yet. Ask an agent, or your agent sends one.";
const OWN = "Agents a coding agent started by itself show here. Their work is in its answer.";
const TONES = { works: "blue", asks: "needs", ok: "l2", apply: "needs", warn: "l2", error: "err" } as const;

/** What the Panes page says of them. */
export function agentsSub({ agents }: Pick<Beside, "agents">): string {
  const count = Object.fromEntries(sideGroups(agents?.subagents ?? [], agents?.own ?? []).map(({ id, rows }) => [id, rows.length]));
  const { needs, works, done } = count;
  return [needs ? `${needs} need${needs === 1 ? "s" : ""} you` : "", works ? `${works} working` : "", done ? `${done} done` : ""].filter(Boolean).join(" · ") || "Nobody yet";
}

export function AgentsPage({ place }: { place: Place }) {
  const c = useColors();
  const { chats, wire } = useMine();
  const { acts } = useLists();
  const { open } = useSheet();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const key = chatKey(place.machine, place.chain);
  const title = useDesk((desk) => desk.chats[key]?.title);
  const beside = chats.at(key)?.beside;
  const said = useStore(beside?.now ?? besideNone, ({ agents }) => agents);
  const groups = sideGroups(said?.subagents ?? [], said?.own ?? []);
  const works = groups.some(({ rows }) => rows.some(({ status }) => status === "running"));
  const [now, tick] = useState(Date.now);
  useEffect(() => { beside?.look("agents"); }, [beside]);
  useEffect(() => {
    if (!works) return;
    const each = [setInterval(() => tick(Date.now()), 1000), setInterval(() => beside?.look("agents"), LOOK_MS)];
    return () => each.forEach(clearInterval);
  }, [beside, works]);
  const full = wire.at(place.machine)?.machine().scope === "full";
  return (
    <View testID="agents" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.whole}>
          <Words accessibilityRole="header" size={17} weight={600}>Agents</Words>
          {title ? <Words size={13} tone="l2" numberOfLines={1}>{title}</Words> : null}
        </View>
        {full ? <Round icon="plus" label="Ask an agent" onPress={() => open(<SavedSheet place={place} />)} /> : null}
      </View>
      <Scroll contentContainerStyle={{ padding: 14, paddingBottom: bottom + 40 }}>
        {groups.map(({ id, title, rows }, i) => (
          <View key={id}>
            <Label first={!i} end={String(rows.length)}>{title}</Label>
            <Well>{rows.map((row: any) => <Row key={row.id} row={row} now={now} onPress={isGuest(row) ? undefined : () => acts.agent(place, String(row.id))} />)}</Well>
          </View>
        ))}
        {!groups.length ? <Words tone="l2" line={22} style={styles.none}>{said ? NONE : "Reading its agents…"}</Words> : null}
        {said?.queued ? <Note>{`${said.queued} more wait${said.queued === 1 ? "s" : ""} for room.`}</Note> : null}
        {said?.own?.length ? <Note>{OWN}</Note> : null}
      </Scroll>
    </View>
  );
}

function Row({ row, now, onPress }: { row: any; now: number; onPress?: () => void }) {
  const { name, task, fact, tone, where, right } = sideRow(row, now);
  const facts = [whoTag(row), where].filter(Boolean).join(" · ");
  return (
    <Item
      title={task || name}
      label={[task || name, name, fact, facts, right].filter(Boolean).join(", ")}
      sub={<><Words size={13} weight={600} tone={TONES[needsYou(row) ? "asks" : tone]}>{fact}</Words>{` · ${[task ? name : "", facts].filter(Boolean).join(" · ")}`}</>}
      lead={<Mark maker={makerOf({ model: row.model })} size={26} running={row.status === "running"} />}
      end={right ? <Words size={12.5} tone="l3" style={digits}>{right}</Words> : undefined}
      goes={!!onPress} onPress={onPress}
    />
  );
}

/** The saved agents of its machine: one picked stands at the head of the chat's box, for the person to ask. */
function SavedSheet({ place }: { place: Place }) {
  const { box } = useMine();
  const { acts } = useLists();
  const { close } = useSheet();
  const { book, why } = useBook(place.machine);
  const cards = (book?.cards ?? []).filter(({ meta }) => !meta);
  const pick = (tag: string) => {
    close();
    box.write(place, askingToo(box.draft(place), tag));
    acts.ask("chat", chatKey(place.machine, place.chain));
  };
  return (
    <Sheet title="Ask an agent" sub="It answers on a page of its own: your chat's agent hears nothing of it.">
      <SheetScroll>
        {cards.length ? <Well>{cards.map(({ tag, name, icon, tone, raw }) => <Item key={tag} title={name} sub={raw.goodFor || `@${tag}`} lead={<Tile icon={icon} tone={tone} size={30} />} goes onPress={() => pick(tag)} />)}</Well>
          : <Note>{why || (book?.cards ? "No agents are saved on its computer yet: Library › Agents there makes one." : "Reading its computer's agents…")}</Note>}
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1 },
  none: { textAlign: "center", paddingTop: 140, paddingHorizontal: 24 },
});
