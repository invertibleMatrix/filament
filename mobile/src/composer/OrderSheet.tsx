// The Fallback order's sheet: one list for every chat on its machine, saved as it changes, each change with an Undo.
// Its rows, its words and what can be added are the desktop's (lib/account-order.js, lib/add-fallback.js), by the same
// rules (lib/fallback-edit.js). `choice`: the place in it of the chat it was opened from.
import { useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LISTED, PROVIDERS, fallbacksIn, leftOut, nextLine, offersOf, paidUse, rowFacts, tuningChoices, type Order } from "../../../src/ui/harness/lib/fallback-edit.js";
import type { AccountChoice, Row } from "../../../src/ui/harness/lib/fallback-chat.js";
import { identityWords, ordersOf, paidQuestion, paidYes, rowNames, sameRow, waitsFor } from "../../../src/ui/harness/lib/fallback-words.js";
import { Refused } from "../acts/send";
import { Foot } from "../acts/sheets";
import { ACCOUNTS } from "../around/limits";
import { useSaid } from "../around/parts";
import { useDesk, useNow } from "../chats/desk";
import { soft, type Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Field, Item, Label, Line, Note, Segments, Well, Wrong } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { callOf, ORDER, useWhere } from "./fallback";
import { Said } from "./Falls";
import { bookOf } from "./setup";

/** What stands in the sheet: the order, or one step of changing it, whose way back leads to the order. */
type Step = null | { at: "add" } | { at: "model"; row: Row; done: (row: Row) => void } | { at: "name"; of: string | null } | { at: "paid"; id: string };
const CHATS = `${ORDER}/chats`;
const TAGGED: Readonly<Record<string, Tone>> = { amber: "orange", green: "green" };
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function OrderSheet({ machine, choice }: { machine: string; choice: AccountChoice | null }) {
  const say = useToast();
  const now = useNow();
  const { send, said } = useMine();
  const computer = useDesk((desk) => desk.machines?.find(({ id }) => id === machine)?.name) ?? "its computer";
  const [listed, accounts, upstreams, saved, chats] = ["/models?all=1", ACCOUNTS, "/upstreams", ORDER, CHATS].map((path) => useSaid([machine], path)[0]!) as [any, any, any, any, any];
  const book = useMemo(() => {
    const all = bookOf(listed.body, accounts.body, upstreams.body, undefined);
    return { ...all, models: all.models.filter((one) => !one.machine && one.answers !== false) };
  }, [accounts.body, listed.body, upstreams.body]);
  const call = useMemo(() => callOf(send, machine), [machine, send]);
  const [shown, show] = useState<string | null>((choice?.onOrder && choice.preset) || null);
  /** As it was just changed, until the machine has it. */
  const [laid, lay] = useState<Order | null>(null);
  const [opened, setOpened] = useState<Row | null>(null);
  const [step, setStep] = useState<Step>(null);
  const [wrong, setWrong] = useState("");
  const view = saved.body;
  const orders = view ? ordersOf(view) : null;
  const of = orders?.find(({ id }) => id === shown) ?? orders?.[0];
  const ours = !!choice?.onOrder && (choice.preset || null) === (of?.id ?? null);
  const { where = null } = useWhere(call, book.accounts, ours ? choice : null, view, true);
  const back = step ? <Button icon="chevronLeft" small label="Back to the order" onPress={() => setStep(null)} /> : undefined;
  if (!of || !listed.body || !accounts.body)
    return <Sheet title="Fallback order"><SheetScroll>{saved.why || listed.why || accounts.why ? <Wrong words={saved.why || listed.why || accounts.why} /> : <Note>Reading the order…</Note>}</SheetScroll></Sheet>;

  const order: Order = laid ?? of.order;
  const info = of.rows;
  const names = rowNames({ ...book, rows: order.rows });
  const stands = { order, info, names, where, now };
  const failed = (why: Error) => {
    setWrong(why.message);
    void said.ask(machine, ORDER);
  };
  const write = async (body: object) => {
    const { said: kept } = await send(machine, ORDER, { method: "PUT", body });
    said.keep(machine, ORDER, kept);
    return kept;
  };
  /** Outlives the sheet. A later change is never undone with it: the machine refuses what is not as it was saved. */
  const undo = (body: any, kept: any) => () => void write(body.presets ? { was: kept.presets, presets: body.was } : { was: kept.order, order: body.was })
    .then(() => say("Change undone"), (why: Error) => say(why instanceof Refused && why.status === 409 ? "The order changed since, so nothing was undone." : why.message));
  async function put(body: object, words: string) {
    setWrong("");
    try {
      const kept = await write(body);
      say(words, undo(body, kept));
      return kept;
    } catch (why) {
      failed(why as Error);
    }
  }
  const save = (to: Order) => {
    if (laid) return;
    pickTap();
    lay(to);
    const same = JSON.stringify(to.rows) === JSON.stringify(order.rows);
    const body = of.id ? { was: view.presets, presets: view.presets.map((one: any) => (one.id === of.id ? to : one)) } : { was: view.order, order: to };
    void put(body, same || !to.rows.length ? "Fallback order saved" : `Order saved: ${rowNames({ ...book, rows: to.rows }).chain()}`).finally(() => lay(null));
  };
  const change = (part: Partial<Order>) => save({ ...order, ...part });
  const savePresets = (to: readonly object[], words: string) => put({ was: view.presets ?? [], presets: to }, words);
  const swap = (row: Row, by?: Row) => save({ ...order, rows: by ? order.rows.map((one) => (sameRow(one, row) ? by : one)) : order.rows.filter((one) => !sameRow(one, row)) });
  const add = (row: Row) => {
    setStep(null);
    save({ ...order, rows: [...order.rows, row] });
  };

  if (step?.at === "name") {
    const was = orders!.find(({ id }) => id && id === step.of);
    const named = (typed: string) => {
      const name = typed.trim();
      setStep(null);
      if (!name || name === was?.name) return;
      if (was) return void savePresets(view.presets.map((one: any) => (one.id === was.id ? { ...one, name } : one)), `Preset renamed: ${name}`);
      const { rows, then, goBack, goOn, paid } = order;
      void savePresets([...(view.presets ?? []), { name, rows, then, goBack, goOn, paid }], `Preset saved: ${name}`).then((kept) => { if (kept) show(kept.presets.at(-1).id); });
    };
    return <Sheet title={was ? `Rename ${was.name}` : "New preset"} sub={was ? undefined : "A copy of the order, to change as you like"} lead={back}><Name first={was?.name ?? ""} yes={was ? "Rename" : "Save"} onName={named} onBack={() => setStep(null)} /></Sheet>;
  }
  if (step?.at === "model")
    return (
      <Sheet tall title={names.full(step.row)} sub="The model it goes on with" lead={back}>
        <Model row={step.row} book={book} keeps={!!names.login(step.row.upstream)} taken={(row) => order.rows.some((one) => sameRow(one, row))} onPick={(row) => { setStep(null); step.done(row); }} />
      </Sheet>
    );
  if (step?.at === "add")
    return <Sheet tall title="Add a fallback" sub="An account and its model" lead={back}><Add {...{ book, order, names, now }} onAdd={add} onModel={(row) => setStep({ at: "model", row, done: add })} /></Sheet>;
  if (step?.at === "paid") {
    const { payment, name, row } = paidUse(step.id, stands)!;
    const { title, text, month, yes } = paidQuestion(name, payment.billing === "metered", { model: row ? names.model(row) : "", month: row?.month });
    const allow = () => {
      setStep(null);
      void pay(step.id, "allow");
    };
    return (
      <Sheet title={title} lead={back}>
        <SheetScroll key="paid">
          <Note>{text}</Note>
          {month ? <View style={styles.apart}><Well><Item title={month.label} value={month.spent} /></Well></View> : null}
          <Foot><Button grow onPress={() => setStep(null)}>Not now</Button><Button grow main onPress={allow}>{yes}</Button></Foot>
        </SheetScroll>
      </Sheet>
    );
  }

  /** What the order does at a connection that costs money: its hour of paid use first, then what the order says of it. */
  async function pay(id: string, to: string) {
    const { payment, allowed } = paidUse(id, stands)!;
    try {
      if (to === "allow" ? !allowed : allowed) {
        await send(machine, `/agent-accounts/${encodeURIComponent(id)}/payment`, to === "allow" ? { method: "POST", body: paidYes(payment), again: {} } : { method: "DELETE", again: {} });
        say(`${names.full({ upstream: id })} · ${to === "allow" ? "Paid use is allowed for an hour." : "Paid use is off again. A turn already sent may still cost money."}`);
        await Promise.all([said.ask(machine, ORDER), said.ask(machine, ACCOUNTS)]);
      }
    } catch (why) {
      return failed(why as Error);
    }
    const [had, wants] = [order.paid?.[id] || "ask", to === "skip" ? "skip" : "ask"] as const;
    if (had !== wants) change({ paid: { ...order.paid, [id]: wants } });
  }
  async function useInAll() {
    try {
      const { said: { was, left = [] } } = await send(machine, CHATS, { method: "POST", body: { all: true } });
      void said.ask(machine, CHATS);
      const missed = (kept: any[]) => (kept.length ? ` · ${kept.length} could not be changed` : "");
      say(`${was.length} ${plural(was.length, "chat uses", "chats use")} the order now${missed(left)}`, () => void send(machine, CHATS, { method: "POST", body: { chats: was } })
        .then(({ said: { left: kept = [] } }) => { say(`Change undone${missed(kept)}`); void said.ask(machine, CHATS); }, (why: Error) => say(why.message)));
    } catch (why) {
      failed(why as Error);
    }
  }

  const { rows } = order;
  const out = leftOut(book.accounts, rows, names);
  const waits = rows.length ? waitsFor({ order, rows: info }, names, now) : [];
  const alone = !of.id && rows.length ? chats.body?.alone || 0 : 0;
  const paid = [...new Set(rows.map(({ upstream }) => upstream))].map((id) => ({ id, use: paidUse(id, stands) }));
  return (
    <Sheet tall title="Fallback order" sub={`For every chat on ${computer}`}>
      <SheetScroll>
        <Note>A chat keeps the account it runs on. When that is out of room or fails, Filament goes on with the first row that has room.</Note>
        <View style={styles.presets}>
          {orders!.map(({ id, name }) => <Pick key={id ?? ""} on={id === of.id} words={id ? name : "Default"} onPress={() => { show(id); setOpened(null); setWrong(""); }} />)}
          <Pick words="New preset" icon onPress={() => setStep({ at: "name", of: null })} />
        </View>
        {of.id ? (
          <View style={styles.does}>
            <Button small onPress={() => setStep({ at: "name", of: of.id })}>Rename</Button>
            <Button small bad onPress={() => {
              const n = chats.body?.presets?.[of.id!] || 0;
              void savePresets(view.presets.filter(({ id }: any) => id !== of.id), `${of.name} deleted${n ? ` · ${n} ${plural(n, "chat uses", "chats use")} the default order now` : ""}`).then((kept) => { if (kept) show(null); });
            }}>Delete</Button>
          </View>
        ) : null}
        {alone ? (
          <View style={styles.apart}>
            <Note>{`${alone} ${plural(alone, "chat runs", "chats run")} on one account alone, so ${plural(alone, "it won't", "they won't")} fall back.`}</Note>
            <View style={styles.does}><Button small onPress={() => void useInAll()}>{`Use the order in ${plural(alone, "it", "them")}`}</Button></View>
          </View>
        ) : null}
        {wrong ? <Wrong words={wrong} /> : null}
        <Label>Order</Label>
        {rows.length || out.length ? (
          <Well>
            {rows.map((row, i) => (
              <Place
                key={`${row.upstream} ${row.model ?? ""}`} n={i + 1} of={rows.length} title={row.model ? names.place(row) : names.full(row)} facts={rowFacts(row, stands)} open={sameRow(opened, row)} runs={row.model ? names.runs(row) : names.login(row.upstream) ? "The chat's own model" : ""}
                onOpen={() => setOpened(sameRow(opened, row) ? null : row)}
                onMove={(by) => { const to = rows.slice(); to.splice(i + by, 0, ...to.splice(i, 1)); save({ ...order, rows: to }); }}
                onModel={() => setStep({ at: "model", row, done: (to) => { setOpened(to); swap(row, to); } })}
                onOut={() => { setOpened(null); swap(row); }}
              />
            ))}
            {out.map((one) => (
              <Item key={one.upstream} lead={<><View style={styles.n} /><Tile maker={names.maker(one)} size={30} /></>} title={names.full(one)} sub={`${identityWords(one)} · not in the order`} end={<Button small label={`Include ${names.full(one)}`} onPress={() => add({ upstream: one.upstream, model: null })}>Include</Button>} />
            ))}
          </Well>
        ) : null}
        {rows.length ? null : <Note>No fallbacks yet. A chat stops when the account it runs on is out of room.</Note>}
        <View style={styles.does}><Button small icon="plus" onPress={() => setStep({ at: "add" })}>Add a fallback…</Button></View>
        <View style={styles.next}><Said words={ours && !where ? [] : nextLine(where, order, info, names, now)} /></View>
        {rows.length ? <Note>{waits.length ? `While you are away, a chat could stop here: ${waits.join(" · ")}.` : "While you are away, a chat goes on by itself down this order."}</Note> : null}
        <Label>When one runs out</Label>
        <Segments label="When a row has no room" value={order.then} onPick={(then) => change({ then })} options={[{ id: "next", label: "Go to the next" }, { id: "ask", label: "Stop and ask me" }]} />
        <View style={styles.apart}>
          <Well>
            <Item title="Go back to your pick when it has room" sub="at the start of the chat's next turn" on={order.goBack === true} onPress={() => change({ goBack: !order.goBack })} />
            <Item title="Go on in a new turn when a limit cuts a turn short" sub="by itself, also while you are away" on={order.goOn === true} onPress={() => change({ goOn: !order.goOn })} />
          </Well>
        </View>
        {paid.map(({ id, use }) => (use ? (
          <View key={id}>
            <Label>{`Paid use · ${use.name}`}</Label>
            <Segments label={`Paid use of ${use.name}, when the order reaches it`} value={use.mode} options={use.options} onPick={(to) => (to === use.mode ? undefined : to === "allow" ? setStep({ at: "paid", id }) : void pay(id, to))} />
            <Note>{["What the order does when it reaches it.", use.says && `${use.says}.`.replace(/\.\.$/, "."), use.spend && `${use.spend}.`].filter(Boolean).join(" ")}</Note>
          </View>
        ) : null))}
      </SheetScroll>
    </Sheet>
  );
}

function Pick({ words, on, icon, onPress }: { words: string; on?: boolean; icon?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press sinks state={on === undefined ? undefined : { selected: on }} onPress={onPress} style={[styles.pick, { backgroundColor: on ? c.blue : c.ctl }]}>
      {icon ? <Icon name="plus" size={14} color={c.l2} /> : null}
      <Words size={14} weight={600} tone={icon ? "l2" : "l1"} color={on ? "#fff" : undefined}>{words}</Words>
    </Press>
  );
}

/** A row of the order; a press on it shows how a chat goes on there and what can be done with it. */
function Place({ n, of, title, facts, open, runs, onOpen, onMove, onModel, onOut }: {
  n: number; of: number; title: string; facts: ReturnType<typeof rowFacts>; open: boolean; runs: string; onOpen: () => void; onMove: (by: 1 | -1) => void; onModel: () => void; onOut: () => void;
}) {
  const c = useColors();
  const { name, maker, brief, bill, use, sub, how, line } = facts;
  const tone = TAGGED[bill.tone];
  return (
    <View>
      <Press label={`${name}, position ${n} of ${of}. ${brief}. ${bill.label}`} state={{ expanded: open }} onPress={onOpen} style={styles.row}>
        <Words size={13} weight={600} tone="l3" style={[digits, styles.n]}>{String(n)}</Words>
        <Tile maker={maker} size={30} />
        <View style={styles.fill}>
          <Words weight={500} numberOfLines={1}>{title}</Words>
          <Words size={13} tone="l2" numberOfLines={1}>{brief}</Words>
        </View>
        <View style={[styles.bill, { backgroundColor: tone ? soft(c[tone], 0.17) : c.ctl }]}><Words size={11.5} weight={600} color={tone ? c[tone] : c.l2}>{bill.label}</Words></View>
        <Icon name={open ? "chevronUp" : "chevronDown"} size={16} color={c.l3} />
      </Press>
      {open ? (
        <View style={styles.more}>
          <Words size={13} tone="l2" line={19}>{[name !== title && name, sub, use].filter(Boolean).join(" · ")}</Words>
          <Words size={13} tone="l2" line={19}><Words size={13} weight={600}>{how}</Words>{`: ${line}`}</Words>
          <View style={styles.acts}>
            {runs ? <Button small label={`Model for ${name}: ${runs}`} onPress={onModel}>{runs}</Button> : null}
            <Button small icon="arrowUp" label={`Move up · ${name}`} disabled={n === 1} onPress={() => onMove(-1)}>Up</Button>
            <Button small icon="arrowDown" label={`Move down · ${name}`} disabled={n === of} onPress={() => onMove(1)}>Down</Button>
            <Button small bad label={`Leave out · ${name}`} onPress={onOut}>Leave out</Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Name({ first, yes, onName, onBack }: { first: string; yes: string; onName: (name: string) => void; onBack: () => void }) {
  const [name, setName] = useState(first);
  return (
    <SheetScroll>
      <Well><Line label="Its name" value={name} onChange={setName} onDone={() => onName(name)} placeholder="Night" autoFocus selected most={40} /></Well>
      <Foot><Button grow onPress={onBack}>Cancel</Button><Button grow main disabled={!name.trim()} onPress={() => onName(name)}>{yes}</Button></Foot>
    </SheetScroll>
  );
}

type Book = ReturnType<typeof bookOf>;
/** What a row runs: a model of its connection, and for the one chosen its effort and context window. What it leaves unsaid is the chat's own. */
function Model({ row, book, keeps, taken, onPick }: { row: Row; book: Book; keeps: boolean; taken: (row: Row) => boolean; onPick: (row: Row) => void }) {
  const c = useColors();
  const [at, choose] = useState(row);
  const [asked, setAsked] = useState("");
  const list = useMemo(() => offersOf(row.upstream, book), [book, row.upstream]);
  const words = asked.trim().toLowerCase();
  const hits = list.filter(({ name, model }) => `${name} ${model}`.toLowerCase().includes(words));
  const option = (name: string, next: Row, ids: readonly (string | null)[]): ReactNode => {
    const on = ids.includes(at.model || null);
    const held = !on && taken(next);
    return <Item key={next.model ?? ""} title={name} sub={held ? "In the order" : undefined} picked={on} onPress={held ? undefined : () => { pickTap(); if (!on) choose(next); }} />;
  };
  return (
    <>
      {list.length > 8 ? <Field value={asked} onChange={setAsked} placeholder="Search models" /> : null}
      <SheetScroll style={styles.rest}>
        {tuningChoices(at, book.families).map((one) => (
          <View key={one.label}>
            <Label first>{one.label}</Label>
            <View style={styles.presets}>{one.options.map(({ id, label }) => <Pick key={id} words={label} on={id === one.value} onPress={() => { pickTap(); choose(one.as(id)); }} />)}</View>
          </View>
        ))}
        <Label>Model</Label>
        <Well>
          {[keeps && !words ? option("The chat's own model", { upstream: row.upstream, model: null }, [null]) : null, ...hits.slice(0, LISTED).map((one) => option(one.name, { upstream: row.upstream, model: one.model }, one.ids))]}
        </Well>
        {hits.length > LISTED ? <Note>{`${hits.length - LISTED} more. Write to find one.`}</Note> : hits.length ? null : <Note>No model matches.</Note>}
      </SheetScroll>
      <View style={[styles.use, { borderTopColor: c.hair }]}><Button grow main disabled={!sameRow(at, row) && taken(at)} onPress={() => onPick(at)}>{`Use ${rowNames({ ...book, accounts: [] }).runs(at) || "the chat's own model"}`}</Button></View>
    </>
  );
}

function Add({ book, order, names, now, onAdd, onModel }: { book: Book; order: Order; names: ReturnType<typeof rowNames>; now: number; onAdd: (row: Row) => void; onModel: (row: Row) => void }) {
  const { tabs, rows } = fallbacksIn({ group: book.accounts, models: book.models, families: book.families, order, names, now });
  const [tab, setTab] = useState<string>(tabs[0]?.id ?? PROVIDERS);
  const here = rows(tab);
  return (
    <SheetScroll>
      {tabs.length > 1 ? <View style={styles.presets}>{tabs.map(({ id, label }) => <Pick key={id} words={label} on={id === tab} onPress={() => setTab(id)} />)}</View> : null}
      {here.length ? (
        <Well>
          {here.map(({ row, sub, held }) => {
            const [name, runs] = [names.full(row), names.runs(row) || "The chat's own model"];
            return (
              <Item
                key={`${held} ${row.upstream} ${row.model ?? ""}`} lead={<Tile maker={names.maker(row)} size={30} />} title={name} sub={held ? sub : [runs, sub].filter(Boolean).join("\n")} value={held ? "In the order" : undefined}
                onPress={held ? undefined : () => onModel(row)} label={held ? undefined : `${name}, ${runs}. Pick another model`} end={held ? undefined : <Button small label={`Add ${name} · ${runs}`} onPress={() => onAdd(row)}>Add</Button>}
              />
            );
          })}
        </Well>
      ) : <Note>Nothing here to add.</Note>}
      <Note>Another account or a provider's key is added on the computer, in Settings.</Note>
    </SheetScroll>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  rest: { flexGrow: 1, flexBasis: 0 },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: 7, paddingTop: 12, paddingHorizontal: 2 },
  pick: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 13, borderRadius: 17 },
  does: { flexDirection: "row", gap: 8, paddingTop: 10, paddingHorizontal: 2 },
  apart: { marginTop: 10 },
  next: { paddingTop: 10, paddingHorizontal: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 54, paddingVertical: 8, paddingHorizontal: 13 },
  n: { width: 14 },
  bill: { minHeight: 21, justifyContent: "center", paddingHorizontal: 8, borderRadius: 7 },
  more: { gap: 6, paddingBottom: 12, paddingLeft: 38, paddingRight: 13 },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: 7, paddingTop: 4 },
  use: { flexDirection: "row", paddingVertical: 10, paddingHorizontal: 14, borderTopWidth: 1 },
});
