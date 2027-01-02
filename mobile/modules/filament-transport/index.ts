// The phone's connections to its machines. Native code holds each machine's token, which nothing here can read, and
// sends it to that machine alone. What is asked and what an answer means is decided on this side.
import type { ComponentType, Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";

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
  /** Frames of a cast came, which the phone draws by itself: said once a second while they do. */
  | { frames: true }
  /** `refused`: the machine answered with `status` and opened none. `closed`: it closed it. */
  | { end: Fault | "refused" | "closed"; status: number }
);

/** Each call and socket goes by an id of the caller's, used by one at a time. */
export type Transport = {
  /** Whether it comes in at a machine's home from anywhere (`line://`). */
  lines?: boolean;
  /** Whether it shows the pages a machine's agents made (`page`, `PageView`). */
  pages?: boolean;
  /** Whether it draws a chat's browser as it comes (`CastView`): the frames of a cast are told to nobody then. */
  casts?: boolean;
  /**
   * Where a page an agent made is shown from: `page`, its address as its machine gives it on that way, with a pass in it
   * that opens it alone for some hours. `url` null: the machine gave none, and answered with `status`.
   */
  page(id: string, machine: string, origin: string, page: string): Promise<{ url: string | null; status: number }>;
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

/** The phone told of a chat while the app is out of sight. */
export type Notes = {
  /** Whether the person lets the app tell them: `ask`, they were not asked yet. */
  mayTell(): Promise<"yes" | "no" | "ask">;
  /** Asks them, which the phone does once. → whether it may */
  askToTell(): Promise<boolean>;
  /** Says to a machine where Apple finds this phone, and what it wants to hear of; null, nothing any more. */
  tellMe(id: string, machine: string, origin: string, wants: { needs: boolean; finished: boolean } | null): Promise<Reply>;
  /** Of what a machine told, those alone stand: the others shown are taken down. */
  notesStand(machine: string, ids: readonly string[]): Promise<void>;
  /** The chat on screen, `<machine>/<chat>`, whose notes are not shown over the app. "" for none. */
  chatShown(chat: string): Promise<void>;
  /** The chat of the note that was pressed last, said once. */
  noteOpened(): Promise<{ machine: string; chat: string } | null>;
  /** One was pressed. */
  addListener(name: "note", listener: () => void): { remove(): void };
};

export type Hands = {
  /** A copy of it in the phone's Downloads, by its address there; null where an older phone lets no app put one. */
  keepFile(file: string): Promise<string | null>;
  /** Opens the phone's own choice of who is given it. `content`: its address as another app may read it. */
  sendFile(content: string, name: string): Promise<void>;
  /** The app goes on under the phone's own bar of buttons, which stand out from it as it looks. */
  bars(dark: boolean): Promise<void>;
};

/**
 * What is shown in the web view: a page of the app's own, `html`, with one frame in it for what an agent made. `from`:
 * the origin that is shown from, "" where the page holds it itself; `own`: its path there with no pass; `inside`: what runs
 * in every frame before its own code, "" for nothing.
 */
export type Page = { html: string; from: string; own: string; inside: string };
type Heard<T> = (event: NativeSyntheticEvent<T>) => void;
export type PageProps = Omit<ViewProps, "ref"> & {
  page: Page;
  /** What the page around the frame says, in its own words. */
  onSaid: Heard<{ words: string }>;
  /** A link was pressed. Nothing was opened. */
  onLink: Heard<{ url: string }>;
  /** It is shown no more: its pass is over, another machine answered there, or the phone let it go. */
  onAway: Heard<{ why: "ended" | "trust" | "cut" }>;
  /** A file it handed over, by its address; "" where that came to nothing. */
  onFile: Heard<{ file: string }>;
  /** Says something to the page around the frame, as JSON. */
  ref?: Ref<{ tell(words: string): Promise<void> }>;
};

/** A chat's browser as its machine casts it. `cast`: the key that was asked for by, "" for none. */
export type CastProps = Omit<ViewProps, "ref"> & {
  cast: string;
  /** What is drawn now: the tab, and its page's own size. */
  onShown: Heard<{ tab: string; width: number; height: number }>;
  /** The piece of a video drawn last, a few times a second. */
  onSeen: Heard<{ seq: number }>;
  /** A video goes on no more: this phone decodes none ("broke"), or it let go of it ("cut"). */
  onLost: Heard<{ why: "broke" | "cut" }>;
};

const native = requireOptionalNativeModule<Transport & Notes & Hands & { folder: string | null; notes?: boolean }>("FilamentTransport");
/** What Android alone has to be told: of a file given to the person, which its own sheet keeps none of, and of its bar. */
export const hands: Hands | null = native?.keepFile ? native : null;
/** Null in a browser, which has no such connection. */
export const transport: Transport | null = native;
/** Null where the phone cannot be told so. */
export const notes: Notes | null = native?.notes ? native : null;
/** Null where the phone shows none. */
export const PageView: ComponentType<PageProps> | null = native?.pages ? requireNativeView<PageProps>("FilamentTransport") : null;
/** Null where the phone draws none. */
export const CastView: ComponentType<CastProps> | null = native?.casts ? requireNativeView<CastProps>("FilamentTransport", "CastView") : null;
/** Where the app may keep what no backup of the phone takes along. Null where there is no such place. */
export const folder = native?.folder ?? null;
