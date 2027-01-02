// A chat that goes on on another machine: the machines its own is paired with, each asked by itself, the one that suits
// it best picked as they answer; then where it comes to, what goes and what stays, read before anything does. A machine
// only looked at has a move of its own that never began: it ends as the sheet closes.
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { bestOf, commitWords, newBranchWords, open, placeWords, readingWords, roomWords, sheetWords, startWords, turnsWords, waysWords, type MoveCalls, type Place, type Unsent } from "../../../src/ui/harness/lib/move-on.js";
import { moveLook, type MoveLook } from "../../../src/ui/harness/lib/move-look.js";
import type { Chat } from "../chats/types";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { Item, Label, Line, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { Foot } from "./sheets";

/** How long the machines still asked are waited for, once one it can go on on answered, before the best is picked. */
const PICK_AFTER_MS = 800;
/** How often a look under way is read. */
const AGAIN_MS = 1000;
const newTransfer = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

type There = { id: string; name: string; place: Place | null };

export function ElsewhereSheet({ chat, on, calls, model: readModel, onGoing }: {
  chat: Chat; /** The machine that has it, by name. */ on: string; calls: MoveCalls; model: () => Promise<string>; onGoing: (move: any) => void;
}) {
  const { close } = useSheet();
  const [machines, setMachines] = useState<readonly There[] | null>(null);
  const [wrong, setWrong] = useState("");
  const [model, setModel] = useState("");
  const [waited, setWaited] = useState(false);
  const [picked, setPicked] = useState("");
  const [, paint] = useState(0);
  const looks = useRef(new Map<string, MoveLook>()).current;
  const here = useRef(true);

  const pick = (id: string) => {
    if (looks.get(picked)?.pressing) return;
    setPicked(id);
    if (looks.has(id)) return;
    const look = moveLook({
      chat: chat.chain, machine: id, calls, newTransfer,
      paint: () => { if (here.current) paint((n) => n + 1); },
      onGoing: (move) => {
        looks.delete(id);
        if (here.current) close();
        onGoing(move);
      },
    });
    looks.set(id, look);
    void look.look();
  };

  useEffect(() => {
    here.current = true;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const answered = (id: string, place: Place) => {
      if (!here.current) return;
      setMachines((all) => all!.map((one) => (one.id === id ? { ...one, place } : one)));
      if (open(place)) soon ??= setTimeout(() => setWaited(true), PICK_AFTER_MS);
    };
    readModel().then((name) => { if (here.current) setModel(name); }, () => {});
    calls.places().then((all) => {
      if (!here.current) return;
      setMachines(all.map((one) => ({ ...one, place: null })));
      for (const { id, name } of all) {
        const none = (words: string) => ({ id, name, answers: false, words }) as Place;
        calls.place(id).then((place) => answered(id, place ?? none("It does not answer")), (why: Error) => answered(id, none(why.message)));
      }
    }, (why: Error) => { if (here.current) setWrong(why.message); });
    // No machine tells the phone of a look: it is asked.
    const again = setInterval(() => { for (const look of looks.values()) look.poll(); }, AGAIN_MS);
    return () => {
      here.current = false;
      clearTimeout(soon);
      clearInterval(again);
      for (const look of looks.values()) look.end();
    };
    // Asked once, as it opens.
  }, []);

  const said = (machines ?? []).flatMap(({ place }) => (place ? [place] : []));
  const all = !!machines?.length && (waited || said.length === machines.length);
  const best = all ? bestOf(said, model) : null;
  useEffect(() => { if (best && !picked) pick(best.id); }, [best?.id]);

  const look = looks.get(picked);
  const to = machines?.find(({ id }) => id === picked);
  const sheet = look?.isRead() ? look.move.sheet : null;
  const inWay = sheet?.blockers[0]?.words;
  const none = !machines ? "" : !machines.length ? `${on} is paired with no other machine yet. Pair them in its Settings, under Machines.` : all && said.length === machines.length && !said.some(open) ? "No machine can take this chat now." : "";
  return (
    <Sheet title="Continue on another machine" sub={chat.title} lead={<Tile icon="laptop" tone="blue" size={38} />}>
      <SheetScroll>
        <Note>{`It goes on there with all it holds. Its project goes along and stays on ${on} too; the chat there is then read only.`}</Note>
        <View style={styles.gap} />
        {machines?.length ? (
          <Well>
            {machines.map(({ id, name, place }) => (
              <Item
                key={id} title={name} sub={place ? placeWords(place, model) : "Asking it…"} picked={id === picked}
                label={[name, place ? placeWords(place, model) : "Asking it…", machines.length > 1 && id === best?.id ? "recommended" : ""].filter(Boolean).join(", ")}
                end={machines.length > 1 && id === best?.id ? <Words size={12.5} weight={600} tone="green">Recommended</Words> : null}
                onPress={place && open(place) ? () => pick(id) : undefined}
              />
            ))}
          </Well>
        ) : null}
        {sheet ? <Goes look={look!} again={() => paint((n) => n + 1)} /> : null}
        <View>
          {wrong ? <Wrong words={wrong} /> : none ? <Note says>{none}</Note> : !machines ? <Note says>Looking for your machines…</Note> : null}
          {!look ? null : look.words ? <Wrong words={look.words} /> : !sheet ? <Note says>{readingWords(look.move)}</Note>
            : look.pressing ? <Note says>{`Asking ${to?.name}…`}</Note>
            : inWay ? <Wrong words={inWay} /> : look.then || chat.running ? <Note says>{look.then || "A turn runs now: the move waits until it ends."}</Note> : null}
        </View>
        <Foot>
          <Button grow onPress={() => close()}>Cancel</Button>
          {look?.words && !sheet ? <Button grow main onPress={() => void look.look()}>Try again</Button>
            : <Button grow main disabled={!sheet?.there || !!inWay || look!.pressing} onPress={() => void look!.go()}>{to ? `Continue on ${to.name}` : "Continue"}</Button>}
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const Rows = ({ head, rows }: { head: string; rows: readonly { head: string; sub: string }[] }) => (
  <>
    <Label>{head}</Label>
    <Well>{rows.map((row) => <Item key={row.head} title={row.head} sub={row.sub} />)}</Well>
  </>
);

/** What one machine's look says: the folder, what goes, what stays, and what may go too. `again`: something of it was picked or written. */
function Goes({ look, again }: { look: MoveLook; again: () => void }) {
  const { move } = look;
  const sheet = move.sheet;
  // What stands in the way first is said by the button; the others here.
  const notes = [...sheet.notes.map(({ words }: any) => <Note key={words}>{words}</Note>), ...sheet.blockers.slice(1).map(({ words }: any) => <Wrong key={words} words={words} />)];
  // No project was found to go: no machine was asked for a place for it.
  if (!sheet.there) return <>{notes}</>;
  const words = sheetWords(move);
  const ways = waysWords(move);
  const starts = startWords(move);
  // One picked goes along now, and is named among those left out no more: it stays where it was, to be left out again.
  for (const one of words.folders) look.folders.set(one.path, one);
  const folders = [...look.folders.values()].filter((one) => look.take.has(one.path) || words.folders.some(({ path }) => path === one.path));
  const unsent = (as: Unsent["as"], head: string, more = "") => {
    const of = folders.filter((one) => one.as === as);
    return of.length ? (
      <>
        <Label>{head}</Label>
        <Well>
          {of.map((one) => (
            <Item
              key={one.path} title={one.name} sub={one.sub} on={one.none ? undefined : look.take.has(one.path)}
              onPress={one.none ? undefined : () => {
                if (!look.take.delete(one.path)) look.take.add(one.path);
                void look.look();
              }}
            />
          ))}
        </Well>
        {more ? <Note>{more}</Note> : null}
      </>
    ) : null;
  };
  return (
    <>
      <Label>Where it goes</Label>
      <Well>
        <Line label="Folder there" plain value={look.typed ?? sheet.there.folder} onChange={(typed) => { look.typed = typed; again(); }} onDone={() => { look.typedIn(); again(); }} />
        {sheet.there.instead ? <Item title={`Use ${sheet.there.instead}`} onPress={() => { look.typed = sheet.there.instead; look.typedIn(); }} /> : null}
        {sheet.branch ? <Line label="New branch" plain placeholder={sheet.branch.on ? `None: it stays on ${sheet.branch.on}` : "None"} value={look.named ?? look.branch} onChange={(named) => { look.named = named; again(); }} onDone={() => { look.typedIn(); again(); }} /> : null}
      </Well>
      <Note>{roomWords(sheet.there)}</Note>
      {sheet.branch?.name && !sheet.blockers.some(({ code }: any) => code === "BRANCH") ? <Note>{newBranchWords(sheet.branch)}</Note> : null}
      {ways ? (
        <>
          <Label>{ways.head}</Label>
          <Well>{ways.ways.map((way) => <Item key={way.way} title={way.name} sub={way.sub} picked={way.on} onPress={way.off ? undefined : () => look.pick(way.way)} />)}</Well>
        </>
      ) : null}
      <Rows head="Goes" rows={words.goes} />
      <Rows head={`Stays on ${move.on}`} rows={words.stays} />
      {words.both ? (
        <>
          <Rows head={words.both.head} rows={words.both.files.map(({ name, sub }) => ({ head: name, sub }))} />
          {words.both.more ? <Note>{`and ${words.both.more.toLocaleString()} more`}</Note> : null}
        </>
      ) : null}
      {[turnsWords(move), commitWords(move)].filter(Boolean).map((line) => <Note key={line}>{line}</Note>)}
      {unsent("missed", "Left out, and not made again there")}
      {unsent("ignored", "Left out, as git ignores it", words.ignoredMore)}
      {unsent("made", "Left out, as they are made again there")}
      {words.foldersMore ? <Note>{`and ${words.foldersMore.toLocaleString()} more left out`}</Note> : null}
      {starts && sheet.leaving.summary ? <><View style={styles.gap} /><Well><Item title={starts} on={look.summary} onPress={() => { look.summary = !look.summary; again(); }} /></Well></> : starts ? <Note>{starts}</Note> : null}
      {notes}
    </>
  );
}

const styles = StyleSheet.create({ gap: { height: 10 } });
