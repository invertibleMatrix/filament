// What lies under something else on the screen, which a screen reader is then not to read: iOS knows it by what is modal,
// Android by this alone.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useLeft } from "./reader";

/** Out of a screen reader's way while it is not in front. */
export const hiddenUnless = (here: boolean) =>
  ({ "aria-hidden": !here, accessibilityElementsHidden: !here, importantForAccessibility: here ? "auto" : "no-hide-descendants" }) as const;

/** What a page, a menu, a sheet or a picture comes to lie over. It stays one view, so that nothing in it is made anew. */
export function Under({ covered, children }: { covered: boolean; children: ReactNode }) {
  useLeft(covered);
  return <View style={styles.whole} collapsable={false} {...hiddenUnless(!covered)}>{children}</View>;
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
