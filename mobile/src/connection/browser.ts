import type { BrowserInput, StreamEvent } from "../../modules/filament-transport";
import { record, sessionPath } from "../model/session";
import type { Target } from "../model/views";
import { inspector, rows, words, ViewConflict } from "./inspection";
import type { SessionSource } from "./useSessionRead";

export type Frame = { tab: string; seq: number; width: number; height: number; data: string };
type Tab = { id: string; title: string; url: string };
type State = { available: boolean; tabs: Tab[]; active: string; taken: boolean; takenAt: number | null; hand: boolean };
export type Snapshot = State & { control: boolean; frame?: Frame; notice: string };
export type Act = { act: "take" | "give" | "back" | "forward" | "reload" | "new" }
  | { act: "select" | "close"; tab: string }
  | { act: "navigate"; url: string }
  | { act: "size"; width: number; height: number };
type Point = { x: number; y: number };

export function pagePoint(at: Point, box: { width: number; height: number }, page: Pick<Frame, "width" | "height">) {
  const scale = Math.min(box.width / page.width, box.height / page.height);
  if (!(scale > 0 && Number.isFinite(scale))) return;
  const x = (at.x - (box.width - page.width * scale) / 2) / scale;
  const y = (at.y - (box.height - page.height * scale) / 2) / scale;
  if (!(x >= 0 && y >= 0 && x < page.width && y < page.height)) return;
  return { x: Math.min(page.width - 1, Math.round(x)), y: Math.min(page.height - 1, Math.round(y)) };
}

export function pointer(at: Point, delta: Point): BrowserInput[] {
  const kind = "mouse";
  if (Math.hypot(delta.x, delta.y) > 10) {
    return [{ kind, type: "mouseWheel", ...at, button: "none", buttons: 0, clickCount: 0,
      deltaX: Math.round(delta.x), deltaY: Math.round(delta.y) }];
  }
  return [
    { kind, type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 },
    { kind, type: "mouseReleased", ...at, button: "left", buttons: 0, clickCount: 1 },
  ];
}

export function press(key: "Enter" | "Backspace" | "Tab" | "Escape"): BrowserInput[] {
  const code = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27 }[key];
  const kind = "key";
  return [
    { kind, type: "keyDown", key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" && { text: "\r" }) },
    { kind, type: "keyUp", key, code: key, windowsVirtualKeyCode: code },
  ];
}

export function address(raw: string) {
  const value = raw.trim();
  if (value.length > 4096 || /[\p{Cc}\p{Cf}\s\\]/u.test(value) || !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)) return;
  return value;
}

function stateOf(value: unknown): State {
  const b = record(value);
  if (typeof b.available !== "boolean" || typeof b.taken !== "boolean") throw new Error("No browser");
  const tabs = rows(b.tabs).map((tab) => {
    if (!words(tab.id)) throw new Error("Missing tab");
    return { id: words(tab.id), title: words(tab.title), url: words(tab.url) };
  });
  const active = words(b.active);
  if (new Set(tabs.map((t) => t.id)).size !== tabs.length || (active && !tabs.some((t) => t.id === active)))
    throw new Error("Unknown tab");
  return { available: b.available, tabs, active, taken: b.taken, hand: b.hand === true,
    takenAt: typeof b.takenAt === "number" ? b.takenAt : null };
}

let sequence = 0;
export function browser(source: SessionSource, target: Target, changed: (snapshot?: Snapshot) => void) {
  const { native, device } = source;
  const controller = new AbortController();
  const view = inspector(source, target, controller.signal);
  const path = `${sessionPath(target.sessionId)}/browser` as const;
  const key = "browser-" + ++sequence;
  let state: State | undefined;
  let taken: number | null = null;
  let tab = "", notice = "", opened = false, busy = false;
  let frame: Frame | undefined;
  let latest: { body: string; seq: number } | undefined;
  let polling: Promise<State> | undefined;
  const url = (page: State) => page.tabs.find((row) => row.id === page.active)?.url;
  function clearPicture() {
    frame = latest = undefined;
    clearTimeout(timer);
    timer = undefined;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  let listener: { remove(): void } | undefined;
  const active = () => !controller.signal.aborted;
  const control = () => !!state && taken !== null && state.taken && !state.hand && state.takenAt === taken;

  function publish() {
    if (!active() || !state) return;
    if (!control()) taken = null;
    changed({ ...state, frame: frame?.tab === state.active ? frame : undefined, notice, control: control() });
  }
  function close() {
    if (!active()) return;
    controller.abort();
    clearPicture();
    clearTimeout(refresh);
    listener?.remove();
    if (opened) native.cancel(key);
    state = undefined;
  }
  function fail() {
    if (!active()) return;
    close();
    changed();
  }
  function draw() {
    const pending = latest;
    latest = undefined;
    timer = undefined;
    if (!pending || !active()) return;
    try {
      const data = record(JSON.parse(pending.body));
      const f = record(data.frame);
      const { width, height, seq } = f;
      if (data.key !== key || f.tab !== tab || seq !== pending.seq) return;
      if (typeof f.data !== "string" || !f.data || f.data.length > 4000000 ||
          typeof width !== "number" || !Number.isInteger(width) || width <= 0 || width > 4096 ||
          typeof height !== "number" || !Number.isInteger(height) || height <= 0 || height > 4096) throw new Error("Bad frame");
      frame = { tab, width, height, seq, data: f.data };
      publish();
    } catch { fail(); }
  }
  function receive(event: StreamEvent) {
    if (!active() || event.id !== key || event.type === "open") return;
    try {
      if (event.type === "closed") throw new Error("Disconnected");
      // The host puts the tab and sequence ahead of the JPEG. Decode only the newest picture each interval.
      const prefix = '{"key":"' + key + '","frame":{"tab":' + JSON.stringify(tab) + ',"seq":';
      if (tab && event.body.startsWith(prefix)) {
        const seq = Number(/^(\d+),/.exec(event.body.slice(prefix.length, prefix.length + 20))?.[1]);
        if (Number.isSafeInteger(seq) && seq > (latest?.seq ?? frame?.seq ?? -1)) {
          latest = { body: event.body, seq };
          timer ??= setTimeout(draw, 90);
        }
        return;
      }
      const data = record(JSON.parse(event.body));
      if (data.key !== key) return;
      if (data.failed) throw new Error("Unavailable");
      if (data.refused) {
        taken = null;
        notice = "Input was refused. Check the page before taking control again.";
        publish();
        return;
      }
      if (data.cast) {
        const cast = record(data.cast);
        const next = cast.on === true ? words(cast.tab) : "";
        if (next !== tab) clearPicture();
        tab = next;
        notice = words(cast.why) ? "This tab can’t stream a picture right now." : "";
        publish();
      } else if (data.frame) {
        const f = record(data.frame);
        const seq = f.seq;
        if (!tab || f.tab !== tab || typeof seq !== "number" || !Number.isSafeInteger(seq) ||
            seq <= (latest?.seq ?? frame?.seq ?? -1)) return;
        latest = { body: event.body, seq };
        timer ??= setTimeout(draw, 90);
      }
    } catch { fail(); }
  }

  async function update() {
    await view.full();
    const next = stateOf(await view.get(path));
    if (!active()) throw new Error("Closed");
    if (state && state.active === next.active && url(state) !== url(next)) clearPicture();
    return next;
  }
  async function poll() {
    if (!active()) return;
    if (!busy) {
      try {
        polling = update();
        state = await polling;
        publish();
      } catch { fail(); }
      finally { polling = undefined; }
    }
    if (active()) refresh = setTimeout(poll, 3500);
  }
  async function start() {
    try {
      state = await update();
      if (!state.available) { publish(); return; }
      listener = native.addListener("stream", receive);
      opened = true;
      await native.open(device.handle, key, { kind: "runs" });
      if (!active()) return native.cancel(key);
      await native.send(key, { op: "cast", key, chain: target.sessionId });
      publish();
      if (active()) refresh = setTimeout(poll, 3500);
    } catch { fail(); }
  }

  async function perform(action: Act | BrowserInput[], displayed?: Frame) {
    if (!state || !active() || !opened || busy || !state.available) return false;
    if (Array.isArray(action) ? !control() || !displayed : action.act !== "take" && !control()) return false;
    busy = true;
    const before = state;
    try {
      state = await (polling ?? update());
      if (!active()) return false;
      const giving = !Array.isArray(action) && action.act === "give";
      if (!state.available || (!giving && (state.active !== before.active || url(state) !== url(before))) ||
          state.takenAt !== before.takenAt ||
          state.taken !== before.taken || state.hand !== before.hand) {
        publish();
        return false;
      }
      if (Array.isArray(action)) {
        if (!displayed || displayed !== frame || !control() || tab !== state.active || displayed.tab !== tab) return false;
        for (const input of action) {
          if (!active() || tab !== displayed.tab || !control()) return false;
          await native.send(key, { op: "input", key, input });
        }
      } else {
        if (action.act === "navigate" && !address(action.url)) return false;
        if ("tab" in action && !state.tabs.some((t) => t.id === action.tab)) return false;
        const previous = frame;
        let reply;
        try { reply = await view.post(path, action); }
        catch (error) {
          if (!(error instanceof ViewConflict)) throw error;
          state = await update();
          publish();
          return false;
        }
        if (reply.ok !== true) throw new Error("Not confirmed");
        state = stateOf(reply.state);
        if (frame === previous && ["navigate", "back", "forward", "reload", "size"].includes(action.act))
          clearPicture();
        if (action.act === "take" && state.taken && !state.hand) {
          notice = "";
          taken = state.takenAt;
        }
        if (action.act === "give") taken = null;
        publish();
      }
      return true;
    } catch {
      fail();
      return false;
    } finally { busy = false; }
  }
  return { start, perform, close };
}
