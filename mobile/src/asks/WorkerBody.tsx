// A sub-agent that waits for an answer about its Codex account: where its thread goes, or the model it runs on instead.
// The ways, their words and what is next on each are the desktop's (lib/worker-ways.js); its machine says how a start
// there stands before there is a press for it.
import { useEffect, useMemo, useState } from "react";
import { previewWords, shareWorkersAsk, workerAccount, workerFamilies, workerWays, WORKER_REMEMBER, type WorkerModel } from "../../../src/ui/harness/lib/worker-ways.js";
import { useMaking } from "../acts/made";
import { Refused } from "../acts/send";
import { ACCOUNTS, checkAccount, shareWorkers } from "../around/limits";
import { useLists } from "../chats/desk";
import { useBook } from "../composer/books";
import { PickModel } from "../composer/PickModel";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { useShown } from "../move/Pages";
import { Button } from "../parts/Button";
import { Foot } from "../acts/sheets";
import { Note, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useStore } from "../store/store";
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import type { BodyProps } from "./AskBody";
import { putStart, useStart, type Start } from "./drafts";
import type { Offer } from "./offer";
import { Buttons, More, Option, Options, Small, toChat } from "./parts";

/** How often its accounts are read again while the person signs in on the computer. */
const SIGNS_MS = 10_000;
type Of = Extract<Offer, { kind: "worker" }>;
type Stands = { of: string; words: string; version: string };
const FIRST = { way: "private", model: "" } as const;

export function WorkerBody({ offer, said, where, does, onOpen }: Pick<BodyProps, "said" | "where" | "does" | "onOpen"> & { offer: Of }) {
  const { acts } = useLists();
  const mine = useMine();
  const { said: store, prefs } = mine;
  const { open } = useSheet();
  const shown = useShown();
  const { worker, machine } = offer;
  const { book, why, look } = useBook(machine);
  const account = `${machine}/${worker.upstream}`;
  const last = useStore(prefs, ({ workers }) => workers[account]);
  const { way, model } = useStart(offer) ?? (last?.account === worker.account ? last : FIRST);
  const choose = (change: Partial<Start>) => putStart(offer, { way, model, ...change });
  const [tries, setTries] = useState(0);
  const [stands, setStands] = useState<Stands>({ of: "", words: "", version: "" });
  // Its machine's models may have changed since they were read.
  useEffect(() => { if (way === "other") look(); }, [look, way]);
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
  const signs = shown && next?.does === "sign-in";
  useEffect(() => {
    if (!signs) return;
    void store.ask(machine, ACCOUNTS);
    const each = setInterval(() => void store.ask(machine, ACCOUNTS), SIGNS_MS);
    return () => clearInterval(each);
  }, [machine, signs, store]);
  const known = stands.of === of ? stands : null;
  const start = async (to: WorkerModel, version: string, remember?: boolean) => {
    const why = await acts.offer(offer, { model: to.id, version });
    if (!why) {
      if (remember) prefs.set(({ workers }) => ({ workers: { ...workers, [account]: { account: worker.account, way, model: to.id } } }));
      return;
    }
    // What was refused is not offered again: its account, and how a start stands there, are asked for anew.
    setTries((n) => n + 1);
    const row = to.history && why instanceof Refused && why.status === 409 && book?.accounts.find(({ upstream }) => upstream === to.upstream);
    if (row) void checkAccount(mine, { machine, row }).catch(() => {});
  };
  const go: { label: string; act?: () => void } | null = !next ? (why ? { label: "Try again", act: look } : null) : next.does === "sign-in" ? null
    : next.does === "share" ? { label: next.label, act: () => open(<ShareSheet machine={machine} row={next.row} />) }
    : next.does === null ? { label: next.label }
    : known && !known.version ? { label: "Check again", act: () => setTries((n) => n + 1) }
    : { label: "Start", act: known ? () => does(() => void start(next.on, known.version)) : undefined };
  return (
    <>
      {said.includes(worker.task) ? null : <Words size={15} line={21.5} style={{ marginTop: 10 }}>{worker.task}</Words>}
      {where}
      {now ? (
        <>
          <Small>{`It would run on ${workerAccount(worker)}. ${now.lead}`}</Small>
          <Options>{now.ways.map(({ id, label, hint, best }) => <Option key={id} choice={{ label, line: id === way || best ? hint : "", best }} on={id === way} onPress={() => choose({ way: id })} />)}</Options>
          {now.pick && now.models.length > 1 ? (
            <PickModel title="Model" sub="For this sub-agent alone; your chat keeps its model" book={book!} families={workerFamilies(now.models, book!.families)} words="For this sub-agent alone" model={now.pick.id} onPick={(model) => choose({ model })} />
          ) : null}
          <Small>{on ? known?.words ?? "Checking the account…" : next?.does === "sign-in" ? `${next.label.replace("…", "")} on that computer, in Settings › Coding agents. This card goes on from there.` : next && "note" in next ? next.note : ""}</Small>
        </>
      ) : <Small>{why || "Asking its computer…"}</Small>}
      <Buttons>
        <Button grow={!go} onPress={() => does(() => acts.offer(offer, "decline"))}>Cancel the sub-agent</Button>
        {go ? <Button main grow disabled={!go.act} onPress={() => go.act?.()}>{go.label}</Button> : null}
        <More items={[...(on && known?.version ? [{ label: "Start, and remember it", icon: "circleCheck", desc: WORKER_REMEMBER + workerAccount(worker), onPress: () => void start(on, known.version, true) } as const] : []), ...toChat(onOpen)]} />
      </Buttons>
    </>
  );
}

/** Asked once more: it holds for every chat on that account. */
function ShareSheet({ machine, row }: { machine: string; row: AgentRow }) {
  const mine = useMine();
  const { close } = useSheet();
  const { busy, wrong, make } = useMaking();
  const { title, description, confirmLabel } = shareWorkersAsk(row);
  return (
    <Sheet title={title}>
      <SheetScroll>
        <Note>{description}</Note>
        {wrong ? <Wrong words={wrong} /> : null}
        <Foot>
          <Button grow onPress={() => close()}>Not now</Button>
          <Button main grow disabled={busy} onPress={() => make(() => shareWorkers(mine, { machine, row }))}>{confirmLabel}</Button>
        </Foot>
      </SheetScroll>
    </Sheet>
  );
}
