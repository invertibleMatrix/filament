// The desktop's model picker (composer/model.js): who offers models on the left, what they offer on the right, one line to
// search it all. What is offered, in which order and by which words it is found are the shared rules' (lib/model-picks.js).
import { useMemo, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { glanceOf } from "../../../src/ui/lib/accounts.js";
import { familyName, prettyModel } from "../../../src/ui/harness/lib/families.js";
import { CUSTOM_SOURCE, ORCH_SOURCE, familyFacts, familyOn, orchestratorFacts, type PickTab } from "../../../src/ui/harness/lib/model-picks.js";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { pickTap } from "../parts/feel";
import { Field, Label, Note } from "../parts/Group";
import { Press } from "../parts/Press";
import { SheetScroll, useSheet } from "../parts/Sheet";
import { CardTile } from "./SetupTile";
import type { Book, Card, Family, Picks } from "./setup";

const isCards = ({ kind }: PickTab) => kind === "orchestrators" || kind === "custom";
/** Of a long list, as many are drawn at a time. */
const DRAWN = 24;
type Line = { key: string; label: string } | { key: string; tab: PickTab; item: any };

/**
 * @param family what is chosen now, null where nothing listed is @param missing the model in force that no one lists
 * @param reads in its place, while there are no `picks` @param children between the search and the lists
 * @param onDefault gives the choice back to what stands without it @param onDone what follows a press: its sheet closes, once it could be seen
 */
export function Picker({ words: first = "", picks, book, family, card = null, missing = "", hint, reads, children, onModel, onCard, onDefault, onDone }: {
  /** What is searched for as it opens. */
  words?: string;
  picks: Picks | null; book: Book; family: Family | null; card?: Card | null; missing?: string; hint: string; reads: ReactNode; children?: ReactNode;
  onModel: (family: Family) => void; onCard?: (card: Card) => void; onDefault?: () => void; onDone?: () => void;
}) {
  const c = useColors();
  const letters = Math.max(1, Math.min(useWindowDimensions().fontScale, LARGEST));
  const { close } = useSheet();
  const [picked, setPicked] = useState("");
  const [asked, setAsked] = useState(first);
  const tabs = useMemo(() => picks?.tabs() ?? [], [picks]);
  // A model that its provider does not list opens on that provider's all the same, and it is said over the list.
  const homeless = useMemo(() => (missing ? picks?.sourceOf(missing) ?? "" : ""), [missing, picks]);
  const home = family?.upstream || (card?.meta === false ? CUSTOM_SOURCE : card ? ORCH_SOURCE : homeless);
  const tab = tabs.find(({ key }) => key === (picked || home)) ?? tabs.find((one) => !isCards(one));
  const words = asked.trim();
  const lines = useMemo<Line[]>(() => (words ? (picks?.find(words, family?.upstream) ?? []).flatMap(({ tab, hits }): Line[] => [{ key: `of ${tab.key}`, label: tab.name }, ...hits.map((item) => ({ key: `${tab.key} ${item.id ?? item.tag}`, tab, item }))])
    : (tab?.items ?? []).map((item) => ({ key: `${tab!.key} ${item.id ?? item.tag}`, tab: tab!, item }))), [family, picks, tab, words]);
  const done = (pick: () => void) => () => {
    pickTap();
    pick();
    if (onDone) onDone();
    else close("seen");
  };
  const row = (line: Line, i: number) => {
    if ("label" in line) return <Label key={line.key} first={i === 0}>{line.label}</Label>;
    const { tab, item } = line;
    if (isCards(tab)) {
      const one = book.cards!.find(({ tag }) => tag === item.tag)!;
      return <Offer key={line.key} name={one.name} says={[item.goodFor, ...orchestratorFacts(item, book.families).map(({ text }) => text)].filter(Boolean).join(" · ")} card={one} on={card?.tag === one.tag} onPress={done(() => { if (card?.tag !== one.tag) onCard?.(one); })} />;
    }
    const of = item as Family;
    const on = of.upstream === family?.upstream && of.id === family.id;
    return <Offer key={line.key} name={familyName(of)} says={familyFacts(of).map(({ text }) => text).join(" · ")} runs={familyOn(of, book.accounts)} on={on} onPress={done(() => { if (!on) onModel(of); })} />;
  };
  return (
    <>
      <Field value={asked} onChange={setAsked} placeholder={hint} />
      {children}
      <View style={[styles.pick, { borderTopColor: c.hair }]}>
        {!picks ? <View style={styles.none}>{reads}</View> : words ? (
          <Rows key={`? ${words}`} lines={lines} row={row} style={styles.found} empty={`No model matches “${words}”.`} />
        ) : (
          <>
            <SheetScroll key="sources" pad={false} style={[styles.sources, { width: 152 * letters, borderRightColor: c.hair }]} inside={styles.side}>
              {tabs.map((one) => <From key={one.key} tab={one} account={book.accounts.find(({ upstream }) => upstream === one.key)?.account} on={one === tab} onPress={() => setPicked(one.key)} />)}
              {tabs.length && onDefault ? <Press onPress={done(onDefault)} style={styles.from}><Icon name="rotateCcw" size={16} color={c.l2} /><Words size={13.5} weight={500} tone="l2" line={17} maxFontSizeMultiplier={LARGEST} style={styles.fill}>Use the default</Words></Press> : null}
            </SheetScroll>
            <Rows
              key={tab?.key} lines={lines} row={row} style={styles.offers} at={lines.findIndex((line) => "item" in line && (line.item.id ? line.item.id === family?.id && line.tab.key === family?.upstream : line.item.tag === card?.tag))}
              over={homeless && tab?.key === homeless ? `${prettyModel(missing)} is not in ${tab.name}'s list.` : tab?.machine?.offline ? `Offline: ${tab.machine.offline}` : ""}
              empty={tab?.machine?.empty || (tabs.length ? "No models here." : "No models yet. Connect one on the computer, in Settings › Providers.")}
            />
          </>
        )}
      </View>
    </>
  );
}

/** Its rows, a screen or two at a time. `at`: the one that is chosen, which it opens on. */
function Rows({ lines, row, style, at = -1, over = "", empty }: { lines: readonly Line[]; row: (line: Line, i: number) => React.ReactNode; style: object; at?: number; over?: string; empty: string }) {
  const [drawn, setDrawn] = useState(() => Math.max(DRAWN, at + DRAWN / 2));
  const [to, setTo] = useState(0);
  return (
    <SheetScroll pad={false} style={styles.rows} inside={style} to={to} onNear={drawn < lines.length ? () => setDrawn((now) => now + DRAWN) : undefined}>
      {over ? <View style={styles.over}><Note>{over}</Note></View> : null}
      {lines.slice(0, drawn).map((line, i) => (i === at && i > 4 && !to ? <View key={line.key} onLayout={(e) => setTo(Math.max(0, e.nativeEvent.layout.y - 120))}>{row(line, i)}</View> : row(line, i)))}
      {lines.length ? null : <Note>{empty}</Note>}
    </SheetScroll>
  );
}

/** How large the letters of its sources grow, and their column with them: a word of it breaks nowhere, and the models keep their half. */
const LARGEST = 1.25;
const FADED = "rgba(255,255,255,0.82)";

/** One who offers models, with how its plan stands where it has one. */
function From({ tab: { name, kind, on: runs, chip, machine }, account, on, onPress }: { tab: PickTab; account: any; on: boolean; onPress: () => void }) {
  const c = useColors();
  const plan = kind === "login" ? glanceOf(account) : null;
  const sub = plan ? [plan.tag, plan.figure].filter(Boolean).join(" ") : machine?.dot === "off" ? "Does not answer" : machine?.dot === "unknown" ? "Not asked yet" : "";
  const tone = chip?.tone === "error" || machine?.dot === "off" ? "err" : chip ? "orange" : "l3";
  return (
    <Press label={sub ? `${name}, ${sub}` : name} state={{ selected: on }} onPress={onPress} style={[styles.from, on ? { backgroundColor: c.blue } : null]}>
      {runs ? <Tile maker={makerOf(runs)} size={18} /> : <Icon name={kind === "orchestrators" ? "crown" : kind === "custom" ? "bot" : kind === "machine" ? "laptop" : "cable"} size={17} color={on ? "#fff" : c.purple} />}
      <View style={styles.fill}>
        <Words size={14} weight={500} line={17} numberOfLines={2} maxFontSizeMultiplier={LARGEST} color={on ? "#fff" : undefined}>{name}</Words>
        {sub ? <Words size={11.5} weight={500} tone={tone} numberOfLines={1} maxFontSizeMultiplier={LARGEST} color={on ? FADED : undefined}>{sub}</Words> : null}
      </View>
    </Press>
  );
}

function Offer({ name, says, runs, card, on, onPress }: { name: string; says: string; runs?: Parameters<typeof makerOf>[0]; card?: Card; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={[name, says].filter(Boolean).join(", ")} state={{ selected: on }} onPress={onPress} style={[styles.offer, on ? { backgroundColor: c.blue } : null]}>
      {card ? <CardTile card={card} size={30} /> : <Tile maker={makerOf(runs!)} size={30} />}
      <View style={styles.fill}>
        <Words size={15} weight={600} numberOfLines={2} color={on ? "#fff" : undefined}>{name}</Words>
        {says ? <Words size={12.5} tone="l2" line={17} numberOfLines={3} color={on ? FADED : undefined}>{says}</Words> : null}
      </View>
      {on ? <Icon name="check" size={19} color="#fff" /> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  // Each said by itself: on an iPhone the sheet's own `flexGrow` stands over a `flex`.
  rows: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  pick: { flex: 1, minHeight: 0, flexDirection: "row", borderTopWidth: 1 },
  none: { padding: 14 },
  sources: { flexGrow: 0, flexShrink: 0, borderRightWidth: 1 },
  side: { paddingVertical: 8, paddingHorizontal: 6 },
  offers: { paddingVertical: 8, paddingHorizontal: 7 },
  found: { paddingVertical: 10, paddingHorizontal: 9 },
  over: { marginTop: -4, marginBottom: 8, paddingHorizontal: 4 },
  from: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 13 },
  offer: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 60, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 15 },
});
