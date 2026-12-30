// The question before an hour of paid use of a connection, as the desktop asks it (lib/fallback-words.js).
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { paidQuestion, paidYes, type PaidFacts, type Row } from "../../../src/ui/harness/lib/fallback-words.js";
import { Foot } from "../acts/sheets";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Asked, Behind } from "./behind";
import { useAskedOf } from "./here";

export function PaidSheet({ asked, behind, machine, row, who, facts, onYes }: { asked: Asked<any>; behind: Behind; machine: string; row: Row; who: string; facts: PaidFacts; onYes: () => void }) {
  const { close } = useSheet();
  const { send } = useMine();
  const { said: payment, failed } = useAskedOf(behind, asked);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const { title, text, month, yes } = paidQuestion(who, payment?.billing === "metered", { ...facts, month: payment?.month });
  const why = wrong || (failed ? "What it costs could not be read." : payment === null || (payment && !payment.review) ? "The order changed. Review it before sending." : "");
  const allow = () => {
    setBusy(true);
    void send(machine, `/agent-accounts/${encodeURIComponent(row.upstream)}/payment`, { method: "POST", body: paidYes(payment), again: {} })
      .then(() => { close(); onYes(); }, (why: Error) => { setWrong(why.message); setBusy(false); });
  };
  return (
    <Sheet title={title}>
      <SheetScroll>
        {why ? <Wrong words={why} /> : <Note>{payment ? text : "Reading what it costs…"}</Note>}
        {month && !why ? <View style={styles.well}><Well><View accessible style={styles.month}><Words size={14.5} tone="l2" style={styles.fill}>{month.label}</Words><Words size={14.5} weight={600} style={digits}>{month.spent}</Words></View></Well></View> : null}
        <Foot>
          <Button grow onPress={() => close()}>Not now</Button>
          <Button grow main disabled={!payment || !!why || busy} onPress={allow}>{yes}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  well: { marginTop: 10 },
  fill: { flex: 1 },
});
