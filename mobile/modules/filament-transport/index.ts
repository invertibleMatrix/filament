// Pairing and authorization stay native. JS receives a local handle, never a device token.
export type Device = { handle: string; machineId: string; deviceId: string };
export type PairTarget = { origin: string; fingerprint: string; code: string; name: string };
export type Reply = { status: number; body: string };
type WriteMethod = "POST" | "PUT" | "PATCH" | "DELETE";
export type Request = {
  path: `/api/${string}`;
  body?: string;
} & (
  | { method: "GET" | WriteMethod; tab?: string; take?: never }
  // Older native modules reject this operation instead of posting without the two guards.
  | { method: "guardedTurn" | "cardTurn"; path: `/api/sessions/${string}/turns`; tab: string; body: string; take?: never }
  | { method: "writerPatch"; path: `/api/sessions/${string}/settings`; tab: string; body: string; take?: never }
  | { method: "recallSteer"; path: `/api/runs/${string}/steer/${string}`; tab: string; body: "{}"; take?: never }
  | { method: "writerPost"; path: `/api/runs/${string}/steer` | `/api/sessions/${string}/asks/${string}/answer`
      | `/api/sessions/${string}/${"archive" | "detach" | "child" | "fork" | "switch" | "compact" | "btw" | "rewind" | "rewind/undo" | "move" | "move/back"}`
      | `/api/sessions/${string}/subagents/${string}/${"message" | "stop" | "follow-up" | "send" | "apply" | "detach"}`
      | `/api/sessions/${string}/compactions/${number}/undo`;
      tab: string; body: string; take?: never }
  // A confirmed takeover names the chain shown in this tab (x-filament-take).
  | { method: WriteMethod; tab: string; take: string }
);
export type BrowserInput =
  | { kind: "text"; text: string }
  | { kind: "key"; type: "keyDown" | "keyUp"; key: string; code: string; windowsVirtualKeyCode: number; text?: string }
  | { kind: "mouse"; type: "mousePressed" | "mouseReleased" | "mouseWheel"; x: number; y: number;
      button: "left" | "none"; buttons: number; clickCount: number; deltaX?: number; deltaY?: number };
export type Follow =
  | { op: "cast"; key: string; chain: string }
  | { op: "input"; key: string; input: BrowserInput }
  | { op: "follow"; key: string; run: string; since: number; words: boolean } | { op: "stop"; key: string };
export type Stream = { kind: "events"; tab: string; only?: string[] } | { kind: "runs" } | { kind: "terminal"; terminal: string };
export type StreamEvent =
  | { id: string; type: "open" }
  | { id: string; type: "message"; body: string }
  | { id: string; type: "closed"; reason: "cancel" | "offline" | "trust" | "denied" | "overflow" };

export interface FilamentTransport {
  pair(target: PairTarget): Promise<Device>;
  devices(): Promise<Device[]>;
  forget(handle: string): Promise<void>;
  request(handle: string, id: string, request: Request): Promise<Reply>;
  open(handle: string, id: string, stream: Stream): Promise<void>;
  send(id: string, frame: Follow): Promise<void>;
  cancel(id: string): void;
  addListener(name: "stream", listener: (event: StreamEvent) => void): { remove(): void };
}
