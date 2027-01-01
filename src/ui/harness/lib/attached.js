// @ts-check
// What a message carries beside its words, for the page's box (composer/attachments.js) and for the phone's app: a
// picture made small enough (`fitPicture`), each attachment as a block of the message (`messageContent`), what a card says
// of one (`attachedSaid`), and whether they are more than Filament takes in one request (`pastDoor`).

/** The files a message carries at most, and the bytes of each. */
export const MAX_FILES = 10;
export const MAX_BYTES = 20 * 1024 * 1024;
/**
 * The most a picture may be as Anthropic takes one: 5 MB of base64, 3.75 MB of file — the server's core/media.js
 * IMAGE_MAX_BYTES, which the page cannot import.
 */
export const PICTURE_MAX_BYTES = 3_932_160;
/** The picture types a canvas writes as they are; another is drawn smaller as a PNG. */
const DRAWN_AS_IS = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * A picture drawn smaller until it is within `most`: at its own type where a canvas writes that, else as a PNG. Its
 * bytes go with its area, so each try scales its sides by the root of how far over the last one was. `draw(width,
 * height, type)` gives its bytes at that size (`drawnSmaller`), or null where it cannot. Null where it never fits.
 * @param {{ width: number, height: number, type: string, size: number }} pic
 * @param {(width: number, height: number, type: string) => Promise<Blob | null>} draw
 * @param {number} [most]
 * @returns {Promise<{ blob: Blob, type: string, width: number, height: number } | null>}
 */
export async function fitPicture(pic, draw, most = PICTURE_MAX_BYTES) {
  const type = DRAWN_AS_IS.has(pic.type) ? pic.type : "image/png";
  let scale = Math.min(1, Math.sqrt(most / Math.max(1, pic.size)) * 0.95);
  for (let tries = 0; tries < 8; tries++) {
    const width = Math.max(1, Math.round(pic.width * scale));
    const height = Math.max(1, Math.round(pic.height * scale));
    const blob = await draw(width, height, type);
    if (!blob) return null;
    if (blob.size <= most) return { blob, type: blob.type || type, width, height };
    scale *= Math.min(0.9, Math.sqrt(most / blob.size) * 0.95);
  }
  return null;
}

/** What a box that hands agents pictures alone says of a PDF. @param {string} name */
export const pdfRefused = (name) => `${name} is a PDF: it goes with a message to the chat — here an agent takes pictures and text files`;

/**
 * An attachment as a block of the message: a picture; a PDF as a document (the server gives it to the model as it is,
 * or its text); any other file fenced under its name.
 * @param {any} a
 */
export const attachmentBlock = (a) =>
  a.kind === "image" ? { type: "image", source: { type: "base64", media_type: a.type, data: a.data } }
    : a.kind === "pdf" ? { type: "document", title: String(a.name || "document.pdf"), source: { type: "base64", media_type: "application/pdf", data: a.data } }
      : { type: "text", text: `\n\nFile: ${a.name}\n\`\`\`\n${a.text}\n\`\`\`` };

/**
 * A message's content as its send carries it: its attachments, its words, then a thread's brief (`brief`, Filament's
 * one block); one empty text where it has none of them.
 * @param {string} text @param {readonly any[]} attachments @param {string | null} [brief]
 * @returns {any[]}
 */
export const messageContent = (text, attachments, brief = null) => {
  const content = attachments.map(attachmentBlock);
  if (text) content.push({ type: "text", text });
  if (brief) content.push({ type: "text", text: brief });
  return content.length ? content : [{ type: "text", text: "" }];
};

/** A file's size in words: 812 bytes, 14 KB, 2.4 MB. @param {number} n */
export const sizeWords = (n) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`);

/**
 * What an attachment's card says: its name, its kind and size, and the line a resting pointer reads. A picture drawn
 * smaller (`smaller`) says so, and from what; drawn as another type, it names the type it is now.
 * @param {any} a
 */
export function attachedSaid(a) {
  const smaller = a.kind === "image" && a.smaller ? a.smaller : null;
  const ext = a.kind === "pdf" ? "PDF" : smaller && smaller.type !== a.type ? String(a.type).split("/").pop()?.toUpperCase() || "" : String(a.name).includes(".") ? (String(a.name).split(".").pop() || "").slice(0, 4).toUpperCase() : "";
  return {
    name: a.name,
    facts: [ext, sizeWords(a.size), smaller ? "made smaller" : ""].filter(Boolean).join(" · "),
    title: `${a.name} · ${sizeWords(a.size)}${smaller ? ` · made smaller from ${sizeWords(smaller.from)}, to fit the ${PICTURE_MAX_BYTES / 1048576} MB a picture may be` : ""}`,
  };
}

/**
 * What a message carries of an attachment: a picture's or a PDF's base64, a file's or a result's text; its length alone
 * (`carries`) where the phone's app holds its bytes in a file. @param {any} a
 */
const carried = (a) => (typeof a.carries === "number" ? a.carries : a.kind === "image" || a.kind === "pdf" ? String(a.data || "").length : String(a.text || "").length);

/**
 * Why a message cannot carry these: together they pass what Filament takes in one request (`door`, `server.maxBodyBytes`;
 * 0 while the page does not have it). `adding`: the one that would take it past, refused by name. Null where they fit.
 * @param {readonly any[]} items @param {number} door @param {any} [adding]
 */
export function pastDoor(items, door, adding = null) {
  const n = [...items, ...(adding ? [adding] : [])].reduce((sum, a) => sum + carried(a), 0);
  if (!(door > 0) || n <= door) return null;
  const said = `${sizeWords(n)}, past the ${sizeWords(door)} Filament takes in one request (server.maxBodyBytes)`;
  return adding ? `${adding.name} would take this message to ${said}` : `This message's attachments come to ${said}: take some out and send again`;
}
