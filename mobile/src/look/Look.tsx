import { createContext, use, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { type Colors, dark, light } from "./colors";

export type Look = { c: Colors; dark: boolean };

const looks: { dark: Look; light: Look } = { dark: { c: dark, dark: true }, light: { c: light, dark: false } };
const Current = createContext<Look>(looks.dark);

/** Dark or light as the phone is, unless `theme` says which. */
export function LookProvider({ theme, children }: { theme?: "dark" | "light"; children: ReactNode }) {
  const phone = useColorScheme();
  return <Current value={looks[theme ?? (phone === "light" ? "light" : "dark")]}>{children}</Current>;
}

export const useLook = () => use(Current);
export const useColors = () => use(Current).c;
