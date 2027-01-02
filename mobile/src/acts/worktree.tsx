// A chat's move to a worktree of its repository: where to, then which of its files go and which stay, read again as the
// name or the place changes. The machine checks it all once more at Move, against the files shown here.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { nameFromMessage, typedName } from "../../../src/ui/harness/lib/works-in-words.js";
import { copyLineWords, moveWords, placeWords } from "../../../src/ui/harness/lib/worktree-words.js";
import { dirLeaf } from "../../../src/ui/harness/panes/changes-data.js";
import { statusLetter } from "../../../src/ui/harness/panes/pane-data.js";
import type { Chat } from "../chats/types";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { saysOf } from "../panes/changes/FileRow";
import { Button } from "../parts/Button";
import { Item, Label, Line, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Refused } from "./send";
import type { Worktree } from "./acts";
import { useMaking } from "./made";
import { Foot } from "./sheets";

/** How long the name rests before what would go is read again. */
const REST_MS = 400;

export function WorktreeSheet({ chat, folder, places: readPlaces, copied: readCopied, plan: read, move }: {
  chat: Chat; folder: string; places: () => Promise<any[]>; copied: () => Promise<any>; plan: (to: Worktree) => Promise<any>; move: (to: Worktree, plan: any) => Promise<unknown>;
}) {
  const c = useColors();
  const { close } = useSheet();
  const { busy, wrong, setWrong, make } = useMaking();
  const [places, setPlaces] = useState<readonly any[]>([]);
  const [template, setTemplate] = useState<any>(null);
  const [off, setOff] = useState<readonly string[]>([]);
  /** The place picked; null for a new worktree. */
  const [place, setPlace] = useState<any>(null);
  const [picking, setPicking] = useState(false);
  /** The name is the app's own until the person writes one: a taken one then gives way to a free one. */
  const [name, setName] = useState({ words: nameFromMessage(chat.title), made: true });
  const [plan, setPlan] = useState<any>(null);
  const [reading, setReading] = useState(true);
  const [asked, setAsked] = useState(0);
  const copies = !place && template?.ok ? copyLineWords(template, off) : null;
  const to: Worktree = place ? { place: place.path } : { name: typedName(name.words), made: name.made, ...(copies ? { copy: copies.paths } : {}) };

  useEffect(() => {
    let left = false;
    readPlaces().then((all) => { if (!left) setPlaces(all); }, () => {});
    readCopied().then((said) => { if (!left) setTemplate(said); }, () => {});
    return () => { left = true; };
    // Read once, as it opens.
  }, []);
  // A name that gave way to a free one is the one the plan was read for: it is not read again.
  const written = name.made ? "" : name.words;
  useEffect(() => {
    let left = false;
    setReading(true);
    setWrong("");
    const soon = setTimeout(() => read(to).then((said) => {
      if (left) return;
      setPlan(said);
      setReading(false);
      if (name.made && said.to?.new && said.to.name && !said.to.bad) setName({ words: said.to.name, made: true });
    }, (why: Error) => {
      if (left) return;
      setPlan(null);
      setReading(false);
      setWrong(why.message);
    }), written ? REST_MS : 0);
    return () => { left = true; clearTimeout(soon); };
  }, [asked, place, written]);

  const words = plan && moveWords(plan, folder, copies?.paths ?? []);
  const stays = (plan?.stays ?? []).filter((file: any) => file.why !== "committed");
  const go = () => make(() => move(to, plan).catch((why: Refused) => {
    // What goes changed since it was read: it comes with the refusal, to be looked at again.
    if (why.body?.plan) setPlan(why.body.plan);
    throw why;
  }));
  const pick = (one: any) => {
    setPicking(false);
    setPlace(one);
  };
  return (
    <Sheet title="Move to a worktree" sub={chat.title} lead={<Tile icon="gitFork" tone="blue" size={38} />}>
      <SheetScroll>
        <Note>The chat and its own uncommitted files go; everyone else's stay. Its next turn works there.</Note>
        <Label>Where to</Label>
        <Well>
          {picking ? [null, ...places].map((one) => <Item key={one?.path ?? ""} title={one ? placeWords(one) : "New worktree"} picked={one === place} onPress={() => pick(one)} />)
            : <Item title={place ? placeWords(place) : "New worktree"} end={places.length ? <Icon name="chevronDown" size={16} color={c.l3} /> : null} onPress={places.length ? () => setPicking(true) : undefined} />}
          {place || picking ? null : <Line label="Its name" plain value={name.words} onChange={(words) => setName({ words, made: false })} most={100} />}
        </Well>
        {copies?.entries.length ? (
          <>
            <Label end={copies.total}>Copied into it</Label>
            <Well>
              {copies.entries.map(({ path, on, missing, size }) => (
                <Item key={path} title={path} sub={size} on={missing ? undefined : on} onPress={missing ? undefined : () => setOff(on ? [...off, path] : off.filter((one) => one !== path))} />
              ))}
            </Well>
          </>
        ) : null}
        <View style={reading && plan ? styles.stale : null}>
          {words ? (
            <>
              {words.where ? <Note says>{words.where}</Note> : null}
              {plan.goes.length ? <Files head={words.goes} files={plan.goes} /> : <Note says>{words.goes}</Note>}
              {stays.length ? <Files head={words.stays} files={stays} /> : null}
              {[words.committed, words.others, words.ignored, ...words.running].filter(Boolean).map((line) => <Note key={line}>{line}</Note>)}
            </>
          ) : null}
        </View>
        {reading ? <Note says>{`Reading what would go${place ? ` to ${placeWords(place)}` : ""}…`}</Note> : wrong || words?.blocked ? <Wrong words={wrong || words!.blocked} /> : null}
        <Foot>
          <Button grow disabled={busy} onPress={() => close()}>Cancel</Button>
          {!plan && !reading ? <Button grow main onPress={() => setAsked(asked + 1)}>Read it again</Button>
            : <Button grow main disabled={reading || busy || !!words?.blocked} onPress={go}>{busy ? "Moving…" : "Move"}</Button>}
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const TONES: Record<string, "green" | "needs" | "err" | "blue"> = { a: "green", m: "needs", d: "err", r: "blue" };

/** Files as git tells them: the letter, the path, then the lines it gained and lost, or why it stays. */
function Files({ head, files }: { head: string; files: readonly any[] }) {
  return (
    <>
      <Label>{head}</Label>
      <Well>
        {files.map((file) => {
          const { letter, cls } = statusLetter(file);
          const { dir, leaf } = dirLeaf(file.path);
          return (
            <View key={file.path} accessible accessibilityLabel={`${file.path}, ${file.oldPath ? `from ${file.oldPath}, ` : letter === "M" ? "" : `${saysOf(letter)}, `}${file.why ?? (file.binary ? "binary" : `${file.added ?? 0} added, ${file.removed ?? 0} removed`)}`} style={styles.file}>
              <Words size={13} weight={600} code tone={TONES[cls]}>{letter}</Words>
              <Words size={13.5} line={19} style={styles.path}><Words size={13.5} tone="l3">{dir}</Words>{leaf}{file.oldPath ? <Words size={13.5} tone="l3">{` ← ${file.oldPath}`}</Words> : null}</Words>
              {file.why || file.binary ? <Words size={13} tone="l2" style={styles.why}>{file.why ?? "binary"}</Words> : (
                <>
                  {file.added ? <Words size={13} weight={600} tone="green" style={digits}>+{file.added}</Words> : null}
                  {file.removed ? <Words size={13} weight={600} tone="err" style={digits}>−{file.removed}</Words> : null}
                </>
              )}
            </View>
          );
        })}
      </Well>
    </>
  );
}

const styles = StyleSheet.create({
  stale: { opacity: 0.5 },
  file: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 40, paddingVertical: 7, paddingHorizontal: 13 },
  path: { flex: 1, minWidth: 0 },
  why: { flexShrink: 1, maxWidth: "45%", textAlign: "right" },
});
