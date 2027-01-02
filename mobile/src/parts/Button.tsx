import type { ReactNode, Ref } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { Press } from "./Press";

/** A round button on glass, over what scrolls. */
export function Round({ icon, label, onPress, size = 42, iconSize = 20, count, primary, style, ref }: {
  icon: IconName; label: string; onPress: () => void; size?: number; iconSize?: number; count?: number; primary?: boolean; style?: StyleProp<ViewStyle>; ref?: Ref<View>;
}) {
  const c = useColors();
  return (
    <View style={style}>
      <Press
        ref={ref}
        sinks
        label={label}
        onPress={onPress}
        lit={primary ? "rgba(0,0,0,0.12)" : undefined}
        style={[styles.round, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.glass, borderColor: c.hair, boxShadow: size > 50 ? c.lift : `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }, primary ? styles.primary : null]}
      >
        <Icon name={icon} size={iconSize} color={primary ? "#fff" : c.l1} />
      </Press>
      {count ? <View pointerEvents="none" style={styles.corner}><Count n={count} color="#fff" fill={c.blue} /></View> : null}
    </View>
  );
}

/** How many wait: dark on orange, unless told otherwise. */
export function Count({ n, color = "#1c1200", fill }: { n: number; color?: string; fill?: string }) {
  const c = useColors();
  return (
    <View style={[styles.count, { backgroundColor: fill ?? c.fill }]}>
      <Words size={11} weight={700} color={color} style={digits} maxFontSizeMultiplier={1.6}>{n > 99 ? "99+" : n}</Words>
    </View>
  );
}

/** A button with words in it. `main` is what is most likely wanted. */
export function Button({ children, icon, onPress, main, bad, grow, small, label, disabled, ref }: {
  children?: ReactNode; icon?: IconName; onPress: () => void; main?: boolean; bad?: boolean; grow?: boolean; small?: boolean; label?: string; disabled?: boolean; ref?: Ref<View>;
}) {
  const c = useColors();
  const color = main ? "#fff" : bad ? c.red : c.l1;
  return (
    <Press
      ref={ref}
      sinks
      label={label}
      disabled={disabled}
      onPress={onPress}
      lit={main ? "rgba(0,0,0,0.18)" : undefined}
      style={[styles.button, small ? styles.small : null, children ? null : styles.square, grow ? styles.grow : null, { backgroundColor: main ? c.blue : c.ctl2, opacity: disabled ? 0.45 : 1 }]}
    >
      {icon ? <Icon name={icon} size={17} color={color} /> : null}
      {children ? <Words size={small ? 13.5 : 15} weight={600} color={color} numberOfLines={1}>{children}</Words> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  round: { alignItems: "center", justifyContent: "center", borderWidth: 1 },
  primary: {
    borderWidth: 0,
    backgroundColor: "#0a84ff",
    backgroundImage: "linear-gradient(180deg, #4ba4ff, #0a84ff 58%, #0873e0)",
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35), 0 12px 28px -10px rgba(10,132,255,0.75)",
  },
  corner: { position: "absolute", top: -3, right: -3 },
  count: { minWidth: 18, minHeight: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  button: { minHeight: 42, paddingHorizontal: 16, borderRadius: 21, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  small: { minHeight: 34, paddingHorizontal: 13 },
  square: { width: 42, paddingHorizontal: 0 },
  grow: { flex: 1 },
});
