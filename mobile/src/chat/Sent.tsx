// What the person sent here and the chat does not show by itself yet: how far it is, and the ways on for one that did not go.
import { memo, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ownAsk } from "../asks/waiting";
import { useDesk } from "../chats/desk";
import { Attached } from "../composer/Attached";
import { GUARD, type Going, type Message } from "../composer/outbox";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import { useHere } from "./here";
import { Held } from "./Held";
import { Said } from "./Message";
import { Link } from "./parts";

/** One that goes at once says nothing of it. */
const SOON_MS = 900;

/** @param held one before it did not go: it waits for that one. */
export const Sent = memo(function Sent({ m, held }: { m: Going; held: boolean }) {
  const c = useColors();
  const { chat, on, back } = useHere();
  const { box, waits } = useMine();
  const away = useDesk((desk) => !!desk.machines?.find(({ id }) => id === chat.place.machine)?.away);
  const late = useLate(m.at + SOON_MS);
  const stopped = m.state === "stopped";
  const say = useToast();
  const waiting = useStore(useMemo(() => waits(chat.place), [chat, waits]), ownAsk);
  const answers = stopped && m.why === GUARD ? waiting : undefined;
  const words = stopped ? (m.asks ? "" : `${m.why}.`)
    : m.room && m.state === "goes" ? m.room.words
    : m.state === "in" ? "Its agent reads this at its next step"
    : m.state === "taken" ? ""
    : held ? "Waits for the one before it"
    : away ? (m.maybe ? `Its answer was lost. It is asked again as ${on} is back` : `Goes as ${on} is back`)
    : late ? "Sending…" : "";
  /** It is taken back whole, or not at all. */
  const take = (then?: (one: Message) => void) => () => { const one = box.take(chat.place, m.id); if (one) then?.(one); };
  const bubble = (
    <View style={styles.mine}>
      {m.files?.length ? <Attached files={m.files} /> : null}
      {m.text ? <View style={[styles.bubble, { backgroundColor: c.bubble }]}><Said id={m.id} text={m.text} /></View> : null}
      {words ? <Words accessibilityLiveRegion="polite" size={12} line={17} tone={stopped ? "needs" : "l3"} style={styles.said}>{words}</Words> : null}
      {m.room && m.state === "goes" ? <View style={styles.ways}><Link onPress={() => void box.stopRoom(chat.place).catch((why: Error) => say(why.message))}>Stop</Link></View> : null}
      {(stopped && !m.asks) || (m.state === "waits" && !m.maybe && (away || held)) ? (
        <View style={styles.ways}>
          {stopped ? <Link onPress={() => box.again(chat.place, m.id, { answers })}>{answers ? "Send it as the answer" : "Try again"}</Link> : null}
          <Link onPress={take(back)}>Edit</Link>
          <Link onPress={take()}>Delete</Link>
        </View>
      ) : null}
    </View>
  );
  return stopped && m.asks ? <>{bubble}<View style={styles.asks}><Held key={m.why} m={m} /></View></> : bubble;
});

/** Whether it is that late. */
function useLate(at: number) {
  const [late, setLate] = useState(() => Date.now() >= at);
  useEffect(() => {
    if (late) return;
    const timer = setTimeout(setLate, at - Date.now(), true);
    return () => clearTimeout(timer);
  }, [at, late]);
  return late;
}

const styles = StyleSheet.create({
  mine: { alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "84%", marginTop: 8, gap: 6 },
  bubble: { paddingVertical: 10, paddingHorizontal: 15, borderRadius: 20, gap: 7 },
  asks: { marginTop: 10 },
  said: { textAlign: "right", paddingHorizontal: 4 },
  ways: { flexDirection: "row", gap: 18, paddingHorizontal: 4 },
});
