// Rows on a card, as sheets and settings have them, and the small things that stand between them.
import { Children, Fragment, type ReactNode, type Ref } from "react";
import { StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { Icon } from "../look/Icon";
import { useColors, useLook } from "../look/Look";
import type { IconName } from "../look/shapes";
import { digits, face, Words } from "../look/Words";
import { Press } from "./Press";
import { Toggle } from "./Toggle";

/** What a group is called, over it. `end`: how many, or what is chosen. */
export function Label({ children, end, first }: { children: string; end?: string; first?: boolean }) {
  return (
    <View style={[styles.label, first ? styles.first : null]}>
      <Words accessibilityRole="header" size={13} weight={600} tone="l3">{children}</Words>
      {end ? <Words size={13} weight={600} style={digits}>{end}</Words> : null}
    </View>
  );
}

/** A card of rows, a hairline between them. */
export function Well({ children }: { children: ReactNode }) {
  const { c, dark } = useLook();
  return (
    <View style={[styles.well, { backgroundColor: c.card }, dark ? null : { boxShadow: `0 0 0 1px ${c.hair}` }]}>
      {Children.toArray(children).map((row, i) => (
        <Fragment key={i}>
          {i ? <View style={[styles.line, { backgroundColor: c.hair }]} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

type ItemProps = {
  title: string; /** One that is not words alone needs `label`. */ sub?: ReactNode; lead?: ReactNode; end?: ReactNode; onPress?: () => void; onHold?: () => void; label?: string;
  /** Chosen of several: a check. `on`: a switch. `goes`: it opens something. */
  picked?: boolean; on?: boolean; goes?: boolean; value?: string; code?: boolean;
  ref?: Ref<View>;
};
/** With nothing to press it is read as it stands; a choice that cannot be made now is one all the same. What stands at the `end` of one that can be pressed is beside it: a button there is its own. */
export function Item({ title, sub, lead, end, onPress, onHold, label, picked, on, goes, value, code, ref }: ItemProps) {
  const c = useColors();
  const presses = !!(onPress || onHold);
  const chosen = picked !== undefined || on !== undefined;
  const row = (
    <Press
      ref={ref}
      disabled={!onPress && chosen}
      onPress={onPress}
      onHold={onHold}
      label={!presses && end ? undefined : label ?? [title, typeof sub === "string" ? sub : "", value].filter(Boolean).join(", ")}
      role={on !== undefined ? "switch" : undefined}
      state={on !== undefined ? { checked: on } : picked !== undefined ? { selected: picked } : undefined}
      style={[styles.item, presses && end ? styles.fill : null]}
    >
      {lead}
      <View style={styles.fill}>
        <Words weight={500}>{title}</Words>
        {sub ? <Words size={13} tone="l2" line={18} code={code}>{sub}</Words> : null}
      </View>
      {value ? <Words size={14} tone="l2" style={digits}>{value}</Words> : null}
      {presses ? null : end}
      {on !== undefined ? <Toggle on={on} /> : null}
      {picked ? <Icon name="check" size={20} color={c.blue} /> : null}
      {goes ? <Icon name="chevronRight" size={16} color={c.l3} /> : null}
    </Press>
  );
  return presses && end ? <View style={styles.beside}>{row}<View style={styles.end}>{end}</View></View> : row;
}

/** `says`: it is news. */
export const Note = ({ children, says }: { children: ReactNode; says?: boolean }) => <Words says={says} size={13} tone="l2" line={19} style={styles.note}>{children}</Words>;

/** Why something came to nothing, in the sheet it was asked in. */
export const Wrong = ({ words }: { words: string }) => <Words says size={13} tone="err" line={19} style={styles.note}>{words}</Words>;

/** One of a few, side by side. */
export function Segments<T extends string | number>({ options, value, onPick, label }: { options: readonly { id: T; label: string; /** It cannot be chosen now. */ disabled?: boolean }[]; value: T; onPick: (id: T) => void; label: string }) {
  const { c, dark } = useLook();
  return (
    <View accessibilityLabel={label} style={[styles.segments, { backgroundColor: c.ctl }]}>
      {options.map((option) => {
        const on = option.id === value;
        return (
          <Press key={option.id} state={{ selected: on }} disabled={option.disabled} onPress={() => onPick(option.id)} lit="transparent" style={[styles.segment, option.disabled ? styles.off : null, on ? { backgroundColor: dark ? c.ctl2 : "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.2)" } : null]}>
            <Words size={14.5} weight={600} numberOfLines={1} maxFontSizeMultiplier={1.25} adjustsFontSizeToFit minimumFontScale={0.75} tone={on ? "l1" : "l2"}>{option.label}</Words>
          </Press>
        );
      })}
    </View>
  );
}

/** A line to search or to write in. */
export function Field({ icon = "search", value, onChange, placeholder, autoFocus, onDone, style }: {
  icon?: IconName; value: string; onChange: (words: string) => void; placeholder: string; autoFocus?: boolean; onDone?: () => void; style?: StyleProp<ViewStyle>;
}) {
  const { c, dark } = useLook();
  return (
    <View style={[styles.field, { backgroundColor: c.ctl }, style]}>
      <Icon name={icon} size={18} color={c.l3} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={c.l3}
        selectionColor={c.blue}
        keyboardAppearance={dark ? "dark" : "light"}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        maxFontSizeMultiplier={1.4}
        onSubmitEditing={onDone}
        style={[face(), styles.input, { color: c.l1 }]}
      />
      {value ? <Press label="Clear" sinks slop={8} lit="transparent" onPress={() => onChange("")}><Icon name="x" size={16} color={c.l3} /></Press> : null}
    </View>
  );
}

/** A line of a card to write on, what it is for over it. `plain`: an address, a code: nothing for the keyboard to better. */
export function Line({ label, value, onChange, onDone, placeholder, autoFocus, selected, plain, url, capitals, most }: {
  label: string; value: string; onChange: (words: string) => void; onDone?: () => void; placeholder?: string; autoFocus?: boolean;
  /** All of it is chosen as it opens: the first letter written replaces it. */
  selected?: boolean; plain?: boolean; url?: boolean; capitals?: boolean; most?: number;
}) {
  const { c, dark } = useLook();
  return (
    <View style={styles.write}>
      <Words size={13} tone="l2">{label}</Words>
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onDone}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={c.l3}
        autoFocus={autoFocus}
        selectTextOnFocus={selected}
        maxLength={most}
        autoCorrect={!plain}
        autoCapitalize={capitals ? "characters" : plain ? "none" : "sentences"}
        inputMode={url ? "url" : "text"}
        returnKeyType={onDone ? (plain ? "go" : "done") : "next"}
        selectionColor={c.blue}
        keyboardAppearance={dark ? "dark" : "light"}
        style={[face(500), styles.written, { color: c.l1 }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  write: { minHeight: 58, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 13 },
  written: { padding: 0, minHeight: 26, fontSize: 16.5 },
  label: { flexDirection: "row", justifyContent: "space-between", paddingTop: 14, paddingHorizontal: 6, paddingBottom: 7 },
  first: { paddingTop: 2 },
  well: { borderRadius: 18, overflow: "hidden" },
  line: { height: 1, marginLeft: 13 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 9, paddingHorizontal: 13 },
  beside: { flexDirection: "row", alignItems: "center" },
  end: { paddingRight: 13 },
  fill: { flex: 1, minWidth: 0 },
  note: { paddingTop: 9, paddingHorizontal: 6 },
  segments: { flexDirection: "row", padding: 3, borderRadius: 15 },
  off: { opacity: 0.45 },
  segment: { flex: 1, minHeight: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, height: 44, marginHorizontal: 14, marginBottom: 10, paddingHorizontal: 14, borderRadius: 16 },
  input: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: 15.5 },
});
