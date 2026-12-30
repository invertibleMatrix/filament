// The foot of the model sheet: where the chat goes on once its account is out of room. A press on it opens where this
// chat runs — an order, or one row of it alone —, as the desktop's menu has it (lib/fallback-pin.js).
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { aloneWords, orderName, pinMenu, pinTo, whereWords, type AccountChoice, type Marked, type Row } from "../../../src/ui/harness/lib/fallback-chat.js";
import { ordersOf } from "../../../src/ui/harness/lib/fallback-words.js";
import { useNow } from "../chats/desk";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Item, Label, Note, Well, Wrong } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useFallback } from "./fallback";
import { OrderSheet } from "./OrderSheet";

export const Said = ({ words, lines }: { words: Marked; lines?: number }) => (
  <Words size={13} tone="l2" line={18} numberOfLines={lines}>{words.map((part, i) => (typeof part === "string" ? part : <Words key={i} size={13} weight={600}>{part.b}</Words>))}</Words>
);

export function Falls() {
  const c = useColors();
  const { open } = useSheet();
  const { machine, book, choice, view, where, why } = useFallback();
  const now = useNow();
  if (!choice) return null;
  const order = ordersOf(view ?? {}).find(({ id }) => id === choice.preset)?.rows ?? [];
  const words: Marked = !choice.onOrder ? aloneWords(choice, book, now) : why ? [why] : where === undefined || (!where?.now && !view) ? ["Reading where it runs…"] : whereWords(where, order, book, now);
  const on = orderName(choice, book);
  return (
    <View style={[styles.foot, { borderTopColor: c.hair }]}>
      <Press label={`Fallback, ${on}. ${words.map((part) => (typeof part === "string" ? part : part.b)).join("")}`} onPress={() => open(<PinSheet />)} style={styles.says}>
        <Words size={13} weight={600} numberOfLines={1}>{on === "Fallback order" ? on : `Fallback · ${on}`}</Words>
        <Said words={words} lines={2} />
      </Press>
      <Button small onPress={() => open(<OrderSheet machine={machine} choice={choice} />)}>Edit order…</Button>
    </View>
  );
}

function PinSheet() {
  const say = useToast();
  const { open, close } = useSheet();
  const { machine, book, call, choice, view, where } = useFallback();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  if (!choice || !view) return <Sheet title="This chat runs on"><SheetScroll><Note>Reading the order…</Note></SheetScroll></Sheet>;
  const menu = pinMenu(view, where ?? null, choice, book, now);
  const pick = (of: (typeof menu)["orders"][number]["of"], row: Row | null, to: AccountChoice) => {
    pickTap();
    setBusy(true);
    setWrong("");
    void pinTo(of, row, to, book, call).then((said) => { say(said); close("seen"); }, (why: Error) => setWrong(why.message)).finally(() => setBusy(false));
  };
  return (
    <Sheet title="This chat runs on">
      <SheetScroll>
        <Well>
          {menu.orders.map(({ of, name, chain, waits, on, off, here }) => (
            <Item
              key={of.id ?? ""} title={name} picked={on} value={here ?? undefined} onPress={off || busy ? undefined : () => pick(of, null, choice)}
              sub={[chain, waits && (waits.length ? `Could stop: ${waits.join(" · ")}` : "Goes on by itself while you are away")].filter(Boolean).join("\n")}
            />
          ))}
        </Well>
        <Label>One alone, with nothing after it</Label>
        <Well>
          {menu.alone.map(({ of, row, name, sub, off, on, maker }) => (
            <View key={`${row.upstream} ${row.model ?? ""}`} style={off ? styles.off : null}>
              <Item lead={<Tile maker={maker} size={30} />} title={name} sub={sub} picked={on} onPress={off || busy ? undefined : () => pick(of, row, choice)} />
            </View>
          ))}
        </Well>
        {wrong ? <Wrong words={wrong} /> : null}
        <View style={styles.edit}><Well><Item title="Edit orders and presets…" goes onPress={() => open(<OrderSheet machine={machine} choice={choice} />)} /></Well></View>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  foot: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 58, paddingVertical: 8, paddingLeft: 10, paddingRight: 12, borderTopWidth: 1 },
  says: { flex: 1, minWidth: 0, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 12 },
  off: { opacity: 0.55 },
  edit: { marginTop: 14 },
});
