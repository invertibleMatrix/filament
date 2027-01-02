// What a message carries beside its words, by the desktop's rules for it (lib/attached.js): up to ten pictures, PDFs and
// files of text. Each is a copy of the phone's own (pieces.ts), so that it goes with its message however late that goes.
import { attachedSaid, fitPicture, MAX_BYTES, MAX_FILES, messageContent, pastDoor, PICTURE_MAX_BYTES, sizeWords } from "../../../src/ui/harness/lib/attached.js";

export type Piece = {
  id: string; kind: "image" | "pdf" | "text"; name: string; type: string; size: number;
  /** Its copy, by its name among the phone's own. */
  file: string;
  /** How much of a text goes, where that is less than its size. */
  goes?: number;
  /** What it was before it was made small enough. */
  smaller?: { from: number; type: string };
};
/** Something picked, where the phone put it for now. `wide`, `high`: of a picture. */
export type Found = { uri: string; name: string; type: string; size: number; wide?: number; high?: number };
type Drawn = { uri: string; type: string; size: number; width: number; height: number };
/** What the phone does with files. */
export type Pieces = {
  /** Draws a picture anew, upright, as large as it is or as said. */
  draw: (uri: string, type: string, to?: { width: number; height: number }) => Promise<Drawn>;
  /** How a file begins, as text: more than a message carries of one. What is no text in it is said so by a sign. */
  text: (uri: string) => Promise<string>;
  /** Its own copy of a file, or of words, by the name it has from then on. */
  keep: (from: { uri: string } | { text: string }, ending: string) => Promise<string>;
  /** Where that is now, null where it is gone. */
  at: (file: string) => string | null;
  /** Lets go of every copy but these. */
  only: (files: readonly string[]) => void;
};

/** What a machine takes in one request unless it says otherwise (server.maxBodyBytes). */
const DOOR = 64 * 1024 * 1024;
export const TEXT_MOST = 200_000;
/** These go as they are. Another is drawn anew: as a JPEG, which every model reads, and upright, which a camera's is by a note beside it alone. */
const AS_IS: Readonly<Record<string, string>> = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const TOO_MANY = `You can attach up to ${MAX_FILES} attachments`;
const ENDINGS: Readonly<Record<string, string>> = { ...AS_IS, "image/jpeg": "jpg" };
export const newPiece = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const carries = ({ kind, size, goes }: Piece) => (kind === "text" ? goes ?? size : Math.ceil(size / 3) * 4);
/** How much they come to past what one message may carry, "" where they do not. */
export const tooMuch = (pieces: readonly Piece[], adding: Piece | null = null, door = DOOR): string => {
  const [weighed, added] = [pieces.map((piece) => ({ ...piece, carries: carries(piece) })), adding && { ...adding, carries: carries(adding) }];
  return pastDoor(weighed, door, added) ?? "";
};
/** Why a message does not go with these, "" where it does: what was added at once, or came back from one that waited, was weighed without the rest. */
export const overMuch = (pieces: readonly Piece[]) => (pieces.length > MAX_FILES ? TOO_MANY : tooMuch(pieces));
/** A picture that was drawn anew is of another kind than its name says. */
export function saysOf(piece: Piece): { name: string; facts: string } {
  const said = attachedSaid(piece.kind === "image" && !piece.smaller ? { ...piece, name: `.${ENDINGS[piece.type]}` } : piece);
  return { name: piece.name, facts: said.facts };
}

/** What was picked, as the message keeps it, after `had`. `why`: of each that it does not take, in words. */
export async function take(found: readonly Found[], had: readonly Piece[], pieces: Pieces, door = DOOR): Promise<{ all: Piece[]; why: string[] }> {
  const all = [...had];
  const why: string[] = [];
  for (const one of found) {
    if (all.length >= MAX_FILES) {
      why.push(TOO_MANY);
      break;
    }
    if (one.size > MAX_BYTES) {
      why.push(`${one.name} is over 20 MB`);
      continue;
    }
    try {
      const piece = await pieceOf(one, pieces);
      const much = tooMuch(all, piece, door);
      if (much) why.push(much);
      else all.push(piece);
    } catch (no) {
      why.push(no instanceof No ? no.message : `${one.name} could not be read`);
    }
  }
  return { all, why };
}
class No extends Error {}

async function pieceOf(one: Found, pieces: Pieces): Promise<Piece> {
  const { name, type } = one;
  if (type.startsWith("image/") && !type.includes("svg")) {
    let drawn: Pick<Drawn, "uri" | "type" | "size"> = AS_IS[type] ? one : await pieces.draw(one.uri, "image/jpeg");
    if (drawn.size > PICTURE_MAX_BYTES) {
      const whole = "width" in drawn ? (drawn as Drawn) : await pieces.draw(one.uri, type === "image/gif" ? "image/png" : type);
      const fit = await fitPicture(whole, (width, height, as) => pieces.draw(one.uri, as, { width, height }) as never);
      if (!fit) throw new No(`${name} is a picture of ${sizeWords(drawn.size)}, past the ${PICTURE_MAX_BYTES / 1048576} MB a picture may be, and could not be made smaller`);
      drawn = fit.blob as unknown as Drawn;
    }
    const smaller = drawn.size < one.size && one.size > PICTURE_MAX_BYTES ? { smaller: { from: one.size, type } } : {};
    return { id: newPiece(), kind: "image", name, type: drawn.type, size: drawn.size, file: await pieces.keep({ uri: drawn.uri }, ENDINGS[drawn.type] ?? "img"), ...smaller };
  }
  const named = type === "application/pdf" || /\.pdf$/i.test(name);
  const text = named ? "" : await pieces.text(one.uri);
  if (named || text.startsWith("%PDF-")) return { id: newPiece(), kind: "pdf", name, type: "application/pdf", size: one.size, file: await pieces.keep({ uri: one.uri }, "pdf") };
  if (text.includes("\0")) throw new No(`${name} is no picture, no PDF and no text: an agent could not read it`);
  const kept = text.slice(0, TEXT_MOST);
  return { id: newPiece(), kind: "text", name, type: "text/plain", size: one.size, goes: kept.length, file: await pieces.keep({ text: kept }, "txt") };
}

/** One that was with a message and is gone from the phone: why, for the person. */
export class Gone extends Error {}
const where = (piece: Piece, pieces: Pieces) => {
  const uri = pieces.at(piece.file);
  if (!uri) throw new Gone(`${piece.name} is no longer on this phone: take it out, or add it again`);
  return uri;
};
/** A message as its machine takes it. What is no text stands in there by a name, and `carries` says whose bytes go in its place. */
export async function contentOf(text: string, files: readonly Piece[], pieces: Pieces): Promise<{ content: any[]; carries?: Record<string, string> }> {
  const named: Record<string, string> = {};
  const blocks = await Promise.all(files.map(async (piece) => {
    const uri = where(piece, pieces);
    if (piece.kind === "text") return { ...piece, text: await pieces.text(uri) };
    const data = markOf(piece);
    named[data] = uri;
    return { ...piece, data };
  }));
  return { content: messageContent(text, blocks), ...(Object.keys(named).length ? { carries: named } : {}) };
}
const markOf = ({ id }: Piece) => `carried-${id}`;
/** What goes with a question to saved agents: they take pictures, and a text's words under its name. */
export async function withAsked(files: readonly Piece[], pieces: Pieces) {
  const texts = await Promise.all(files.filter(({ kind }) => kind === "text").map(async (piece) => `\n\nFile: ${piece.name}\n\`\`\`\n${await pieces.text(where(piece, pieces))}\n\`\`\``));
  return { text: texts.join(""), ...picturesOf(files.filter(({ kind }) => kind === "image"), pieces) };
}
/** The pictures of a message that goes into a turn. */
export function picturesOf(files: readonly Piece[], pieces: Pieces) {
  return {
    images: files.map((piece) => ({ name: piece.name, mediaType: piece.type, data: markOf(piece) })),
    carries: Object.fromEntries(files.map((piece) => [markOf(piece), where(piece, pieces)])),
  };
}
