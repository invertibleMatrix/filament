import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useColors, useLook } from "../look/Look";
import { face } from "../look/Words";
import { Foot } from "../acts/sheets";
import { Button } from "../parts/Button";
import { Note, Well } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";

/** What was written so far, by what it answers: an answer that came to nothing, or a sheet let go of, loses no words. */
const written = new Map<string, string>();

/** An answer in the person's own words. `of`: what it answers, by its id; `sub`: in words. */
export function WordsSheet({ of, title, sub, label, yes, onSay }: { of: string; title: string; sub: string; label: string; yes: string; onSay: (words: string) => void }) {
  const c = useColors();
  const { dark } = useLook();
  const { close } = useSheet();
  const [words, setWords] = useState(() => written.get(of) ?? "");
  const write = (now: string) => {
    written.set(of, now);
    setWords(now);
  };
  const said = words.trim();
  return (
    <Sheet title={title}>
      <SheetScroll>
        <Note>{sub.length > 400 ? `${sub.slice(0, 400)}…` : sub}</Note>
        <View style={styles.gap} />
        <Well>
          <TextInput
            value={words}
            onChangeText={write}
            accessibilityLabel={label}
            placeholder={label}
            placeholderTextColor={c.l3}
            selectionColor={c.blue}
            keyboardAppearance={dark ? "dark" : "light"}
            multiline
            autoFocus
            scrollEnabled
            style={[face(), styles.words, { color: c.l1 }]}
          />
        </Well>
        <Foot>
          <Button grow onPress={() => close()}>Cancel</Button>
          <Button grow main disabled={!said} onPress={() => { close(); onSay(said); }}>{yes}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { height: 8 },
  words: { minHeight: 96, maxHeight: 190, paddingVertical: 12, paddingHorizontal: 13, fontSize: 16, lineHeight: 23, textAlignVertical: "top" },
});
