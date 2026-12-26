import type { Message } from "../../model/types";
import { fields, type Data } from "./history";

const textLimit = 256 * 1024;
const blockLimit = 512;
type Card = Extract<Message, { role: "command" }>;
const cardLimit = 24;
const outputLimit = 4096;
const words = (value: unknown) => typeof value === "string" ? value : "";
function block(data: Data) {
  if (typeof data.text !== "string" || (data.type !== "text" && data.type !== "thinking"))
    throw new Error("Invalid live text");
  return { type: data.type, text: data.type === "text" ? data.text : "" };
}

// Word pieces have no event number. Each new follow begins with a complete replacement snapshot.
export class RunCursor {
  since = 0;
  metrics: { speed?: number; tokens?: number; window?: number; model?: string } = {};
  writing = false;
  private blocks: ReturnType<typeof block>[] = [];
  private size = 0;
  private cards = new Map<string, Card>();
  private earlier = false;
  private words?: "stale" | "current";

  constructor(readonly run: string, private chain: string) {}

  disconnect() {
    if (this.words) this.words = "stale";
    this.metrics = { ...this.metrics, speed: undefined };
    this.writing = false;
  }

  verify(value: unknown) {
    const run = fields(value);
    if (run.id !== this.run || fields(run.meta).chain !== this.chain) throw new Error("Wrong live run");
    return run;
  }

  commands(uncertain: boolean) {
    return Array.from(this.cards.values(), (card, index): Card => {
      const unknown = uncertain && card.status === "running";
      const earlier = !index && this.earlier;
      return unknown || earlier ? { ...card, earlier, status: unknown ? "unknown" : card.status } : card;
    });
  }

  gap() {
    this.earlier = true;
    for (const [id, item] of this.cards) {
      if (item.status === "running") this.cards.set(id, { ...item, status: "unknown" });
    }
  }

  private command(event: Data) {
    const call = words(event.id);
    if (!call || call.length > 256 || (event.round != null && !Number.isSafeInteger(event.round))) return false;
    const id = JSON.stringify([event.round, call]);
    const old = this.cards.get(id);
    const card = event.card && typeof event.card === "object" && !Array.isArray(event.card) ? fields(event.card) : {};
    if (!old && card.kind !== "shell" && !["bash", "shell", "exec_command"].includes(words(event.name))) return false;
    if (event.type === "tool-output") {
      if (!old || old.status !== "running" || typeof event.text !== "string") return false;
      this.cards.set(id, { ...old, output: (old.output + event.text).slice(-outputLimit) });
      return true;
    }
    const ended = event.type === "tool-end";
    const text = words(card.subject) || words(event.args) || words(card.title) || words(event.name) || "Command";
    const status = !ended ? "running" : event.refused || event.rule || event.hook ? "refused"
      : event.stopped || event.vetoed || event.declined || event.notRun ? "stopped"
      : event.background ? "background" : event.ok === true ? "passed" : event.ok === false ? "failed" : "unknown";
    const detail = [Number.isSafeInteger(event.exitCode) && "Exit " + event.exitCode,
      Number.isFinite(event.ms) && event.ms + " ms"].filter(Boolean).join(" · ");
    const preview = words(event.preview) || words(event.reason) || words(event.rule) || words(event.hook) || old?.output || "";
    const output = preview.length > outputLimit ? preview.slice(0, outputLimit) + "…" : preview;
    this.cards.set(id, {
      role: "command", status, call: JSON.stringify([this.run, event.round, call]),
      shell: words(event.background).slice(0, 256) || undefined, cwd: old?.cwd || words(card.cwd).slice(0, 512),
      command: old?.command || text.slice(0, 1024), output: ended ? [detail, output].filter(Boolean).join("\n") : "",
    });
    if (this.cards.size > cardLimit) {
      const finished = Array.from(this.cards).find(([, item]) => item.status !== "running");
      this.cards.delete(finished?.[0] ?? this.cards.keys().next().value!);
      this.earlier = true;
    }
    return true;
  }

  text() {
    return this.blocks.map((b) => b.text).filter(Boolean).join("\n\n");
  }

  private append(index: number, piece: ReturnType<typeof block>) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= blockLimit || index > this.blocks.length ||
        index < this.blocks.length - 1 || this.size + piece.text.length > textLimit)
      throw new Error("Incomplete live text");
    const previous = this.blocks[index];
    if (previous) {
      if (previous.type !== piece.type) throw new Error("Changed text block");
      previous.text += piece.text;
    } else this.blocks.push(piece);
    this.size += piece.text.length;
  }

  accept(event: Data) {
    if (event.type === "words") {
      if (Array.isArray(event.blocks)) {
        if (event.blocks.length > blockLimit) throw new Error("Too many text blocks");
        const blocks = event.blocks.map((b) => block(fields(b)));
        const size = blocks.reduce((total, b) => total + b.text.length, 0);
        if (size > textLimit) throw new Error("Live text too large");
        this.blocks = blocks;
        this.size = size;
        this.words = "current";
        this.writing = event.open === true && blocks.at(-1)?.type === "text";
      } else if (this.words !== "current") {
        throw new Error("Missing word snapshot");
      } else if (event.end === true) {
        this.writing = false;
      } else {
        const part = fields(event.piece);
        this.append(Number(part.block), block(part));
        this.writing = part.type === "text";
      }
      return true;
    }
    if (event.runId != null && event.runId !== this.run) throw new Error("Wrong event");
    if (event.type === "speed") {
      const speed = typeof event.tps === "number" && event.tps > 0 && Number.isFinite(event.tps)
        ? Math.round(event.tps * 10) / 10 : undefined;
      if (speed === this.metrics.speed) return false;
      this.metrics = { ...this.metrics, speed };
      return true;
    }
    if (typeof event.n !== "number" || !Number.isSafeInteger(event.n)) throw new Error("Invalid event number");
    if (event.n <= this.since) return false;
    if (event.n !== this.since + 1) throw new Error("Missing run event");
    this.since = event.n;
    if (event.type === "tool-start" || event.type === "tool-output" || event.type === "tool-end")
      return this.command(event);
    if (event.type === "shell-exit" && Array.isArray(event.shells)) {
      let changed = false;
      for (const raw of event.shells) {
        const shell = fields(raw);
        if (!words(shell.id)) continue;
        for (const [id, item] of this.cards) {
          if (item.status !== "background" || item.shell !== shell.id) continue;
          const code = Number.isSafeInteger(shell.code) ? shell.code : undefined;
          this.cards.set(id, { ...item, status: code == null ? "unknown" : code === 0 ? "passed" : "failed",
            output: [code != null && "Background exit " + code, item.output].filter(Boolean).join("\n") });
          changed = true;
        }
      }
      return changed;
    }
    if (event.type === "switched" && typeof event.model === "string") {
      this.metrics = { model: event.model };
      return true;
    }
    if (event.type === "round-start" || event.type === "held" || event.type === "window") {
      const tokens = event.type === "round-start" ? event.context : event.tokens;
      const window = event.window;
      this.metrics = { ...this.metrics,
        ...(Number.isSafeInteger(window) && Number(window) > 0 ? { window: Number(window) } : {}),
        ...(Number.isSafeInteger(tokens) && Number(tokens) > 0 ? { tokens: Number(tokens) } : {}),
        ...(event.type === "round-start" ? { speed: undefined } : {}),
      };
      return true;
    }
    if (event.type === "round-text" && !this.words) {
      this.append(this.blocks.length, block({ type: "text", text: event.text }));
      return true;
    }
    return false;
  }
}
