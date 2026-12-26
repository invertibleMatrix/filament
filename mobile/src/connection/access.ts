import type { Device, FilamentTransport } from "../../modules/filament-transport";
import { deviceAccess } from "./protocol";

type Transport = Pick<FilamentTransport, "request" | "forget" | "cancel">;
export type Access =
  | { status: "verified"; access: ReturnType<typeof deviceAccess> }
  | { status: "unavailable" | "cancelled" }
  | { status: "revoked"; erased: boolean };

let sequence = 0;
const requestId = () => "access-" + ++sequence;
const identity = { method: "GET", path: "/api/remote/me" } as const;

async function erase(native: Transport, handle: string) {
  try {
    await native.forget(handle);
    return true;
  } catch {
    return false;
  }
}

export async function checkAccess(native: Transport, device: Device, signal: AbortSignal): Promise<Access> {
  if (signal.aborted) return { status: "cancelled" };
  const id = requestId();
  const cancel = () => native.cancel(id);
  signal.addEventListener("abort", cancel);
  try {
    const reply = await native.request(device.handle, id, identity);
    if (signal.aborted) return { status: "cancelled" };
    if (reply.status === 401 || reply.status === 403) {
      const erased = await erase(native, device.handle);
      return signal.aborted ? { status: "cancelled" } : { status: "revoked", erased };
    }
    return { status: "verified", access: deviceAccess(reply, device) };
  } catch {
    return { status: signal.aborted ? "cancelled" : "unavailable" };
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function removeDevice(native: Transport, device: Device, action: "erase" | "sign-out") {
  let confirmed = false;
  if (action === "sign-out") {
    try {
      deviceAccess(await native.request(device.handle, requestId(), identity), device);
      const reply = await native.request(device.handle, requestId(), {
        method: "POST",
        path: "/api/remote/sign-out",
        body: "{}",
      });
      confirmed = reply.status === 200 && JSON.parse(reply.body)?.ok === true;
    } catch {
      // A lost response leaves revocation uncertain. Do not retry it.
    }
  }
  // Also applies to an offline machine. Native forget is idempotent after sign-out.
  return { erased: await erase(native, device.handle), confirmed };
}
