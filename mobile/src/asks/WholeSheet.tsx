// All of what an ask says, and the ways to answer it.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useColors } from "../look/Look";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Ask } from "./ask";
import { Small, type Does } from "./parts";
import { Says } from "./Says";
import { Ways } from "./Ways";
import { readWhole } from "./whole";
import { headOf } from "./words";

/** An ask with nothing left out, and the ways to answer it. `why`: it is answered nowhere here. */
export function WholeSheet({ ask, why }: { ask: Ask; why: string }) {
  const c = useColors();
  const { close } = useSheet();
  const { title } = headOf(ask);
  const said = [title];
  useEffect(() => readWhole(ask), [ask]);
  const does: Does = (act) => {
    close();
    act();
  };
  const ways = why ? <Small>{why}</Small> : <Ways ask={ask} said={said} does={does} />;
  // Questions are read and answered in one: there may be more choices than fit under what stands still.
  const flows = ask.kind === "question";
  return (
    <Sheet title={title}>
      <SheetScroll>
        <Says ask={ask} said={said} cut={false} />
        {flows ? ways : null}
      </SheetScroll>
      {flows ? null : <View style={[styles.foot, { borderColor: c.hair }]}>{ways}</View>}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  foot: { borderTopWidth: 1, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 14 },
});
