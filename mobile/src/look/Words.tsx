import { useContext, type ReactNode, type Ref } from "react";
import { Text, type HostInstance, type TextProps, type TextStyle, unstable_TextAncestorContext as Inside } from "react-native";
import { useSays, useStop } from "../move/reader";
import type { Colors } from "./colors";
import { useColors } from "./Look";

export type Weight = 400 | 500 | 600 | 700;
type Tone = { [K in keyof Colors]: K }[keyof Colors];

const FACES: Record<Weight, string> = { 400: "Inter-Regular", 500: "Inter-Medium", 600: "Inter-SemiBold", 700: "Inter-Bold" };

/** The font of a weight. Each weight is a file of its own, so no `fontWeight` goes beside it. */
export const face = (weight: Weight = 400): TextStyle => ({ fontFamily: FACES[weight], includeFontPadding: false });
export const mono = (weight: 400 | 600 = 400): TextStyle =>
  ({ fontFamily: weight === 600 ? "JetBrainsMono-SemiBold" : "JetBrainsMono-Regular", includeFontPadding: false });
/** Digits of one width, for what counts while it is looked at. */
export const digits: TextStyle = { fontVariant: ["tabular-nums"] };

/** How far letters grow with the phone's own text size: large ones less, as iOS grows its titles, so that a word still fits its line. */
export const grows = (size: number) => Math.min(2.6, 0.9 + 28 / size);

export type WordsProps = TextProps & { size?: number; weight?: Weight; tone?: Tone; color?: string; code?: boolean; line?: number; /** News: a screen reader reads it out as it comes, wherever it is. */ says?: boolean; ref?: Ref<HostInstance> };

/** Words in the app's font. `lines={1}` cuts with an ellipsis, as RN's own Text does. */
export function Words({ says, ...props }: WordsProps) {
  if (says) return <><Aloud words={lettersOf(props.children)} /><Words {...props} /></>;
  return props.accessibilityRole === "header" ? <Heading {...props} /> : <Plain {...props} />;
}

function Aloud({ words }: { words: string }) {
  useSays(words);
  return null;
}
/** What is written in them, where some of it is drawn apart. */
function lettersOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(lettersOf).join("");
  if (node && typeof node === "object" && "props" in node) return lettersOf((node.props as { children?: ReactNode }).children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

/** The name of a page or of a part of it: a screen reader may begin there. */
function Heading({ ref, ...props }: WordsProps) {
  return <Plain {...props} ref={useStop(true, ref).ref} />;
}

function Plain({ size = 15.5, weight = 400, tone = "l1", color, code, line, style, ...rest }: WordsProps) {
  const c = useColors();
  // Words inside others grow as those do.
  const inside = useContext(Inside);
  return (
    <Text
      maxFontSizeMultiplier={inside ? undefined : grows(size)}
      {...rest}
      style={[
        code ? mono(weight >= 600 ? 600 : 400) : face(weight),
        { fontSize: size, color: color ?? c[tone], letterSpacing: code ? 0 : size * -0.011 },
        line ? { lineHeight: line } : null,
        style,
      ]}
    />
  );
}
