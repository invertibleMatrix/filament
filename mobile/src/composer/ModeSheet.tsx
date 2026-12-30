import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { ruleFrom, ruleWords } from "../../../src/ui/harness/lib/modes.js";
import { useTalk, useTalks } from "../chat/talk";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Item, Label, Note, Well } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { MODES, ownMode, type RuleRow } from "./setup";
import { Unread } from "./Unread";

/** What the agent may do without asking. */
export function ModeSheet() {
  const { acts } = useTalk();
  const { close } = useSheet();
  const setup = useTalks((now) => now.setup);
  useEffect(acts.look, [acts]);
  const pick = (mode: Parameters<typeof acts.mode>[0]) => {
    pickTap();
    acts.mode(mode);
    close("seen");
  };
  const own = ownMode(setup);
  return (
    <Sheet title="What the agent may do" sub={own && !setup.reads ? `From ${setup.modeFrom}` : undefined}>
      <SheetScroll>
        {setup.reads ? <View style={styles.reads}><Note>{setup.reads}</Note></View> : null}
        {own ? (
          <Well>
            {MODES.map(({ id, label, icon, tone, about }) => <Item key={id} lead={<Tile icon={icon} tone={tone} size={30} />} title={label} sub={about} picked={id === own} onPress={() => pick(id)} />)}
            <Item lead={<Tile icon="rotateCcw" size={30} />} title="Use the default" sub="What your project or your settings say applies again" onPress={() => pick(null)} />
          </Well>
        ) : <Unread />}
        {setup.rules.length ? (
          <>
            <Label>Remembered rules</Label>
            <Well>{setup.rules.map((rule, i) => <Rule key={`${rule.tool} ${rule.pattern} ${rule.from} ${i}`} rule={rule} onForget={() => acts.forget(rule)} />)}</Well>
          </>
        ) : null}
      </SheetScroll>
    </Sheet>
  );
}

/** What it says in backticks is a command. */
function Rule({ rule, onForget }: { rule: RuleRow; onForget: () => void }) {
  const words = ruleWords(rule);
  return (
    <View style={styles.rule}>
      <View accessible accessibilityLabel={`${words.replaceAll("`", "")}. ${ruleFrom(rule)}`} style={styles.fill}>
        <Words size={14.5} line={20}>{words.split("`").map((part, i) => (i % 2 ? <Words key={i} size={13} code>{part}</Words> : part))}</Words>
        <Words size={12.5} tone="l3" line={17}>{ruleFrom(rule)}</Words>
      </View>
      {rule.from === "lead" ? null : <Button small label={`Forget: ${words.replaceAll("`", "")}`} onPress={onForget}>Forget</Button>}
    </View>
  );
}

const styles = StyleSheet.create({
  reads: { marginTop: -9, marginBottom: 12 },
  rule: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingVertical: 9, paddingLeft: 14, paddingRight: 10 },
  fill: { flex: 1, minWidth: 0 },
});
