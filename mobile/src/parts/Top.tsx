import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";

/** What the top bar covers under the phone's own edge: what scrolls behind it starts this much lower. */
export const TOP_ROOM = 58;

/** The bar over the head of a page. What scrolls under it fades out before it. */
export function Top({ children, over }: { children: ReactNode; over?: string }) {
  const c = useColors();
  const { top } = useSafeAreaInsets();
  const back = over ?? c.bg;
  return (
    <View pointerEvents="box-none" style={[styles.top, { paddingTop: top + 4 }]}>
      <View pointerEvents="none" style={[styles.fade, { backgroundImage: `linear-gradient(180deg, ${back} 62%, ${soft(back, 0)})` }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 14, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  fade: { position: "absolute", left: 0, right: 0, top: 0, bottom: -18 },
});
