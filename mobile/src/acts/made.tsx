// The sheets that make a chat of another: a thread of it, and a fork from its newest turn. Each stays open until the
// chat is made, and says why where it is not.
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { CARRY_LABEL, FORK_TRANSCRIPT_WORDS } from "../../../src/ui/lib/context-words.js";
import type { Chat } from "../chats/types";
import { Button } from "../parts/Button";
import { Item, Label, Line, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import type { Fork, Forkable } from "./acts";
import type { Place } from "./changes";
import { Foot } from "./sheets";

/**
 * Runs what a sheet is for: once at a time, the sheet closed when it is done and the reason said when it is not. `done`:
 * what then comes of it for one who still looks. Its sheet closed meanwhile takes nothing back: the reason is said all the same.
 */
export function useMaking() {
  const { close } = useSheet();
  const say = useToast();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  const make = <T,>(making: () => Promise<T>, done?: (made: T) => void) => {
    if (busy) return;
    setBusy(true);
    setWrong("");
    making().then((made) => {
      if (!here.current) return;
      close();
      done?.(made);
    }, (why: Error) => {
      if (!here.current) return say(why.message);
      setBusy(false);
      setWrong(why.message);
    });
  };
  return { busy, wrong, setWrong, make };
}

export function ChildSheet({ chat, make: child, onMade }: { chat: Chat; make: (title: string, tell: boolean) => Promise<Place>; onMade: (thread: Place) => void }) {
  const { close } = useSheet();
  const { busy, wrong, make } = useMaking();
  const [title, setTitle] = useState("");
  const [tell, setTell] = useState(false);
  const create = () => make(() => child(title.trim(), tell), onMade);
  return (
    <Sheet title="New child thread">
      <SheetScroll>
        <Note>{`A thread of “${chat.title}”, in its folder and on its model. You write its first message.`}</Note>
        <View style={styles.gap} />
        <Well>
          <Line label="Its name" value={title} onChange={setTitle} onDone={create} placeholder="Named by its first message" most={120} />
          <Item title="Tell its lead" sub={`“${chat.title}” hears that it started, with its id`} on={tell} onPress={() => setTell(!tell)} />
        </Well>
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          <Button grow disabled={busy} onPress={() => close()}>Cancel</Button>
          <Button grow main disabled={busy} onPress={create}>{busy ? "Making it…" : "Create"}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const RESULTS = [
  { id: null, name: "As this chat sends them" },
  { id: "keep", name: "As is" },
  { id: "line", name: "One line, with its recall id" },
] as const;

export function ForkSheet({ chat, read, make: fork, onMade }: { chat: Chat; read: () => Promise<Forkable>; make: (fork: Fork) => Promise<Place>; onMade: (fork: Place) => void }) {
  const { close } = useSheet();
  const { busy, wrong, setWrong, make } = useMaking();
  const [from, setFrom] = useState<Forkable | null>(null);
  const [carry, setCarry] = useState("");
  const [results, setResults] = useState<Fork["results"]>(null);
  const [files, setFiles] = useState(false);
  useEffect(() => {
    let left = false;
    read().then((said) => { if (!left) setFrom(said); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
    // Read once, as it opens.
  }, []);
  const chosen = carry || (FORK_TRANSCRIPT_WORDS.some((way) => way.id === from?.carry) ? from!.carry : "ditto");
  return (
    <Sheet title="Fork this chat?" sub={chat.title}>
      <SheetScroll>
        <Note>{from ? `A new chat starts with the conversation up to turn ${from.turn}${from.newest ? ", its newest finished one" : ""}. This one stays as it is.` : "A new chat starts with the conversation up to a finished turn. This one stays as it is."}</Note>
        <Label>{CARRY_LABEL}</Label>
        <Well>{FORK_TRANSCRIPT_WORDS.map((way) => <Item key={way.id} title={way.name} sub={way.line} picked={way.id === chosen} onPress={() => setCarry(way.id)} />)}</Well>
        <Label>Tool results</Label>
        <Well>{RESULTS.map((way) => <Item key={way.name} title={way.name} picked={way.id === results} onPress={() => setResults(way.id)} />)}</Well>
        <Label>Files</Label>
        {from?.files ? (
          <>
            <Well><Item title="Check out the files as they were" sub={from.files.held} on={files} onPress={() => setFiles(!files)} /></Well>
            {from.files.missing ? <Note>{from.files.missing}</Note> : null}
          </>
        ) : <Note>{from ? "Nobody kept the files of that turn: the conversation forks, the files do not." : wrong ? "" : "Reading what was kept of them…"}</Note>}
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          <Button grow disabled={busy} onPress={() => close()}>Cancel</Button>
          <Button grow main icon="trending" disabled={busy || !from} onPress={() => make(() => fork({ turn: from!.turn, carry: chosen, results, files }), onMade)}>
            {busy ? (chosen === "brief" ? "Writing the summary…" : "Forking…") : "Fork"}
          </Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({ gap: { height: 12 } });
