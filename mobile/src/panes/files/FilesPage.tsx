// The files of a chat's folder, and what its agents wrote outside git: a tree that opens where it is pressed, a search
// over all of it, and each file to read.
import { FlashList } from "@shopify/flash-list";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fileTag, placeName } from "../../../../src/ui/harness/lib/labels.js";
import { agentName } from "../../../../src/ui/harness/panes/changes-data.js";
import { COMMANDS_NOTE, goneWords, markOf, NOTHING_YET, rowFacts, type OutputFile } from "../../../../src/ui/harness/panes/outputs-data.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { Chevron, Link } from "../../chat/parts";
import { useDesk, useLists } from "../../chats/desk";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import type { IconName } from "../../look/shapes";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Round } from "../../parts/Button";
import { Field, Item, Note, Segments, Well, Wrong } from "../../parts/Group";
import { MenuItems, rectOf, useMenu } from "../../parts/Menu";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { useStore } from "../../store/store";
import { besideNone } from "../browser/words";
import { Letter } from "../changes/FileRow";
import { FilePage } from "./FilePage";
import { branchesOf, createTree, type Branch, type Tree } from "./tree";

type Shows = "folder" | "outputs";
/** How long the words rest before they are looked for. */
const REST_MS = 220;
const STEP = 16;

export function FilesPage({ place }: { place: Place }) {
  const c = useColors();
  const { chats, send, wire } = useMine();
  const { top } = useSafeAreaInsets();
  const { close } = useDeep();
  const key = chatKey(place.machine, place.chain);
  const [chat] = useState(() => chats.at(key));
  const folder = chat?.folder() ?? "";
  const running = useDesk((desk) => !!desk.chats[key]?.running);
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  const [tree] = useState(() => createTree({ ask: async (path) => (await send(place.machine, path, { again: {} })).said, folder, chain: place.chain }));
  const reading = useStore(tree.now, ({ reading }) => reading);
  const [shows, show] = useState<Shows>(folder ? "folder" : "outputs");
  const [words, setWords] = useState("");
  const [times, setTimes] = useState(0);
  // What a turn wrote is there as it ends.
  useEffect(() => { if (folder && !running) void tree.again(); }, [folder, running, tree, times]);
  return (
    <View testID="files" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4 }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={17} weight={600}>Files</Words>
          {folder ? <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head">{folder}</Words> : null}
        </View>
        {reading ? <View style={styles.reads}><Arc size={18} color={c.l3} /></View> : <Round icon="refreshCw" iconSize={18} label="Read again" onPress={() => setTimes(times + 1)} />}
      </View>
      <View style={styles.tools}>
        <Segments label="Which files" value={shows} onPick={show} options={[{ id: "folder", label: placeName(folder) || "Folder", disabled: !folder }, { id: "outputs", label: "Outside git" }]} />
        {shows === "folder" && !viewOnly ? <Field value={words} onChange={setWords} placeholder="Search all its files" style={styles.search} /> : null}
      </View>
      {shows === "outputs" ? <Outputs place={place} key={`${running} ${times}`} /> : words.trim() ? <Found tree={tree} place={place} folder={folder} words={words.trim()} /> : <Branches tree={tree} place={place} folder={folder} />}
    </View>
  );
}

/** What a file's row opens, and what a hold on it offers. */
function useFile(place: Place, folder: string) {
  const { wire } = useMine();
  const { open } = useDeep();
  const { acts } = useLists();
  const menu = useMenu();
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  return useMemo(() => {
    const show = (path: string) => {
      Keyboard.dismiss();
      open(<FilePage place={place} folder={folder} path={path} />, true);
    };
    return {
      show,
      hold: (at: View | null, path: string, dir = false) => menu.open({ at: rectOf(at), body: <MenuItems items={[
        ...(dir ? [] : [{ icon: "file" as const, label: "Open", onPress: () => show(path) }]),
        ...(viewOnly ? [] : [{ icon: "messageSquare" as const, label: "Add to chat", desc: "Names it in the chat's box", onPress: () => acts.write(place, `${fileTag(path)} `, " ") }]),
        { icon: "copy", label: "Copy its path", onPress: () => acts.copy(`${folder.replace(/[\\/]+$/, "")}/${path}`, "its path") },
        { icon: "copy", label: "Copy its path in the folder", onPress: () => acts.copy(path, "its path in the folder") },
      ]} /> }),
    };
  }, [acts, folder, menu, open, place, viewOnly]);
}
type Does = ReturnType<typeof useFile>;

function Branches({ tree, place, folder }: { tree: Tree; place: Place; folder: string }) {
  const { bottom } = useSafeAreaInsets();
  const does = useFile(place, folder);
  const now = useStore(tree.now, (now) => now);
  const branches = useMemo(() => branchesOf(now), [now]);
  return (
    <FlashList
      testID="tree" data={branches} keyExtractor={({ key }) => key} getItemType={(one) => ("said" in one ? "said" : one.entry.kind)}
      renderItem={({ item }) => <One branch={item} tree={tree} does={does} />}
      keyboardShouldPersistTaps="handled" overScrollMode="never" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: bottom + 30, paddingHorizontal: 8 }}
    />
  );
}

const One = memo(function One({ branch: b, tree, does }: { branch: Branch; tree: Tree; does: Does }) {
  const c = useColors();
  const at = useRef<View>(null);
  const inset = { paddingLeft: 10 + b.depth * STEP };
  if ("said" in b)
    return <View style={[styles.said, inset]}>{b.wrong ? <Link onPress={() => void tree.retry(b.of)}>{`${b.said} Try again`}</Link> : <Words size={13.5} tone="l3">{b.said}</Words>}</View>;
  const { entry, letter, open, within } = b;
  const dir = entry.kind === "dir";
  return (
    <Press
      ref={at} state={dir ? { expanded: open } : undefined} label={[entry.name, letter ? { A: "new", D: "deleted", R: "renamed", U: "in conflict" }[letter] ?? "changed" : "", within ? "has changes" : ""].filter(Boolean).join(", ")}
      onPress={() => (dir ? tree.turn(entry.path) : does.show(entry.path))} onHold={() => does.hold(at.current, entry.path, dir)} style={[styles.row, inset]}
    >
      <View style={styles.turn}>{dir ? <Chevron open={open} size={14} /> : null}</View>
      <Icon name={dir ? (open ? "folderOpen" : "folder") : markOf(entry.name) as IconName} size={17} color={dir ? c.blue : c.l3} />
      <Words size={15} numberOfLines={1} style={styles.fill}>{entry.name}</Words>
      {letter ? <Letter of={letter} /> : within ? <View style={[styles.dot, { backgroundColor: c.orange }]} /> : null}
    </Press>
  );
});

function Hit({ path, name, does }: { path: string; name: string; does: Does }) {
  const c = useColors();
  const at = useRef<View>(null);
  return (
    <Press ref={at} label={path} onPress={() => does.show(path)} onHold={() => does.hold(at.current, path)} style={styles.found}>
      <Icon name={markOf(name) as IconName} size={17} color={c.l3} />
      <View style={styles.fill}>
        <Words size={15} numberOfLines={1}>{name}</Words>
        {path.length > name.length ? <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head">{path.slice(0, -name.length)}</Words> : null}
      </View>
    </Press>
  );
}

function Found({ tree, place, folder, words }: { tree: Tree; place: Place; folder: string; words: string }) {
  const { bottom } = useSafeAreaInsets();
  const does = useFile(place, folder);
  const [said, setSaid] = useState<{ files: { path: string; name: string }[]; total: number; wrong?: string } | null>(null);
  const round = useRef(0);
  useEffect(() => {
    const mine = ++round.current;
    const rests = setTimeout(() => void tree.search(words).then((found) => { if (mine === round.current) setSaid(found); }, (why: Error) => { if (mine === round.current) setSaid({ files: [], total: 0, wrong: why.message }); }), REST_MS);
    return () => clearTimeout(rests);
  }, [tree, words]);
  if (!said || !said.files.length) return <Words tone="l2" style={styles.none} accessibilityLiveRegion="polite">{!said ? "Searching…" : said.wrong ? `The search failed: ${said.wrong}` : "No file is called so."}</Words>;
  return (
    <FlashList
      testID="found" data={said.files} keyExtractor={({ path }) => path} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" overScrollMode="never" showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: bottom + 30, paddingHorizontal: 8 }}
      renderItem={({ item }) => <Hit {...item} does={does} />}
      ListFooterComponent={said.total > said.files.length ? <Note>{`${said.total - said.files.length} more are called so. Write more of its name.`}</Note> : null}
    />
  );
}

type Said = { files: OutputFile[]; gone: { path: string }[]; errors: { place: string; error: string }[] };
/** What its agents wrote where git does not show it. */
function Outputs({ place }: { place: Place }) {
  const c = useColors();
  const { chats, send } = useMine();
  const { open } = useDeep();
  const { bottom } = useSafeAreaInsets();
  const beside = chats.at(chatKey(place.machine, place.chain))?.beside.now ?? besideNone;
  const subs: readonly any[] | undefined = useStore(beside, ({ agents }) => agents?.subagents);
  const [said, setSaid] = useState<Said | null>(null);
  const [wrong, setWrong] = useState("");
  const [gone, showGone] = useState(false);
  useEffect(() => {
    let left = false;
    void send(place.machine, `/memory/sessions/${encodeURIComponent(place.chain)}/outputs`, { again: {} }).then(({ said }) => { if (!left) setSaid(said); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
  }, [place, send]);
  return (
    <Scroll contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: bottom + 30 }}>
      {wrong ? <Wrong words={wrong} /> : null}
      {!said && !wrong ? <Words tone="l2" style={styles.none}>Reading…</Words> : null}
      {said && !said.files.length ? <Words tone="l2" style={styles.none}>{NOTHING_YET}</Words> : null}
      {said?.files.length ? (
        <Well>
          {said.files.map((file) => (
            <Item
              key={file.path} title={file.name} sub={rowFacts(file, agentName(file.agent, subs?.find(({ id }) => id === file.agent) ?? null).name)} lead={<Icon name={markOf(file.name) as IconName} size={19} color={c.l2} />} goes
              onPress={() => open(<FilePage place={place} folder={file.folder} path={file.name} away />, true)}
            />
          ))}
        </Well>
      ) : null}
      {said?.errors?.map(({ place, error }) => <Wrong key={place} words={`${placeName(place)}: ${error}`} />)}
      {said?.gone?.length ? <View style={styles.gone}><Link onPress={() => showGone(!gone)}>{goneWords(said.gone.length)}</Link>{gone ? said.gone.map(({ path }) => <Words key={path} size={13} tone="l3">{path}</Words>) : null}</View> : null}
      {said?.files.length || said?.gone?.length ? <Note>{COMMANDS_NOTE}</Note> : null}
    </Scroll>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 },
  reads: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  search: { marginHorizontal: 0, marginBottom: 0 },
  tools: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 42, paddingRight: 10, borderRadius: 10 },
  turn: { width: 14 },
  dot: { width: 7, height: 7, borderRadius: 3.5, marginRight: 6 },
  said: { minHeight: 36, justifyContent: "center", paddingRight: 10 },
  found: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 50, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  none: { textAlign: "center", paddingTop: 120, paddingHorizontal: 30 },
  gone: { paddingHorizontal: 4, paddingTop: 12, gap: 4 },
});
