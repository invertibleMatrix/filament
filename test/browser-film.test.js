// @ts-check
// The agent's browser as live video, for a pane with no app of its own (desktop/caster-page.js, desktop/lib/caster.js,
// ui/harness/lib/film.js): the app's machine encodes the tab as it is captured, the page that watches decodes and draws
// it. How it comes to a page over Filament is browser-cast.test.js's; the whole of it in the app, the drive's check 34.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createCaster } from "../desktop/lib/caster.js";
import { CAST_CODECS } from "../src/core/browser.js";
import { FILM_CODECS, FILM_REST_MS, createFilm, filmCodecs } from "../src/ui/harness/lib/film.js";
import { FILM_MOVE_MS, SHOT_MS, refreshBrowser, renderBrowser } from "../src/ui/harness/panes/browser.js";
import { mockTimers } from "./helpers/clock.js";
import { stubDocument } from "./helpers/dom-stub.js";
import "../desktop/caster-page.js";

const { castVideo, casterPage } = /** @type {any} */ (globalThis);
const settle = () => new Promise((r) => setTimeout(r, 0));
const SIZE = { width: 1280, height: 800 };

/** Timers the test fires: what waits, and how long. */
function heldTimers() {
  /** @type {Map<number, { fn: () => void, ms: number }>} */
  const on = new Map();
  let n = 0;
  return {
    after: (/** @type {() => void} */ fn, /** @type {number} */ ms) => (on.set(++n, { fn, ms }), n),
    cancel: (/** @type {any} */ t) => void on.delete(t),
    /** How long each waits. */
    waits: () => [...on.values()].map((t) => t.ms),
    /** Those of that wait fire. @param {number} ms */
    fire: (ms) => {
      for (const [k, t] of [...on]) if (t.ms === ms && on.delete(k)) t.fn();
    },
  };
}

/**
 * A tab's video over stand-ins: its capture's frames handed in by the test, the encoder's words kept.
 * @param {{ takes?: (config: any) => boolean, codecs?: string[], cut?: boolean, size?: { width: number, height: number } }} [o]
 */
function filmed({ takes = () => true, codecs = [...CAST_CODECS], cut = false, size = SIZE } = {}) {
  /** @type {any[]} */
  const sent = [];
  /** @type {string[]} */
  const lost = [];
  /** @type {any[]} */
  const encoders = [];
  /** @type {string[]} */
  const encoded = [];
  /** @type {any[]} */
  const frames = [];
  class Encoder {
    /** @param {any} config */
    static async isConfigSupported(config) {
      return { supported: takes(config) };
    }
    /** @param {any} o */
    constructor(o) {
      this.o = o;
      this.state = "unconfigured";
      this.encodeQueueSize = 0;
      /** @type {any[]} */
      this.configs = [];
      encoders.push(this);
    }
    /** @param {any} c */
    configure(c) {
      this.state = "configured";
      this.configs.push(c);
    }
    /** @param {any} f @param {any} how */
    encode(f, how) {
      encoded.push(`${f.name}${how.keyFrame ? "!" : ""}`);
      const data = Buffer.from(f.name);
      this.o.output({ type: how.keyFrame ? "key" : "delta", byteLength: data.length, copyTo: (/** @type {Uint8Array} */ to) => to.set(data) });
    }
    close() {
      this.state = "closed";
    }
  }
  class Frame {
    /** @param {any} of @param {any} o */
    constructor(of, o) {
      this.name = of.name;
      this.o = o;
      this.open = true;
      frames.push(this);
    }
    close() {
      this.open = false;
    }
  }
  /** @type {((r: any) => void)[]} */
  const asks = [];
  const timers = heldTimers();
  const video = castVideo({ read: () => new Promise((r) => asks.push(r)), codecs, size, cut, send: (/** @type {any} */ p) => sent.push({ ...p, data: Buffer.from(p.data).toString() }), lost: (/** @type {string} */ w) => lost.push(w), Encoder, Frame, after: timers.after, cancel: timers.cancel });
  return {
    video, sent, lost, encoders, encoded, frames, timers,
    /** The capture's next frame. @param {string} name */
    async frame(name) {
      await settle();
      const f = new Frame({ name }, {});
      asks.shift()?.({ done: false, value: f });
      await settle();
      return f;
    },
    async ends() {
      await settle();
      asks.shift()?.({ done: true });
      await settle();
    },
  };
}

describe("a tab's video, as the app's machine makes it", () => {
  test("each frame encoded as it comes, the first by itself; one left out while the encoder is behind; a page at rest sent three times more; every frame closed", async () => {
    const f = filmed();
    await f.frame("a");
    await f.frame("b");
    assert.deepEqual(f.sent, [{ key: true, codec: CAST_CODECS[0], data: "a" }, { key: false, codec: CAST_CODECS[0], data: "b" }]);
    f.encoders[0].encodeQueueSize = 3;
    await f.frame("c");
    f.encoders[0].encodeQueueSize = 0;
    assert.deepEqual(f.encoded, ["a!", "b"]);
    // Nothing more comes: the newest again, the one left out.
    for (let i = 0; i < 5; i++) f.timers.fire(150);
    assert.deepEqual(f.encoded, ["a!", "b", "c", "c", "c"]);
    // A page that comes to it is given one that stands by itself at once, and the page at rest again after it.
    f.video.key();
    assert.equal(f.encoded.at(-1), "c!");
    for (let i = 0; i < 5; i++) f.timers.fire(150);
    assert.deepEqual(f.encoded.slice(5), ["c!", "c", "c", "c"]);
    f.video.stop();
    assert.equal(f.encoders[0].state, "closed");
    assert.deepEqual(f.timers.waits(), []);
    assert.ok(f.frames.every((x) => !x.open));
    assert.deepEqual(f.lost, [], "stopped, it is not lost");
  });

  test("the machine's own chip first, then any encoder, then the next codec; none: lost, said", async () => {
    /** @type {string[]} */
    const asked = [];
    const f = filmed({ takes: (c) => (asked.push(`${c.codec} ${c.hardwareAcceleration}`), c.codec === "vp8" && c.hardwareAcceleration === "no-preference") });
    await f.frame("a");
    assert.deepEqual(asked, CAST_CODECS.flatMap((c) => [`${c} prefer-hardware`, `${c} no-preference`]));
    assert.equal(f.sent[0].codec, "vp8");
    f.video.stop();
    const none = filmed({ takes: () => false });
    await settle();
    assert.deepEqual(none.lost, ["this machine encodes no video a page takes"]);
  });

  test("a page behind has fewer bits a second, never under the least; more again after a while without", async () => {
    const f = filmed();
    await f.frame("a");
    const rate = () => f.encoders[0].configs.at(-1).bitrate;
    const first = rate();
    f.video.slower();
    assert.equal(rate(), first * 0.6);
    f.timers.fire(5000);
    assert.equal(rate(), first * 0.75);
    for (let i = 0; i < 20; i++) f.video.slower();
    assert.equal(rate(), 300_000);
    for (let i = 0; i < 40; i++) f.timers.fire(5000);
    assert.equal(rate(), 8_000_000);
    f.video.stop();
  });

  test("the tab gone, or its encoder: lost, once", async () => {
    const f = filmed();
    await f.frame("a");
    await f.ends();
    assert.deepEqual(f.lost, ["the tab is captured no more"]);
    const g = filmed();
    await g.frame("a");
    g.encoders[0].o.error(new Error("no chip"));
    await g.ends();
    assert.deepEqual(g.lost, ["the video encoder stopped: no chip"]);
  });

  // (fails before: yes — the drive's picture of 12-30: a page the app's pane drew at a third stood in the video's corner)
  test("a page drawn in its surface's corner is cut out of it; held still while Chrome draws it another way, it goes on from the newest frame", async () => {
    const f = filmed({ cut: true, size: { width: 822, height: 514 } });
    await f.frame("a");
    const { timestamp, ...how } = f.frames.at(-1)?.o ?? {};
    assert.ok(timestamp > 0);
    assert.deepEqual(how, { visibleRect: { x: 0, y: 0, width: 822, height: 514 }, displayWidth: 822, displayHeight: 514 });
    f.video.hold();
    await f.frame("another scale");
    f.video.key();
    f.video.go();
    await f.frame("as before");
    assert.deepEqual(f.encoded, ["a!"]);
    f.timers.fire(120);
    assert.deepEqual(f.encoded, ["a!", "as before!"], "the piece asked for meanwhile stands by itself");
    f.video.stop();
  });
});

describe("the page of the window that makes them", () => {
  // (fails before: yes — the outside read of 12-30: what was said before the tab was captured went nowhere)
  test("a tab stopped before it is captured is let go; one held still by then begins so; its capture ends with it, and with a failure", async () => {
    /** @type {(m: any) => void} */
    let hear = () => {};
    /** @type {any[]} */
    const said = [];
    /** @type {any[]} */
    const tracks = [];
    /** @type {(() => void)[]} */
    const captures = [];
    /** @type {any[]} */
    const readers = [];
    const nav = /** @type {any} */ (navigator);
    nav.mediaDevices = {
      getUserMedia: () =>
        new Promise((r) =>
          captures.push(() => {
            const track = { live: true, stop: () => void (track.live = false) };
            tracks.push(track);
            r({ getVideoTracks: () => [track] });
          }),
        ),
    };
    let fails = false;
    class MediaStreamTrackProcessor {
      constructor() {
        if (fails) throw new Error("no such track");
      }
      readable = { getReader: () => ({ read: () => new Promise((r) => readers.push(r)) }) };
    }
    class VideoEncoder {
      static isConfigSupported = async () => ({ supported: true });
      state = "unconfigured";
      encodeQueueSize = 0;
      /** @param {any} o */
      constructor(o) {
        this.o = o;
      }
      configure() {
        this.state = "configured";
      }
      encode() {
        this.o.output({ type: "key", byteLength: 1, copyTo() {} });
      }
      close() {
        this.state = "closed";
      }
    }
    class VideoFrame {
      close() {}
    }
    Object.assign(globalThis, { MediaStreamTrackProcessor, VideoEncoder, VideoFrame });
    try {
      casterPage({ on: (/** @type {any} */ f) => (hear = f), say: (/** @type {any} */ m) => void said.push(m) });
      const start = (/** @type {string} */ id) => hear({ id, op: "start", source: "s", ...SIZE, full: SIZE, codecs: ["vp8"] });
      const pieces = () => said.filter((m) => m.op === "piece").map((m) => m.id);
      start("1");
      hear({ id: "1", op: "stop" });
      captures.shift()?.();
      await settle();
      assert.equal(tracks[0].live, false);
      start("2");
      hear({ id: "2", op: "hold" });
      captures.shift()?.();
      await settle();
      readers.shift()({ done: false, value: new VideoFrame() });
      await settle();
      assert.deepEqual(pieces(), [], "drawn another way still");
      hear({ id: "2", op: "go" });
      await new Promise((r) => setTimeout(r, 200));
      assert.ok(pieces().length > 0);
      hear({ id: "2", op: "stop" });
      assert.equal(tracks[1].live, false);
      fails = true;
      start("3");
      captures.shift()?.();
      await settle();
      assert.equal(tracks[2].live, false);
      assert.deepEqual(said.at(-1), { id: "3", op: "lost", why: "no such track" });
    } finally {
      delete nav.mediaDevices;
      for (const k of ["MediaStreamTrackProcessor", "VideoEncoder", "VideoFrame"]) Reflect.deleteProperty(globalThis, k);
    }
  });
});

/** Stand-ins for the Electron the caster uses. */
function fakeElectron() {
  /** @type {any[]} */
  const windows = [];
  /** @type {Record<string, any>} */
  const asked = {};
  /** @type {((e: any, m: any) => void)[]} */
  const ears = [];
  /** How the next windows' pages load, where not at once. @type {Promise<void>[]} */
  const loads = [];
  class BrowserWindow {
    /** @param {any} o */
    constructor(o) {
      this.o = o;
      this.gone = false;
      /** @type {any[]} */
      this.said = [];
      /** @type {Record<string, () => void>} */
      this.on = {};
      this.webContents = { send: (/** @type {string} */ _c, /** @type {any} */ m) => this.said.push(m), on: (/** @type {string} */ n, /** @type {() => void} */ f) => (this.on[n] = f) };
      windows.push(this);
    }
    async loadFile() {
      await loads.shift();
    }
    isDestroyed() {
      return this.gone;
    }
    destroy() {
      this.gone = true;
    }
  }
  const ses = { setPermissionRequestHandler: (/** @type {any} */ f) => (asked.request = f), setPermissionCheckHandler: (/** @type {any} */ f) => (asked.check = f) };
  const ipcMain = { on: (/** @type {string} */ _c, /** @type {any} */ f) => ears.push(f), removeListener: (/** @type {string} */ _c, /** @type {any} */ f) => ears.splice(ears.indexOf(f), 1) };
  return { electron: { BrowserWindow, ipcMain, session: { fromPartition: () => ses } }, windows, asked, ears, loads, hear: (/** @type {any} */ from, /** @type {any} */ m) => ears.forEach((f) => f({ sender: from.webContents }, m)) };
}
const tab = () => ({ isDestroyed: () => false, getMediaSourceId: () => "tab-1" });
const ear = () => {
  /** @type {any[]} */
  const pieces = [];
  /** @type {string[]} */
  const lost = [];
  return { pieces, lost, to: { piece: (/** @type {any} */ p) => void pieces.push(p), lost: (/** @type {string} */ w) => void lost.push(w) } };
};

describe("the window that makes the videos", () => {
  test("one, unseen, for every tab: each told its own, a word before it began in its turn; none left, it goes after a while; asked again, it is made anew", async () => {
    const f = fakeElectron();
    const caster = createCaster({ electron: f.electron, dir: "app", idleMs: 10 });
    const [a, b] = [ear(), ear()];
    const one = caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, a.to);
    one.key();
    const two = caster.start(tab(), { width: 822, height: 514, full: { width: 2560, height: 1600 }, codecs: ["vp8"] }, b.to);
    await settle();
    assert.equal(f.windows.length, 1);
    const [win] = f.windows;
    assert.equal(win.o.show, false);
    assert.equal(win.o.webPreferences.sandbox, true);
    const said = (/** @type {string} */ id) => win.said.filter((/** @type {any} */ m) => m.id === id);
    assert.deepEqual(said("1"), [
      { id: "1", op: "start", source: "tab-1", ...SIZE, full: SIZE, codecs: ["vp8"] },
      { id: "1", op: "key" },
    ]);
    assert.deepEqual(said("2"), [
      { id: "2", op: "start", source: "tab-1", width: 822, height: 514, full: { width: 2560, height: 1600 }, codecs: ["vp8"] },
    ]);
    f.hear(win, { id: "2", op: "piece", key: true, codec: "vp8", data: "P" });
    f.hear({ webContents: {} }, { id: "2", op: "piece", key: true, codec: "vp8", data: "of another window" });
    assert.deepEqual([a.pieces, b.pieces], [[], [{ key: true, codec: "vp8", data: "P" }]]);
    one.stop();
    f.hear(win, { id: "2", op: "lost", why: "no chip" });
    assert.deepEqual([a.lost, b.lost], [[], ["no chip"]]);
    two.stop();
    assert.equal(win.gone, false);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(win.gone, true);
    caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, a.to);
    await settle();
    assert.equal(f.windows.length, 2);
    caster.close();
    assert.equal(f.windows[1].gone, true);
    assert.deepEqual(f.ears, []);
  });

  test("its window gone, every video it made is lost, said; it may capture, and no other page of its profile may anything", async () => {
    const f = fakeElectron();
    const caster = createCaster({ electron: f.electron, dir: "app" });
    const [a, b] = [ear(), ear()];
    for (const x of [a, b]) caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, x.to);
    await settle();
    const [win] = f.windows;
    assert.deepEqual([f.asked.check(win.webContents, "media"), f.asked.check(win.webContents, "geolocation"), f.asked.check({}, "media")], [true, false, false]);
    win.on["render-process-gone"]();
    assert.deepEqual([a.lost, b.lost], [["its window went"], ["its window went"]]);
    // One that does not load loses its own alone: the window made after it stays.
    f.loads.push(Promise.reject(new Error("no page")));
    caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, a.to);
    await settle();
    assert.equal(a.lost.at(-1), "no page");
    assert.equal(f.windows[1].gone, true);
    caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, b.to);
    await settle();
    assert.deepEqual([f.windows.length, f.windows[2].gone, f.windows[2].said.length], [3, false, 1]);
    // Nor does one that went as it loaded, once its load fails too.
    f.windows[2].on["render-process-gone"]();
    let fails = () => {};
    f.loads.push(new Promise((_, no) => (fails = () => no(new Error("no page")))));
    caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, a.to);
    await settle();
    f.windows[3].on["render-process-gone"]();
    caster.start(tab(), { ...SIZE, codecs: ["vp8"] }, b.to);
    await settle();
    const before = b.lost.length;
    fails();
    await settle();
    assert.deepEqual([f.windows.length, f.windows[4].gone, b.lost.length], [5, false, before]);
    caster.close();
  });
});

describe("the video, as a page draws it", () => {
  test("the codecs a page asks for are those the app makes", () => assert.deepEqual([...FILM_CODECS], [...CAST_CODECS]));

  /** A browser's decoder, stood in. */
  const decoding = () => {
    /** @type {any[]} */
    const decoders = [];
    /** What is decoded and not handed over yet, while `slow`. @type {{ slow: boolean, out: (() => void)[] }} */
    const under = { slow: false, out: [] };
    class VideoDecoder {
      static isConfigSupported = async (/** @type {any} */ c) => ({ supported: c.codec === "vp8" });
      /** @param {any} o */
      constructor(o) {
        this.o = o;
        this.state = "configured";
        decoders.push(this);
      }
      /** @param {any} c */
      configure(c) {
        this.config = c;
      }
      /** @param {any} chunk */
      decode(chunk) {
        const out = () => this.o.output({ timestamp: chunk.o.timestamp, displayWidth: 822, displayHeight: 514, close() {} });
        if (under.slow) under.out.push(out);
        else out();
      }
      close() {
        this.state = "closed";
      }
    }
    class EncodedVideoChunk {
      /** @param {any} o */
      constructor(o) {
        this.o = o;
      }
    }
    return { decoders, under, VideoDecoder, EncodedVideoChunk };
  };
  /** A canvas drawn on by it. */
  const drawnBy = () => {
    const { decoders, VideoDecoder, EncodedVideoChunk } = decoding();
    /** @type {any} */
    const canvas = { width: 0, height: 0, drawn: [], getContext: () => ({ drawImage: (/** @type {any} */ f) => canvas.drawn.push(f.timestamp / 1000) }) };
    /** @type {number[]} */
    const drew = [];
    /** @type {number[]} */
    const seen = [];
    /** @type {string[]} */
    const broke = [];
    const film = createFilm(canvas, { drew: (f) => void drew.push(f.seq), seen: (n) => void seen.push(n), broke: (w) => void broke.push(w) }, { VideoDecoder, EncodedVideoChunk, atob });
    return { canvas, decoders, film, drew, seen, broke };
  };
  const piece = (/** @type {number} */ seq, key = false, codec = "vp8") => ({ tab: "t1", seq, data: "QQ==", ...SIZE, way: "video", key, codec });

  test("drawn at its own size from the first piece that stands by itself; the server told what was drawn last, not each; another codec, another decoder", async () => {
    const d = drawnBy();
    d.film.take(piece(1));
    assert.deepEqual(d.drew, [], "a piece that builds on what never came is none");
    d.film.take(piece(2, true));
    d.film.take(piece(3));
    assert.deepEqual([d.drew, d.canvas.drawn], [[2, 3], [2, 3]]);
    assert.deepEqual([d.canvas.width, d.canvas.height], [822, 514]);
    await new Promise((r) => setTimeout(r, 90));
    assert.deepEqual(d.seen, [3]);
    d.film.take(piece(4, true));
    assert.equal(d.decoders.length, 1);
    d.film.take(piece(5, true, CAST_CODECS[0]));
    assert.deepEqual(d.decoders.map((x) => x.state), ["closed", "configured"]);
    d.film.close();
    assert.equal(d.decoders[1].state, "closed");
  });

  test("a decoder that fails: said, and nothing drawn after", () => {
    const d = drawnBy();
    d.film.take(piece(1, true));
    d.decoders[0].o.error(new Error("not this one"));
    d.film.take(piece(2));
    assert.deepEqual([d.broke, d.drew], [["not this one"], [1]]);
  });

  test("in the pane: asked for in what this browser decodes, the video stands where the picture did, moves sent as often as it is drawn; a picture that comes instead is shown; a decoder that fails, the page watched again by its pictures", async (t) => {
    const { document, restore } = stubDocument();
    const d = decoding();
    Object.assign(globalThis, { VideoDecoder: d.VideoDecoder, EncodedVideoChunk: d.EncodedVideoChunk });
    try {
      const body = document.createElement("div");
      document.body.append(body);
      /** @type {{ tap: any, video: readonly string[], stopped: boolean }[]} */
      const casts = [];
      /** @type {any[]} */
      const inputs = [];
      const cast = (/** @type {string} */ _chain, /** @type {any} */ tap, /** @type {readonly string[]} */ video = []) => {
        const mine = { tap, video, stopped: false };
        casts.push(mine);
        tap.state({ on: true, tab: "t1" });
        return { stop: () => void (mine.stopped = true), input: (/** @type {any} */ ev) => void inputs.push(ev), seen: () => {} };
      };
      const st = { available: true, tabs: [{ id: "t1", url: "https://shop.test/", title: "Shop", shown: true, size: SIZE }], active: "t1", taken: true, sites: [], busy: null, lastUrl: "" };
      let at = 1000;
      renderBrowser(/** @type {any} */ (body), { chat: { chainId: "c1" }, api: async () => st, bridge: null, cast, doc: /** @type {any} */ (document), now: () => at });
      await settle();
      await settle();
      assert.deepEqual(casts.map((c) => c.video), [["vp8"]]);
      const [img, canvas] = body.querySelectorAll(".brw-picture");
      /** @type {any} */ (canvas).getContext = () => ({ drawImage() {} });
      const shown = () => [img, canvas].map((x) => !x.classList.contains("hidden"));
      casts[0].tap.frame({ tab: "t1", seq: 1, data: "QUE=", ...SIZE, way: "shots" });
      assert.deepEqual(shown(), [true, false]);
      casts[0].tap.frame(piece(2, true));
      assert.deepEqual(shown(), [false, true]);
      // Moves on it, a frame apart: each sent, where one on a picture would wait.
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 640, bottom: 400, width: 640, height: 400 });
      const stage = body.querySelector(".brw-stage");
      for (let i = 1; i < 4; i++) {
        at += FILM_MOVE_MS;
        stage.dispatch("pointermove", { clientX: 10 * i, clientY: 10, pointerType: "mouse", preventDefault() {} });
      }
      assert.deepEqual(inputs.filter((x) => x.type === "mouseMoved").map((x) => [x.x, x.y]), [[20, 20], [40, 20], [60, 20]]);
      // A picture in its place, once it is read; a piece decoded after it is older than it.
      d.under.slow = true;
      casts[0].tap.frame(piece(3));
      casts[0].tap.frame({ tab: "t1", seq: 4, data: "QUE=", ...SIZE, way: "shots" });
      assert.deepEqual(shown(), [false, true]);
      img.dispatch("load");
      assert.deepEqual(shown(), [true, false]);
      d.under.slow = false;
      d.under.out.shift()?.();
      assert.deepEqual(shown(), [true, false]);
      casts[0].tap.frame(piece(5, true));
      assert.deepEqual(shown(), [false, true]);
      // The app gone and back, the tab opened again under its id: numbered from its first.
      mockTimers(t.mock.timers, { apis: ["Date"], now: Date.now() + SHOT_MS });
      casts[0].tap.state({ on: false, tab: "t1", why: "gone" });
      img.dispatch("load");
      assert.deepEqual(shown(), [true, false]);
      casts[0].tap.state({ on: true, tab: "t1" });
      casts[0].tap.frame(piece(1, true));
      assert.deepEqual(shown(), [false, true]);
      d.decoders.at(-1).o.error(new Error("no more"));
      assert.deepEqual([casts[0].stopped, casts.length, casts[1].video], [true, 2, []]);
      casts[1].tap.frame({ tab: "t1", seq: 6, data: "QUE=", ...SIZE, way: "shots" });
      img.dispatch("load");
      assert.deepEqual(shown(), [true, false]);
      assert.deepEqual(filmCodecs(() => {}), []);
      t.mock.timers.setTime(Date.now() + FILM_REST_MS + 1);
      assert.equal(filmCodecs(() => {}), null, "asked again after a while");
      body.remove();
      refreshBrowser(/** @type {any} */ (body));
    } finally {
      Reflect.deleteProperty(globalThis, "VideoDecoder");
      Reflect.deleteProperty(globalThis, "EncodedVideoChunk");
      restore();
    }
  });
});
