// How the chat's model works, whatever it lets one choose: the desktop's popover beside the model (composer/effort.js), by
// the same rules (lib/tuning.js). It stays open while it is tuned.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { fastWords, levelWords } from "../../../src/ui/harness/lib/families.js";
import { autoOffered, codexSpeedOffer, footWords, isCapped, levelCaption, levelShort, speedOptions, speedWords, thinkingWords, wantLevel, wantThinking, wantWindow, windowOffer } from "../../../src/ui/harness/lib/tuning.js";
import { useFacts, useTalk, useTalks } from "../chat/talk";
import { soft } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Item, Label, Note, Segments, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll } from "../parts/Sheet";
import { SetupTile } from "./SetupTile";
import { RunsLine } from "./RunsLine";
import type { Family, Tuning } from "./setup";
import { Unread } from "./Unread";

type Tune = (want: Tuning, changed: keyof Tuning) => void;
type Of = { family: Family; tuning: Tuning; onTune: Tune };

export function EffortSheet() {
  const { acts } = useTalk();
  const { name, paid, family, tuning, from, face } = useTalks((now) => now.setup);
  const last = useFacts((now) => now.codexSpeed);
  useEffect(acts.look, [acts]);
  const onTune: Tune = (want, changed) => {
    pickTap();
    acts.tune(want, changed);
  };
  const of = family && face.show ? { family, tuning, onTune } : null;
  return (
    <Sheet title={name} sub={paid || undefined} lead={<SetupTile size={40} />}>
      <SheetScroll>
        {of ? (
          <>
            <RunsLine />
            {of.family.effort ? <Reasoning {...of} /> : null}
            {of.family.thinking ? <Thinking {...of} /> : null}
            {of.family.codexSpeed ? <CodexSpeed {...of} last={last} /> : of.family.speed ? <Speed {...of} /> : null}
            {of.family.window ? <Window {...of} /> : null}
            <View style={styles.foot}>
              <Words size={13} tone="l3" style={styles.fill}>{footWords(from)}</Words>
              <Button small icon="rotateCcw" onPress={() => { pickTap(); acts.untune(); }}>Use the defaults</Button>
            </View>
          </>
        ) : family ? <Note>This model has nothing to tune.</Note> : <Unread />}
      </SheetScroll>
    </Sheet>
  );
}

function Reasoning({ family, tuning, onTune }: Of) {
  return (
    <View style={styles.part}>
      <Label first end={levelWords(tuning.effort)}>Reasoning</Label>
      <Meter family={family} tuning={tuning} onPick={(level) => onTune(wantLevel(family, tuning, level), "effort")} />
      <Note>{levelCaption(family, tuning, tuning.effort)}</Note>
    </View>
  );
}

function Thinking({ family, tuning, onTune }: Of) {
  const on = tuning.thinking === "on";
  const set = (next: boolean) => onTune(wantThinking(family, tuning, next), "thinking");
  return <View style={styles.part}><Well><Item lead={<Tile icon="sparkles" tone="purple" size={30} />} title={family.thinking.via === "name" ? "Thinking" : "Extended thinking"} sub={thinkingWords(family)} on={on} onPress={() => set(!on)} /></Well></View>;
}

/** Fast alone is a switch; a model with a cheaper tier beside it has three to choose of. */
function Speed({ family, tuning, onTune }: Of) {
  const options = speedOptions(family);
  const fast = tuning.speed === "fast";
  const says = fastWords(family);
  if (options.every(({ id }) => id === "standard" || id === "fast"))
    return <View style={styles.part}><Well><Item lead={<Tile icon="zap" tone="orange" size={30} />} title="Fast" sub={`${says[0]!.toUpperCase()}${says.slice(1)}`} on={fast} onPress={() => onTune({ ...tuning, speed: fast ? "standard" : "fast" }, "speed")} /></Well></View>;
  return (
    <View style={styles.part}>
      <Label>Speed</Label>
      <Segments label="Speed" options={options} value={tuning.speed} onPick={(speed) => onTune({ ...tuning, speed }, "speed")} />
      <Note>{speedWords(family, tuning)}</Note>
    </View>
  );
}

function CodexSpeed({ family, tuning, onTune, last }: Of & { last: unknown }) {
  const offer = codexSpeedOffer(family, tuning, last);
  if (!offer) return null;
  return (
    <View style={styles.part}>
      <Label end={offer.when}>Speed</Label>
      <Segments label="Speed" options={offer.options} value={offer.value} onPick={(codexSpeed) => onTune({ ...tuning, codexSpeed }, "codexSpeed")} />
      <Note>{[offer.caption, offer.last && `${offer.last}.`].filter(Boolean).join(" ")}</Note>
    </View>
  );
}

function Window({ family, tuning, onTune }: Of) {
  const { value, options, caption } = windowOffer(family, tuning);
  return (
    <View style={styles.part}>
      <Label>Context window</Label>
      <Segments label="Context window" options={options} value={value} onPick={(tokens) => onTune(wantWindow(family, tuning, tokens), "window")} />
      {caption ? <Note>{caption}</Note> : null}
    </View>
  );
}

/** Its levels as steps going up, lit as far as the one in force; before them the model's own choice, which has no step. */
function Meter({ family, tuning, onPick }: { family: Family; tuning: Tuning; onPick: (level: string | null) => void }) {
  const c = useColors();
  const levels: string[] = family.effort.levels;
  const lit = tuning.effort ? levels.indexOf(tuning.effort) : -1;
  const all = [...(autoOffered(family) ? [null] : []), ...levels];
  const size = all.length > 6 ? 11 : 13;
  return (
    <View accessibilityLabel="Reasoning" style={[styles.meter, { backgroundColor: c.card }]}>
      {all.map((level) => {
        const i = level === null ? -1 : levels.indexOf(level);
        const on = i === lit;
        const needs = level && isCapped(family, tuning, level) ? ", needs extended thinking" : "";
        return (
          <Press key={level} label={`${levelWords(level)}${needs}`} state={{ selected: on }} onPress={() => onPick(level)} style={[styles.level, on ? { backgroundColor: soft(c.blue, 0.18), borderColor: c.blue } : null]}>
            {level === null ? <View style={styles.own}><Icon name="sparkles" size={24} color={on ? c.blue : c.l2} /></View> : (
              <View style={[styles.step, { height: 8 + (44 * (i + 1)) / levels.length }, level === "max" ? { backgroundImage: stripes(c.purple) } : { backgroundColor: i <= lit ? c.blue : c.ctl2 }]}>
                {needs ? <Icon name="sparkles" size={12} color={c.l2} /> : null}
              </View>
            )}
            <Words size={size} weight={600} tone={on ? "blue" : "l2"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{level === null ? "Auto" : levelShort(level)}</Words>
          </Press>
        );
      })}
    </View>
  );
}

/** The highest level is drawn as none other: it spends the most. */
function stripes(hue: string) {
  const stops: string[] = [];
  for (let at = 0; at < 64; at += 4) {
    const color = soft(hue, at % 8 ? 0.25 : 0.55);
    stops.push(`${color} ${at}px`, `${color} ${at + 4}px`);
  }
  return `linear-gradient(135deg, ${stops.join(", ")})`;
}

const styles = StyleSheet.create({
  part: { marginBottom: 14 },
  meter: { flexDirection: "row", gap: 3, padding: 5, borderRadius: 18 },
  level: { flex: 1, minWidth: 0, minHeight: 92, borderRadius: 14, borderWidth: 1.5, borderColor: "transparent", alignItems: "center", justifyContent: "flex-end", gap: 9, paddingBottom: 10 },
  step: { width: 26, borderRadius: 7, overflow: "hidden", alignItems: "center", paddingTop: 3 },
  own: { marginBottom: 8 },
  foot: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 6 },
  fill: { flex: 1, minWidth: 0 },
});
