import { useEffect } from "react";
import { settingsAt } from "../acts/settings";
import { useDesk } from "../chats/desk";
import { useMine } from "../machines/mine";
import { useStore } from "../store/store";
import { useHere } from "./here";
import { useStands } from "./talk";
import { stateOf } from "./weigh";

const EVERY_MS = 5000;

/** Asks the open chat's machine, while the chat is before the person, for what stands beside its words as that may have moved. It draws nothing. */
export function Watch() {
  const { chat, key } = useHere();
  const { docs } = useMine();
  const { beside, gauge, now, place: { machine, chain }, weighing } = chat;
  const at = useDesk((desk) => desk.chats[key]?.at);
  const runs = useStore(gauge, ({ streaming }) => streaming);
  const agents = useStore(gauge, ({ agents }) => agents);
  useEffect(() => beside.look("agents", "commands", "goal", "place"), [at, beside, runs]);
  useEffect(() => { if (agents) beside.look("agents"); }, [agents, beside]);
  // What the chat has used is booked by the end of its turn.
  useEffect(() => { if (!runs) void docs(machine, settingsAt(chain)).ask(); }, [chain, docs, machine, runs]);
  useEffect(() => {
    const each = setInterval(() => {
      const { agents, commands } = beside.now.get();
      const { rest } = now.get();
      if (agents?.subagents?.some((row: any) => row.status === "running")) beside.look("agents");
      if (gauge.get().streaming || commands?.length) beside.look("commands");
      if (rest.compacting || rest.agentTasks?.length) chat.again();
    }, EVERY_MS);
    return () => clearInterval(each);
  }, [beside, chat, gauge, now]);
  const read = useStore(now, ({ state }) => state === "there");
  const settings = useStands(({ view }) => view.settings);
  const state = useStore(now, ({ turns }) => stateOf(settings, turns));
  useEffect(() => { if (read && settings && !runs) void weighing.look(state, now.get().turns.length); }, [now, read, runs, settings, state, weighing]);
  return null;
}
