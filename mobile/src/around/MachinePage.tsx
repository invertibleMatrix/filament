// One page of a machine's settings. What a phone may change is changed here; the rest is shown, or said to be on the
// computer. The names and words are the desktop's (src/ui/harness/lib/new-chat-words.js, modes.js).
import { useRef, type ReactNode } from "react";
import { View } from "react-native";
import { sessionAge } from "../../../src/ui/harness/lib/labels.js";
import { MODES, ruleWords } from "../../../src/ui/harness/lib/modes.js";
import { cardWaits, MODE_ROW, SWITCHES, WAIT_ROW } from "../../../src/ui/harness/lib/new-chat-words.js";
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import type { Machine } from "../../modules/filament-transport";
import type { Tone } from "../look/colors";
import { makerOf, Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { useMachines, useMine, useStanding } from "../machines/mine";
import { may } from "../machines/words";
import { Item, Label, Note, Segments, Well } from "../parts/Group";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { UNSAID, type Said } from "../store/said";
import { useStore } from "../store/store";
import { DEFAULTS, type Knobs } from "./knobs";
import { ACCOUNTS, lineOf, nameOf, plansOf } from "./limits";
import { AccountSheet } from "./LimitsSheet";
import { Page, saidWords, useSaid } from "./parts";

type Drawn = (props: { machine: Machine }) => ReactNode;
export const MACHINE_PAGES: readonly { id: string; name: string; icon: IconName; tone: Tone; Body: Drawn }[] = [
  { id: "providers", name: "Providers", icon: "cable", tone: "orange", Body: Providers },
  { id: "agents", name: "Coding agents", icon: "bot", tone: "teal", Body: Agents },
  { id: "permissions", name: "Permissions", icon: "shieldCheck", tone: "green", Body: Permissions },
  { id: "instructions", name: "Instructions", icon: "notepadText", tone: "yellow", Body: Instructions },
  { id: "context", name: "Context", icon: "layers", tone: "gray", Body: Context },
  { id: "memory", name: "Memory", icon: "brain", tone: "pink", Body: Memory },
  { id: "remote", name: "Remote access", icon: "wifi", tone: "blue", Body: Remote },
];

export function MachinePage({ page, machine: id }: { page: string; machine: string }) {
  const machine = useMachines((now) => now.all?.find((one) => one.id === id));
  const { name, Body } = MACHINE_PAGES.find((one) => one.id === page)!;
  return <Page title={name} sub={machine ? `On ${machine.name}` : undefined}>{machine ? <Body machine={machine} /> : <Note>This phone is not paired with it any more.</Note>}</Page>;
}

/** A list the machine says, and, where it did not, why. */
function useOf(machine: Machine, path: string): [any, ReactNode, Said] {
  const [said = UNSAID] = useSaid([machine.id], path);
  const away = useStanding(machine).state !== "live";
  const why = saidWords(said, { name: machine.name, away });
  return [said.shut ? undefined : said.body, why ? <View key="why" accessibilityLiveRegion="polite"><Note>{why}</Note></View> : null, said];
}
const COMPUTER = "on the computer.";

function Providers({ machine }: { machine: Machine }) {
  const [body, why] = useOf(machine, "/upstreams");
  const all = ((body?.upstreams ?? []) as any[]).filter((one) => !one.agent);
  return (
    <>
      {why}
      {all.length ? (
        <Well>
          {all.map((one) => (
            <Item
              key={one.id} lead={<Tile maker={makerOf({ model: "", upstream: one.id })} size={30} />} title={String(one.name)}
              sub={[one.enabled ? "" : "Off", one.provider?.plan?.label, one.machine ? "Another machine's models" : one.key?.stored || one.key?.from ? "Its key is kept there" : one.provider?.keyless ? "" : "No key"].filter(Boolean).join(" · ") || undefined}
            />
          ))}
        </Well>
      ) : body ? <Note>No provider is set up there.</Note> : null}
      <Note>{`Keys, addresses and which models show are set ${COMPUTER}`}</Note>
    </>
  );
}

function Agents({ machine }: { machine: Machine }) {
  const { open } = useSheet();
  const [body, why] = useOf(machine, ACCOUNTS);
  const rows = (body?.agents ?? []) as AgentRow[];
  const { shown, quiet } = plansOf([{ machine: machine.id, rows }]);
  const plans = [...shown, ...quiet];
  const off = rows.filter((row) => row.off);
  return (
    <>
      {why}
      {plans.length ? (
        <Well>
          {plans.map((plan) => (
            <Item key={plan.key} lead={<Tile maker={makerOf({ agent: plan.row.agent })} size={30} />} title={nameOf(plan)} sub={lineOf(plan, Date.now(), true).words || undefined} goes onPress={() => open(<AccountSheet machine={machine.id} upstream={plan.row.upstream} alone />)} />
          ))}
        </Well>
      ) : body ? <Note>No coding agent is connected there.</Note> : null}
      {off.length ? <><Label>Off</Label><Well>{off.map((row) => <Item key={row.upstream} lead={<Tile maker={makerOf({ agent: row.agent })} size={30} />} title={`${row.agentName} · ${row.label}`} />)}</Well></> : null}
      <Note>{`Installing one, signing in and turning one off are done ${COMPUTER}`}</Note>
    </>
  );
}

/** The settings new chats there start with, whether this phone may change them, and how. */
function useKnobs(machine: Machine) {
  const knobs = useMine().knobs(machine.id);
  const say = useToast();
  const [body, why] = useOf(machine, DEFAULTS);
  const now = useStore(knobs.now, (all) => all);
  const set = machine.scope === "full" ? (path: string, value: unknown) => void knobs.set(path, value).catch((error: Error) => say(error.message)) : undefined;
  return { now, set, why, body };
}
type Set = ReturnType<typeof useKnobs>["set"];

/** The first thing it says: what it does. The computer's page has the rest. */
const first = (words: string) => (/^.*?[.?!:](?=\s|$)/.exec(words)?.[0] ?? words).replace(/:$/, ".");

function Switch({ path, now, set }: { path: string; now: Knobs; set: Set }) {
  const { label, desc, on: dflt } = SWITCHES[path]!;
  const on = typeof now[path] === "boolean" ? !!now[path] : dflt === true;
  return <Item title={label} sub={first(desc)} on={on} onPress={set && (() => set(path, !on))} />;
}

/** One of a few, in a menu. */
function Choice({ title, sub, options, value, onPick }: { title: string; sub?: string; options: readonly { value: string; label: string }[]; value: string; onPick?: (value: string) => void }) {
  const { open, close } = useMenu();
  const at = useRef<View>(null);
  const label = options.find((one) => one.value === value)?.label ?? value;
  const choose = () => open({ at: rectOf(at.current), body: <MenuItems items={options.map((one) => ({ label: one.label, picked: one.value === value, onPress: () => { close(); if (one.value !== value) onPick?.(one.value); } }))} /> });
  return <Item ref={at} title={title} sub={sub} value={label} goes={!!onPick} onPress={onPick && choose} />;
}

function OnlyLooks({ machine }: { machine: Machine }) {
  return machine.scope === "full" ? null : <Note>{`This phone only looks at ${machine.name}: it changes nothing there.`}</Note>;
}

type Rule = { tool: string; pattern: string; verdict: string };
const rulesIn = (list: unknown) => (Array.isArray(list) ? (list as Rule[]) : []);
const same = (a: Rule, b: Rule) => a.tool === b.tool && a.pattern === b.pattern && a.verdict === b.verdict;

const MODE_TONE: Readonly<Record<string, Tone>> = { "read-only": "blue", edit: "green", ask: "indigo", auto: "red" };

function Permissions({ machine }: { machine: Machine }) {
  const { now, set, why, body } = useKnobs(machine);
  if (!body) return why;
  const mode = String(now["loop.permissions"] ?? "edit");
  const waits = cardWaits(now["loop.cardWait"]);
  // A pack's rules stand with the person's own, and go with the pack alone.
  const own = rulesIn(body.layer?.loop?.rules);
  const packs = rulesIn(body.flat?.["loop.rules"]).filter((rule) => !own.some((one) => same(one, rule)));
  const yours = rulesIn(now["loop.rules"]).filter((rule) => !packs.some((one) => same(one, rule)));
  const forget = (rule: Rule) => {
    const left = yours.filter((one) => !same(one, rule));
    set?.("loop.rules", left.length ? left : undefined);
  };
  return (
    <>
      {why}
      <OnlyLooks machine={machine} />
      <Label>{MODE_ROW.label}</Label>
      <Well>
        {MODES.map(({ id, label, icon, desc }) => (
          <Item key={id} lead={<Tile icon={icon as IconName} tone={MODE_TONE[id]} size={30} />} title={label} sub={desc} picked={mode === id} onPress={set && (() => { if (mode !== id) set("loop.permissions", id); })} />
        ))}
      </Well>
      <Note>{MODE_ROW.desc}</Note>
      <Label>When it asks</Label>
      <Well>
        <Switch path="loop.learnedPermissions.enabled" now={now} set={set} />
        <Choice title={WAIT_ROW.label} sub={first(WAIT_ROW.desc)} options={waits.options} value={String(waits.now)} onPick={set && ((value) => set("loop.cardWait", Number(value)))} />
      </Well>
      <Label>What it may and may not do</Label>
      {yours.length + packs.length ? (
        <Well>
          {[...yours, ...packs].map((rule) => {
            const words = ruleWords(rule).replaceAll("`", "");
            return <Item key={`${rule.tool} ${rule.pattern} ${rule.verdict}`} title={words} end={set && yours.includes(rule) ? <Forget what={words} onPress={() => forget(rule)} /> : undefined} />;
          })}
        </Well>
      ) : <Note>No rule yet. Always allow, where the agent asks, makes one.</Note>}
      <Note>{`The folders it may also read, the commands it never runs and the text hidden from the model are set ${COMPUTER}`}</Note>
    </>
  );
}
const Forget = ({ what, onPress }: { what: string; onPress: () => void }) => <Press label={`Forget: ${what}`} slop={8} onPress={onPress}><Words size={14} weight={600} tone="blue">Forget</Words></Press>;

function Instructions({ machine }: { machine: Machine }) {
  const { now, set, why, body } = useKnobs(machine);
  if (!body) return why;
  const told = String(now["instructions.session"] ?? "").trim();
  return (
    <>
      {why}
      <OnlyLooks machine={machine} />
      <Label>What every chat is also told</Label>
      {told ? <Well><View style={{ paddingVertical: 11, paddingHorizontal: 13 }}><Words size={15} line={22} selectable>{told}</Words></View></Well> : <Note>Nothing yet.</Note>}
      <Label>Instruction files</Label>
      <Well><Switch path="instructions.load" now={now} set={set} /></Well>
      <Label>The web</Label>
      <Well>
        <Switch path="plugins.web.fetch" now={now} set={set} />
        <Switch path="plugins.web.search" now={now} set={set} />
        <Switch path="plugins.browser" now={now} set={set} />
      </Well>
      <Note>{`The words themselves, which files are read and hooks are set ${COMPUTER}`}</Note>
    </>
  );
}

/** What a message does where the chat's window is full, its cache is cold, or what goes ahead of it changed. */
const ASKS = [
  { path: "context.compaction.mode", title: "When the chat is full", sub: "Before Filament makes room by summing up earlier turns", ask: "ask", goes: "auto", yes: "Ask me", no: "Just do it" },
  { path: "context.compaction.resumeQuestion", title: "Back after a break", sub: "The cache went cold: a message reads the whole chat at the full price", ask: true, goes: false, yes: "Ask me", no: "Send as it is" },
  { path: "context.compaction.changeQuestion", title: "After an update", sub: "Filament, an MCP server or a tool changed: the chat is written to the cache anew", ask: true, goes: false, yes: "Ask me", no: "Send as it is" },
] as const;

function Context({ machine }: { machine: Machine }) {
  const { now, set, why, body } = useKnobs(machine);
  if (!body) return why;
  return (
    <>
      {why}
      <OnlyLooks machine={machine} />
      {ASKS.map(({ path, title, sub, ask, goes, yes, no }) => {
        const asks = now[path] !== goes;
        return (
          <View key={path} style={{ gap: 7 }}>
            <Label>{title}</Label>
            <View pointerEvents={set ? "auto" : "none"}><Segments label={title} options={[{ id: "ask", label: yes }, { id: "go", label: no }]} value={asks ? "ask" : "go"} onPick={(id) => { if ((id === "ask") !== asks) set?.(path, id === "ask" ? ask : goes); }} /></View>
            <Note>{sub}</Note>
          </View>
        );
      })}
      <Note>{`The line it makes room at, and how, are set ${COMPUTER}`}</Note>
    </>
  );
}

function Memory({ machine }: { machine: Machine }) {
  const [body, why] = useOf(machine, "/memory/models");
  const [scopes] = useOf(machine, "/memory/claims/scopes");
  const claims = ((scopes?.scopes ?? []) as any[]).reduce((n, scope) => n + (Number(scope.claims) || 0), 0);
  const model = body?.models?.summarizer === "off" ? "None: it learns nothing" : body?.models?.now;
  return (
    <>
      {why}
      {body ? (
        <Well>
          <Item title="Memory" value={body.enabled ? "On" : "Off"} />
          {body.enabled && model ? <Item title="It learns with" value={String(model)} /> : null}
          {scopes ? <Item title="What it holds" value={`${claims.toLocaleString("en-US")} memories`} /> : null}
        </Well>
      ) : null}
      <Note>{`Its model, what is left out of it and what it knows of you are set ${COMPUTER}`}</Note>
    </>
  );
}

function Remote({ machine }: { machine: Machine }) {
  const [body, why] = useOf(machine, "/remote/devices");
  // Those its agents sign in with are no device of the person's.
  const devices = ((body?.devices ?? []) as any[]).filter((one) => one.scope !== "agent" && one.revokedAt == null).sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
  return (
    <>
      {why}
      {devices.length ? (
        <>
          <Label end={String(devices.length)}>Paired with it</Label>
          <Well>
            {devices.map((one) => {
              const age = one.lastSeenAt ? sessionAge(new Date(one.lastSeenAt).toISOString()) : "";
              return <Item key={one.id} lead={<Tile icon={one.kind === "app" || one.id === machine.device ? "smartphone" : "monitor"} tone="gray" size={30} />} title={one.id === machine.device ? `${one.name} (this phone)` : String(one.name)} sub={may(one.scope)} value={age} />;
            })}
          </Well>
        </>
      ) : null}
      <Note>{`A new code, letting a device go and what it may do are ${COMPUTER}`}</Note>
    </>
  );
}
