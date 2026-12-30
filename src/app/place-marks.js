// @ts-check
// The git marks of the folders chats work in, read once for whoever asks: the page's header, panel, left bar and Space
// (http/admin/git.js), and the feed of this machine's chats (app/feed-reads.js). Each is answered at once from its last
// read (core/kept-reads.js, the slowness of 11-02) and read again behind its answer once `keptMs` old; where it moved the
// events say so (`git-moved`: which read, and each spelling of the folder it was asked by), so whoever shows it asks again.
import { keptReads } from "../core/kept-reads.js";
import { apartInfo, placeInfo } from "../adapters/git/inspect.js";

/** The git marks kept at most: each place's reads, whole, light and apart, and each repository's places. */
const MARKS_MOST = 1000;

/** @param {{ events?: { publish?: (topic: string, payload: any) => void } | null, keptMs: number }} o */
export function createPlaceMarks({ events = null, keptMs }) {
  const marks = keptReads({
    freshMs: keptMs,
    most: MARKS_MOST,
    onMoved: (key, asked) => {
      const [what, root] = key.split("\n");
      events?.publish?.("git", { type: "git-moved", what, folders: [...new Set([root, ...asked])] });
    },
  });
  return {
    ...marks,
    /**
     * A fenced place's mark: `place`, whole, with the lines it holds that its base lacks (the composer's `+N −N`);
     * `apart`, whole where it is kept apart from its base; `light`, its place and branch alone. A `place` is of the
     * chat the person has open: read again before the lists' many, and as often as it is asked.
     * @param {"place" | "apart" | "light"} what @param {string} root  as the fence gave it @param {string} asked  as the page names it
     * @param {boolean} [fresh]  read now and waited for, however lately it was read
     * @returns {Promise<import("../adapters/git/inspect.js").PlaceInfo>}
     */
    markAt: (what, root, asked, fresh = false) =>
      marks.get(`${what}\n${root}`, () => (what === "place" ? placeInfo(root, { whole: true, sinceBase: true }) : what === "apart" ? apartInfo(root) : placeInfo(root)), { asked, fresh, prompt: what === "place" }),
  };
}
