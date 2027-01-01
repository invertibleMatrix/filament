// What a chat's agents changed and nobody committed, place by place: its folder, its agents' copies, the other places it
// wrote in, then the repository's other worktrees. Each has its branch, who wrote there, and every file, whose change is a
// press away. What it says and in which order is the desktop's (panes/changes-places.js); nothing here writes with git: an
// ask goes into the chat's box, for the person to send.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { messageTimeLabel } from "../../../../src/ui/harness/lib/labels.js";
import { subagentOn } from "../../../../src/ui/harness/lib/makers.js";
import { ageOf } from "../../../../src/ui/harness/lib/now.js";
import { askWords, heardWords, inTheWay, remoteSaid } from "../../../../src/ui/harness/lib/place-words.js";
import { gitWords } from "../../../../src/ui/harness/panes/changes-data.js";
import { changesModel, emptyOf, FILES_SHOWN, linesWords, type AgentLine, type PlaceBlock, type PlaceFile } from "../../../../src/ui/harness/panes/changes-places.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { Chevron, Link } from "../../chat/parts";
import { useDesk, useLists } from "../../chats/desk";
import { useColors } from "../../look/Look";
import { Arc, makerOf, Mark, Tile, type RanOn } from "../../look/Mark";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { Item, Label, Well } from "../../parts/Group";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { Top, TOP_ROOM } from "../../parts/Top";
import { useStore } from "../../store/store";
import { besideNone } from "../browser/words";
import { DiffPage } from "./DiffPage";
import { FileRow } from "./FileRow";
import { createPlaces, type Places } from "./places";

const NONE: readonly any[] = [];
/** How its agents stand, as far as their work in a place goes. */
const standOf = (subs: readonly any[]) => subs.map((s) => `${s.id}:${s.status}:${s.status === "running" ? s.progress?.round ?? 0 : ""}:${s.work?.sig ?? ""}:${s.work?.pending ?? 0}:${s.rebaseDue ? 1 : 0}`).join("|");
const appliedOf = (subs: readonly any[]) => subs.map((s) => `${s.id}:${s.work?.applied ?? 0}`).join("|");

export function ChangesPage({ place }: { place: Place }) {
  const { chats, send, wire } = useMine();
  const { acts } = useLists();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const key = chatKey(place.machine, place.chain);
  const [chat] = useState(() => chats.at(key));
  const row = useDesk((desk) => desk.chats[key]);
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  const [places] = useState(() => createPlaces({ place, folder: () => chat?.folder() ?? "", send, agents: () => chat?.beside.look("agents") }));
  const now = useStore(places.now, (now) => now);
  const subs: readonly any[] = useStore(chat?.beside.now ?? besideNone, ({ agents }) => agents?.subagents) ?? NONE;
  const git = useStore(chat?.beside.now ?? besideNone, (now) => now.place);
  useEffect(() => (viewOnly ? undefined : places.start()), [places, viewOnly]);
  // A turn that ended and an Apply wrote just now; an agent's step may have.
  const running = !!row?.running;
  const stands = standOf(subs);
  const applied = appliedOf(subs);
  const was = useRef({ running, stands, applied });
  useEffect(() => {
    const { current: before } = was;
    was.current = { running, stands, applied };
    if (viewOnly || (before.stands === stands && !(before.running && !running))) return;
    chat?.beside.look("place");
    void places.look((before.running && !running) || before.applied !== applied);
  }, [applied, chat, places, running, stands, viewOnly]);

  const folder = chat?.folder() ?? "";
  const { answer } = now;
  const empty = viewOnly ? { title: "This phone may only look at this computer", line: "What its folders hold is shown to phones that may do everything there." }
    : emptyOf({ folder: folder || null, reading: !answer && !now.why, error: answer ? (answer.ok ? null : answer.error) : now.why });
  const model = empty ? null : changesModel(answer, { chain: place.chain, live: running, model: row?.on ? "its" : "", subs: subs as any, clock: messageTimeLabel });
  const shared = { place, places, on: row?.on ?? null, git, facts: now.facts, set: !!answer?.setId, moves: now.at, write: (words: string) => acts.write(place, words) };
  return (
    <View testID="changes-page" style={styles.whole}>
      <Scroll contentContainerStyle={{ paddingTop: top + TOP_ROOM + 4, paddingHorizontal: 14, paddingBottom: bottom + 30 }}>
        {empty ? (
          <View style={styles.none} accessibilityLiveRegion="polite">
            <Words weight={600} style={styles.middle}>{empty.title}</Words>
            {empty.line ? <Words size={14} line={21} tone="l2" style={styles.middle}>{empty.line}</Words> : null}
          </View>
        ) : null}
        {model ? (
          <>
            <Words size={13.5} line={19} tone={model.waits ? "needs" : "l2"} style={styles.sum}>{[model.summary, now.why ? "the last read failed" : ""].filter(Boolean).join(" · ")}</Words>
            {model.mine.map((block) => <Block key={block.key} block={block} {...shared} />)}
            {model.theirs.length ? <Words accessibilityRole="header" size={17} weight={600} style={styles.theirs}>{`Other chats in ${model.repo}`}</Words> : null}
            {model.theirs.map((block) => <Block key={block.key} block={block} {...shared} />)}
          </>
        ) : null}
      </Scroll>
      <Top>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <Words accessibilityRole="header" size={17} weight={600} style={styles.fill}>Changes</Words>
        {viewOnly ? null : now.reading ? <View style={styles.reads}><Arc size={18} color="#8e8e93" /></View> : <Round icon="refreshCw" iconSize={18} label="Read again" onPress={() => void places.look(true)} />}
      </Top>
    </View>
  );
}

type Shared = { place: Place; places: Places; on: RanOn; git: any; facts: any; set: boolean; moves: number; write: (words: string) => void };

/** A place: its branch, what waits there to be done, who wrote there, and the files no agent wrote. */
function Block({ block: b, ...shared }: { block: PlaceBlock } & Shared) {
  const { acts } = useLists();
  const { place, git, facts, set, write } = shared;
  const [others, showOthers] = useState(!b.agents.length);
  // What can be asked of its branch is asked of the folder the chat works in, whose place is known.
  const own = b.kind === "folder" && !set && git?.ok ? git : null;
  const way = own && inTheWay(own);
  const there = own && remoteSaid(own, facts);
  const commits = own && own.uncommitted?.files && !way?.ask;
  const asks = (label: string, words: string) => <Button small label={`${label} It is written in the chat's box, and you send it.`} onPress={() => write(words)}>{label}</Button>;
  const files = (list: readonly PlaceFile[], name: string) => list.map((file) => <One key={`${name} ${file.path}`} block={b} file={file} {...shared} />);
  return (
    <View testID={`place-${b.key}`}>
      <Label end={b.tag}>{b.name}</Label>
      <Well>
        <Item title={b.branch} sub={b.facts} lead={<Tile icon={b.kind === "folder" ? "gitBranch" : "gitFork"} tone={b.waits ? "green" : "gray"} size={30} />} end={commits ? asks("Commit…", askWords("commit", own, null)) : undefined} />
        {way ? <Item title={way.title} sub={way.sub} lead={<Tile icon="warning" tone="orange" size={30} />} end={way.ask ? asks("Finish…", way.ask) : undefined} /> : null}
        {there ? (
          <Item
            title={there.label} sub={[there.said, facts?.checkedAt ? heardWords(facts.checkedAt, Date.now()) : ""].filter(Boolean).join(" · ")} lead={<Tile icon="globe" tone="gray" size={30} />}
            end={there.pull && there.name ? asks("Pull…", askWords("pull", own, there.name)) : there.push ? asks("Push…", askWords("push", own, there.name)) : undefined}
          />
        ) : null}
        {b.error ? <Said>{gitWords(b.error)}</Said> : null}
        {b.feeds?.map((line) => <Said key={line.dashboard}>{`${line.title}: ${line.words}${line.held ? " · waiting for Keep" : line.stale ? " · last read failed" : ` · ${ageOf(line.at, Date.now())}`}`}</Said>)}
        {b.agents.map((line) => <Agent key={line.key} line={line} {...shared}>{(list) => files(list, line.key)}</Agent>)}
        {b.others.length ? (
          <View>
            <Press disabled={!b.agents.length} state={{ expanded: others }} onPress={() => showOthers(!others)} style={styles.agent}>
              <View style={styles.fill}>
                <Words size={14.5} weight={500}>{`Other changes · ${b.others.length} file${b.others.length === 1 ? "" : "s"}`}</Words>
                <Words size={13} tone="l2">Not from an agent's edit</Words>
              </View>
              {b.agents.length ? <Chevron open={others} /> : null}
            </Press>
            {others ? <View style={styles.files}>{files(b.others, "other")}</View> : null}
          </View>
        ) : null}
        {!b.agents.length && !b.others.length && !b.error ? <Said>{b.kind === "folder" ? "No agent has written here since the last commit." : "Nothing uncommitted here."}</Said> : null}
        {b.waits && b.sub ? <Item title={`Apply ${b.waits} file${b.waits === 1 ? "" : "s"}…`} sub="What it would do is shown before the press" lead={<Tile icon="check" tone="green" size={30} />} goes onPress={() => acts.agent(place, String(b.sub!.id))} /> : null}
      </Well>
    </View>
  );
}
const Said = ({ children }: { children: string }) => <View style={styles.said}><Words size={13.5} line={19} tone="l2">{children}</Words></View>;

const TONES = { asks: "needs", waits: "green", works: "blue", done: "l2" } as const;
/** Who wrote there, how it stands, and its files. */
function Agent({ line: a, place, on, children }: { line: AgentLine; children: (files: readonly PlaceFile[]) => ReactNode } & Shared) {
  const c = useColors();
  const { acts } = useLists();
  const [open, turn] = useState<boolean | null>(null);
  const [all, showAll] = useState(false);
  const shown = (open ?? a.mine) && a.files.length > 0;
  const many = a.files.length ? [`${a.files.length} file${a.files.length === 1 ? "" : "s"}`, linesWords(a.added, a.removed)].filter(Boolean).join(" ") : "";
  const maker = makerOf(a.sub ? subagentOn(a.sub) : a.mine ? on : a.model ? { model: a.model } as RanOn : null);
  const goes = a.sub ? () => acts.agent(place, String(a.sub!.id)) : a.mine ? null : () => acts.ask("chat", chatKey(place.machine, a.chain));
  return (
    <View>
      <Press state={{ expanded: shown }} disabled={!a.files.length && !goes} onPress={a.files.length ? () => turn(!shown) : goes ?? undefined} onHold={goes ?? undefined} style={styles.agent}>
        <Mark maker={maker} size={24} running={a.tone === "works"} color={c.l2} />
        <View style={styles.fill}>
          <Words size={14.5} weight={600} numberOfLines={2}>{a.name}</Words>
          <Words size={13} line={18} tone="l2">{a.about ? `${a.about} · ` : ""}<Words size={13} tone={TONES[a.tone]}>{a.state}</Words>{many ? ` · ${many}` : ""}</Words>
        </View>
        {a.files.length ? <Chevron open={shown} /> : null}
      </Press>
      {shown ? (
        <View style={styles.files}>
          {children(all ? a.files : a.files.slice(0, FILES_SHOWN))}
          {!all && a.files.length > FILES_SHOWN ? <Link onPress={() => showAll(true)}>{`Show all ${a.files.length}`}</Link> : null}
          {goes ? <Link onPress={goes}>{a.sub ? "Open its thread" : "Open its chat"}</Link> : null}
        </View>
      ) : null}
    </View>
  );
}

function One({ block, file, places, place, set, write }: { block: PlaceBlock; file: PlaceFile } & Shared) {
  const { open } = useDeep();
  const whole = block.path && !block.saved && !set ? `${block.path.replace(/[\\/]+$/, "")}/${file.path}` : undefined;
  const show = () => open(
    <DiffPage
      file={file} whole={whole} read={() => places.diff(block, file)}
      onAsk={block.kind === "other" ? undefined : () => write(`In \`${file.path}\`: `)}
    />, true,
  );
  return <FileRow file={file} onPress={show} end={<Chevron open={false} size={14} />} />;
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  none: { paddingTop: 190, paddingHorizontal: 30, gap: 8 },
  middle: { textAlign: "center" },
  sum: { paddingHorizontal: 4 },
  theirs: { marginTop: 26, paddingHorizontal: 4 },
  reads: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  said: { paddingHorizontal: 14, paddingVertical: 11 },
  agent: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 54, paddingHorizontal: 14, paddingVertical: 9 },
  files: { paddingHorizontal: 14, paddingBottom: 8, gap: 1 },
});
