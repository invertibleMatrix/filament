// A drawing of a chat's on a page of its own: two fingers look closer at it, and it is kept as a file.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";
import { fileNameOf, svgFile } from "../../../../src/ui/harness/lib/visuals.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import { useDesk, useLists } from "../../chats/desk";
import { useLook } from "../../look/Look";
import { useMine } from "../../machines/mine";
import { Button } from "../../parts/Button";
import { useToast } from "../../parts/Toast";
import { drawingFile, drawingIn, drawingLook } from "./frame";
import type { Where } from "./made";
import { share } from "./share";
import { AGAIN_MS, Shown } from "./Shown";

/** A drawing's name as a person reads it: its agent's own is `difficulty_curve`. */
export const drawingName = (title: string) => title.replace(/_+/g, " ").trim().replace(/^./, (letter) => letter.toUpperCase()) || "A drawing";

export function DrawingPage({ made: { place, turn, piece }, title }: { made: Where; title: string }) {
  const { box, chats, made: asks, wire } = useMine();
  const { acts } = useLists();
  const { dark } = useLook();
  const still = useReducedMotion();
  const say = useToast();
  const [now, setNow] = useState<{ code: string | null; why: string }>({ code: null, why: "" });
  const asked = useRef(0);
  const read = useCallback(() => {
    asked.current = Date.now();
    setNow({ code: null, why: "" });
    asks.drawing(place, piece, turn).then(({ code }) => setNow({ code, why: "" }), (why: Error) => setNow({ code: null, why: why.message }));
  }, [asks, piece, place, turn]);
  useEffect(read, [read]);
  const name = drawingName(title);
  const looks = useMemo(() => ({ dark, still }), [dark, still]);
  const page = useMemo(() => (now.code === null ? null : drawingIn(now.code, name, looks)), [looks, name, now.code]);
  const key = chatKey(place.machine, place.chain);
  const chat = useDesk((desk) => desk.chats[key]?.title);
  const write = (words: string) => {
    const was = box.draft(place);
    box.write(place, was.trim() ? `${words}\n\n${was}` : words);
    acts.ask("chat", key);
  };
  const keep = (as: "html" | "svg") => {
    const text = as === "svg" ? svgFile(now.code!, drawingLook(looks)) : drawingFile(now.code!, name, looks);
    if (text) void share({ text, name: fileNameOf(title, as) }, say).catch(() => say("It could not be handed over"));
  };
  const svg = now.code !== null && !!svgFile(now.code, drawingLook(looks));
  return (
    <Shown
      thing="visual"
      machine={place.machine}
      title={name}
      sub={chat ? `Drawing · ${chat}` : "Drawing"}
      icon="palette"
      tone="purple"
      page={page}
      why={asks.shows ? now.why : "This phone cannot show it yet. It opens on the computer."}
      items={() => [
        ...(turn !== null ? [{ label: "Show where it was made", icon: "messagesSquare" as const, onPress: () => { acts.ask("chat", key); chats.at(key)?.sought.set({ turn, piece }); } }] : []),
        ...(svg ? [{ label: "Save or share as SVG", icon: "share" as const, desc: "The drawing alone, its colors written in", onPress: () => keep("svg") }] : []),
        { label: "Draw it again", icon: "refreshCw" as const, onPress: read },
      ]}
      onAgain={read}
      onAway={() => (Date.now() - asked.current > AGAIN_MS ? read() : setNow({ code: null, why: "It did not stay open." }))}
      onAsk={wire.at(place.machine)?.machine().scope === "full" ? write : null}
      foot={<Button grow icon="share" disabled={now.code === null} onPress={() => keep("html")}>Save or share</Button>}
    />
  );
}
