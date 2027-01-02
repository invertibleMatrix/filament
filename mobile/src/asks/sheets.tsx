// What an ask's ways ask more of the person for: a yes to what Always would keep, and a secret.
import { disableAppSwitcherProtectionAsync, enableAppSwitcherProtectionAsync, usePreventScreenCapture } from "expo-screen-capture";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, TextInput } from "react-native";
import { useMaking } from "../acts/made";
import { Foot } from "../acts/sheets";
import { useLists } from "../chats/desk";
import { useColors, useLook } from "../look/Look";
import { face } from "../look/Words";
import { Button } from "../parts/Button";
import { Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Rule, Secret } from "./ask";
import { Exact } from "./parts";

export function RuleSheet({ rule: { project, kept }, onYes }: { rule: Rule; onYes: () => void }) {
  const { close } = useSheet();
  const what = project ? "project" : "chat";
  return (
    <Sheet title={`Always allow in this ${what}?`}>
      <SheetScroll>
        <Note>{`From now on ${kept.length > 1 ? "these run" : "this runs"} without asking, in ${project ? "every chat of this project" : "this chat"}:`}</Note>
        {kept.map((words) => <Exact key={words} words={words} />)}
        <Foot>
          <Button grow onPress={() => close()}>Cancel</Button>
          <Button grow main onPress={() => { close(); onYes(); }}>Always allow</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

/** While it is open no picture is taken of the screen, the phone's own of its open apps among them. What is written here goes to its machine alone. */
export function SecretSheet({ ask }: { ask: Secret }) {
  const c = useColors();
  const { dark } = useLook();
  const { acts } = useLists();
  const { close } = useSheet();
  const { busy, wrong, make } = useMaking();
  const [value, setValue] = useState("");
  const keep = () => {
    if (!value.trim()) return;
    // The field is empty from here on, whatever comes of it.
    setValue("");
    make(() => acts.keep(ask, value));
  };
  return (
    <Sheet title={ask.label} sub={ask.host ? `Sent to ${ask.host}` : undefined}>
      {Platform.OS === "web" ? null : <Hidden />}
      <SheetScroll>
        <Well>
          <TextInput
            value={value}
            onChangeText={setValue}
            onSubmitEditing={keep}
            accessibilityLabel={`${ask.label}, hidden as you type`}
            placeholder="Paste or type it"
            placeholderTextColor={c.l3}
            selectionColor={c.blue}
            keyboardAppearance={dark ? "dark" : "light"}
            secureTextEntry
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            returnKeyType="done"
            style={[face(), styles.secret, { color: c.l1 }]}
          />
        </Well>
        <Note>{`It goes to that computer's Filament alone: no model, no chat and no log sees it, and this phone does not keep it.${ask.replaces ? " It replaces the one kept there now." : ""}`}</Note>
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          <Button grow disabled={busy} onPress={() => close()}>Cancel</Button>
          <Button grow main disabled={busy || !value.trim()} onPress={keep}>{busy ? "Keeping it…" : "Keep"}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}
function Hidden() {
  usePreventScreenCapture("secret");
  // An iPhone keeps its picture of the app apart from those the person takes.
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    void enableAppSwitcherProtectionAsync().catch(() => {});
    return () => void disableAppSwitcherProtectionAsync().catch(() => {});
  }, []);
  return null;
}

const styles = StyleSheet.create({
  secret: { minHeight: 52, paddingHorizontal: 13, fontSize: 16.5 },
});
