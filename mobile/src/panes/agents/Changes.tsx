// What an agent's own copy holds that the chat's folder does not have: what bringing it in would do, read before the
// press, the files, and what to do with each that overlaps. Nothing is chosen for the person, and nothing goes in half.
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { applyFailure } from "../../../../src/ui/harness/lib/agent-facts.js";
import { choiceEffect, choiceLabel, choicesFor, effectLine, kindWords, leaf, leftNote, nothingWords, PREVIEW_MS, REBASE_DUE_NOTE, resultLine, WHY_WAITS, type Choice, type Conflict } from "../../../../src/ui/harness/lib/apply-words.js";
import { messageTimeLabel } from "../../../../src/ui/harness/lib/labels.js";
import type { Choices, Trial } from "../../acts/agents";
import type { Refused } from "../../acts/send";
import { More, Option, Options } from "../../asks/parts";
import { useHere, useUnfolded } from "../../chat/here";
import type { OpenAgent } from "../../chat/open";
import { Chevron, Link, Patch } from "../../chat/parts";
import { soft } from "../../look/colors";
import { useColors } from "../../look/Look";
import { Tile } from "../../look/Mark";
import { digits, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { Button } from "../../parts/Button";
import { Press } from "../../parts/Press";
import { useStore } from "../../store/store";

export function Changes({ chat }: { chat: OpenAgent }) {
  const row = useStore(chat.its, ({ row }) => row);
  if (!row || row.status === "running" || (!row.work && !row.shares)) return null;
  const { work: w, shares } = row;
  if (!w) return <Held title="Changes"><Note>{`It worked in the session's folder — no worktree (${shares}) — so its changes are there already.`}</Note></Held>;
  if (w.error) return <Held title="Changes in its copy"><Note>{`Its work could not be captured (${w.error}); its worktree folder is kept.`}</Note></Held>;
  if (!w.pending) return <Settled chat={chat} row={row} />;
  if (row.rebaseDue) return <Held title="Changes in its copy"><Note>{REBASE_DUE_NOTE}</Note></Held>;
  return <Waits key={`${w.sig ?? ""}:${w.pending}:${w.added}:${w.removed}:${w.applied}`} chat={chat} row={row} />;
}

function Held({ title, end, waits, children }: { title: string; end?: React.ReactNode; waits?: boolean; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View testID="changes" style={[styles.card, { backgroundColor: c.panel, borderColor: waits ? soft(c.green, 0.4) : c.hair }]}>
      <View style={styles.head}>
        <Tile icon="gitBranch" tone={waits ? "green" : "gray"} size={28} />
        <Words accessibilityRole="header" size={15} weight={600} numberOfLines={1} style={styles.fill}>{title}</Words>
        {end}
      </View>
      {children}
    </View>
  );
}
const Note = ({ children, warns }: { children: string; warns?: boolean }) => <Words size={13.5} line={19.5} tone={warns ? "needs" : "l2"}>{children}</Words>;
const stayed = ({ work: w, machine }: any) => (w.left?.length ? <Note>{leftNote(w.left, machine?.name || null, w.leftMore)}</Note> : null);

/** Nothing of it waits: it went in, or there was nothing. */
function Settled({ chat, row }: { chat: OpenAgent; row: any }) {
  const { viewOnly } = useHere();
  const { acts } = useMine();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const { work: w } = row;
  const last = w.lastApplied;
  const undo = () => {
    setBusy(true);
    setWrong("");
    void acts.markAgent(chat.place, chat.agent, false).catch((why: Error) => setWrong(`Its mark couldn't be undone: ${why.message}`)).finally(() => {
      setBusy(false);
      chat.again();
    });
  };
  return (
    <Held title="Changes in its copy">
      <Note>{last ? resultLine({ at: last.at, by: last.by, reason: last.reason || null, files: last.files, came: last.came || null, hand: !!last.hand }, messageTimeLabel) : w.applied ? "Its changes were applied to the session's folder." : nothingWords({ there: !!w.there, machine: row.machine?.name || null, left: w.left || null })}</Note>
      {stayed(row)}
      {wrong ? <Note warns>{wrong}</Note> : null}
      {last?.undo && !viewOnly ? <View style={styles.does}><Button small disabled={busy} onPress={undo}>{busy ? "Undoing…" : "Undo"}</Button></View> : null}
    </Held>
  );
}

/** How a file the person chose for comes in, among what the trial says came. */
const CHOSEN = new Set(["kept", "replaced", "markers"]);

function Waits({ chat, row }: { chat: OpenAgent; row: any }) {
  const { viewOnly } = useHere();
  const c = useColors();
  const { acts } = useMine();
  const { work: w } = row;
  const [choices, choose] = useState<Choices>({});
  const [trial, setTrial] = useState<(Trial & { /** What was chosen as it was read. */ of: Choices }) | null>(null);
  const [wrong, setWrong] = useState("");
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState("");
  /** Every overlap that was seen, and the person's own version of it then: one that is chosen for is none of the trial's any more. It is still shown, and its choice is for that version. */
  const seen = useRef(new Map<string, { one: Conflict; yours: string }>());
  const saw = ({ conflicts = [], yours = {} }: Partial<Pick<Trial, "conflicts" | "yours">>) => { for (const one of conflicts) seen.current.set(one.path, { one, yours: yours[one.path] ?? "" }); };
  const asked = useRef(0);
  const read = useCallback(async (now: Choices) => {
    const n = ++asked.current;
    try {
      const said = await acts.tryAgent(chat.place, chat.agent, now);
      if (n !== asked.current) return;
      saw(said);
      setTrial({ ...said, of: now });
      setWrong("");
    } catch (why) {
      if (n !== asked.current) return;
      setWrong(`Apply can't be checked now: ${(why as Error).message}`);
    }
  }, [acts, chat]);
  // The person's own edits on that computer move what it says.
  useEffect(() => {
    void read(choices);
    const each = setInterval(() => void read(choices), PREVIEW_MS);
    return () => {
      clearInterval(each);
      asked.current++;
    };
  }, [choices, read]);
  const pick = (path: string, choice: Choice) => {
    setRefused("");
    choose((was) => ({ ...was, [path]: choice }));
  };
  const act = async (what: string, does: () => Promise<unknown>, failed: (why: Error) => string) => {
    setBusy(what);
    setRefused("");
    try {
      await does();
    } catch (why) {
      setRefused(failed(why as Error));
      // What stands in its way now is in the refusal; a file that moved since is chosen for again.
      const { body } = why as Refused;
      saw(body ?? {});
      if (body?.conflicts?.length) choose({});
      else void read(choices);
    } finally {
      setBusy("");
      chat.again();
    }
  };
  const stands = trial?.of === choices ? trial : null;
  const apply = () => stands && act("apply", () => acts.applyAgent(chat.place, chat.agent, choices, Object.fromEntries(Object.keys(choices).map((path) => [path, seen.current.get(path)?.yours ?? ""]))), applyFailure);
  const mark = () => act("mark", () => acts.markAgent(chat.place, chat.agent, true), (why) => `It couldn't be marked as applied: ${why.message}`);
  const stops = new Set(trial?.conflicts.map(({ path }) => path));
  const chosen = new Set(trial?.came.filter(({ how }) => CHOSEN.has(how)).map(({ path }) => path));
  const overlaps = [...seen.current.values()].map(({ one }) => one).filter(({ path }) => stops.has(path) || (choices[path] && (chosen.has(path) || !stands)));
  const ready = !!stands && !stands.conflicts.length && !wrong;
  return (
    <Held
      waits title="Changes in its copy"
      end={<Words size={13} weight={600} style={digits}><Words size={13} weight={600} color={c.green}>{`+${w.added}`}</Words>{" "}<Words size={13} weight={600} color={c.red}>{`−${w.removed}`}</Words></Words>}
    >
      <View accessibilityLiveRegion="polite"><Note warns={!!wrong || !!trial?.conflicts.length}>{wrong || (trial ? effectLine({ folder: trial.repo || trial.folder || "your folder", came: trial.came, conflicts: trial.conflicts }) : "Checking what Apply would do…")}</Note></View>
      {refused ? <Note warns>{refused}</Note> : null}
      {overlaps.map((one) => <Overlap key={one.path} one={one} choice={choices[one.path]} off={viewOnly || !!busy} onPick={(choice) => pick(one.path, choice)} />)}
      <View>{w.files.map((file: any) => <File key={file.path} chat={chat} file={file} />)}</View>
      {w.pending > w.files.length ? <Note>{`… and ${w.pending - w.files.length} more`}</Note> : null}
      {stayed(row)}
      {viewOnly ? <Note>{WHY_WAITS}</Note> : (
        <View style={styles.does}>
          <Button main grow disabled={!ready || !!busy} onPress={() => void apply()}>{busy === "apply" ? "Applying…" : `Apply ${w.pending} file${w.pending === 1 ? "" : "s"}`}</Button>
          {/* A task of the plan reads its worker's Apply as its change being in. */}
          <More items={row.task || busy ? [] : [{ label: "Mark as applied", icon: "check", desc: "Its changes are in your folder already: nothing is written, and you can undo it", onPress: () => void mark() }]} />
        </View>
      )}
    </Held>
  );
}

/** A file whose change meets the person's own, and what can be done with it. */
function Overlap({ one, choice, off, onPick }: { one: Conflict; choice?: Choice; off: boolean; onPick: (choice: Choice) => void }) {
  return (
    <View>
      <Words size={14} weight={600} line={20}>{leaf(one.path)}</Words>
      <Words size={13} tone="l2" line={18}>{kindWords(one)}</Words>
      <Options>{choicesFor(one).map((way) => <Option key={way} choice={{ label: choiceLabel(one.kind, way), line: choiceEffect(one, way) }} on={choice === way} off={off} onPress={() => onPick(way)} />)}</Options>
    </View>
  );
}

const LETTERS: Record<string, "green" | "red" | "orange"> = { A: "green", D: "red" };
/** A file it changed, and how, once it is opened. */
function File({ chat, file }: { chat: OpenAgent; file: any }) {
  const c = useColors();
  const { acts } = useMine();
  const id = `copy ${file.path}`;
  const [open, turn] = useUnfolded(id);
  const [said, setSaid] = useState<{ diff?: string; wrong?: string } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!open) return;
    let left = false;
    void acts.diffAgent(chat.place, chat.agent, file.path).then((diff) => { if (!left) setSaid({ diff }); }, (why: Error) => { if (!left) setSaid({ wrong: why.message }); });
    return () => { left = true; };
  }, [acts, chat, file.path, open, tries]);
  const tint = c[LETTERS[file.status] ?? "orange"];
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <View>
      <Press state={{ expanded: open }} onPress={turn} label={`${file.path}, ${file.binary ? "binary" : `${file.added} added, ${file.removed} removed`}`} style={styles.file}>
        <View style={[styles.letter, { backgroundColor: soft(tint, 0.16) }]}><Words size={11} weight={700} color={tint}>{file.status}</Words></View>
        <Words size={14} weight={500} numberOfLines={1} style={styles.name}>{file.path.slice(cut)}</Words>
        <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head" style={styles.fill}>{file.path.slice(0, cut)}</Words>
        <Words size={12.5} tone="l3" style={digits}>{file.binary ? "binary" : `+${file.added} −${file.removed}`}</Words>
        <Chevron open={open} size={14} />
      </Press>
      {open ? (
        <View style={styles.diff}>
          {!said ? <Words size={13} tone="l3">Reading what it changed…</Words>
            : said.wrong ? <Link onPress={() => { setSaid(null); setTries(tries + 1); }}>{`${said.wrong} Try again`}</Link>
            : said.diff ? <Patch id={id} patch={said.diff} /> : <Words size={13} tone="l3">No diff to show.</Words>}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 13, gap: 9 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  fill: { flex: 1, minWidth: 0 },
  does: { flexDirection: "row", gap: 8, marginTop: 3 },
  file: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 38, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 10 },
  letter: { width: 20, height: 20, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 0, maxWidth: "62%" },
  diff: { paddingVertical: 6, paddingHorizontal: 13, marginHorizontal: -13 },
});
