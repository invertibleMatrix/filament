// The phone's connections to its machines. Native code holds each machine's token, which nothing here can read, and
// sends it to that machine alone. What is asked and what an answer means is decided on this side.
import { requireOptionalNativeModule } from "expo";

/** `print`: the certificate's fingerprint, as the pairing link says it. An address on the tailnet has none. */
export type Target = { origin: string; print?: string };
/** `locked`: the phone lost the key its token was kept under. It is paired again. */
export type Machine = { id: string; device: string; scope: "full" | "view"; name: string; origins: string[]; locked: boolean };
/** `headers` by their names in lower case. `file`: where the answer was kept, for one asked for as a file. */
export type Reply = { status: number; headers: Record<string, string>; body: string; file: string | null };
export type Ask = {
  /** Which of the machine's origins to go by: `https://…`, or `line://host:port`, its home's door from anywhere. */
  origin: string;
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  /** Each name in here stands in `body` for the bytes of its file, by its address, in base64: read as it is sent, and never by this side. */
  carries?: Record<string, string>;
  /** The most it may take, in milliseconds: 30 s unless said, 0 for no limit. */
  limit?: number;
  /** Keep a good answer's bytes in a file, unread. */
  file?: boolean;
  /** A good answer is over with its head: what comes after is not waited for. */
  head?: boolean;
};
export type Paired = { machine: Machine; refused: null } | { machine: null; refused: Reply };

/** Why a call came to nothing, as its error's `code`. Of the first four nothing was sent, or nothing was said on the socket. */
export type Fault =
  /** Nobody answered there. */
  | "unreachable"
  /** Another machine answered. */
  | "trust"
  /** The phone cannot open the machine's token, or is not paired with it. */
  | "locked"
  | "unknown"
  /** The connection ended before the answer did, or no answer came in time. The machine may have done what was asked. */
  | "cut"
  | "late"
  | "cancelled"
  /** The answer is too large for text: ask for it as a file. */
  | "large"
  /** The phone could not write the pairing down, or keep the file. */
  | "unsaved"
  | "full"
  /** A machine just paired with says it is one the phone has, and nothing shows it: to be let go first, then paired with. */
  | "taken"
  /** Asked wrongly. */
  | "invalid";

export type SocketEvent = { id: string } & (
  | { open: true }
  | { text: string }
  /** `refused`: the machine answered with `status` and opened none. `closed`: it closed it. */
  | { end: Fault | "refused" | "closed"; status: number }
);

/** Each call and socket goes by an id of the caller's, used by one at a time. */
export type Transport = {
  /** Whether it comes in at a machine's home from anywhere (`line://`). */
  lines?: boolean;
  /** What the person calls this phone. */
  phone(): Promise<string>;
  /** The fingerprint of the certificate shown at an address, to be compared by the person. Nothing is asked there. */
  certificate(id: string, origin: string): Promise<string>;
  /** What a machine says of itself to anyone (its /.well-known/filament). */
  look(id: string, target: Target): Promise<Reply>;
  pair(id: string, target: Target, code: string, name: string): Promise<Paired>;
  machines(): Promise<Machine[]>;
  /** Where the machine answers now, and its certificate's fingerprint, by its own word. */
  keep(machine: string, origins: string[], print: string | null): Promise<Machine>;
  forget(machine: string): Promise<void>;
  request(id: string, machine: string, ask: Ask): Promise<Reply>;
  /** Its end is told as an event, however it comes. */
  connect(id: string, machine: string, origin: string, path: string): Promise<void>;
  /** Kept in order. A message past some 16 MB is not taken, and ends the socket: `request` carries it. */
  send(id: string, text: string): Promise<void>;
  cancel(id: string): Promise<void>;
  /** To be called as the phone wakes or changes network: the connections it kept may lead nowhere. */
  refresh(): Promise<void>;
  addListener(name: "socket", listener: (event: SocketEvent) => void): { remove(): void };
};

const native = requireOptionalNativeModule<Transport & { folder: string | null }>("FilamentTransport");
/** Null in a browser, which has no such connection. */
export const transport: Transport | null = native;
/** Where the app may keep what no backup of the phone takes along. Null where there is no such place. */
export const folder = native?.folder ?? null;
