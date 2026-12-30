// What an act on a chat asks first, each its own sheet: a name, a yes, whether its threads go with it.
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { Chat } from "../chats/types";
import type { IconName } from "../look/shapes";
import { Button } from "../parts/Button";
import { Line, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { ArchiveAsk } from "./acts";

/** The buttons a sheet ends with. */
export const Foot = ({ children }: { children: ReactNode }) => <View style={styles.foot}>{children}</View>;

export function RenameSheet({ chat, onName }: { chat: Chat; onName: (title: string) => void }) {
  const { close } = useSheet();
  const [title, setTitle] = useState(chat.title);
  const name = title.trim();
  const save = () => {
    if (!name) return;
    close();
    if (name !== chat.title) onName(name);
  };
  return (
    <Sheet title="Rename chat">
      <SheetScroll>
        <Well><Line label="Its name" value={title} onChange={setTitle} onDone={save} autoFocus selected most={200} /></Well>
        <Foot>
          <Button grow onPress={() => close()}>Cancel</Button>
          <Button grow main disabled={!name} onPress={save}>Rename</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

/** What cannot be taken back, or takes more with it than its name says. `read`: what goes, in words. */
export function SureSheet({ title, sub, read, yes, icon = "trash2", onYes }: { title: string; sub: string; read: () => Promise<string>; yes: string; icon?: IconName; onYes: () => void }) {
  const { close } = useSheet();
  const [words, setWords] = useState("");
  useEffect(() => {
    let left = false;
    void read().then((said) => { if (!left) setWords(said); });
    return () => { left = true; };
    // Read once, as it opens.
  }, []);
  return (
    <Sheet title={title} sub={sub}>
      <SheetScroll>
        <Note>{words || "Reading what goes with it…"}</Note>
        <Foot>
          <Button grow onPress={() => close()}>Keep it</Button>
          <Button grow bad disabled={!words} icon={icon} onPress={() => { close(); onYes(); }}>{yes}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

/** `read`: where what goes along is not known yet. Null from it: there is nothing to ask, and it is archived at once. */
export function ArchiveSheet({ chat, asked, read, onPick }: {
  chat: Chat; asked?: ArchiveAsk; read: () => Promise<ArchiveAsk | null>; onPick: (plan: ArchiveAsk["plan"] | null, threads: boolean) => void;
}) {
  const { close } = useSheet();
  const [ask, setAsk] = useState(asked);
  const [wrong, setWrong] = useState("");
  const [tries, setTries] = useState(0);
  const pick = (plan: ArchiveAsk["plan"] | null, threads: boolean) => {
    close();
    onPick(plan, threads);
  };
  useEffect(() => {
    if (ask) return;
    let left = false;
    setWrong("");
    read().then((said) => { if (!left) said ? setAsk(said) : pick(null, false); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
    // Read as it opens, and again where that came to nothing.
  }, [tries]);
  return (
    <Sheet title={ask?.title ?? `Archive ${chat.title}?`}>
      <SheetScroll>
        {wrong ? <Wrong words={wrong} /> : <Note>{ask ? ask.text : "Reading what goes with it…"}</Note>}
        {ask?.kept.map((words) => <Note key={words}>{words}</Note>)}
        {wrong ? (
          <Foot>
            <Button grow onPress={() => close()}>Cancel</Button>
            <Button grow main onPress={() => setTries(tries + 1)}>Read it again</Button>
          </Foot>
        ) : (
          <Foot>
            <Button grow disabled={!ask} onPress={() => pick(ask!.plan, false)}>{ask?.only ?? "Only this chat"}</Button>
            <Button grow main disabled={!ask} icon="archive" onPress={() => pick(ask!.plan, true)}>{ask?.all ?? "Archive all"}</Button>
          </Foot>
        )}
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({ foot: { flexDirection: "row", gap: 8, marginTop: 14 } });
