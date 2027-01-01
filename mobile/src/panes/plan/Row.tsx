// A task of the graph as a row: its lanes, its mark, its name and what it does now or waits for.
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { AT_WORK, WORDS } from "../../../../src/ui/harness/lib/plan-state.js";
import { Chevron } from "../../chat/parts";
import type { Colors } from "../../look/colors";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { Words } from "../../look/Words";
import { Press } from "../../parts/Press";
import type { Lanes } from "./lanes";
import type { State } from "./plan";

const SIZE = 18;
/** How far apart two lanes stand, and how far under a row's top its mark does. */
const LANE = 20;
const AT = 23;
const x = (lane: number) => lane * LANE + LANE / 2;

const tintOf = (c: Colors, state: State) =>
  state === "done" ? c.green : state === "failed" ? c.red : state === "asking" || state === "yours" || state === "paused" ? c.orange : AT_WORK.has(state) || state === "underway" ? c.blue : state === "ready" ? c.l2 : c.l3;

/** How a task stands, as a mark. `still`: work on it goes on with its agent's next turn. */
export function StateMark({ state, still, size = SIZE }: { state: State; still?: boolean; size?: number }) {
  const c = useColors();
  const tint = tintOf(c, state);
  if (!still && AT_WORK.has(state) && state !== "asking") return <Arc size={size} color={tint} />;
  const full = state === "done" || state === "asking" || state === "yours" || state === "failed";
  const line = { fill: "none", stroke: full ? "#fff" : tint, strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16">
      {full ? <Circle cx={8} cy={8} r={7} fill={tint} /> : <Circle cx={8} cy={8} r={6.4} fill="none" stroke={tint} strokeWidth={1.5} strokeOpacity={still || state === "underway" ? 0.35 : 1} />}
      {state === "done" ? <Path d="M4.8 8.3l2.1 2.1 4.3-4.6" {...line} />
        : state === "failed" ? <Path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" {...line} />
        : state === "asking" || state === "yours" ? <Path d="M8 4.3v4.4M8 11.3v.2" {...line} />
        : state === "paused" ? <Path d="M6.6 5.7v4.6M9.4 5.7v4.6" {...line} />
        : state === "dropped" ? <Path d="M4.2 11.8l7.6-7.6" {...line} />
        : still || state === "underway" ? <Path d="M8 1.6a6.4 6.4 0 0 1 6.4 6.4" {...line} /> : null}
    </Svg>
  );
}

/** The lines a row's lanes hold: bent where one comes down into its mark, straight where one passes. */
function Lines({ of, wide }: { of: Lanes; wide: number }) {
  const c = useColors();
  const ink = { backgroundColor: c.tree };
  const stroke = { fill: "none", stroke: c.tree, strokeWidth: 1.5 } as const;
  const bent = of.into.filter((lane) => lane !== of.at);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { width: wide * LANE }]}>
      {of.by.map((lane) => <View key={lane} style={[styles.line, ink, { left: x(lane) - 0.75, top: 0, bottom: 0 }]} />)}
      {of.into.includes(of.at) ? <View style={[styles.line, ink, { left: x(of.at) - 0.75, top: 0, height: AT - SIZE / 2 - 2 }]} /> : null}
      {of.out ? <View style={[styles.line, ink, { left: x(of.at) - 0.75, top: AT + SIZE / 2 + 2, bottom: 0 }]} /> : null}
      {bent.length ? (
        <Svg width={wide * LANE} height={AT + 1} style={styles.bends}>
          {bent.map((lane) => {
            const end = x(of.at) + Math.sign(lane - of.at) * (SIZE / 2 + 1);
            return <Path key={lane} d={`M${x(lane)} 0V${AT - 10}Q${x(lane)} ${AT} ${x(lane) + Math.sign(end - x(lane)) * Math.min(10, Math.abs(end - x(lane)))} ${AT}H${end}`} {...stroke} />;
          })}
        </Svg>
      ) : null}
    </View>
  );
}

export type RowProps = {
  id: string; name: string; state: State; still: boolean; fact: string; lanes: Lanes; inner?: Lanes; wide: number; innerWide: number;
  /** A step with tasks of its own: whether they show. */
  open?: boolean; onOpen: (id: string) => void; onTurn: (id: string) => void;
};
export const TaskRow = memo(function TaskRow({ id, name, state, still, fact, lanes, inner, wide, innerWide, open, onOpen, onTurn }: RowProps) {
  const over = state === "done" || state === "dropped";
  const calls = state === "asking" || state === "failed" || state === "yours";
  const mark = inner ?? lanes;
  const left = wide * LANE + (inner ? innerWide * LANE : 0);
  return (
    <View style={styles.row}>
      <Lines of={lanes} wide={wide} />
      {inner ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { left: wide * LANE }]}><Lines of={inner} wide={innerWide} /></View> : null}
      <View pointerEvents="none" style={[styles.mark, { left: (inner ? wide * LANE : 0) + x(mark.at) - SIZE / 2 }]}><StateMark state={state} still={still} /></View>
      <Press
        label={[`${id} ${name}`, still ? "running, between turns" : WORDS[state], fact, mark.more ? `and ${mark.more} more that it needs` : ""].filter(Boolean).join(", ")}
        onPress={() => onOpen(id)} style={[styles.said, { marginLeft: left + 2 }]}
      >
        <Words size={15} line={20} weight={over ? 400 : 500} tone={over ? "l2" : "l1"} numberOfLines={2}>{name}</Words>
        <Words size={12.5} line={17} tone={calls ? (state === "failed" ? "err" : "needs") : "l3"} numberOfLines={calls ? 2 : 1}>{[id, fact, mark.more ? `+${mark.more}` : ""].filter(Boolean).join(" · ")}</Words>
      </Press>
      {open === undefined ? null : <Press label={`${open ? "Fold" : "Show"} the tasks of ${name}`} state={{ expanded: open }} slop={4} onPress={() => onTurn(id)} style={styles.turn}><Chevron open={open} /></Press>}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  line: { position: "absolute", width: 1.5 },
  bends: { position: "absolute", left: 0, top: 0 },
  mark: { position: "absolute", top: AT - SIZE / 2 },
  said: { flex: 1, minWidth: 0, minHeight: 50, paddingTop: 12, paddingBottom: 9, paddingHorizontal: 7, borderRadius: 10 },
  turn: { width: 42, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 10 },
});
