// @ts-check
// When the person's phones are told of a chat (services/push): what came to need them, and what finished unread, as the
// feed's rows say it (ui/harness/lib/phone-notes.js, handed in at the server's start). A thing is told once it stood a
// few seconds, so one answered at once, or judged by its chat's own mode, rings no one; and not while some window has
// its chat in sight, for as long as it has. What stood when Filament started is the Inbox's. Once told, a thing that
// stands no more is taken back from the phones. The feed is read only while a phone is there to be told.

/** How long a thing stands before it is told. */
const STOOD_MS = 4000;
const LOOK_MS = 1000;

/** A note as it is used here; the rest of it goes to the phone as it is. @typedef {{ id: string, chain: string, kind: "needs" | "finished", body: string, act?: object }} PhoneNote */
/**
 * @param {{
 *   feed: Pick<import("../services/chat-feed.js").ChatFeed, "since" | "listen">, push: Pick<import("../services/push/index.js").Push, "told" | "phone" | "note" | "takeBack">,
 *   notes: (rows: ReadonlyMap<string, any>, machine: string) => PhoneNote[], machine: () => { id: string, name: string }, seenNow: (chain: string) => boolean,
 *   views: (device: string) => boolean, log?: (level: string, line: string) => void, now?: () => number, stoodMs?: number,
 * }} o  `views`: whether the phone only looks on, and so answers nothing
 */
export function createPhoneNotes({ feed, push, notes, machine, seenNow, views, log = () => {}, now = Date.now, stoodMs = STOOD_MS }) {
  /** @type {(() => void) | null} */
  let unlisten = null;
  /** @type {Map<string, any>} */
  const rows = new Map();
  /** @type {string | undefined} */
  let version;
  /** Everything that stands, and since when; 0 for what stood before anyone listened. @type {Map<string, { note: PhoneNote, since: number, to: string[] | null }>} */
  const stands = new Map();
  let reading = false;
  let again = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  const failed = (/** @type {any} */ e) => log("warn", `push: ${e?.message || e}`);
  /** The phones that want to hear of it. @param {PhoneNote} note */
  const wanting = (note) => push.told().filter((device) => push.phone(device)?.wants[note.kind]);
  /** @param {string} id @param {{ note: PhoneNote, to: string[] | null }} one */
  const tell = (id, one) => {
    const { note } = one;
    one.to = wanting(note);
    for (const device of one.to) {
      const { chain, act, ...said } = note;
      push.note(device, { ...said, machine: machine().id, chat: chain, ...(act && !views(device) ? { act } : {}) }).catch(failed);
    }
  };
  const look = () => {
    timer = null;
    let waits = false;
    for (const [id, one] of stands) {
      if (!one.since || one.to) continue;
      if (now() - one.since < stoodMs || seenNow(one.note.chain)) waits = true;
      else tell(id, one);
    }
    if (waits && unlisten) timer = setTimeout(look, Math.min(LOOK_MS, stoodMs)).unref();
  };
  async function read() {
    if (reading) return void (again = true);
    reading = true;
    do {
      again = false;
      const first = version === undefined;
      const said = await feed.since(version).catch((e) => void failed(e));
      if (!said || !unlisten) break;
      if (said.whole) rows.clear();
      for (const id of said.gone) rows.delete(id);
      for (const row of said.rows) rows.set(row.id, row);
      version = said.version;
      const here = new Map(notes(rows, machine().name).map((note) => [note.id, note]));
      for (const [id, one] of stands) {
        const note = here.get(id);
        if (note) one.note = note;
        else {
          stands.delete(id);
          for (const device of one.to ?? []) push.takeBack(device, id).catch(failed);
        }
      }
      for (const [id, note] of here) if (!stands.has(id)) stands.set(id, { note, since: first ? 0 : now(), to: null });
      if (!timer) look();
    } while (again);
    reading = false;
  }
  return {
    /** The phones, or whether there is a key to tell them with, moved. */
    moved() {
      if (push.told().length && !unlisten) {
        unlisten = feed.listen(() => void read());
        void read();
      } else if (!push.told().length && unlisten) this.stop();
    },
    stop() {
      unlisten?.();
      unlisten = null;
      if (timer) clearTimeout(timer);
      timer = null;
      rows.clear();
      stands.clear();
      version = undefined;
    },
  };
}
