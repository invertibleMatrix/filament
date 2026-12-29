// The chat that is open, where its machine's feed leaves it out: one older than the feed goes back, or an archived one. It
// stands among the feed's rows by a name of its own, in no list.
import { chainIn } from "../acts/changes";
import type { View } from "../chats/types";
import type { Wire } from "../wire/wire";
import type { Row } from "./disk";
import type { Feed } from "./feeds";
import { rowsFrom } from "./shelf";
import { createStore, derive, steady, type Reads } from "./store";

type By = Readonly<Record<string, Feed>>;
type Opened = { key: string; machine: string; row: Row | null };
const NONE: Opened = { key: "", machine: "", row: null };
/** Asked again this long after it was read, or could not be: what is done to it at the computer is said in no feed. */
const AGAIN_MS = 30_000;
const KINDS = "interactive,fork,tick,subagent";

export function createOpened({ wire, feeds, view }: { wire: Pick<Wire, "at">; feeds: Reads<{ by: By }>; view: Reads<View> }) {
  const opened = createStore<Opened>(NONE);
  /** When the machine is asked of the open chat next, and which reading of it is the newest. */
  let due = 0;
  let turn = 0;
  function look() {
    const { chat: key } = view.get();
    if (key !== opened.get().key) {
      due = 0;
      turn++;
      const at = chainIn(key);
      opened.set({ key, machine: at?.machine ?? "", row: null });
    }
    const { machine } = opened.get();
    const chain = chainIn(key)?.chain;
    const feed = feeds.get().by[machine];
    if (!chain || !feed?.version) return;
    // Its feed says it: it is read as soon as that lets it go.
    if (feed.rows[`chat:${chain}`]) return void (due = 0);
    const line = wire.at(machine);
    if (Date.now() < due || line?.standing.get().state !== "live") return;
    due = Infinity;
    const mine = ++turn;
    line.request(`/api/memory/sessions?remotes=1&archived=all&kind=${KINDS}&ids=${encodeURIComponent(chain)}`).then(({ status, body }) => {
      if (status !== 200) throw new Error(`the open chat answered ${status}`);
      const [row = null] = rowsFrom("open", JSON.parse(body).sessions);
      if (mine === turn) opened.set(({ row: was }) => ({ row: steady(was, row) }));
    }).catch(() => {}).finally(() => { if (mine === turn) due = Date.now() + AGAIN_MS; });
  }
  const stops = [view.subscribe(look), feeds.subscribe(look)];
  look();

  let over: { of: Feed; row: Row; feed: Feed } | null = null;
  return {
    /** Every machine's feed, with the open chat in it. */
    now: derive<{ by: By }>([feeds, opened], () => {
      const { by } = feeds.get();
      const { machine, row } = opened.get();
      const of = by[machine];
      if (!of || !row || ["chat", "shelf", "inside"].some((kind) => of.rows[`${kind}:${row.chain}`])) return { by };
      if (over?.of !== of || over.row !== row) over = { of, row, feed: { ...of, rows: { ...of.rows, [row.id]: row } } };
      return { by: { ...by, [machine]: over.feed } };
    }) as Reads<{ by: By }>,
    /** The person changed something on that machine: what it says of the open chat now is another thing. */
    again(machine: string) {
      if (machine !== opened.get().machine) return;
      due = 0;
      look();
    },
    /** Opens a chat that its machine said: it is known before it is asked of. */
    open(key: string, row: Row) {
      due = Date.now() + AGAIN_MS;
      turn++;
      opened.set({ key, machine: chainIn(key)?.machine ?? "", row });
    },
    close: () => stops.forEach((stop) => stop()),
  };
}
