// One file of a machine's, to read: its lines in color, its words laid out where it is written in Markdown, a picture as
// it is, and in words what cannot be shown.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Linking, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";
import { fileTag, sizeWords } from "../../../../src/ui/harness/lib/labels.js";
import { dirLeaf } from "../../../../src/ui/harness/panes/changes-data.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { useViewer } from "../../chat/Viewer";
import { useLists } from "../../chats/desk";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { MenuItems, rectOf, useMenu } from "../../parts/Menu";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { useToast } from "../../parts/Toast";
import { Answer } from "../../words/Answer";
import type { Place as Goes } from "../../words/places";
import { linkTo } from "../artifact/frame";
import { CodeList } from "../code/CodeList";
import { fileRows } from "../code/lines";

type Said = { size: number; kind: "text" | "image" | "binary"; mime?: string | null; note?: string; dataUrl?: string; content?: string; truncated?: boolean; lines?: number };
/** Past this it is a log, not code: its lines stand in one color. */
const COLORED = 400_000;
const isWritten = (path: string) => /\.(md|markdown|mdx)$/i.test(path);

/** `away`: it is not in the chat's folder, so the chat's box names it by its whole path. */
export function FilePage({ place, folder, path, away, line }: { place: Place; folder: string; path: string; away?: boolean; line?: number }) {
  const c = useColors();
  const { chats, send, wire } = useMine();
  const { acts } = useLists();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const viewer = useViewer();
  const menu = useMenu();
  const say = useToast();
  const more = useRef<View>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [wrong, setWrong] = useState("");
  const [source, showSource] = useState(!!line);
  const round = useRef(0);
  const read = useRef(false);
  const look = useCallback(() => {
    const mine = ++round.current;
    setWrong("");
    void send(place.machine, `/files/read?cwd=${encodeURIComponent(folder)}&path=${encodeURIComponent(path)}`, { again: {} }).then(
      ({ said }) => {
        if (mine !== round.current) return;
        read.current = true;
        setSaid(said);
      },
      (why: Error) => {
        if (mine !== round.current) return;
        // What was read stays: it is the newest there is.
        if (read.current) say(why.message);
        else setWrong(why.message);
      },
    );
  }, [folder, path, place, say, send]);
  useEffect(() => {
    look();
    return () => { round.current++; };
  }, [look]);
  const text = said?.kind === "text" ? said.content ?? "" : "";
  const laid = isWritten(path) && !source;
  const rows = useMemo(() => (laid ? [] : fileRows(text, text.length > COLORED ? "" : path)), [laid, path, text]);
  const whole = `${folder.replace(/[\\/]+$/, "")}/${path}`;
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  const { dir, leaf } = dirLeaf(path);
  const facts = said ? [said.lines ? `${said.lines.toLocaleString("en-US")} line${said.lines === 1 ? "" : "s"}` : "", sizeWords(said.size)].filter(Boolean).join(" · ") : "";
  const behind = chats.at(chatKey(place.machine, place.chain))?.behind;
  const picture = said?.kind === "image" ? said.dataUrl ?? "" : "";
  const go = useCallback((to: Goes) => {
    const web = "web" in to ? linkTo(to.web) : null;
    if (web && "artifact" in web) acts.artifact(place.machine, web.artifact);
    else if ("web" in to) void Linking.openURL(to.web).catch(() => {});
    else acts.ask("chat", chatKey(place.machine, to.chat));
  }, [acts, place]);
  const middle = (words: string, again = false) => (
    <View style={styles.none} accessibilityLiveRegion="polite"><Words tone="l2" line={22} style={styles.middle}>{words}</Words>{again ? <Button small onPress={look}>Try again</Button> : null}</View>
  );
  return (
    <View testID="file" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={15.5} weight={600} numberOfLines={1}>{leaf}</Words>
          <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head">{[away ? folder : dir, facts].filter(Boolean).join(" · ")}</Words>
        </View>
        <Round
          ref={more} icon="ellipsis" label="More"
          onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={[
            ...(isWritten(path) && said ? [{ icon: laid ? "fileCode2" as const : "fileText" as const, label: laid ? "Show its source" : "Show it laid out", onPress: () => showSource(!source) }] : []),
            ...(viewOnly ? [] : [{ icon: "messageSquare" as const, label: "Add to chat", desc: "Names it in the chat's box", onPress: () => acts.write(place, `${fileTag(away ? whole : path)} `, " ") }]),
            ...(text ? [{ icon: "copy" as const, label: "Copy what is in it", onPress: () => acts.copy(text, "what is in it") }] : []),
            { icon: "copy", label: "Copy its path", onPress: () => acts.copy(whole, "its path") },
            { icon: "refreshCw", label: "Read it again", onPress: look },
          ]} /> })}
        />
      </View>
      {said?.truncated ? <View style={[styles.band, { backgroundColor: c.fill }]}><Words size={13} color="#1c1200">Its first 2 MB. The rest is on its computer.</Words></View> : null}
      {!said ? (wrong ? middle(wrong, true) : <View style={styles.none}><Arc size={22} color={c.l3} /></View>)
        : picture ? (said.mime === "image/svg+xml" ? <Drawn of={picture} name={leaf} /> : (
          <Press label={`${leaf}. Look closer`} lit="transparent" disabled={!behind} onPress={() => viewer.open({ behind: behind!, pictures: [{ alt: leaf, data: picture }], at: 0 })} style={styles.picture}>
            <Image source={{ uri: picture }} resizeMode="contain" accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} />
          </Press>
        ))
        : said.kind !== "text" ? middle(said.note ? `Too large to be shown here: ${said.note}.` : `No text and no picture: ${sizeWords(said.size)}.`)
        : !text ? middle("It is empty.")
        : laid ? <Scroll contentContainerStyle={{ padding: 18, paddingBottom: bottom + 40 }}><Answer words={text} onOpen={go} /></Scroll>
        : <CodeList rows={rows} at={line} bottom={bottom + 24} />}
    </View>
  );
}

/** A drawing that is text: the phone's own pictures read none. It fetches nothing: what it names elsewhere is left out. */
function Drawn({ of, name }: { of: string; name: string }) {
  const xml = useMemo(() => {
    const body = of.slice(of.indexOf(",") + 1);
    try {
      return decodeURIComponent(Array.from(atob(body), (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")).replace(/(href\s*=\s*["'])\s*(?!data:|#)[^"']*/gi, "$1");
    } catch {
      return "";
    }
  }, [of]);
  const not = <View style={styles.none}><Words tone="l2" style={styles.middle}>This phone cannot draw it.</Words></View>;
  return xml ? <View accessible accessibilityRole="image" accessibilityLabel={name} style={styles.picture}><SvgXml xml={xml} width="100%" height="100%" onError={() => {}} fallback={not} /></View> : not;
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: 1 },
  band: { paddingHorizontal: 16, paddingVertical: 7 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
  middle: { textAlign: "center" },
  picture: { flex: 1, margin: 12 },
});
