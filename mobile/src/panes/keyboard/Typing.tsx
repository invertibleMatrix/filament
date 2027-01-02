// The phone's own keyboard, writing in what shows another machine: a page, a terminal. What is written stands in a field
// nobody sees, so the keyboard puts words right as it does anywhere, and only what changed is told. Over it are the keys
// it has not.
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Platform, ScrollView, StyleSheet, TextInput, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import type { IconName } from "../../look/shapes";
import { Words } from "../../look/Words";
import { Press } from "../../parts/Press";

/** How high the row of keys is. */
export const ROW = 48;
/** "Paste" puts in what the phone holds copied. */
export type RowKey = { key: string; label: string; icon?: IconName; /** It holds for the next one. */ on?: boolean };
/** The field there that takes what is written, as it is said after each press: "" for none. `n`: which press. */
export type Field = { kind: string; n: number };
export type Writes = {
  /** The field went from `was` to `is`. → whether it was told: what was not is not there to be taken back */
  typed: (was: string, is: string) => boolean;
  key: (name: string) => void;
  paste: (text: string) => void;
};
/** How long after the field was emptied a letter may still come with what stood in it. */
const LATE_MS = 400;
export type Keyboard = { /** Up by the person's own press: it stays until they put it away. */ toggle: () => void; show: () => void };

/** `always`: the row of keys stands at the foot, this much over the phone's edge, while the keyboard is down. */
export function Typing({ writes, keys, field, kind, label, testID, always, onUp, ref }: {
  writes: Writes; keys: readonly RowKey[]; field: Field; kind: "email-address" | "url" | "web-search" | "numbers-and-punctuation" | "default"; label: string; testID: string;
  always?: number; onUp: (up: boolean) => void; ref: Ref<Keyboard>;
}) {
  const c = useColors();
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
    show: () => input.current?.focus(),
  }), [empty]);
  const key = (name: string) => {
    writes.key(name);
    empty();
  };
  const paste = async () => {
    writes.paste(await Clipboard.getStringAsync());
    empty();
  };
  const { height } = useReanimatedKeyboardAnimation();
  const stays = always !== undefined;
  const rides = useAnimatedStyle(() => ({ transform: [{ translateY: Math.min(height.value, -(always ?? 0)) }] }), [always]);
  const prose = field.kind === "text" || field.kind === "lines";
  const secret = field.kind === "password";
  return (
    <>
      <TextInput
        // Android's keeps what an email or an address made of it, and a keyboard would take the password after one for plain words.
        key={Platform.OS === "android" ? kind : "one"}
        ref={input}
        testID={testID}
        accessibilityLabel={label}
        style={styles.unseen}
        keyboardType={kind}
        secureTextEntry={secret}
        textContentType={secret ? "password" : "none"}
        autoCapitalize={prose ? "sentences" : "none"}
        autoCorrect={prose}
        spellCheck={prose}
        submitBehavior="submit"
        caretHidden
        onFocus={() => { setUp(true); onUp(true); }}
        onBlur={() => { own.current = false; setUp(false); onUp(false); }}
        onChangeText={(text) => {
          const { text: stood, at } = emptied.current;
          const was = stood && Date.now() - at < LATE_MS && text.length > stood.length && text.startsWith(stood) ? stood : stands.current;
          emptied.current = { text: "", at: 0 };
          stands.current = text;
          if (!writes.typed(was, text)) empty();
        }}
        // Nothing stands here to take back: what stands there is.
        onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === "Backspace" && !stands.current) writes.key("Backspace"); }}
        onSubmitEditing={() => key("Enter")}
      />
      {up || stays ? (
        <Animated.View style={[styles.row, { backgroundColor: c.bar, borderTopColor: c.hair }, rides]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.keys}>
            {keys.map(({ key: name, label, icon, on }) => (
              <Press key={name} sinks label={name === "Paste" ? name : label} state={on === undefined ? undefined : { selected: on }} onPress={() => (name === "Paste" ? void paste() : key(name))} style={[styles.key, { backgroundColor: on ? c.blue : c.ctl2 }]}>
                {icon ? <Icon name={icon} size={17} color={on ? "#fff" : c.l1} /> : <Words size={14} weight={500} color={on ? "#fff" : undefined}>{label}</Words>}
              </Press>
            ))}
          </ScrollView>
          <Press sinks label={up ? "Put the keyboard away" : "Write"} onPress={() => (up ? input.current?.blur() : input.current?.focus())} style={styles.done}>
            {up ? <Words size={15} weight={600} tone="blue">Done</Words> : <Icon name="keyboard" size={21} color={c.blue} />}
          </Press>
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  unseen: { position: "absolute", left: 0, bottom: 0, width: 1, height: 1, opacity: 0 },
  row: { position: "absolute", left: 0, right: 0, bottom: 0, height: ROW, flexDirection: "row", alignItems: "center", borderTopWidth: 1 },
  keys: { gap: 6, paddingHorizontal: 10, alignItems: "center" },
  key: { minWidth: 42, minHeight: 36, paddingHorizontal: 11, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  done: { height: ROW, paddingHorizontal: 14, justifyContent: "center" },
});
