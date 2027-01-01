// The phone's own keyboard, writing in the page on the other machine. What is written stands in a field nobody sees, so
// the keyboard puts words right as it does anywhere, and the page is told what changed. Over it are the keys it has not.
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ScrollView, StyleSheet, TextInput, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import type { IconName } from "../../look/shapes";
import { Words } from "../../look/Words";
import { Press } from "../../parts/Press";
import { useStore } from "../../store/store";
import type { Browser } from "./browser";
import { keyboardOf, keyPress, textIn, typed } from "./keys";

/** How high the row of keys is. */
export const ROW = 48;
const KEYS: readonly { key: string; label: string; icon?: IconName }[] = [
  { key: "Escape", label: "esc" }, { key: "Tab", label: "tab" }, { key: "Left", label: "Left", icon: "arrowLeft" }, { key: "Up", label: "Up", icon: "arrowUp" },
  { key: "Down", label: "Down", icon: "arrowDown" }, { key: "Right", label: "Right", icon: "arrowRight" }, { key: "Enter", label: "return" },
];
/** How long after the field was emptied a letter may still come with what stood in it. */
const LATE_MS = 400;
export type Keyboard = { /** Up by the person's own press: it stays until they put it away. */ toggle: () => void };

export function Typing({ browser, onUp, ref }: { browser: Browser; onUp: (up: boolean) => void; ref: Ref<Keyboard> }) {
  const c = useColors();
  const field = useStore(browser.now, ({ field }) => field);
  const input = useRef<TextInputInstance>(null);
  const [up, setUp] = useState(false);
  const own = useRef(false);
  /** What stands in the field nobody sees. */
  const stands = useRef("");
  /** What stood there as it was emptied, and when: a letter on its way then keeps it there. */
  const emptied = useRef({ text: "", at: 0 });
  const empty = useCallback(() => {
    if (stands.current) emptied.current = { text: stands.current, at: Date.now() };
    stands.current = "";
    input.current?.clear();
  }, []);
  // The page says after each press, and each key that may move on, what takes writing now: another field begins with nothing behind it.
  useEffect(() => {
    if (!field.n) return;
    empty();
    if (field.kind) input.current?.focus();
    else if (!own.current) input.current?.blur();
  }, [empty, field]);
  useImperativeHandle(ref, () => ({
    toggle() {
      own.current = !input.current?.isFocused();
      if (!own.current) return input.current?.blur();
      empty();
      input.current?.focus();
    },
  }), [empty]);
  const key = (name: string) => {
    browser.write(keyPress(name));
    empty();
  };
  const paste = async () => {
    browser.write(textIn(await Clipboard.getStringAsync()));
    empty();
  };
  const { height } = useReanimatedKeyboardAnimation();
  const rides = useAnimatedStyle(() => ({ transform: [{ translateY: height.value }] }));
  const secret = field.kind === "password";
  return (
    <>
      <TextInput
        ref={input}
        testID="browser-typed"
        accessibilityLabel="What you write goes into the page"
        style={styles.unseen}
        keyboardType={keyboardOf(field.kind)}
        secureTextEntry={secret}
        textContentType={secret ? "password" : "none"}
        autoCapitalize={field.kind === "text" || field.kind === "lines" ? "sentences" : "none"}
        autoCorrect={field.kind === "text" || field.kind === "lines"}
        submitBehavior="submit"
        caretHidden
        onFocus={() => { setUp(true); onUp(true); }}
        onBlur={() => { own.current = false; setUp(false); onUp(false); }}
        onChangeText={(text) => {
          const { text: stood, at } = emptied.current;
          const was = stood && Date.now() - at < LATE_MS && text.length > stood.length && text.startsWith(stood) ? stood : stands.current;
          emptied.current = { text: "", at: 0 };
          stands.current = text;
          // What the page was not told is not there to be taken back.
          if (!browser.write(typed(was, text))) empty();
        }}
        // Nothing stands here to take back: what stands in the page is.
        onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === "Backspace" && !stands.current) browser.write(keyPress("Backspace")); }}
        onSubmitEditing={() => key("Enter")}
      />
      {up ? (
        <Animated.View style={[styles.row, { backgroundColor: c.bar, borderTopColor: c.hair }, rides]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.keys}>
            {KEYS.map(({ key: name, label, icon }) => (
              <Press key={name} sinks label={label} onPress={() => key(name)} style={[styles.key, { backgroundColor: c.ctl2 }]}>
                {icon ? <Icon name={icon} size={17} color={c.l1} /> : <Words size={14} weight={500}>{label}</Words>}
              </Press>
            ))}
            <Press sinks label="Paste" onPress={() => void paste()} style={[styles.key, { backgroundColor: c.ctl2 }]}><Words size={14} weight={500}>paste</Words></Press>
          </ScrollView>
          <Press sinks label="Put the keyboard away" onPress={() => input.current?.blur()} style={styles.done}><Words size={15} weight={600} tone="blue">Done</Words></Press>
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  unseen: { position: "absolute", left: 0, bottom: 0, width: 1, height: 1, opacity: 0 },
  row: { position: "absolute", left: 0, right: 0, bottom: 0, height: ROW, flexDirection: "row", alignItems: "center", borderTopWidth: 1 },
  keys: { gap: 6, paddingHorizontal: 10, alignItems: "center" },
  key: { minWidth: 42, height: 36, paddingHorizontal: 11, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  done: { height: ROW, paddingHorizontal: 14, justifyContent: "center" },
});
