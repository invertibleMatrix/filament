// A sub-agent that waits for an answer about its Codex account: where its thread goes, or the model it runs on instead.
// The ways, their words and what is next on each are the desktop's (lib/worker-ways.js); its machine says how a start
// there stands before there is a press for it.
import { useEffect, useMemo, useState } from "react";
import { previewWords, shareWorkersAsk, workerAccount, workerFamilies, workerWays, type WorkerModel, type WorkerWay } from "../../../src/ui/harness/lib/worker-ways.js";
import { ACCOUNTS, shareWorkers } from "../around/limits";
import { useLists } from "../chats/desk";
import { useBook } from "../composer/books";
import { PickModel } from "../composer/PickModel";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Foot } from "../acts/sheets";
import { Note } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import type { BodyProps } from "./AskBody";
import type { Offer } from "./offer";
import { Buttons, More, Option, Options, Small, toChat } from "./parts";

/** How often its accounts are read again while the person signs in on the computer. */
const SIGNS_MS = 5000;
type Of = Extract<Offer, { kind: "worker" }>;
type Stands = { of: string; words: string; version: string };

export function WorkerBody({ offer, said, where, does, onOpen }: Pick<BodyProps, "said" | "where" | "does" | "onOpen"> & { offer: Of }) {
  const { acts } = useLists();
  const { said: store } = useMine();
  const { open } = useSheet();
  const book = useBook(offer.machine);
  const [way, choose] = useState<WorkerWay>("private");
  const [model, setModel] = useState("");
  const [tries, setTries] = useState(0);
  const [stands, setStands] = useState<Stands>({ of: "", words: "", version: "" });
  const { worker } = offer;
  const { machine } = offer;
  const now = useMemo(() => (book ? workerWays(worker, book, { way, model }) : null), [book, model, way, worker]);
  const next = now?.next;
  const on = next?.does === "start" ? next.on : null;
  // What its machine said holds for the account as it was then.
  const of = on ? [on.id, on.upstream, on.history, tries].join(" ") : "";
  useEffect(() => {
    if (!on) return;
    let left = false;
    acts.worker(offer, on.id).then((target) => ({ of, words: previewWords(target, on), version: target.version }), (why: Error) => ({ of, words: why.message, version: "" }))
      .catch((why: Error) => ({ of, words: why.message, version: "" })).then((said) => { if (!left) setStands(said); });
    return () => { left = true; };
  }, [acts, of, offer.id]);
  const signs = next?.does === "sign-in";
  useEffect(() => {
    if (!signs) return;
    const each = setInterval(() => void store.ask(machine, ACCOUNTS), SIGNS_MS);
    return () => clearInterval(each);
  }, [machine, signs, store]);
  const known = stands.of === of ? stands : null;
  const go: { label: string; act?: () => void } | null = !next || next.does === "sign-in" ? null
    : next.does === "share" ? { label: next.label, act: () => open(<ShareSheet machine={machine} row={next.row} />) }
    : next.does === null ? { label: next.label }
    : known && !known.version ? { label: "Check again", act: () => setTries((n) => n + 1) }
    : { label: "Start", act: known ? () => does(() => acts.offer(offer, { model: next.on.id, version: known.version })) : undefined };
  return (
    <>
      {said.includes(worker.task) ? null : <Words size={15} line={21.5} style={{ marginTop: 10 }}>{worker.task}</Words>}
      {where}
      {now ? (
        <>
          <Small>{`It would run on ${workerAccount(worker)}. ${now.lead}`}</Small>
          <Options>{now.ways.map(({ id, label, hint, best }) => <Option key={id} choice={{ label, line: id === way || best ? hint : "", best }} on={id === way} onPress={() => choose(id)} />)}</Options>
          {now.pick && now.models.length > 1 ? (
            <PickModel title="Model" sub="For this sub-agent alone; your chat keeps its model" book={book!} families={workerFamilies(now.models, book!.families)} words="For this sub-agent alone" model={now.pick.id} onPick={setModel} />
          ) : null}
          <Small>{on ? known?.words ?? "Checking the account…" : next?.does === "sign-in" ? `${next.label.replace("…", "")} on that computer, in Settings › Coding agents. This card goes on from there.` : next && "note" in next ? next.note : ""}</Small>
        </>
      ) : <Small>Asking its computer…</Small>}
      <Buttons>
        <Button grow={!go} onPress={() => does(() => acts.offer(offer, "decline"))}>Cancel the sub-agent</Button>
        {go ? <Button main grow disabled={!go.act} onPress={() => go.act?.()}>{go.label}</Button> : null}
        <More items={toChat(onOpen)} />
      </Buttons>
    </>
  );
}

/** Asked once more: it holds for every chat on that account. */
function ShareSheet({ machine, row }: { machine: string; row: AgentRow }) {
  const mine = useMine();
  const say = useToast();
  const { close } = useSheet();
  const [busy, setBusy] = useState(false);
  const { title, description, confirmLabel } = shareWorkersAsk(row);
  const share = () => {
    setBusy(true);
    void shareWorkers(mine, { machine, row }).then(() => close(), (why: Error) => { say(why.message); setBusy(false); });
  };
  return (
    <Sheet title={title}>
      <SheetScroll>
        <Note>{description}</Note>
        <Foot>
          <Button grow onPress={() => close()}>Not now</Button>
          <Button main grow disabled={busy} onPress={share}>{confirmLabel}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}
