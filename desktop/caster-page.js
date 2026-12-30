// @ts-check
// The page of the window no one sees that makes a Browser tab's video (lib/caster.js): the tab as the app's own capture
// hands it over, each frame through the machine's video encoder, out in pieces a page anywhere decodes. A captured tab
// paints as one in sight does, the parked one too. A classic script: a page read from a file takes no module.

/** The most frames a second. */
const FPS = 60;
/** The bits a second a cast starts with, and goes down and up to: down as a page falls behind, up again after a while without. */
const RATE = 4_000_000;
const RATE_LEAST = 300_000;
const RATE_MOST = 8_000_000;
const GROWS_MS = 5000;
/** A page come to rest is sent again this soon, this often: what moved came rough, and nothing more comes to mend it. */
const STILL_MS = 150;
const STILLS = 3;
/** A tab held still goes on this long after: the frames painted meanwhile are on their way until then. */
const HELD_MS = 120;
/** The frames that may wait in the encoder: past them one is left out, for a newer one comes. */
const QUEUED = 2;

/**
 * The encoder's words for a codec it can make at that size, the machine's own chip first; null where it makes none.
 * @param {any} Encoder @param {readonly string[]} codecs @param {{ width: number, height: number }} size
 */
async function configFor(Encoder, codecs, size) {
  for (const codec of codecs)
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"]) {
      const config = { codec, ...size, bitrate: RATE, framerate: FPS, latencyMode: "realtime", hardwareAcceleration, ...(codec.startsWith("avc1") ? { avc: { format: "annexb" } } : {}) };
      const said = await Encoder.isConfigSupported(config).catch(() => null);
      if (said?.supported) return config;
    }
  return null;
}

/**
 * One tab's video: each frame that is read encoded and sent, until it is stopped or its tab goes.
 * @param {{ read: () => Promise<{ done: boolean, value?: any }>, codecs: readonly string[], size: { width: number, height: number }, cut?: boolean,
 *   send: (piece: { key: boolean, codec: string, data: Uint8Array }) => void, lost: (why: string) => void, Encoder?: any, Frame?: any,
 *   after?: (fn: () => void, ms: number) => any, cancel?: (t: any) => void }} o
 *   `read`: the capture's next frame; `cut`: the video is its top left corner, of `size`; `lost`: it ended by itself, and why
 */
function castVideo({ read, codecs, size, cut = false, send, lost, Encoder = /** @type {any} */ (globalThis).VideoEncoder, Frame = /** @type {any} */ (globalThis).VideoFrame, after = setTimeout, cancel = clearTimeout }) {
  let over = false;
  let wantsKey = true;
  let rate = RATE;
  let stills = 0;
  /** The newest frame, kept to be sent again. @type {any} */
  let last = null;
  let stamp = 0;
  /** @type {any} */
  let still = null;
  /** @type {any} */
  let grows = null;
  /** Whether the tab is held still, and what ends it. */
  let held = false;
  /** @type {any} */
  let goes = null;
  /** @type {any} */
  let config = null;
  /** @type {any} */
  let encoder = null;
  const stop = () => {
    if (over) return;
    over = true;
    cancel(still);
    cancel(grows);
    cancel(goes);
    last?.close();
    last = null;
    if (encoder && encoder.state !== "closed") encoder.close();
  };
  /** @param {string} why */
  const end = (why) => {
    if (over) return;
    stop();
    lost(why);
  };
  /** The newest frame encoded, at a time of its own: it may go a second time. */
  const encode = () => {
    if (over || held || !last || encoder?.state !== "configured") return;
    const frame = new Frame(last, { timestamp: (stamp += 1000), ...(cut ? { visibleRect: { x: 0, y: 0, ...size }, displayWidth: size.width, displayHeight: size.height } : {}) });
    encoder.encode(frame, { keyFrame: wantsKey });
    wantsKey = false;
    frame.close();
  };
  const rests = () => {
    cancel(still);
    still = after(() => {
      if (stills >= STILLS) return;
      stills++;
      encode();
      rests();
    }, STILL_MS);
  };
  const atRate = (/** @type {number} */ to) => {
    if (to === rate || !config) return;
    rate = to;
    encoder.configure((config = { ...config, bitrate: rate }));
  };
  const grow = () => {
    cancel(grows);
    if (rate >= RATE_MOST) return;
    grows = after(() => {
      if (over) return;
      atRate(Math.min(RATE_MOST, Math.round(rate * 1.25)));
      grow();
    }, GROWS_MS);
  };
  void (async () => {
    try {
      config = await configFor(Encoder, codecs, size);
      if (over) return;
      if (!config) return end("this machine encodes no video a page takes");
      encoder = new Encoder({
        output: (/** @type {any} */ chunk) => {
          if (over) return;
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          send({ key: chunk.type === "key", codec: config.codec, data });
        },
        error: (/** @type {any} */ e) => end(`the video encoder stopped: ${e?.message || e}`),
      });
      encoder.configure(config);
      grow();
      for (;;) {
        const { done, value } = await read();
        if (over || done) {
          value?.close();
          break;
        }
        last?.close();
        last = value;
        stills = 0;
        if (held) continue;
        if (encoder.encodeQueueSize <= QUEUED) encode();
        rests();
      }
      end("the tab is captured no more");
    } catch (/** @type {any} */ e) {
      end(String(e?.message || e));
    }
  })();
  return {
    stop,
    /** The next frame stands by itself, for a page that comes to it: now, for a page at rest paints none. */
    key() {
      if (over) return;
      wantsKey = true;
      stills = 0;
      encode();
      if (!held && last) rests();
    },
    /** A page is behind: fewer bits from here on, and more again only after a while. */
    slower() {
      if (over) return;
      atRate(Math.max(RATE_LEAST, Math.round(rate * 0.6)));
      grow();
    },
    /** The tab is drawn another way for a moment: nothing of it is sent. */
    hold() {
      if (over) return;
      held = true;
      cancel(still);
      cancel(goes);
    },
    /** It is drawn as before: on from the newest frame. */
    go() {
      if (over || !held) return;
      cancel(goes);
      goes = after(() => {
        held = false;
        stills = 0;
        encode();
        rests();
      }, HELD_MS);
    },
  };
}

/** The window's bridge (caster-preload.cjs), and what is cast over it. @param {any} bridge */
function casterPage(bridge) {
  /** @type {Map<string, ReturnType<typeof castVideo>>} */
  const casts = new Map();
  /** Those whose tab is not captured yet, and what was said of them meanwhile. @type {Map<string, { stopped: boolean, held: boolean }>} */
  const starting = new Map();
  bridge.on(async (/** @type {any} */ m) => {
    const { id } = m;
    if (m.op !== "start") {
      const early = starting.get(id);
      if (early) {
        if (m.op === "stop") early.stopped = true;
        else if (m.op === "hold" || m.op === "go") early.held = m.op === "hold";
        return;
      }
      casts.get(id)?.[/** @type {"key"} */ (m.op)]?.();
      if (m.op === "stop") casts.delete(id);
      return;
    }
    const lost = (/** @type {string} */ why) => {
      casts.delete(id);
      bridge.say({ id, op: "lost", why });
    };
    const { width, height, full } = m;
    const early = { stopped: false, held: false };
    starting.set(id, early);
    /** @type {MediaStreamTrack | undefined} */
    let track;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        /** @type {any} */ ({ audio: false, video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: m.source, maxFrameRate: FPS, minWidth: full.width, maxWidth: full.width, minHeight: full.height, maxHeight: full.height } } }),
      );
      track = stream.getVideoTracks()[0];
      if (early.stopped) return void track.stop();
      const its = track;
      const reader = new /** @type {any} */ (globalThis).MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
      const video = castVideo({ read: () => reader.read(), codecs: m.codecs, size: { width, height }, cut: full.width !== width || full.height !== height, send: (piece) => bridge.say({ id, op: "piece", ...piece }), lost: (why) => (its.stop(), lost(why)) });
      if (early.held) video.hold();
      casts.set(id, { ...video, stop: () => (video.stop(), its.stop()) });
    } catch (/** @type {any} */ e) {
      track?.stop();
      if (!early.stopped) lost(String(e?.message || e));
    } finally {
      starting.delete(id);
    }
  });
}

if (/** @type {any} */ (globalThis).filamentCaster) casterPage(/** @type {any} */ (globalThis).filamentCaster);
else Object.assign(globalThis, { castVideo, casterPage }); // the tests' way in
