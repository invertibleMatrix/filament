import type { Choice } from "./handoff";
export type Attachment = { name: string; type: string; data: string };
export type Message = { text: string; files?: Attachment[] };
export type Options = { files?: Attachment[]; interpret?: boolean; after?: string | number; queued?: number };
export const needsReview = (text: string) => /^\s*[/@<]/m.test(text);
export const isCommand = (text: string) => /^\s*\/\S/.test(text);
export const hasMessage = ({ text, files }: Message) => !!text.trim() || !!files?.length;

// Keep the native request under 4 MiB including the JSON envelope, even with escaped text.
function fits(body: string) {
  let bytes = body.length;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    if (c >= 128) bytes += c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 1 : 2;
  }
  return bytes <= 3.5 * 1024 * 1024;
}

function block({ name, type, data }: Attachment) {
  if (type === "text/plain") return { type: "text", text: "\n\nFile: " + name + "\n```\n" + data + "\n```" };
  const source = { type: "base64", media_type: type, data };
  return type === "application/pdf" ? { type: "document", title: name, source } : { type: "image", source };
}

export function messageBody(text: string, sendId: string, { files = [], interpret }: Options = {}, choice?: Choice, orderAgent?: string) {
  if (files.length > 10 || text.length > 65536 || !hasMessage({ text, files })) return;
  if (files.some((f) => !f.data || !f.name || /[\p{Cc}\p{Cf}]/u.test(f.name) ||
    (f.type === "text/plain" ? f.data.length > 200000 : !/^(?:application\/pdf|image\/(?:png|jpeg|gif|webp))$/.test(f.type)))) return;
  const plan = interpret && /^\/plan(?:\s|$)/i.test(text.trim());
  const workflow = interpret && /^\/(?:workflow|flow)(?:\s|$)/i.test(text.trim());
  if (workflow) {
    text = text.trim().replace(/^\/(?:workflow|flow)\b/i, "").trim();
    if (!text || needsReview(text)) return;
  }
  const blocks = files.map(block);
  if (text) blocks.push({ type: "text", text });
  const body = JSON.stringify({
    content: files.length ? blocks : text, sendId,
    commands: !!interpret, stream: false, previewOptions: true,
    ...(choice?.sendAsIs && { sendAsIs: true }), ...(choice?.carry && { carry: choice.carry }),
    ...(choice?.fallback && { fallback: choice.fallback }), ...(orderAgent && { orderAgent }),
    ...(plan && { plan: true }), ...(workflow && { flow: true }),
  });
  // Leave room for the host's reply and metadata when we read the turn back.
  if (fits(body)) return body;
}

export function canFit(message: Message) {
  return !!messageBody(message.text, "a".repeat(64), { files: message.files });
}
