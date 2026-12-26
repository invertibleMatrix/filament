import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import { record, sessionPath } from "../../model/session";
import { canFit, type Message } from "./message";
import type { Grant } from "./steer";

export type Side = { prompt: string; status: "asking" | "blocked" | "unknown" } |
  { prompt: string; status: "answered"; answer: string };
let serial = 0;

export function sidePrompt(message: Message) {
  const match = /^\/btw\s+([\s\S]+)$/i.exec(message.text.trim());
  if (!match || message.files?.some((f) => !f.type.startsWith("image/")) || !canFit(message)) return;
  return match[1].trim();
}

export async function askSide(native: FilamentTransport, device: Device, chain: string, { editor, grant }: Grant, message: Message): Promise<Side> {
  const prompt = sidePrompt(message) ?? "";
  const active = () => !editor.signal.aborted && editor.writer.owns(grant, device, chain) && editor.writer.canSend(grant);
  const id = "side-" + ++serial;
  const cancel = () => native.cancel(id);
  let sent = false;
  try {
    if (!prompt || !active() || !await editor.verify()) return { status: "blocked", prompt };
    await editor.writer.verify(grant);
    if (!active()) return { status: "blocked", prompt };
    const images = message.files?.map((f) => ({ name: f.name, mediaType: f.type, data: f.data }));
    editor.signal.addEventListener("abort", cancel);
    sent = true;
    const reply = await native.request(device.handle, id, {
      method: "writerPost", tab: grant.tab, path: `${sessionPath(chain)}/btw` as const,
      body: JSON.stringify({ prompt, ...(images?.length && { images }) }),
    });
    if (reply.status === 409 || reply.status === 400 || reply.status === 403) return { status: "blocked", prompt };
    if (reply.status !== 200 || !active()) return { status: "unknown", prompt };
    const data = record(JSON.parse(reply.body));
    return data.ok === true && typeof data.text === "string" && data.text.trim()
      ? { status: "answered", prompt, answer: data.text } : { status: "unknown", prompt };
  } catch {
    return { status: sent ? "unknown" : "blocked", prompt };
  } finally {
    editor.signal.removeEventListener("abort", cancel);
  }
}
