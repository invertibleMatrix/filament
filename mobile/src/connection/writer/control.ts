import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import { sessionPath, verifyOwner } from "../../model/session";
import { deviceAccess } from "../protocol";
import { coordinate, type WriterState } from "./coordinate";

type Connection = Parameters<typeof coordinate>[2];
type Native = Pick<FilamentTransport, "request" | "cancel" | "addListener">;
export type Control = ReturnType<typeof control>;
export type Editor = ReturnType<Control["enter"]>;
export type Editing = WriterState | { status: "unsupported" };
let sequence = 0;

// All screens sharing an events tab must also share its ordered claim/release queue.
export function control(native: Native, device: Device, connection: Connection) {
  const { signal, tab } = connection;
  let current: WriterState = { status: "readonly" };
  let notify: ((next: Editing) => void) | undefined;
  let leave: (() => void) | undefined;
  const writer = coordinate(native, device, connection, (state) => {
    current = state;
    notify?.(state);
  });
  signal.addEventListener("abort", () => leave?.(), { once: true });

  function enter(chain: string, changed: (next: Editing) => void, archived = false) {
    leave?.();
    const session = new AbortController();
    const stopped = () => session.signal.aborted || signal.aborted;
    let shown = false;
    let checking = false;
    function close() {
      if (session.signal.aborted) return;
      session.abort();
      notify = undefined;
      leave = undefined;
      if (shown && !signal.aborted) void writer.show(null);
    }
    leave = close;

    async function verify(requireApproval = false) {
      if (stopped()) return false;
      let id = "editor-" + ++sequence;
      const cancel = () => native.cancel(id);
      session.signal.addEventListener("abort", cancel);
      try {
        sessionPath(chain);
        const identity = await native.request(device.handle, id, { method: "GET", path: "/api/remote/me", tab });
        const access = deviceAccess(identity, device);
        if (stopped() || access.scope !== "full" || (requireApproval && !access.canApprove)) return false;
        id += "-owner";
        const result = await native.request(device.handle, id, {
          method: "GET", path: `/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chain)}${archived ? "&archived=only" : ""}`, tab,
        });
        verifyOwner(result, chain, archived);
        return !stopped();
      } catch {
        return false;
      } finally {
        session.signal.removeEventListener("abort", cancel);
      }
    }

    async function claim(previous?: WriterState) {
      if (checking || stopped() || (previous && previous !== current)) return;
      checking = true;
      changed({ status: "checking" });
      try {
        if (!await verify()) {
          if (!stopped()) changed({ status: "readonly" });
          return;
        }
        if (stopped()) return;
        if (!shown) {
          shown = true;
          notify = changed;
          await writer.show(chain);
        }
        if (stopped() || (previous && previous !== current)) return;
        const state = current;
        if (state.status === "readonly" || state.status === "checking") return;
        if (!writer.supportsGuards()) {
          changed({ status: "unsupported" });
          return;
        }
        if (state.status === "free") await writer.compose(state);
        else if (state.status === "elsewhere" && previous === state) await writer.takeOver(state);
        if (!stopped() && current.status === "mine" && !writer.canSend(current)) {
          close();
          changed({ status: "unsupported" });
        }
      } finally {
        checking = false;
      }
    }

    void claim();
    return { close, claim, writer, verify, signal: session.signal };
  }
  return { enter };
}
