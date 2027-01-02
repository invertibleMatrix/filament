// An artifact on the phone: its page as its machine serves it, its versions, a file of it to keep, and a change asked for
// in the chat that made it. What is done to it otherwise, its name or its end, is done on the computer.
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { askingChat, askWords, keepsWords, madeLine, markOf, projectOf, titleOfName, versionBy, type ArtifactSeen } from "../../../../src/ui/harness/lib/artifacts.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import { saidWords, useSaid } from "../../around/parts";
import { DRAFT } from "../../chat/fresh";
import { useDesk, useLists } from "../../chats/desk";
import { useColors, useLook } from "../../look/Look";
import type { IconName } from "../../look/shapes";
import { Words } from "../../look/Words";
import { useMine, useStanding } from "../../machines/mine";
import { Button } from "../../parts/Button";
import { Item, Well } from "../../parts/Group";
import type { MenuItem } from "../../parts/Menu";
import { Sheet, SheetScroll, useSheet } from "../../parts/Sheet";
import { useToast } from "../../parts/Toast";
import { UNSAID } from "../../store/said";
import { artifactIn, lookTold } from "./frame";
import type { Where } from "./made";
import { share } from "./share";
import { AGAIN_MS, Shown } from "./Shown";

/** Nothing tells the phone of a version as it is published: an open page's record is read again this often. */
const LOOK_MS = 15_000;
/** A page's pass lasts twelve hours (src/http/artifacts.js PASS_MS): one open longer than this gets another as its machine is there again. */
const PASS_MS = 10 * 3_600_000;
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** `made`: the chat it was opened from, and where in it it was made. */
export function ArtifactPage({ machine, name, made }: { machine: string; name: string; made?: Where }) {
  const { box, chats, fresh, made: asks, said, wire } = useMine();
  const { acts } = useLists();
  const { dark } = useLook();
  const still = useReducedMotion();
  const say = useToast();
  const { open } = useSheet();
  const path = `/artifacts/${encodeURIComponent(name)}`;
  const [one = UNSAID] = useSaid([machine], path);
  useEffect(() => {
    const each = setInterval(() => void said.ask(machine, path), LOOK_MS);
    return () => clearInterval(each);
  }, [machine, path, said]);
  const a = one.body as ArtifactSeen | undefined;
  const on = useDesk((desk) => desk.machines?.find(({ id }) => id === machine)) ?? { name: "Its computer", away: false };
  const viewOnly = wire.at(machine)?.machine().scope !== "full";
  const title = a?.title || titleOfName(name);

  const [chosen, choose] = useState<number | null>(null);
  const newest = a?.versions.length ?? 0;
  const old = (chosen && chosen < newest && a?.versions[chosen - 1]) || null;
  const { state, since, way } = useStanding({ id: machine });
  const shown = useAddress(newest ? `${old?.v ?? `newest ${newest}`}` : "", () => asks.address(machine, name, old?.v), state === "live" ? `${since} ${way}` : "");
  // How the app looks as it opens: from then on the page is told.
  const page = useMemo(() => (shown.url ? artifactIn(shown.url, title, { dark, still }) : null), [shown.url]);

  // A change is asked for where it was opened from, else in the chat that made its newest version, else in a new one.
  const chain = made?.place.chain ?? (a && askingChat(a)) ?? "";
  const listed = useDesk((desk) => desk.chats[chatKey(machine, chain)]?.title);
  const write = (words: string) => {
    const place = listed === undefined ? DRAFT : { machine, chain };
    const was = box.draft(place);
    box.write(place, was.trim() ? `${words}\n\n${was}` : words);
    if (listed !== undefined) return acts.ask("chat", chatKey(machine, chain));
    fresh.choose({ machine, project: a?.folder ? { name: projectOf(a.folder), cwd: a.folder } : null, own: false });
    acts.ask("new-chat", "");
  };
  const [keeps, setKeeps] = useState(false);
  const keep = async () => {
    setKeeps(true);
    await asks.file(machine, name, old?.v).then((file) => share(file, say)).catch((why: Error) => say(why.message));
    setKeeps(false);
  };
  const items = (): MenuItem[] => [
    ...(a ? [a.description, madeLine(a, day), keepsWords(a.data).replace(/^k/, "K")].filter(Boolean).map((label): MenuItem => ({ type: "label", label })) : []),
    ...(a ? [{ type: "separator" } as const] : []),
    ...(newest > 1 ? [{ label: "Versions", icon: "history" as const, desc: `${newest}, v${old?.v ?? newest} is shown`, onPress: () => open(<Versions a={a!} shown={old?.v ?? newest} onPick={choose} />) }] : []),
    ...(made && made.turn !== null ? [{ label: "Show where it was made", icon: "messagesSquare" as const, onPress: () => {
      acts.ask("chat", chatKey(made.place.machine, made.place.chain));
      chats.at(chatKey(made.place.machine, made.place.chain))?.sought.set({ turn: made.turn!, piece: made.piece });
    } }] : listed !== undefined && !made ? [{ label: "Open its chat", icon: "messagesSquare" as const, desc: listed, onPress: () => acts.ask("chat", chatKey(machine, chain)) }] : []),
    { label: "Load it again", icon: "refreshCw", onPress: shown.again },
  ];
  const stands = saidWords(one, on);
  return (
    <Shown
      thing="artifact"
      machine={machine}
      title={title}
      sub={old ? `v${old.v} of ${newest} · ${day(old.at)}` : a ? madeLine(a, day) : ""}
      icon={markOf(a?.icon) as IconName}
      tone="indigo"
      page={page}
      why={shown.why || (a ? "" : one.asking ? "" : one.why || one.shut || on.away ? stands : "")}
      look={lookTold({ dark, still })}
      items={items}
      band={old ? <Band words={`An old version: v${old.v} of ${newest}`} press="Show the newest" onPress={() => choose(null)} /> : a && stands ? <Band words={stands} /> : null}
      onAgain={() => { void said.ask(machine, path); shown.again(); }}
      onAway={shown.away}
      onAsk={viewOnly ? null : write}
      foot={
        <>
          {viewOnly ? null : <Button grow icon="pencil" label={listed === undefined ? "Ask for a change, in a new chat" : `Ask for a change, in ${listed}`} onPress={() => write(`${askWords(title, "")}`)}>Ask for a change</Button>}
          <Button grow={viewOnly} icon="share" disabled={keeps || !a} label="Save or share" onPress={() => void keep()}>{keeps ? "Fetching…" : "Save or share"}</Button>
        </>
      }
    />
  );
}

/**
 * Where it is shown from, asked for as `key` comes to be another, and anew once that is over. Of no key nothing is asked.
 * `way`: how its machine is reached now, "" while it is not. As that is another, what is shown stays where it still is
 * there, and moves with its machine where it is not.
 */
function useAddress(key: string, ask: () => Promise<string>, way: string) {
  const [now, setNow] = useState({ url: "", why: "" });
  const [times, setTimes] = useState(0);
  const asked = useRef(0);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    asked.current = Date.now();
    setNow(({ url }) => ({ url, why: "" }));
    ask().then((url) => { if (!gone) setNow({ url, why: "" }); }, (why: Error) => { if (!gone) setNow({ url: "", why: why.message }); });
    return () => { gone = true; };
  }, [key, times]);
  const again = () => setTimes((n) => n + 1);
  const before = useRef(way);
  useEffect(() => {
    if (!way || way === before.current) return;
    before.current = way;
    if (now.why) return again();
    if (!now.url) return;
    let gone = false;
    ask().then((url) => {
      if (gone || (new URL(url).origin === new URL(now.url).origin && Date.now() - asked.current < PASS_MS)) return;
      asked.current = Date.now();
      setNow({ url, why: "" });
    }, () => {});
    return () => { gone = true; };
  }, [way]);
  return {
    ...now, again,
    away(why: "ended" | "trust" | "cut") {
      if (why === "trust") setNow({ url: "", why: "Another computer answers at its address. Nothing was shown." });
      else if (Date.now() - asked.current > AGAIN_MS) again();
      else setNow({ url: "", why: "It did not stay open." });
    },
  };
}

function Band({ words, press, onPress }: { words: string; press?: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <View accessibilityLiveRegion="polite" style={[styles.band, { backgroundColor: c.ctl }]}>
      <Words size={13} line={18} tone="l2" style={styles.fill}>{words}</Words>
      {press ? <Button small onPress={onPress!}>{press}</Button> : null}
    </View>
  );
}

function Versions({ a, shown, onPick }: { a: ArtifactSeen; shown: number; onPick: (v: number | null) => void }) {
  const { close } = useSheet();
  const newest = a.versions.length;
  return (
    <Sheet title="Versions" sub={a.title}>
      <SheetScroll>
        <Well>
          {[...a.versions].reverse().map((one) => (
            <Item
              key={one.v}
              title={`v${one.v} · ${day(one.at)}${one.v === newest ? " · the newest" : ""}`}
              sub={versionBy(one, a.chats) || undefined}
              picked={one.v === shown}
              onPress={() => { onPick(one.v === newest ? null : one.v); close("seen"); }}
            />
          ))}
        </Well>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  band: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 16, paddingVertical: 5 },
});
