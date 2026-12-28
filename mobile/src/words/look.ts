// How an answer looks: the desktop's shapes in the app's own colors and fonts, for the view that draws it.
import type { MarkdownStyle } from "react-native-enriched-markdown";
import { type Colors, soft } from "../look/colors";
import { CHAT, NOWHERE } from "./places";

const SIZE = 15.5;
const LINE = 24;
const plain = { fontFamily: "Inter-Regular", fontSize: SIZE, lineHeight: LINE, marginTop: 0 };
const looks = new WeakMap<Colors, MarkdownStyle>();

export function lookOf(c: Colors): MarkdownStyle {
  const known = looks.get(c);
  if (known) return known;
  const body = { ...plain, color: c.l1, marginBottom: 12 };
  const heading = (fontSize: number, lineHeight: number) => ({ fontFamily: "Inter-Bold", color: c.l1, fontSize, lineHeight, marginTop: 8, marginBottom: 8 });
  const small = heading(SIZE, LINE);
  const look: MarkdownStyle = {
    paragraph: body,
    h1: heading(23, 30), h2: heading(19, 26), h3: heading(17, 24), h4: small, h5: small, h6: small,
    strong: { fontFamily: "Inter-SemiBold", fontWeight: "normal", color: c.l1 },
    em: { fontFamily: "Inter-Italic", fontStyle: "normal" },
    strikethrough: { color: c.l3 },
    link: { color: c.blue, underline: false },
    linkVariants: {
      [NOWHERE]: { color: c.l1 },
      [CHAT]: { color: c.indigo, pill: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1 }, backgroundColor: soft(c.indigo, 0.16) },
    },
    code: { fontFamily: "JetBrainsMono-Regular", fontSize: 13.5, color: c.l1, backgroundColor: c.ctl2, borderColor: "transparent" },
    codeBlock: {
      fontFamily: "JetBrainsMono-Regular", fontSize: 12.5, lineHeight: 19, color: c.l1, marginTop: 2, marginBottom: 14,
      backgroundColor: c.code, borderColor: c.hair, borderWidth: 1, borderRadius: 14, padding: 13,
      syntaxColors: {
        keyword: c.pink, operator: c.l2, punctuation: c.l2, string: c.green, number: c.orange, constant: c.orange, comment: c.l3,
        function: c.blue, type: c.teal, variable: c.l1, property: c.indigo, tag: c.pink, attribute: c.teal, embedded: c.l1,
      },
    },
    list: { ...body, bulletColor: c.l3, markerColor: c.l3, bulletSize: 5, gapWidth: 9, marginLeft: 16, itemSpacing: 5 },
    taskList: { checkedColor: c.blue, borderColor: c.hair2, checkmarkColor: "#ffffff", checkboxSize: 17, checkboxBorderRadius: 5, checkedTextColor: c.l2, checkedStrikethrough: false },
    blockquote: { ...plain, color: c.l2, marginBottom: 12, borderColor: soft(c.blue, 0.45), borderWidth: 3, gapWidth: 12, backgroundColor: "transparent" },
    thematicBreak: { color: c.hair, height: 1, marginTop: 8, marginBottom: 20 },
    table: {
      fontFamily: "Inter-Regular", fontSize: 14, lineHeight: 20, color: c.l1, marginTop: 2, marginBottom: 14,
      headerFontFamily: "Inter-SemiBold", headerTextColor: c.l2, headerBackgroundColor: c.code, rowEvenBackgroundColor: "transparent", rowOddBackgroundColor: "transparent",
      borderColor: c.hair, borderWidth: 1, borderRadius: 12, cellPaddingHorizontal: 11, cellPaddingVertical: 8,
    },
    image: { borderRadius: 14, maxHeight: 420, marginBottom: 14 },
  };
  looks.set(c, look);
  return look;
}
