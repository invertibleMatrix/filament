// Pairs the phone with a computer, by the code its Settings › Machines shows: scanned, or typed with its address. The
// phone says who answered before anything is paired.
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { Machine } from "../../modules/filament-transport";
import { useColors, useLook } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { doneTap } from "../parts/feel";
import { Item, Line, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { codeOf, fromAnywhere, hostOf, isCode, onTailnet, printLines, readAddress, readScan, type Link } from "./link";
import type { Who } from "./machines";
import { useMachines, useMine } from "./mine";
import { Others, useOthers } from "./Others";
import { Scan } from "./Scan";
import { Ways } from "./Ways";
import { iconOf, placeOf, Trouble } from "./words";

type Step =
  | { at: "scan" | "type" }
  /** `compare`: its address came without its certificate, so the person holds the two together. */
  | { at: "meet"; from: "scan" | "type"; link: Link; who: Who; compare: boolean }
  | { at: "paired"; machine: Machine };

export function PairSheet() {
  const { machines } = useMine();
  const { close } = useSheet();
  const say = useToast();
  const [step, setStep] = useState<Step>({ at: "scan" });
  const [busy, setBusy] = useState("");
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [typed, setTyped] = useState({ address: "", code: "" });
  const [phone, setPhone] = useState("");
  /** The sheet itself, gone once it is closed: what is asked of a computer for it is left then. */
  const here = useRef(new AbortController());
  useEffect(() => {
    const mine = (here.current = new AbortController());
    void machines.phone().then((name) => setPhone((now) => now || name || "Phone"));
    return () => mine.abort();
  }, [machines]);

  const go = (next: Step) => {
    setTrouble(null);
    setStep(next);
  };
  const run = async (words: string, what: () => Promise<Step>, late: string) => {
    const { signal } = here.current;
    setTrouble(null);
    setBusy(words);
    try {
      const next = await what();
      if (!signal.aborted) go(next);
      else if (next.at === "paired") say(`${next.machine.name} is paired`);
    } catch (e) {
      if (!signal.aborted) setTrouble(e instanceof Trouble ? e : new Trouble("That did not work."));
      else if (late) say(late);
    } finally {
      if (!signal.aborted) setBusy("");
    }
  };
  const meet = (link: Link, from: "scan" | "type") => run("Asking who answers", async () => {
    const { signal } = here.current;
    const compare = !link.print && !onTailnet(link.origin);
    const met = compare ? { ...link, print: await machines.certificate(link, signal) } : link;
    return { at: "meet", from, link: met, who: await machines.meet(met, signal), compare };
  }, "");
  /** Asked for, it goes on where the sheet is closed: the code is used up either way. */
  const pair = (link: Link, who: Who) => run("Pairing", async () => {
    const machine = await machines.pair(link, who, phone.trim() || "Phone");
    doneTap();
    return { at: "paired", machine };
  }, `${who.name} is not paired`);

  const forget = (who: Who) => run("Forgetting it", async () => {
    await machines.forget(who.id);
    return { at: "scan" };
  }, "");

  if (step.at === "paired") {
    const { machine } = step;
    return (
      <Sheet lead={<Tile icon="check" tone="green" size={38} />} title={`${machine.name} is paired`} sub={machine.scope === "full" ? "This phone does everything there that you can" : "This phone looks there, and changes nothing"}>
        <SheetScroll><Paired machine={machine} phone={phone.trim() || "Phone"} onMore={() => go({ at: "scan" })} /></SheetScroll>
      </Sheet>
    );
  }

  if (step.at === "meet") {
    const { from, link, who, compare } = step;
    const next = trouble?.next;
    const anew = () => {
      setTyped(readAddress(typed.address)?.code ? { address: "", code: "" } : { ...typed, code: "" });
      go({ at: from });
    };
    return (
      <Sheet lead={<Tile icon={iconOf(who.name)} tone="indigo" size={38} />} title={who.name} sub={`${placeOf(link.origin)}, ${hostOf(link.origin)}`}>
        <SheetScroll>
          <Well>
            {compare
              ? <Compare print={link.print!} />
              : <Item lead={<Tile icon="shieldCheck" tone="green" size={30} />} title="It is that computer" sub={link.print ? "Its certificate is the one the code names" : "Its name on your tailnet proves it"} />}
            <Line label="This phone is called" value={phone} onChange={setPhone} plain />
          </Well>
          {trouble ? <Wrong words={trouble.message} />
            : who.had ? <Note>This phone is paired with it already. This takes the old pairing’s place.</Note>
            : compare ? <Note>Another means that something else answers at that address. A scanned code compares it for you.</Note>
            : null}
          <View style={styles.acts}>
            <Button grow disabled={!!busy} onPress={() => close()}>{compare && !trouble ? "Not the same" : "Cancel"}</Button>
            {next === "old" ? <Button bad grow disabled={!!busy} onPress={() => void forget(who)}>{busy || "Forget the old one"}</Button>
              : next === "code" ? <Button main grow onPress={anew}>{from === "scan" ? "Scan a new code" : "Type a new code"}</Button>
              : <Button main grow disabled={!!busy} onPress={() => void pair(link, who)}>{busy || (trouble ? "Try again" : compare ? "The same, pair" : "Pair")}</Button>}
          </View>
        </SheetScroll>
      </Sheet>
    );
  }

  if (step.at === "type") {
    const link = readAddress(typed.address);
    const code = link?.code || typed.code;
    const ready = !!link && !link.plain && isCode(code);
    const next = () => { if (ready) void meet({ origin: link.origin, print: link.print, code }, "type"); };
    return (
      <Sheet title="Type the code" sub="The computer shows it with its address">
        <SheetScroll>
          <Well>
            <Line label="Address or link" value={typed.address} onChange={(address) => { setTrouble(null); setTyped({ ...typed, address }); }} autoFocus plain url />
            <Line label="Code" value={code} onChange={(words) => { setTrouble(null); setTyped({ ...typed, code: codeOf(words) }); }} onDone={next} plain capitals />
          </Well>
          {trouble ? <Wrong words={trouble.message} />
            : link?.plain ? <Wrong words="That address goes in the clear, and pairs nothing. Turn on On my network on the computer, and type the https address it shows." />
            : <Note>A pasted link brings both, and the certificate that proves the computer.</Note>}
          <View style={styles.acts}>
            <Button grow icon="camera" disabled={!!busy} onPress={() => go({ at: "scan" })}>Scan it</Button>
            <Button main grow disabled={!ready || !!busy} onPress={next}>{busy || "Next"}</Button>
          </View>
        </SheetScroll>
      </Sheet>
    );
  }

  const read = (text: string) => {
    const link = readScan(text);
    if (link === "other") setTrouble(new Trouble("That is not a code of Filament’s"));
    else if (link === "plain") setTrouble(new Trouble("That code is for a browser on the computer itself"));
    else void meet(link, "scan");
  };
  return (
    <Sheet title="Pair a machine" sub="On the computer: Settings › Machines › Add › A phone or a browser">
      <SheetScroll>
        <Scan onRead={read} busy={busy} hint={trouble?.message ?? ""} />
        <View style={styles.acts}><Button grow icon="pencil" disabled={!!busy} onPress={() => go({ at: "type" })}>Type it instead</Button></View>
      </SheetScroll>
    </Sheet>
  );
}

/** What is learned of a machine once its line is up: where else it answers, and whether its Filament serves this app. */
function Paired({ machine: was, phone, onMore }: { machine: Machine; phone: string; onMore: () => void }) {
  const { close } = useSheet();
  const machine = useMachines((now) => now.all?.find((one) => one.id === was.id)) ?? was;
  const about = useMachines((now) => now.about[was.id]);
  const others = useOthers(was.id, !!about, phone);
  const { left, busy } = others;
  return (
    <>
      <Others {...others} />
      <Ways machine={machine} />
      {about?.old ? <Wrong words="Its Filament is too old for this app. Update it there, and its chats come here." />
        : about && machine.scope === "full" && !machine.origins.some((origin) => onTailnet(origin) || fromAnywhere(origin)) ? <Note>It is reached on its own network alone. To reach it while you are out, turn on From anywhere or Over Tailscale in Settings › Machines there.</Note>
        : null}
      <View style={styles.acts}>
        {left.length || busy ? (
          <>
            <Button grow onPress={() => close()}>Done</Button>
            <Button main grow disabled={busy} onPress={() => others.pair(left)}>{busy ? "Pairing" : left.length > 1 ? `Pair all ${left.length}` : `Pair ${left[0]!.other.name}`}</Button>
          </>
        ) : (
          <>
            <Button grow onPress={onMore}>Pair another</Button>
            <Button main grow onPress={() => close()}>Done</Button>
          </>
        )}
      </View>
    </>
  );
}

function Compare({ print }: { print: string }) {
  return (
    <View>
      <Item lead={<Tile icon="shieldAlert" tone="orange" size={30} />} title="Is it really that computer?" sub="Compare this with its certificate, shown under the code there" />
      <View style={styles.print}>{printLines(print).map((line, i) => <Words key={i} code size={13.5} line={22}>{line}</Words>)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: "row", gap: 8, marginTop: 14 },
  print: { alignItems: "center", paddingBottom: 13 },
});
