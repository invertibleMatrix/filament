import type { Device, FilamentTransport, Reply, Request } from "../../modules/filament-transport";
import { checkAccess, type Access } from "./access";
import { control, type Control } from "./writer/control";
import { readSlots } from "./readSlots";
import { machineEvent } from "./protocol";

type Native = Pick<FilamentTransport, "request" | "open" | "cancel" | "forget" | "addListener">;
type Verified = Extract<Access, { status: "verified" }>["access"];
export type HostState<T> =
  | { status: "connecting" | "offline"; refreshedAt?: number }
  | { status: "revoked"; erased: boolean; refreshedAt?: never }
  | { status: "online"; refresh?: () => void; control?: Control; access: Verified; tab: string; stream: string; version: number; refreshedAt: number; data: T };

export type HostReader<T> = (host: {
  access: Verified;
  get(path: Request["path"], timeout?: number): Promise<Reply>;
  forceDirectory?: boolean;
  signal: AbortSignal;
}) => Promise<T>;

let sequence = 0;
const topics = ["turns", "writers", "runs", "subagents", "load"];

export function samePermissions(a: Verified, b: Verified) {
  return (
    a.scope === b.scope &&
    a.canApprove === b.canApprove &&
    a.flags.size === b.flags.size &&
    [...a.flags].every((flag) => b.flags.has(flag))
  );
}

function watch<T>(native: Native, device: Device, read: HostReader<T>, slot: ReturnType<typeof readSlots>, update: (state: HostState<T>) => void) {
  let refreshedAt: number | undefined;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout>;
  let disconnect: () => void;

  function connect() {
    const controller = new AbortController();
    const { signal } = controller;
    const newTab = () => "phone-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + ++sequence;
    let tab = newTab();
    let editor: Control | undefined;
    let lifetime: AbortController | undefined;
    const requests = new Set<string>();
    let stream: string | undefined;
    let access: Verified | undefined;
    let version = ++sequence;
    let busy = false;
    let dirty = false;
    let forceDirectory = false;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout>;

    const subscription = native.addListener("stream", (event) => {
      if (signal.aborted || event.id !== stream || event.type === "open") return;
      if (event.type === "closed") return offline();
      try {
        if (machineEvent(event.body).type !== "hello") invalidate();
      } catch {
        offline();
      }
    });

    disconnect = () => {
      if (signal.aborted) return;
      controller.abort();
      lifetime?.abort();
      clearTimeout(deadline);
      clearTimeout(scheduled);
      subscription.remove();
      if (stream) native.cancel(stream);
      for (const id of requests) native.cancel(id);
    };

    function offline() {
      if (signal.aborted) return;
      disconnect();
      const delay = Math.min(30000, 1000 * 2 ** Math.min(failures++, 5));
      retry = setTimeout(connect, delay * (0.5 + Math.random() / 2));
      update({ status: "offline", refreshedAt });
    }

    // A burst while loading costs at most one more refresh. The periodic read also catches missed events.
    function invalidate() {
      if (dirty || signal.aborted) return;
      dirty = true;
      if (!busy) {
        clearTimeout(scheduled);
        scheduled = setTimeout(refresh, 750);
      }
    }

    async function request(path: Request["path"], timeout?: number) {
      if (signal.aborted || requests.size >= 2) throw new Error("Machine read unavailable");
      const id = "read-" + ++sequence;
      requests.add(id);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const read = native.request(device.handle, id, { method: "GET", path, tab });
        const reply = timeout ? await Promise.race([read, new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error("Machine read timed out"));
            native.cancel(id);
          }, timeout);
        })]) : await read;
        if (signal.aborted) throw new Error("Machine disconnected");
        if (reply.status === 401 || reply.status === 403) throw new Error("Machine read refused");
        return reply;
      } finally {
        clearTimeout(timer);
        requests.delete(id);
      }
    }

    async function refresh() {
      if (signal.aborted || busy) return;
      busy = true;
      dirty = false;
      // Charge overlapping requests once and leave time waiting on other machines out of this budget.
      let remaining = 30000;
      let started = 0;
      let active = 0;
      async function timed<R>(run: () => Promise<R>) {
        if (active++ === 0) {
          started = Date.now();
          deadline = setTimeout(offline, remaining);
        }
        try {
          return await run();
        } finally {
          if (--active === 0) {
            clearTimeout(deadline);
            remaining = Math.max(0, remaining - Math.max(0, Date.now() - started));
          }
        }
      }
      try {
        const result = await slot(signal, () => timed(() => checkAccess(native, device, signal)));
        if (signal.aborted) return;
        if (result.status === "revoked") {
          disconnect();
          update(result);
          return;
        }
        if (result.status !== "verified") return offline();
        const next = result.access;
        if (access && !samePermissions(access, next)) {
          lifetime?.abort();
          editor = undefined;
          const previous = stream;
          stream = undefined;
          if (previous) native.cancel(previous);
          tab = newTab();
          version = ++sequence;
          update({ status: "connecting", refreshedAt });
        }
        access = next;
        if (!stream) {
          stream = "events-" + ++sequence;
          const id = stream;
          await timed(() => native.open(device.handle, id, { kind: "events", tab, only: topics }));
          if (signal.aborted) return;
          if (access.scope === "full") {
            lifetime = new AbortController();
            editor = control(native, device, { access, tab, stream, signal: lifetime.signal });
          }
        }
        const force = forceDirectory;
        forceDirectory = false;
        const data = await read({ access, signal, forceDirectory: force,
          get: (path, timeout) => slot(signal, () => timed(() => request(path, timeout))),
        });
        if (signal.aborted) return;
        clearTimeout(deadline);
        busy = false;
        failures = 0;
        refreshedAt = Date.now();
        scheduled = setTimeout(refresh, dirty ? 750 : 60000);
        update({ status: "online", refresh: () => { forceDirectory = true; invalidate(); }, control: editor, refreshedAt, access, tab, stream, version, data });
      } catch {
        offline();
      }
    }

    void refresh();
  }

  update({ status: "connecting" });
  connect();
  return () => {
    clearTimeout(retry);
    disconnect();
  };
}

// The screen explicitly selects devices. An empty selection releases all work on background or unmount.
export function watchHosts<T>(
  native: Native,
  read: HostReader<T>,
  change: (machineId: string, state?: HostState<T>) => void,
) {
  const slot = readSlots(10);
  const hosts = new Map<string, { device: Device; stop: () => void }>();
  return (devices: readonly Device[]) => {
    const selected = new Map(devices.map((device) => [device.machineId, device]));
    const ambiguous = selected.size !== devices.length;
    if (ambiguous) selected.clear();
    for (const [id, host] of hosts) {
      const next = selected.get(id);
      if (next?.handle === host.device.handle && next.deviceId === host.device.deviceId) continue;
      hosts.delete(id);
      host.stop();
      change(id);
    }
    if (ambiguous) throw new Error("Select one device per machine");
    for (const [id, device] of selected) {
      if (hosts.has(id)) continue;
      const stop = watch(native, device, read, slot, (state) => change(id, state));
      hosts.set(id, { device, stop });
    }
  };
}
