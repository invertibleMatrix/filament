// A chat's move to another project: where to, then what it changes, read from its machine before anything is done.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { moveEffects, type moveTargets, type Piece } from "../../../src/ui/harness/lib/project-move.js";
import type { Chat } from "../chats/types";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { Field, Item, Note, Well, Wrong } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { MoveTo } from "./acts";
import { FolderList } from "./Folders";
import { useMaking } from "./made";
import { Foot } from "./sheets";

type Target = ReturnType<typeof moveTargets>[number];
/** So many can be looked through without a search. */
const FEW = 8;

export function MoveSheet({ chat, to: first, targets, plan: read, move }: {
  chat: Chat; to?: MoveTo; targets: readonly Target[]; plan: (to: MoveTo) => Promise<any>; move: (to: MoveTo, plan: any) => Promise<unknown>;
}) {
  const { close } = useSheet();
  const { busy, wrong, setWrong, make } = useMaking();
  const [to, setTo] = useState(first);
  const [folders, setFolders] = useState(false);
  const [plan, setPlan] = useState<any>(null);
  const [asked, setAsked] = useState(0);
  const undo = !!to && "undo" in to;
  useEffect(() => {
    if (!to) return;
    let left = false;
    setPlan(null);
    setWrong("");
    read(to).then((said) => { if (!left) setPlan(said); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
  }, [asked, to]);

  if (!to)
    return (
      <Sheet title="Move to project" sub={chat.title} tall lead={<Tile icon="folder" tone="blue" size={38} />}>
        {folders ? <FolderList machine={chat.machine} choose="Choose this folder" onChoose={(folder) => setTo({ folder })} onLeave={() => setFolders(false)} />
          : <Projects targets={targets} onPick={(project) => setTo(project.outside ? { outside: true } : { to: project.id })} onFolder={() => setFolders(true)} />}
      </Sheet>
    );
  return (
    <Sheet title={undo ? "Undo move" : plan ? `Move to ${plan.name}` : "Move to project"} sub={chat.title} lead={<Tile icon={undo ? "undo" : "folder"} tone="blue" size={38} />}>
      <SheetScroll>
        {plan ? <Effects plan={plan} /> : wrong ? null : <Note>Checking the working folder…</Note>}
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          {first ? <Button grow disabled={busy} onPress={() => close()}>Cancel</Button> : <Button grow disabled={busy} onPress={() => setTo(undefined)}>Another…</Button>}
          {/* What was read may have moved since: it is read again, not pressed again. */}
          {wrong ? <Button grow main onPress={() => setAsked(asked + 1)}>Read it again</Button>
            : <Button grow main disabled={!plan || busy} onPress={() => make(() => move(to, plan))}>{busy ? "Moving…" : undo ? "Undo move" : "Move chat"}</Button>}
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

function Projects({ targets, onPick, onFolder }: { targets: readonly Target[]; onPick: (project: Target) => void; onFolder: () => void }) {
  const [words, setWords] = useState("");
  const sought = words.trim().toLowerCase();
  const found = targets.filter(({ name, cwd }) => `${name} ${cwd}`.toLowerCase().includes(sought));
  return (
    <>
      {targets.length > FEW ? <Field value={words} onChange={setWords} placeholder="Find a project" /> : null}
      <SheetScroll>
        <Well>
          {found.map((project) => <Item key={project.id || "none"} title={project.name} sub={project.cwd} code goes onPress={() => onPick(project)} />)}
          {sought ? null : <Item title="Choose a folder…" sub="It becomes a project as the chat moves there" goes onPress={onFolder} />}
        </Well>
        {found.length ? null : <Note>No project is called that.</Note>}
      </SheetScroll>
    </>
  );
}

const Pieces = ({ line, tone }: { line: readonly Piece[]; tone?: "l2" }) => (
  <Words size={14} line={20} tone={tone}>
    {line.map((piece, i) => (typeof piece === "string" ? piece
      : "code" in piece ? <Words key={i} size={13} code tone={tone}>{piece.code}</Words>
      : <Words key={i} size={14} weight={600} tone={piece.warn ? "needs" : tone}>{piece.strong}</Words>))}
  </Words>
);

/** What the move does, a part each. */
export function Effects({ plan }: { plan: any }) {
  const c = useColors();
  const [open, setOpen] = useState("");
  return (
    <Well>
      {moveEffects(plan).map(({ of, said, notes = [], more }) => (
        <View key={of} style={styles.part}>
          <Words size={13} weight={600} tone="l3" style={styles.of}>{of}</Words>
          <View style={styles.said}>
            {said.length ? <Pieces line={said} /> : null}
            {notes.map((line, i) => <Pieces key={i} line={line} tone="l2" />)}
            {more ? (
              <Press label={more.head} state={{ expanded: open === of }} onPress={() => setOpen(open === of ? "" : of)} slop={6} style={styles.more}>
                <Words size={14} weight={500} tone="blue">{more.head}</Words>
                <Icon name={open === of ? "chevronUp" : "chevronDown"} size={14} color={c.blue} />
              </Press>
            ) : null}
            {more && open === of ? more.lines.map((line, i) => <Pieces key={i} line={line} tone="l2" />) : null}
          </View>
        </View>
      ))}
    </Well>
  );
}

const styles = StyleSheet.create({
  part: { flexDirection: "row", gap: 10, paddingVertical: 10, paddingHorizontal: 13 },
  of: { width: 66, paddingTop: 2 },
  said: { flex: 1, minWidth: 0, gap: 4 },
  more: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
});
