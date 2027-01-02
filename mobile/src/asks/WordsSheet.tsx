import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useColors, useLook } from "../look/Look";
import { face } from "../look/Words";
import { Foot } from "../acts/sheets";
import { Button } from "../parts/Button";
import { Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";

/** What was written so far, by what it answers: an answer that came to nothing, or a sheet let go of, loses no words. */
const written = new Map<string, string>();

type Given = {
  /** What it answers, by its id, and in words. */
  of: string; title: string; sub: string; label: string; hint?: string; yes: string; onSay: (words: string) => void;
  /** What stands there already. `may`: it may be left empty. */
  was?: string; may?: boolean;
  /** Why these words are no answer, "" where they are. */
  check?: (words: string) => string;
  /** Not to be read over a shoulder, and kept nowhere here. */
  hides?: boolean;
  counts?: boolean;
};
/** An answer in the person's own words. */
export function WordsSheet({ of, title, sub, label, hint = label, yes, onSay, was = "", may, check, hides, counts }: Given) {
  const c = useColors();
  const { dark } = useLook();
  const { close } = useSheet();
  const [words, setWords] = useState(() => was || (written.get(of) ?? ""));
  const write = (now: string) => {
    if (!hides) written.set(of, now);
    setWords(now);
  };
  const said = words.trim();
  const wrong = said ? check?.(said) : "";
  const one = hides || counts;
  const send = () => {
    if (wrong || (!said && !may)) return;
    close();
    onSay(said);
  };
  return (
    <Sheet title={title}>
      <SheetScroll>
        {sub && sub !== title ? <Note>{sub.length > 400 ? `${sub.slice(0, 400)}…` : sub}</Note> : null}
        <View style={styles.gap} />
        <Well>
          <TextInput
            value={words}
            onChangeText={write}
            onSubmitEditing={one ? send : undefined}
            accessibilityLabel={label}
            placeholder={hint}
            placeholderTextColor={c.l3}
            selectionColor={c.blue}
            keyboardAppearance={dark ? "dark" : "light"}
            multiline={!one}
            secureTextEntry={hides}
            autoCorrect={!one}
            autoCapitalize={one ? "none" : "sentences"}
            inputMode={counts ? "decimal" : "text"}
            autoFocus
            scrollEnabled
            style={[face(), one ? styles.line : styles.words, { color: c.l1 }]}
          />
        </Well>
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          <Button grow onPress={() => close()}>Cancel</Button>
          <Button grow main disabled={!!wrong || (!said && !may)} onPress={send}>{yes}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { height: 8 },
  words: { minHeight: 96, maxHeight: 190, paddingVertical: 12, paddingHorizontal: 13, fontSize: 16, lineHeight: 23, textAlignVertical: "top" },
  line: { minHeight: 52, paddingHorizontal: 13, fontSize: 16.5 },
});
