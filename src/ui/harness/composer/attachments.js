// @ts-check
// Attachments: up to 10, each 20 MB or smaller. Images and PDFs go as base64 blocks (`attachmentBlock`) — the server
// gives a PDF to a model that reads PDFs as it is and to any other as its text —, text files as fenced text. A picture
// past what a provider takes in one (PICTURE_MAX_BYTES) is drawn smaller in the page first (`fitPicture`), its card
// saying so; one that would take the message past what Filament takes in one request (`most`) is refused in words. A
// box whose sends hand agents pictures alone (the Side tab's) refuses a PDF in words. The drop overlay names what is
// being dropped.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { attachedSaid, fitPicture, MAX_BYTES, MAX_FILES, pastDoor, pdfRefused, PICTURE_MAX_BYTES, sizeWords } from "../lib/attached.js";

/**
 * A picture drawn smaller on the page's canvas (`fitPicture`); null where this browser cannot read it or draw it.
 * @param {Blob} file @param {number} most
 */
async function drawnSmaller(file, most) {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  /** @type {ImageBitmap} */
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    return await fitPicture(
      { width: bitmap.width, height: bitmap.height, type: file.type, size: file.size },
      (width, height, type) =>
        new Promise((resolve) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const pen = canvas.getContext("2d");
          if (!pen) return resolve(null);
          pen.drawImage(bitmap, 0, 0, width, height);
          canvas.toBlob((b) => resolve(b), type, 0.9);
        }),
      most,
    );
  } finally {
    bitmap.close();
  }
}
/** The menu's file kinds; a box that takes PDFs offers them too. */
const ACCEPT = "image/*,.txt,.md,.log,.json,.js,.ts,.py,.rs,.go,.java,.c,.cpp,.h,.cs,.sh,.yml,.yaml,.toml,.xml,.html,.css";

/** A PDF by its type or its name, before its bytes are read. @param {File} f */
const namedPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
/** A file's bytes as base64. @param {Blob} f @returns {Promise<string>} */
const base64Of = (f) =>
  new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onload = () => res(String(rd.result).split(",")[1] || "");
    rd.onerror = () => rej(rd.error);
    rd.readAsDataURL(f);
  });

/**
 * @param {{ onChange?: () => void, onReject?: (msg: string) => void }} [cb]
 * @param {{ pdfs?: boolean, most?: () => number, shrink?: (file: Blob, most: number) => Promise<{ blob: Blob, type: string } | null> }} [o]
 *   `pdfs`: the box takes PDFs (the chat's own box); off, it refuses them in words. `most`: what Filament takes in one
 *   request (`server.maxBodyBytes`, as the page has it; 0 while it does not). `shrink`: draws a picture smaller
 *   (`drawnSmaller`, on the page's canvas)
 * @returns {{ el: HTMLElement, overlay: HTMLElement, input: HTMLInputElement, list: () => any[], reading: () => Promise<any> | null, add: (files: FileList | File[]) => Promise<void>, clear: () => void, restore: (files: any[]) => void, handOver: (files: any[]) => void, over: () => string | null }}
 */
export function createAttachments(cb = {}, { pdfs = true, most = () => 0, shrink = drawnSmaller } = {}) {
  /** @type {any[]} */
  let items = [];
  /** The box's files as one chat has them, counted: `handOver` gives the box to another chat's list. */
  let held = 0;
  /** Whether `item` would take the message past what Filament takes in one request: said in words if it would. @param {any} item */
  const tooMuch = (item) => {
    const why = pastDoor(items, Number(most()) || 0, item);
    if (why) cb.onReject?.(why);
    return !!why;
  };
  const el = h("div", { class: "atts hidden" });
  const overlay = h("div", { class: "drop-overlay hidden" }, "Drop to add attachments");
  const input = h("input", { type: "file", class: "hidden", multiple: "", accept: pdfs ? `${ACCEPT},.pdf,application/pdf` : ACCEPT });

  // Each attachment is a card (HarnessV3 §15 item 92): an image shows itself, a text file its kind on a tile; the name,
  // the kind and the size beside it; the remove button a small disc on the corner.
  const draw = () => {
    el.classList.toggle("hidden", !items.length);
    el.replaceChildren(...items.map((a, i) => {
      const said = attachedSaid(a);
      return h("span", { class: `att${a.kind === "image" ? " is-image" : ""}`, title: said.title },
        a.kind === "image"
          ? h("img", { class: "att-thumb", src: `data:${a.type};base64,${a.data}`, alt: "" })
          : h("span", { class: "att-file", html: ICONS.fileText }),
        h("span", { class: "att-text" }, h("span", { class: "att-name" }, said.name), h("span", { class: "att-size" }, said.facts)),
        h("button", { class: "x", type: "button", title: `Remove ${a.name}`, "aria-label": `Remove ${a.name}`, html: ICONS.x, onclick: () => { items.splice(i, 1); draw(); cb.onChange?.(); } }));
    }));
  };

  /**
   * Files added to the box: each read, then kept — unless the box went to another chat while it was read (`held`),
   * whose list it never joins, or it would take the message past what Filament takes in one request (`tooMuch`). A
   * picture past PICTURE_MAX_BYTES is drawn smaller first (`shrink`); one that cannot be, and a folder or a file that
   * cannot be read, is refused in words.
   * @param {FileList | File[]} files
   */
  async function take(files) {
    const mine = held;
    for (const f of Array.from(files)) {
      if (items.length >= MAX_FILES) { cb.onReject?.(`You can attach up to ${MAX_FILES} attachments`); break; }
      if (f.size > MAX_BYTES) { cb.onReject?.(`${f.name} is over 20 MB`); continue; }
      /** @type {any} */
      let item;
      try {
        item = await itemOf(f);
      } catch {
        if (mine === held) cb.onReject?.(`${f.name} could not be read: attach files, not a folder`);
      }
      if (mine !== held) return;
      if (item && !tooMuch(item)) items.push(item);
    }
    draw();
    cb.onChange?.();
  }

  /** A file as the box keeps it; null where it was refused in words. @param {File} f */
  async function itemOf(f) {
    if (f.type.startsWith("image/")) {
      const fit = f.size > PICTURE_MAX_BYTES ? await shrink(f, PICTURE_MAX_BYTES) : null;
      if (f.size > PICTURE_MAX_BYTES && !fit) {
        cb.onReject?.(`${f.name} is a picture of ${sizeWords(f.size)}, past the ${PICTURE_MAX_BYTES / 1048576} MB a picture may be, and this browser could not draw it smaller`);
        return null;
      }
      const type = f.type || "image/png";
      return { kind: "image", name: f.name, size: fit ? fit.blob.size : f.size, type: fit ? fit.type : type, data: await base64Of(fit ? fit.blob : f), ...(fit ? { smaller: { from: f.size, type } } : {}) };
    }
    const named = namedPdf(f);
    const text = named ? "" : await f.text();
    // One whose type and name do not say so is a PDF by its first bytes, as `read` tells one.
    if (named || text.startsWith("%PDF-")) {
      if (pdfs) return { kind: "pdf", name: f.name, size: f.size, type: "application/pdf", data: await base64Of(f) };
      cb.onReject?.(pdfRefused(f.name));
      return null;
    }
    return { kind: "text", name: f.name, size: f.size, text: text.slice(0, 200_000) };
  }

  /** What is being read for the box now. @type {Promise<any> | null} */
  let reading = null;
  let reads = 0;
  /** @param {FileList | File[]} files */
  async function add(files) {
    reads++;
    const work = take(files);
    reading = Promise.all([reading, work]);
    try {
      await work;
    } finally {
      if (!--reads) reading = null;
    }
  }

  input.onchange = async () => { await add(input.files || []); input.value = ""; };

  return {
    el, overlay, input,
    list: () => items.slice(),
    /** The read of files added and not in the list yet; null where none is on its way. */
    reading: () => reading,
    add,
    clear: () => { items = []; draw(); },
    /** Put a rejected send's files back. @param {any[]} files */
    restore: (files) => { items = files.slice(); draw(); },
    /** The box handed to another chat's files: a file still being read for the chat before joins neither. @param {any[]} files */
    handOver: (files) => { held++; items = files.slice(); draw(); },
    /** The words that refuse the box's message where its attachments together pass what Filament takes in one request; else null. */
    over: () => pastDoor(items, Number(most()) || 0),
  };
}
