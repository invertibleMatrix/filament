// What a phone adds to a message: what it sees, has and hears, then what the desktop's box offers by a sign.
import { StyleSheet, View } from "react-native";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import type { Tone } from "../look/colors";
import { Words } from "../look/Words";
import { Item, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Sign } from "./typed";

export type Gives = "camera" | "photos" | "files" | "speak";
const GIVES: readonly [Gives, string, IconName, Tone][] = [["camera", "Camera", "camera", "blue"], ["photos", "Photos", "image", "green"], ["files", "Files", "paperclip", "orange"], ["speak", "Speak", "mic", "pink"]];
const SIGNS: readonly [Sign, string, string, IconName, Tone][] = [
  ["@", "Agents, files and chats", "Tag one with @", "atSign", "purple"],
  ["/", "Commands", "/plan, /compact, /btw and the rest", "squareSlash", "gray"],
  ["$", "Skills", "Load one with $", "wandSparkles", "pink"],
  ["#", "Past chats", "Tag one with #", "messageSquare", "indigo"],
];

export function AddSheet({ plan, onGive, onSign, onPlan }: { /** The message asks for a plan first. */ plan: boolean; onGive: (what: Gives) => void; onSign: (sign: Sign) => void; onPlan: (on: boolean) => void }) {
  const c = useColors();
  const { close } = useSheet();
  return (
    <Sheet title="Add to the message">
      <SheetScroll>
        <View style={styles.gives}>
          {GIVES.map(([what, name, icon, tone]) => (
            <Press key={what} sinks label={name} onPress={() => { close(); onGive(what); }} style={[styles.give, { backgroundColor: c.card }]}>
              <Icon name={icon} size={24} color={c[tone]} />
              <Words size={13.5} weight={500} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Words>
            </Press>
          ))}
        </View>
        <Well>
          {SIGNS.map(([sign, title, sub, icon, tone]) => <Item key={sign} title={title} sub={sub} lead={<Tile icon={icon} tone={tone} size={30} />} goes onPress={() => { close(); onSign(sign); }} />)}
        </Well>
        <View style={styles.gap} />
        <Well><Item title="Plan first" sub="It plans, and waits for your yes" lead={<Tile icon="listTodo" tone="blue" size={30} />} on={plan} onPress={() => onPlan(!plan)} /></Well>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gives: { flexDirection: "row", gap: 9, marginBottom: 12 },
  give: { flex: 1, minWidth: 0, minHeight: 78, borderRadius: 18, alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 4 },
  gap: { height: 12 },
});
