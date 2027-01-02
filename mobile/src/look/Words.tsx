import type { Ref } from "react";
import { Text, type HostInstance, type TextProps, type TextStyle } from "react-native";
import { useStop } from "../move/reader";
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

export type WordsProps = TextProps & { size?: number; weight?: Weight; tone?: Tone; color?: string; code?: boolean; line?: number; ref?: Ref<HostInstance> };

/** Words in the app's font. `lines={1}` cuts with an ellipsis, as RN's own Text does. */
export function Words(props: WordsProps) {
  return props.accessibilityRole === "header" ? <Heading {...props} /> : <Plain {...props} />;
}

/** The name of a page or of a part of it: a screen reader may begin there. */
function Heading({ ref, ...props }: WordsProps) {
  return <Plain {...props} ref={useStop(true, ref).ref} />;
}

function Plain({ size = 15.5, weight = 400, tone = "l1", color, code, line, style, ...rest }: WordsProps) {
  const c = useColors();
  return (
    <Text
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
