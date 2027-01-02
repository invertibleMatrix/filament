import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Platform, useColorScheme } from "react-native";
import { clearer, type Colors, dark, light } from "./colors";

export type Look = { c: Colors; dark: boolean };

const looks = {
  dark: { c: dark, dark: true }, light: { c: light, dark: false },
  clearDark: { c: clearer.dark, dark: true }, clearLight: { c: clearer.light, dark: false },
} satisfies Record<string, Look>;
const Current = createContext<Look>(looks.dark);

/** Whether the phone is asked for more contrast: Increase Contrast on iOS, high contrast text on Android. */
function useClear() {
  const [clear, setClear] = useState(false);
  useEffect(() => {
    let there = true;
    const ios = Platform.OS === "ios";
    void (ios ? AccessibilityInfo.isDarkerSystemColorsEnabled() : AccessibilityInfo.isHighTextContrastEnabled()).then((on) => { if (there) setClear(on); });
    const told = AccessibilityInfo.addEventListener(ios ? "darkerSystemColorsChanged" : "highTextContrastChanged", setClear);
    return () => {
      there = false;
      told.remove();
    };
  }, []);
  return clear;
}

/** Dark or light as the phone is, unless `theme` says which. */
export function LookProvider({ theme, children }: { theme?: "dark" | "light"; children: ReactNode }) {
  const phone = useColorScheme();
  const clear = useClear();
  const as = theme ?? (phone === "light" ? "light" : "dark");
  return <Current value={clear ? looks[as === "light" ? "clearLight" : "clearDark"] : looks[as]}>{children}</Current>;
}

export const useLook = () => use(Current);
export const useColors = () => use(Current).c;
