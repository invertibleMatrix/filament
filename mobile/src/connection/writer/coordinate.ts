import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import type { Access } from "../access";
import { machineEvent } from "../protocol";

type Native = Pick<FilamentTransport, "request" | "cancel" | "addListener">;
type Connection = {
  access: Extract<Access, { status: "verified" }>["access"];
  tab: string;
  stream: string;
  signal: AbortSignal;
};

export type WriterState =
  | { status: "readonly" | "checking" }
  | { status: "free"; chainId: string }
  | { status: "elsewhere"; chainId: string; writer: string; name: string | null; canTakeOver: boolean }
  | { status: "mine"; chainId: string; tab: string };

let sequence = 0;
const validTab = (value: unknown): value is string =>
  typeof value === "string" && /^[\x21-\x7e]{1,80}$/.test(value);

function elsewhere(chainId: string, writer: string, where: unknown, canTakeOver: boolean): WriterState {
  const name = where && typeof where === "object" && "name" in where ? where.name : null;
  return {
    status: "elsewhere", chainId, writer, canTakeOver,
    name: typeof name === "string" && name.length <= 128 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : null,
  };
}

// One instance per verified events connection. Opening or revisiting a chat never takes it.
export function coordinate(
  native: Native,
  paired: Device,
  { access, tab, stream, signal }: Connection,
  changed: (state: WriterState) => void,
) {
  const device = { ...paired };
  let state: WriterState = { status: "readonly" };
  let shown: string | null = null;
  let takesFrom = false;
  let guarded = false;
  let pending: string | undefined;
  let tail = Promise.resolve();
  let closed = signal.aborted || access.scope !== "full" || access.machineId !== device.machineId ||
    !validTab(tab) || !stream;
  let subscription: { remove(): void } | undefined;

  function update(next: WriterState) {
    state = next;
    changed(next);
  }

  function disconnect() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", disconnect);
    subscription?.remove();
    if (pending) native.cancel(pending);
    update({ status: "readonly" });
  }

  if (closed) changed(state);
  else {
    signal.addEventListener("abort", disconnect);
    subscription = native.addListener("stream", (frame) => {
      if (closed || frame.id !== stream || frame.type === "open") return;
      if (frame.type === "closed") return disconnect();
      try {
        const { type, event } = machineEvent(frame.body);
        if (!shown || state.status === "readonly" || type !== "writer" || event.chainId !== shown || event.tab === tab) return;
        // The feed can revoke a grant. Only a response to a user action can issue one.
        if (event.tab === null) update({ status: "free", chainId: shown });
        else if (validTab(event.tab)) update(elsewhere(shown, event.tab, event.where, takesFrom));
        else update({ status: "readonly" });
      } catch {
        disconnect();
      }
    });
  }

  async function open(chainId: string | null, mode: "peek" | "claim" | "release", takeFrom?: string) {
    const id = "writer-" + ++sequence;
    pending = id;
    try {
      const response = await native.request(device.handle, id, {
        path: "/api/tabs/open", method: "PUT", tab,
        // The server's unconditional take could displace a different tab after the last peek.
        body: JSON.stringify(mode === "peek" ? { chainId, peek: true } : { chainId, takeFrom }),
      });
      if (closed || response.status !== 200) throw new Error("Writer unavailable");
      const reply = JSON.parse(response.body);
      if (reply?.chainId !== chainId || reply.here?.key !== "device:" + device.deviceId ||
          reply.you !== (reply.writer === tab) || (reply.you && reply.where?.key !== reply.here.key) ||
          (reply.writer !== null && !validTab(reply.writer)))
        throw new Error("Unverified writer");
      takesFrom = reply.takesFrom === true;
      guarded = Array.isArray(reply.guards) && reply.guards.includes("writer") && reply.guards.includes("asks");
      // A feed event may have named a newer owner while this host's capabilities were in flight.
      if (state.status === "elsewhere" && state.canTakeOver !== takesFrom)
        update({ ...state, canTakeOver: takesFrom });
      return reply;
    } finally {
      pending = undefined;
    }
  }

  // Serialize transitions on this tab. A delayed close must never clear the next chat's grant.
  function transition(chainId: string | null, action: "peek" | "claim", takeFrom?: string) {
    if (closed) return Promise.resolve();
    const checking = { status: "checking" } as const;
    update(checking);
    tail = tail.then(async () => {
      // Showing a different chat releases the previous one, even when a newer
      // writer event already superseded the view. Only claims can be skipped.
      if (closed || (action !== "peek" && state !== checking)) return;
      try {
        if (chainId === null) {
          await open(null, "release");
          if (state === checking) update({ status: "readonly" });
          return;
        }
        const reply = await open(chainId, action, takeFrom);
        if (closed || state !== checking) return;
        if (reply.you && action === "peek") {
          // Reopening a chat that this tab previously wrote must not retain control.
          await open(null, "release");
          if (state !== checking) return;
        }
        if (reply.writer && !reply.you) update(elsewhere(chainId, reply.writer, reply.where, takesFrom));
        else if (reply.you && action === "claim") update({ status: "mine", chainId, tab });
        else update({ status: "free", chainId });
      } catch {
        if (state === checking) update({ status: "readonly" });
        // A claim can reach the host even if its acknowledgement never reaches us.
        if (!closed && action !== "peek") await open(null, "release").catch(() => {});
      }
    });
    return tail;
  }

  return {
    owns(snapshot: WriterState, target: Device, chainId: string) {
      return !closed && state === snapshot && state.status === "mine" && state.tab === tab &&
        state.chainId === chainId && shown === chainId && target.machineId === device.machineId &&
        target.deviceId === device.deviceId && target.handle === device.handle;
    },
    supportsGuards() {
      return !closed && guarded;
    },
    canSend(snapshot: WriterState) {
      return !closed && guarded && state === snapshot && state.status === "mine";
    },
    // A lost events stream can free this tab on the host before native reports it closed.
    // Serialize the peek with show() because opening a different chat releases this one.
    verify(snapshot: WriterState) {
      tail = tail.then(async () => {
        if (closed || state !== snapshot || state.status !== "mine") return;
        const { chainId } = state;
        try {
          const reply = await open(chainId, "peek");
          if (closed || state !== snapshot || reply.you) return;
          if (reply.writer) update(elsewhere(chainId, reply.writer, reply.where, takesFrom));
          else update({ status: "readonly" });
        } catch {
          if (state === snapshot) update({ status: "readonly" });
        }
      });
      return tail;
    },
    show(chainId: string | null) {
      if (closed) return Promise.resolve();
      shown = chainId || null;
      return transition(shown, "peek");
    },
    compose(snapshot: WriterState) {
      if (state !== snapshot || state.status !== "free") return Promise.resolve();
      return transition(state.chainId, "claim");
    },
    takeOver(snapshot: WriterState) {
      if (state !== snapshot || state.status !== "elsewhere" || !state.canTakeOver || !takesFrom)
        return Promise.resolve();
      return transition(state.chainId, "claim", state.writer);
    },
    conflict(snapshot: WriterState) {
      if (state === snapshot && state.status === "mine") update({ status: "readonly" });
    },
  };
}
