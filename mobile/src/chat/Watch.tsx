import { useEffect, useRef } from "react";
import { movesTo } from "../../../src/ui/harness/lib/switch-ask.js";
import { settingsAt } from "../acts/settings";
import { useDesk } from "../chats/desk";
import { useMine } from "../machines/mine";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import { useHere } from "./here";
import type { OpenChat } from "./open";
import type { Row } from "./rows";
import { useStands } from "./talk";
import { stateOf } from "./weigh";

const EVERY_MS = 5000;
/** How many of its rows show something its agent made or looked at. */
const picturesIn = (rows: readonly Row[]) => rows.reduce((n, row) => n + (row.kind === "piece" || (row.kind === "call" && row.call.images?.length) ? 1 : 0), 0);

/** Asks the open chat's machine, while the chat is before the person, for what stands beside its words as that may have moved. It draws nothing. */
export function Watch() {
  const { chat, key, viewOnly } = useHere();
  const { docs } = useMine();
  const { beside, gauge, now, place: { machine, chain }, weighing } = chat;
  const at = useDesk((desk) => desk.chats[key]?.at);
  const runs = useStore(gauge, ({ streaming }) => streaming);
  const agents = useStore(gauge, ({ agents }) => agents);
  useEffect(() => beside.look("agents", "commands", "goal", "place"), [at, beside, runs]);
  const shows = useStore(chat.rows, picturesIn);
  useEffect(() => beside.look("seen"), [at, beside, runs, shows]);
  // A phone that may only look is shown no browser.
  useEffect(() => { if (!viewOnly) beside.look("browser"); }, [at, beside, runs, viewOnly]);
  useEffect(() => { if (agents) beside.look("agents"); }, [agents, beside]);
  // What the chat has used is booked by the end of its turn.
  useEffect(() => { if (!runs) void docs(machine, settingsAt(chain)).ask(); }, [chain, docs, machine, runs]);
  useEffect(() => {
    const each = setInterval(() => {
      const { agents, browser, commands, switching } = beside.now.get();
      const { rest } = now.get();
      if (agents?.subagents?.some((row: any) => row.status === "running")) beside.look("agents");
      if (gauge.get().streaming || commands?.length) beside.look("commands");
      // At rest it is not asked: a page counts as used by each look at it, and would never close.
      if (!viewOnly && (gauge.get().streaming || browser?.busy)) beside.look("browser");
      if (switching?.pending || switching?.move) beside.look("switching");
      if (rest.compacting || rest.agentTasks?.length) chat.again();
    }, EVERY_MS);
    return () => clearInterval(each);
  }, [beside, chat, gauge, now, viewOnly]);
  const hash = useStands(({ view }) => view.settings?.hash);
  // A turn that runs may follow a change of what the chat runs on, and one that ended may have done so to go on elsewhere.
  useEffect(() => beside.look("switching"), [at, beside, hash, runs]);
  useLost(chat);
  const read = useStore(now, ({ state }) => state === "there");
  const settings = useStands(({ view }) => view.settings);
  const state = useStore(now, ({ turns }) => stateOf(settings, turns));
  useEffect(() => { if (read && settings && !runs) void weighing.look(state, now.get().turns.length); }, [now, read, runs, settings, state, weighing]);
  return null;
}

/** A turn that ended for a move to another agent, where no turn went on there: only the machine's own log says so. */
function useLost(chat: OpenChat) {
  const say = useToast();
  const switching = useStore(chat.beside.now, (now) => now.switching);
  const moved = useStore(chat.now, (now) => now.moved);
  const left = useRef<{ to: string; turn: number; /** The reading it is judged after. */ read: number | null } | null>(null);
  useEffect(() => {
    const { turns, live } = chat.now.get();
    const newest = turns.at(-1)?.n ?? 0;
    const was = left.current;
    if (switching?.move) left.current = { to: movesTo(switching.move), turn: newest, read: null };
    else if (!was) return;
    else if (switching || live || newest > was.turn) left.current = null;
    else if (was.read === null) {
      was.read = moved;
      chat.again();
    } else if (moved > was.read) {
      left.current = null;
      say(`No turn went on on ${was.to}. Your next message runs there`);
    }
  }, [chat, moved, say, switching]);
}
