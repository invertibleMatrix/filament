// A chat that has not begun: what the person chose for it, over what its machine starts a new chat with. Its machine makes
// it with its first message, by the desktop's own rules (session-start.js); until then its words are the phone's alone.
import type { Machine } from "../../modules/filament-transport";
import { nestLayer } from "../../../src/ui/lib/settings/editor.js";
import { newWorktreeChoice } from "../../../src/ui/harness/lib/works-in-words.js";
import { sessionStartBody } from "../../../src/ui/harness/session-start.js";
import type { Place } from "../acts/changes";
import type { Send } from "../acts/send";
import { laidOver, leaves, type Change, type Doc, type SettingsDoc } from "../acts/settings";
import type { Desk } from "../chats/types";
import { newSend, type Beside, type Outbox } from "../composer/outbox";
import type { SaidStore } from "../store/said";
import { createStore, derive, steady, type Reads } from "../store/store";
import type { Written } from "../store/written";

/** Its name among the chats, and where its draft is kept: it is on no machine yet. */
export const NEW = "new";
export const DRAFT: Place = { machine: "", chain: NEW };
/** What a machine's new chats start with. */
export const DEFAULTS = "/defaults/settings";
/** Its row is in the lists moments after it is made; it is opened without one where that takes longer. */
const LISTED_MS = 5_000;

export type Folder = { name: string; cwd: string };
/** `project`: null for none. `own`: in a worktree of its own. `busy`: it is being made. */
export type Start = { machine: string; project: Folder | null; own: boolean; busy: boolean };

export function createFresh({ said, send, machines, desk, view, box, written }: {
  said: SaidStore; send: Send; machines: Reads<{ all: readonly Machine[] | null }>; desk: Reads<Desk>; view: Reads<{ machine: string }>; box: Outbox; written: Pick<Written, "get" | "put">;
}) {
  const chosen = createStore<Start>({ machine: "", project: null, own: false, busy: false });
  /** Its settings that the person set, by their paths. */
  const held = createStore<{ flat: Readonly<Record<string, unknown>> }>({ flat: {} });
  /** Those the phone may start one on. */
  const open = () => (machines.get().all ?? []).filter(({ scope }) => scope === "full").map(({ id }) => id);
  const now = derive<Start>([chosen, machines, desk, view], (was) => {
    const all = open();
    const there = (id: string) => desk.get().machines?.some((machine) => machine.id === id && !machine.away);
    const machine = [chosen.get().machine, view.get().machine].find((id) => all.includes(id)) ?? all.find(there) ?? all[0] ?? "";
    return steady(was, { ...chosen.get(), machine, ...(machine === chosen.get().machine ? {} : { project: null, own: false }) });
  });
  /** What it was asked to be made as, and by what name: asked the same again, it is made once, whenever that is. */
  type Asked = { as: string; sendId: string };
  const asked = () => written.get<Asked>(DRAFT.machine, DRAFT.chain, "asked");
  const ask = (what: Asked | undefined) => written.put(DRAFT.machine, DRAFT.chain, "asked", what);

  /** Resolves once the lists have it. */
  const listed = (key: string) => new Promise<void>((done) => {
    const has = () => {
      if (!desk.get().chats[key]) return;
      clearTimeout(timer);
      stop();
      done();
    };
    const stop = desk.subscribe(has);
    const timer = setTimeout(() => { stop(); done(); }, LISTED_MS);
    has();
  });

  return {
    now: now as Reads<Start>, open,
    choose: (what: Partial<Omit<Start, "busy">>) => chosen.set({ ...now.get(), ...what }),
    /** What it starts with, as a chat's own settings are read and changed. */
    doc: (machine: string): SettingsDoc => ({
      now: derive<Doc>([said.now, held], (was) => steady(was, laidOver(said.of(machine, DEFAULTS).body ?? {}, { patch: nestLayer({ ...held.get().flat }) }))),
      ask: () => said.ask(machine, DEFAULTS),
      async write({ patch = {}, unset = [] }: Change) {
        held.set(({ flat }) => ({ flat: { ...Object.fromEntries(Object.entries(flat).filter(([path]) => !unset.includes(path))), ...Object.fromEntries(leaves(patch)) } }));
      },
    }),
    /** Makes it and sends its first message, or has `first` do with it what comes first: then it is called by `text`. `model`: what it runs on, where the person chose none. Fails in words, and nothing of it is lost. */
    async begin(text: string, beside: Beside, model: string, key: (at: Place) => string, first?: (chat: Place) => void): Promise<string> {
      const { machine, project, own } = now.get();
      chosen.set({ machine, busy: true });
      try {
        const cwd = project?.cwd || String((await send(machine, "/memory/projects/everything", { method: "POST", body: {}, again: {} })).said?.cwd ?? "");
        const { "model.name": name, ...flat } = held.get().flat;
        const body = sessionStartBody({ held: flat, ...(own && project ? { worksIn: newWorktreeChoice(cwd, text) } : {}) }, cwd, String(name ?? (flat["model.meta"] ? "" : model)), first ? text.split("\n")[0]!.trim() : "");
        // Its worktree is named for the message, whose words may be others by now.
        const as = JSON.stringify([machine, { ...body, worktree: !!body.worktree }]);
        const { sendId } = asked()?.as === as ? asked()! : { sendId: newSend() };
        await ask({ as, sendId });
        const { at, said: made } = await send(machine, "/sessions", { method: "POST", body: { ...body, sendId }, again: {} });
        const chat = { machine: at, chain: String(made.id) };
        void ask(undefined);
        box.write(DRAFT, "");
        box.attach(DRAFT, []);
        held.set({ flat: {} });
        chosen.set({ own: false });
        if (first) first(chat);
        else void box.post(chat, text, undefined, beside);
        await listed(key(chat));
        return key(chat);
      } finally {
        chosen.set({ busy: false });
      }
    },
  };
}
export type FreshChat = ReturnType<typeof createFresh>;
