// One thing an agent made, whole, over whatever it was opened from: what it is called and what can be done with it, the
// frame that holds it, and what failed in it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageView, type Page } from "../../../modules/filament-transport";
import { failureLine, type Failure } from "../../../../src/ui/harness/lib/visuals.js";
import { Link } from "../../chat/parts";
import { useLists } from "../../chats/desk";
import type { Tone } from "../../look/colors";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import { Arc, Tile } from "../../look/Mark";
import type { IconName } from "../../look/shapes";
import { Words } from "../../look/Words";
import { EDGE, useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../../parts/Menu";
import { useToast } from "../../parts/Toast";
import { heard, linkTo } from "./frame";
import { share } from "./share";

/** A page that says nothing for this long after it was given its address is not there. */
const LATE_MS = 15_000;
/** A page that is over this soon after it was asked for is not asked for without end. */
export const AGAIN_MS = 20_000;
/** The most failures of one page that are kept. */
const MOST = 50;

export type ShownProps = {
  thing: "artifact" | "visual"; machine: string; title: string; sub: string; icon: IconName; tone: Tone;
  page: Page | null;
  /** Why there is none. */
  why: string;
  items: () => MenuItem[];
  /** Said over it: that it is an old version, or how its machine stands. */
  band?: ReactNode;
  foot: ReactNode;
  /** What the page is told of how the app looks, as that changes. */
  look?: string;
  onAgain: () => void;
  onAway: (why: "ended" | "trust" | "cut") => void;
  /** What its page asks the person to ask; null where this phone writes nothing there. */
  onAsk: ((words: string) => void) | null;
};

export function Shown({ thing, machine, title, sub, icon, tone, page, why, items, band, foot, look, onAgain, onAway, onAsk }: ShownProps) {
  const c = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const { acts } = useLists();
  const { close } = useDeep();
  const menu = useMenu();
  const say = useToast();
  const more = useRef<View>(null);
  const view = useRef<{ tell(words: string): Promise<void> }>(null);
  const [now, setNow] = useState({ page, here: false, late: false, failed: [] as Failure[] });
  if (now.page !== page) setNow({ page, here: false, late: false, failed: [] });
  useEffect(() => {
    if (!page || now.here) return;
    const late = setTimeout(() => setNow((was) => ({ ...was, late: !was.here })), LATE_MS);
    return () => clearTimeout(late);
  }, [page, now.here]);
  useEffect(() => { if (look) void view.current?.tell(look).catch(() => {}); }, [look]);

  const leads = (link: string) => {
    const to = linkTo(link, page?.from);
    if (!to) say("Only a link to a site or to an artifact opens");
    else if ("artifact" in to) acts.artifact(machine, to.artifact);
    else void Linking.openURL(to.web).catch(() => {});
  };
  const said = (words: string) => {
    const one = heard(words);
    if (!one) return;
    if ("here" in one) setNow((was) => ({ ...was, here: true }));
    else if ("failed" in one) setNow((was) => (was.failed.length < MOST ? { ...was, failed: [...was.failed, one.failed] } : was));
    else if ("link" in one) leads(one.link);
    else if ("act" in one) say("Its buttons run from its project’s Space on the computer");
    else if (onAsk) onAsk(one.ask);
    else say("This phone only looks here");
  };
  const handed = (file: string) => void (file ? share({ uri: file }, say) : Promise.reject(new Error())).catch(() => say("The file it made could not be handed over"));
  const not = why || (now.late && !now.here ? "It did not open." : "");
  const failed = failureLine(title, now.failed, { thing, own: page?.from });
  return (
    <View testID="shown" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <Tile icon={icon} tone={tone} size={30} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={16} weight={600} line={21} numberOfLines={1}>{title}</Words>
          {sub ? <Words size={12.5} tone="l2" line={17} numberOfLines={1}>{sub}</Words> : null}
        </View>
        <Round ref={more} icon="ellipsis" label="More" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={items()} /> })} />
      </View>
      {band}
      <View style={styles.fill}>
        {page && PageView && !why ? (
          <PageView
            ref={view}
            testID="page-view"
            accessibilityLabel={title}
            style={styles.fill}
            page={page}
            onSaid={(e) => said(e.nativeEvent.words)}
            onLink={(e) => leads(e.nativeEvent.url)}
            onAway={(e) => onAway(e.nativeEvent.why)}
            onFile={(e) => handed(e.nativeEvent.file)}
          />
        ) : null}
        {not || !now.here ? (
          <View style={[styles.over, { backgroundColor: c.bg }]} accessibilityLiveRegion="polite">
            {not ? <><Words tone="l2" line={22} style={styles.middle}>{not}</Words><Button small icon="rotateCcw" onPress={onAgain}>Try again</Button></>
              : <><Arc size={22} color={c.l3} /><Words size={14} tone="l3">{`Opening ${title}…`}</Words></>}
          </View>
        ) : null}
        <View style={styles.edge} />
      </View>
      {failed && now.here ? (
        <View style={[styles.failed, { borderTopColor: c.hair }]}>
          <Icon name="warning" size={16} color={c.needs} />
          <Words size={13} line={18} tone="l2" numberOfLines={3} style={styles.fill}>{failed.line}</Words>
          {onAsk ? <Link onPress={() => onAsk(failed.tell)}>Tell the agent</Link> : null}
        </View>
      ) : null}
      <View style={[styles.foot, { paddingBottom: Math.max(bottom, 12), borderTopColor: c.hair }]}>{foot}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14, paddingBottom: 8, borderBottomWidth: 1 },
  fill: { flex: 1, minWidth: 0 },
  over: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
  middle: { textAlign: "center" },
  // What a swipe back begins on: the web view under it would take the finger for its own.
  edge: { position: "absolute", left: 0, top: 0, bottom: 0, width: EDGE },
  failed: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: 1 },
  foot: { flexDirection: "row", gap: 9, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1 },
});
