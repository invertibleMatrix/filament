// @ts-check
// The page's host kept in step with the agents' work on disk (the JetBrains plugin of 12-10, lib/host-profile.js): as a
// turn of a chat in the host's project starts, a label in the host's history to take the project's files back to;
// while it runs, and as it ends, the host takes in what changed on disk — an IDE reads that by itself only as its
// window comes to the front, and its window stays in front while Filament's page in it shows the turn. Heard from the
// `turns` topic (lib/bus.js), which says each chat's turn start and end, whatever runs it.

/** How often, while a turn in the host's project runs, the host takes in what changed on disk. */
export const SYNC_EVERY_MS = 1500;

/**
 * @param {{ inProject: (chain: string) => boolean, title: (chain: string) => string,
 *   call: (op: string, args?: Record<string, unknown>) => Promise<any>, every?: number }} o
 *   `inProject`: a chat is the host's project's (sidebar.js `inScopeChat`); `title`: its name, for the label; `call`:
 *   a call to the host (lib/host-profile.js `hostCall`)
 * @returns {{ heard: (msg: any) => void, running: () => string[], stop: () => void }}
 *   `heard`: each message of the page's bus; `running`: the project's chats whose turn runs, as the topic said
 */
export function createHostSync(o) {
  const every = o.every ?? SYNC_EVERY_MS;
  /** The host's project's chats whose turn runs, as the topic last said. @type {Set<string>} */
  const running = new Set();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  const refresh = () => void o.call("refresh");
  const keep = () => {
    if (running.size && !timer) timer = setInterval(refresh, every);
    else if (!running.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  return {
    heard(msg) {
      if (msg?.type !== "turn" || !msg.chainId) return;
      const chain = String(msg.chainId);
      if (msg.holder) {
        // Its holder said again (a move, a lock passed on) is the same turn: one label.
        if (running.has(chain) || !o.inProject(chain)) return;
        running.add(chain);
        void o.call("label", { text: `Filament: before a turn of ${o.title(chain) || "a chat"}` });
      } else {
        // A turn that began before the page heard it ends in the project all the same.
        if (!running.delete(chain) && !o.inProject(chain)) return;
        refresh();
      }
      keep();
    },
    running: () => [...running],
    stop() {
      running.clear();
      keep();
    },
  };
}
