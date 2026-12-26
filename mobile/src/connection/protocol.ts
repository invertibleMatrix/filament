import type { Device, FilamentTransport, Follow, Reply } from "../../modules/filament-transport";

/** Who a call goes to, and which of the phone's tabs makes it. */
export type SessionSource = { native: FilamentTransport; device: Device; tab: string };

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Invalid Filament data");
  return value as Record<string, unknown>;
}

function identifier(value: unknown, limit = 256): string {
  if (typeof value !== "string" || !value || value.length > limit || /[\s\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("Invalid Filament identifier");
  }
  return value;
}

// Native code enforces byte limits before buffering and rejects redirects before following them.
function json(body: string, limit: number) {
  if (typeof body !== "string" || body.length > limit) throw new Error("Invalid Filament message size");
  try {
    return record(JSON.parse(body));
  } catch {
    throw new Error("Invalid Filament response");
  }
}

function identity(reply: Reply) {
  if (reply.status !== 200) throw new Error("Filament identity unavailable");
  return json(reply.body, 64 * 1024);
}

export function discovery(reply: Reply) {
  const info = identity(reply);
  const { protocol = 1, protocolLowest = 1 } = info;
  if (!Number.isSafeInteger(protocol) || Number(protocol) < 1 || protocolLowest !== 1) {
    throw new Error("Incompatible Filament protocol");
  }
  return identifier(info.id).toLowerCase();
}

export function deviceAccess(reply: Reply, expected: Device) {
  const info = identity(reply);
  const machine = record(info.machine);
  const machineId = identifier(machine.id).toLowerCase();
  const name =
    typeof machine.name === "string" && machine.name.length <= 128 && !/[\p{Cc}\p{Cf}]/u.test(machine.name)
      ? machine.name.trim()
      : "";
  const device = record(info.device);
  const scope = device.scope;
  if (
    info.who !== "device" ||
    machineId !== expected.machineId ||
    identifier(device.id) !== expected.deviceId ||
    (scope !== "full" && scope !== "view")
  ) {
    throw new Error("Could not verify the paired device");
  }
  const desk = info.desk ?? [];
  if (!Array.isArray(desk) || desk.length > 256) throw new Error("Invalid Filament capabilities");
  const flags = new Set(desk.map((flag) => identifier(flag, 64)));
  return {
    machineId,
    name: name || machineId,
    scope,
    canApprove: scope === "full" && (device.pressless === undefined || device.pressless === false),
    flags,
  };
}

export function follow(key: string, run: string, since: number): Follow {
  // Leave room for the next event number.
  if (!Number.isSafeInteger(since) || since < 0 || since >= Number.MAX_SAFE_INTEGER)
    throw new Error("Invalid run cursor");
  return { op: "follow", key: identifier(key, 64), run: identifier(run), since, words: true };
}

export function runMessage(body: string) {
  const frame = json(body, 4 * 1024 * 1024);
  const key = identifier(frame.key, 64);
  if (frame.missing === true || typeof frame.failed === "string") return { key, kind: "refresh" } as const;
  if (frame.end === true) return { key, kind: "end" } as const;
  return { key, kind: "data", data: record(frame.data) } as const;
}

export function machineEvent(body: string) {
  const event = json(body, 1024 * 1024);
  return { type: identifier(event.type, 64), event };
}
