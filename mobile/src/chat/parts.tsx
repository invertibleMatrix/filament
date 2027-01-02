// Small things the rows of a chat are made of.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { type Colors, soft, type Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { Sideways } from "../move/Sideways";
import { Press } from "../parts/Press";
import { useUnfolded } from "./here";

/** What an icon stands on beside a row's words. */
export function Dot({ icon, tone = "gray", children }: { icon?: IconName; tone?: Tone; children?: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.dot, { backgroundColor: soft(c[tone], 0.16) }]}>
      {children ?? (icon ? <Icon name={icon} size={13} color={c[tone]} stroke={2.3} /> : null)}
    </View>
  );
}

/** A card that something opens to, or that stands by itself. */
export function Card({ children, tight }: { children: ReactNode; tight?: boolean }) {
  const c = useColors();
  return <View style={[styles.card, tight ? styles.tight : null, { backgroundColor: c.code, borderColor: c.hair }]}>{children}</View>;
}

export function Chevron({ open, size = 15 }: { open: boolean; size?: number }) {
  const c = useColors();
  return <View style={open ? styles.down : null}><Icon name="chevronRight" size={size} color={c.l3} /></View>;
}

/** A press that is words alone. */
export const Link = ({ children, onPress, label }: { children: string; onPress: () => void; label?: string }) => (
  <Press sinks slop={8} lit="transparent" label={label} onPress={onPress} style={styles.link}><Words size={13.5} weight={600} tone="blue">{children}</Words></Press>
);

/** Past this many characters a text is cut before it is laid out: its lines alone would not tell how much there is. */
const PER_LINE = 90;
/** The first lines of a text, or its last: the rest is cut before it is drawn. */
export function headOf(text: string, lines: number, tail = false): { text: string; whole: boolean } {
  const all = text.split("\n");
  const some = (all.length <= lines ? all : tail ? all.slice(-lines) : all.slice(0, lines)).join("\n");
  const most = lines * PER_LINE;
  const cut = some.length <= most ? some : tail ? some.slice(-most) : some.slice(0, most);
  return { text: cut, whole: cut.length === text.length };
}

const LINES = 14;
/**
 * What a tool was given or answered, as it came: its first lines, or its last (`tail`), and all of it on a press.
 * `id`: what it is of.
 */
export function Code({ id, text, bad, tail, lead, tone = "l1" }: {
  id: string; text: string; bad?: boolean; tail?: boolean; lead?: string; tone?: keyof Colors;
}) {
  const [all, showAll] = useUnfolded(`${id} whole`);
  const head = headOf(text, LINES, tail);
  const lines = text.split("\n").length;
  return (
    <View style={styles.code}>
      <Words code selectable size={12.5} line={18.5} tone={bad ? "err" : tone}>
        {lead ? <Words code size={12.5} tone="l3">{lead}</Words> : null}
        {all ? text : head.text}
      </Words>
      {!head.whole && !all ? <Link onPress={showAll}>{lines > LINES ? `Show all ${lines.toLocaleString("en-US")} lines` : "Show all of it"}</Link> : null}
    </View>
  );
}

/** How many of a patch's lines are drawn at first, and at most. */
const PATCH_LINES = 24;
const PATCH_MOST = 600;
/** A file's change, a line each: taken out, put in, or as it was. */
export function Patch({ id, patch }: { id: string; patch: string }) {
  const [all, showAll] = useUnfolded(`${id} whole`);
  const lines = patchLines(patch);
  const shown = lines.slice(0, all ? PATCH_MOST : PATCH_LINES);
  return (
    <View style={styles.patch}>
      <PatchLines lines={shown} />
      {lines.length > shown.length ? (
        <View style={styles.under}>
          {all ? <Words size={13} tone="l3">{`${(lines.length - shown.length).toLocaleString("en-US")} more lines, on its computer`}</Words> : <Link onPress={showAll}>{`Show all ${lines.length.toLocaleString("en-US")} lines`}</Link>}
        </View>
      ) : null}
    </View>
  );
}
/** A line of a change, for one who does not see its color. */
export const lineSays = (sign: string, text: string) => (sign === "+" ? `added: ${text}` : sign === "-" ? `removed: ${text}` : sign === "@" ? "lines left out" : text || "an empty line");
export function PatchLines({ lines }: { lines: ReturnType<typeof patchLines> }) {
  const c = useColors();
  const ground = { "+": soft(c.green, 0.13), "-": soft(c.red, 0.13), "@": "transparent", " ": "transparent" };
  const ink = { "+": c.green, "-": c.red, "@": c.l3, " ": c.l3 };
  return (
    <Sideways inside={styles.wide}>
      <View style={styles.wide}>
        {lines.map(({ sign, text }, i) => (
          <View key={i} accessible accessibilityLabel={lineSays(sign, text)} style={[styles.line, { backgroundColor: ground[sign] }]}>
            <Words code size={12} line={18} color={ink[sign]} style={styles.sign}>{sign === "@" ? "" : sign}</Words>
            <Words code size={12} line={18} tone={sign === "@" ? "l3" : sign === " " ? "l2" : "l1"}>{text || " "}</Words>
          </View>
        ))}
      </View>
    </Sideways>
  );
}
/** A patch's lines without the file's own head; where it leaves lines out, one that says so. */
export function patchLines(patch: string): { sign: "+" | "-" | "@" | " "; text: string }[] {
  const all = patch.replace(/\n$/, "").split("\n");
  const first = all.findIndex((line) => line.startsWith("@@"));
  return all.slice(Math.max(0, first)).flatMap((line, i): ReturnType<typeof patchLines> => {
    if (line.startsWith("@@")) return i ? [{ sign: "@", text: "⋯" }] : [];
    if (line.startsWith("\\")) return [];
    return [{ sign: line[0] === "+" || line[0] === "-" ? line[0] : " ", text: line.slice(1, 401) }];
  });
}

/** Words whose `code` and **bold** are drawn. */
export function Marked({ text, size = 14 }: { text: string; size?: number }) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((piece, i) =>
    piece.startsWith("`") && piece.length > 2 ? <Words key={i} code size={size - 1}>{piece.slice(1, -1)}</Words>
      : piece.startsWith("**") && piece.length > 4 ? <Words key={i} size={size} weight={600}>{piece.slice(2, -2)}</Words>
        : piece);
}

const styles = StyleSheet.create({
  dot: { width: 22, height: 22, borderRadius: 6.5, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  card: { borderWidth: 1, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 13, gap: 9 },
  tight: { paddingVertical: 6, paddingHorizontal: 6 },
  down: { transform: [{ rotate: "90deg" }] },
  link: { alignSelf: "flex-start", paddingVertical: 3 },
  code: { gap: 4 },
  patch: { marginHorizontal: -13, gap: 4 },
  wide: { minWidth: "100%" },
  line: { flexDirection: "row", paddingHorizontal: 13 },
  sign: { width: 14 },
  under: { paddingHorizontal: 13 },
});
