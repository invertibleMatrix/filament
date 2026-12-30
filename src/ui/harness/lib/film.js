// @ts-check
// A chat's browser as live video, drawn (panes/browser.js): the pieces the app's encoder makes of the page
// (desktop/lib/caster.js) decoded by this browser and drawn on a canvas, each as it comes. A browser decodes video for
// a page of its own machine's or over https alone; elsewhere, and where it takes none of the codecs, the page comes as
// pictures, as it did.

/** The codecs a cast comes in, best first: core/browser.js `CAST_CODECS` (its test holds the two together). */
export const FILM_CODECS = Object.freeze(["avc1.640033", "avc1.42e033", "vp8"]);
/** How often the server is told what was drawn last: it sends no more than a page takes. */
const SEEN_MS = 60;

/** A decoder that failed — the graphics chip was reset — is asked for again after a while, so many times. */
export const FILM_REST_MS = 10_000;
const FILM_FAILS = 3;

/** @type {string[] | null} */
let known = null;
let failed = 0;
let restsUntil = 0;
/** The codecs this browser decodes a cast in; null while it is asked, which `then` hears the end of. @param {() => void} then @param {any} [w] @returns {string[] | null} */
export function filmCodecs(then, w = globalThis) {
  if (restsUntil && Date.now() > restsUntil) {
    restsUntil = 0;
    known = null;
  }
  if (known) return known;
  if (typeof w.VideoDecoder?.isConfigSupported !== "function") return (known = []);
  void Promise.all(FILM_CODECS.map((codec) => w.VideoDecoder.isConfigSupported({ codec }).then((/** @type {any} */ s) => (s?.supported ? codec : ""), () => ""))).then((all) => {
    known = all.filter(Boolean);
    then();
  });
  return null;
}
/** This browser failed at one it said it decodes: none is asked for, for a while, or, having failed often, again. */
export const noFilm = () => {
  known = [];
  restsUntil = ++failed < FILM_FAILS ? Date.now() + FILM_REST_MS : 0;
};

/**
 * A canvas the pieces are drawn on. @param {HTMLCanvasElement} canvas
 * @param {{ drew: (f: import("./run-socket.js").CastFrame) => void, seen: (seq: number) => void, broke: (why: string) => void }} to
 *   `drew`: a piece is on the canvas; `seen`: its number, a few times a second; `broke`: this browser decodes it not
 * @param {any} [w]
 */
export function createFilm(canvas, { drew, seen, broke }, w = globalThis) {
  /** @type {any} */
  let decoder = null;
  let codec = "";
  /** The pieces on their way through the decoder, by their numbers. @type {Map<number, import("./run-socket.js").CastFrame>} */
  const under = new Map();
  let last = 0;
  /** @type {any} */
  let telling = null;
  const close = () => {
    if (decoder && decoder.state !== "closed") decoder.close();
    decoder = null;
    codec = "";
    under.clear();
    clearTimeout(telling);
    telling = null;
  };
  /** @param {any} e */
  const failed = (e) => {
    close();
    broke(String(e?.message || e));
  };
  /** @param {any} frame */
  const drawn = (frame) => {
    const seq = Math.round(Number(frame.timestamp) / 1000);
    const f = under.get(seq);
    for (const n of under.keys()) if (n <= seq) under.delete(n);
    if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
      canvas.width = frame.displayWidth;
      canvas.height = frame.displayHeight;
    }
    canvas.getContext("2d")?.drawImage(frame, 0, 0);
    frame.close();
    if (!f) return;
    last = seq;
    telling ??= setTimeout(() => {
      telling = null;
      seen(last);
    }, SEEN_MS);
    drew(f);
  };
  return {
    /** The next piece. One that builds on what never came is left out. @param {import("./run-socket.js").CastFrame} f */
    take(f) {
      try {
        if (f.key && (!decoder || codec !== f.codec)) {
          close();
          codec = String(f.codec);
          decoder = new w.VideoDecoder({ output: drawn, error: failed });
          decoder.configure({ codec, optimizeForLatency: true });
        }
        if (!decoder) return;
        under.set(f.seq, f);
        const data = Uint8Array.from(w.atob(f.data), (/** @type {string} */ c) => c.charCodeAt(0));
        decoder.decode(new w.EncodedVideoChunk({ type: f.key ? "key" : "delta", timestamp: f.seq * 1000, data }));
      } catch (e) {
        failed(e);
      }
    },
    close,
  };
}
