import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import type { Selection } from "../../model/types";
import { askSide, sidePrompt, type Side } from "./side";
import type { Choice } from "./handoff";
import type { Grant } from "./steer";
import { canFit, needsReview, type Attachment, type Message } from "./message";
import { delivery, type DeliveryState } from "./delivery";

export type Draft = ReturnType<typeof draft>;
type Steering = { run: string; kind: "stop" | "note" | "veto" | "recall"; note?: { id: string; text: string; aside?: boolean }; status: "waiting" | "accepted" | "unknown" | "blocked" };
type Item = Message & { id: number };
type Arm = { grant: Grant["grant"]; after: string | number };
type Snapshot = Message & {
  selection?: Selection; receipt: DeliveryState; steering?: Steering;
  side?: Side; queue?: Item[]; arm?: Arm; sending?: Item; picking?: boolean; notice?: string;
};

export function locked(value: Snapshot) {
  return !!value.picking || value.receipt.status === "pending" || value.receipt.status === "uncertain" ||
    (value.steering?.kind !== "stop" && value.steering?.status === "waiting");
}

function draft(native: FilamentTransport, device: Device, chain: string) {
  let serial = 0;
  const listeners = new Set<() => void>();
  let value: Snapshot = { text: "", receipt: { status: "idle" } };
  function update(next: Snapshot) {
    value = { side: value.side, ...next };
    listeners.forEach((listener) => listener());
  }
  const sends = delivery(native, device, chain, (receipt) => {
    if (receipt.status === "confirmed") {
      if (!value.sending) return update({ text: "", receipt, queue: value.queue, steering: value.steering });
      const queue = value.queue!.slice(1);
      const arm = queue.length && value.arm ? { grant: value.arm.grant, after: receipt.turnId } : undefined;
      update({ ...value, receipt, queue, arm, sending: undefined });
    } else if (receipt.status === "pending") update({ ...value, receipt, notice: undefined });
    else update({ ...value, receipt, arm: undefined, sending: receipt.status === "uncertain" ? value.sending : undefined });
  });
  value.receipt = sends.current();

  function subject() {
    const id = sends.queued();
    return id === undefined ? value : value.queue?.[0]?.id === id ? value.queue[0] : undefined;
  }
  function review(grant: Grant["grant"]) {
    const item = subject();
    return item && sends.review(grant, item.text, item.files, sends.queued());
  }
  return {
    sends, review, subject,
    async ask(control: Grant, seen: Snapshot) {
      if (seen !== value || locked(seen) || seen.side || seen.steering) return;
      const prompt = sidePrompt(seen);
      if (!prompt) return;
      sends.dismiss();
      update({ ...value, text: "", selection: undefined, files: undefined, arm: undefined, side: { prompt, status: "asking" } });
      const side = await askSide(native, device, chain, control, seen);
      const restore = side.status !== "answered" && !value.text && !value.files?.length && !locked(value);
      update({ ...value, side, ...(restore && { text: seen.text, files: seen.files, selection: seen.selection }) });
    },
    dismissSide() {
      if (value.side?.status !== "asking") update({ ...value, side: undefined });
    },
    async answer({ editor, grant }: Grant, choice: Choice) {
      const item = subject();
      if (!item || locked(value) || value.steering || !review(grant)?.choices.includes(choice) ||
          editor.signal.aborted || !editor.writer.owns(grant, device, chain)) return;
      const queued = sends.queued();
      if (queued !== undefined) value = { ...value, arm: undefined, sending: value.queue![0] };
      await sends.send(value.receipt, editor.writer, grant, item.text, editor.signal, { files: item.files, queued }, choice);
    },
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async attach(pick: () => Promise<Attachment | undefined>) {
      if (locked(value) || (value.files?.length ?? 0) >= 10) return;
      sends.dismiss();
      update({ ...value, picking: true, arm: undefined, notice: undefined });
      try {
        const file = await pick();
        if (!file) return;
        const files = [...value.files ?? [], file];
        if (!canFit({ text: value.text, files })) throw new Error();
        update({ ...value, files });
      } catch {
        update({ ...value, notice: "Couldn’t add file. Choose a smaller image, PDF or UTF-8 text file." });
      } finally {
        update({ ...value, picking: false });
      }
    },
    remove(file: Attachment) {
      if (locked(value)) return;
      sends.dismiss();
      update({ ...value, files: value.files?.filter((f) => f !== file), notice: undefined });
    },
    enqueue(arm?: Arm) {
      if (locked(value) || value.steering || needsReview(value.text) || !canFit(value)) return false;
      const queue = value.queue ?? [];
      const files = value.files ?? [];
      const total = [...queue.flatMap((i) => i.files ?? []), ...files].reduce((n, f) => n + f.data.length, 0);
      if (queue.length >= 30 || total > 8 * 1024 * 1024) return false;
      sends.dismiss();
      update({ text: "", receipt: value.receipt, queue: [...queue, { id: ++serial, text: value.text, files }],
        arm: queue.length ? value.arm : arm });
      return true;
    },
    change(item: Item, action: "up" | "down" | "remove" | "edit") {
      const queue = value.queue?.slice() ?? [];
      const index = queue.indexOf(item);
      if (locked(value) || index < 0) return;
      sends.dismiss();
      queue.splice(index, 1);
      if (action === "edit") {
        const text = [item.text, value.text].filter(Boolean).join("\n\n");
        const files = [...item.files ?? [], ...value.files ?? []];
        if (!canFit({ text, files })) return update({ ...value, notice: "The combined draft would be too large." });
        return update({ ...value, text, files, queue, selection: undefined, arm: undefined, notice: undefined });
      }
      if (action !== "remove") queue.splice(Math.max(0, index + (action === "up" ? -1 : 1)), 0, item);
      update({ ...value, queue, arm: queue.length ? value.arm : undefined });
    },
    pause() {
      if (value.arm) update({ ...value, arm: undefined });
    },
    async next({ editor, grant }: Grant, item: Item, auto?: Arm) {
      if (locked(value) || value.steering || value.queue?.[0] !== item || editor.signal.aborted ||
          !editor.writer.owns(grant, device, chain) || (auto && (auto !== value.arm || auto.grant !== grant))) return;
      // Manual Continue starts a new chain of confirmed receipts. A lost reply always disarms it.
      value = { ...value, sending: item, arm: auto ?? { grant, after: 0 } };
      await sends.send(value.receipt, editor.writer, grant, item.text, editor.signal, { files: item.files, after: auto?.after, queued: item.id });
    },
    recall(previous: Steering) {
      if (previous !== value.steering || !previous.note || previous.status !== "accepted" ||
          value.text || value.files?.length || locked(value)) return false;
      update({ ...value, arm: undefined, steering: { ...previous, kind: "recall", status: "waiting" } });
      return true;
    },
    recoverRecall(previous: Steering) {
      if (value.steering !== previous || previous.kind !== "recall" || previous.status !== "unknown" ||
          !previous.note || value.text || value.files?.length || locked(value)) return;
      update({ ...value, text: previous.note.text, selection: undefined, steering: undefined, arm: undefined,
        notice: "Removal unconfirmed. Check the run before sending again." });
    },
    steering(next?: Steering) {
      if (next?.kind === "recall" && next.status === "accepted" && next.note) {
        update({ ...value, text: next.note.text, selection: undefined, steering: undefined });
        return true;
      }
      if (next?.status === "waiting" && value.steering) return false;
      update(next?.kind !== "stop" && next?.status === "accepted"
        ? { ...value, text: "", selection: undefined, steering: next } :
          { ...value, steering: next, arm: next?.kind === "stop" || next?.kind === "veto" ? undefined : value.arm });
      return true;
    },
    edit(text: string, selection?: Selection) {
      if (locked(value) || text.length > 65536) return;
      if (text !== value.text && sends.queued() === undefined) sends.dismiss();
      update({ ...value, text, selection, notice: value.text !== text ? undefined : value.notice });
    },
  };
}

// In-memory only. A stream reconnect changes the tab but preserves the pairing and any unconfirmed send ID.
export function drafts(native: FilamentTransport) {
  const saved = new Map<string, Map<string, Draft>>();
  const binding = (device: Device) => JSON.stringify([device.machineId, device.handle, device.deviceId]);
  return {
    forChat(device: Device, chain: string) {
      const chats = saved.get(binding(device)) ?? new Map<string, Draft>();
      const box = chats.get(chain) ?? draft(native, device, chain);
      chats.set(chain, box);
      saved.set(binding(device), chats);
      return box;
    },
    picking() {
      for (const [key, chats] of saved) {
        for (const [chain, box] of chats)
          if (box.get().picking) return { matches: (device: Device) => key === binding(device) && saved.get(key) === chats, chain };
      }
    },
    removeChat(device: Device, chain: string) {
      saved.get(binding(device))?.delete(chain);
    },
    forget(device: Device) { saved.delete(binding(device)); },
  };
}
