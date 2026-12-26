import { messageBody, type Options } from "./message";
import { handoff, type Handoff, type Choice } from "./handoff";
import { runPath } from "./steer";
import { uuid } from "expo";
import type { Device, FilamentTransport, Request } from "../../../modules/filament-transport";
import { deviceAccess } from "../protocol";
import { fields } from "../replay/history";
import type { coordinate, WriterState } from "../writer/coordinate";

type Writer = ReturnType<typeof coordinate>;
type Native = Pick<FilamentTransport, "request" | "cancel">;
export type DeliveryState =
  | { status: "idle" }
  | { status: "blocked"; reason: "writer" | "busy" | "unsupported" | "unavailable" | "size" | "queue" | "command" | "route" | "handoff" | "room" | "changed" | "account" | "compaction" }
  | { status: "pending" | "uncertain"; sendId: string }
  | { status: "confirmed"; sendId: string; turnId: number };

let sequence = 0;

// Keep one instance per paired chat across reconnects. Only the composer holds the draft.
export function delivery(
  native: Native,
  paired: Device,
  chainId: string,
  changed: (state: DeliveryState) => void,
) {
  const device = { ...paired };
  const session = `/api/sessions/${encodeURIComponent(chainId)}` as const;
  let state: DeliveryState = { status: "idle" };
  let checking = false;
  let question: { grant: WriterState; content: string; options: Options; review: Handoff; key: string; fallback?: Choice["fallback"] } | undefined;

  function matches(grant: WriterState, text: string, files: Options["files"], queued?: number) {
    const held = question;
    return held && held.grant === grant && held.content === text && held.options.queued === queued &&
      (held.options.files?.length ?? 0) === (files?.length ?? 0) && !files?.some((f, i) => held.options.files?.[i] !== f)
      ? held.review : undefined;
  }

  function update(next: DeliveryState) {
    state = next;
    changed(next);
  }

  async function request(req: Request, signal: AbortSignal) {
    if (signal.aborted) throw new Error("Connection closed");
    const id = "delivery-" + ++sequence;
    const cancel = () => native.cancel(id);
    signal.addEventListener("abort", cancel);
    try {
      const reply = await native.request(device.handle, id, req);
      if (signal.aborted) throw new Error("Connection closed");
      return reply;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  function reader(tab: string, signal: AbortSignal) {
    async function get(path: Request["path"]) {
      const reply = await request({ method: "GET", path, tab }, signal);
      if (reply.status !== 200) throw new Error("Chat unavailable");
      return fields(JSON.parse(reply.body));
    }
    return {
      async identity() {
        return deviceAccess(await request({ method: "GET", path: "/api/remote/me", tab }, signal), device);
      },
      async history(limit: number) {
        const tr = await get(`${session}/transcript?work=held&limit=${limit}`);
        if (tr.chainId !== chainId || "remote" in tr || tr.away || !Array.isArray(tr.turns))
          throw new Error("Chat unavailable");
        return { live: tr.live, paused: tr.paused, turns: tr.turns };
      },
      async idle() {
        const live = await get(`${session}/live-state`);
        return live.archived === false && live.live === null;
      },
      async roomOptions() {
        const preview = await get(`${session}/compose?dry=1&compaction=1`);
        if (preview.chainId !== chainId || preview.moving) return [];
        const plan = fields(preview.compaction);
        const ways: string[] = [];
        if (plan.native === true) {
          const writers = fields(plan.writers);
          const methods = fields(plan.methods);
          for (const [id, method] of [["same", writers.session], ["side", writers.side], ["fold", methods.fold]] as const)
            if (method && fields(method).possible === true) ways.push(id);
        }
        return ways;
      },
      async routing() {
        const settings = await get(`${session}/settings?speed=1`);
        if (settings.chainId !== chainId) throw new Error("Unable to verify routing");
        const model = fields(fields(settings.effective).model);
        const orderAgent = typeof settings.orderAgent === "string" ? settings.orderAgent : undefined;
        return { automatic: !!settings.orderAgent || model.fallbackOrder === true, hash: settings.hash, orderAgent };
      },
      async follows(after: string | number, turns: unknown[]) {
        const last = fields(turns.at(-1));
        const run = Array.isArray(last.requestIds) && last.requestIds.at(-1);
        if (last.rewound || typeof run !== "string" || !last.final || last.open ||
            (typeof after === "string" ? after !== run : after !== last.turnId)) return false;
        const result = fields((await get(runPath(run))).run);
        const meta = fields(result.meta);
        if (result.id !== run || result.status !== "done" || meta.chain !== chainId || meta.subagent) return false;
        const sw = (await get(`${session}/switch`)).switch;
        if (sw === null) return true;
        const change = fields(sw);
        return !change.moving && !change.pending && !change.owed;
      },
      async clear() {
        const asks = await get(`${session}/asks`);
        return asks.chainId === chainId && Array.isArray(asks.asks) && !asks.asks.length;
      },
    };
  }

  // A send ID correlates a turn. Neither an HTTP success nor matching words prove delivery.
  async function reconcile(sendId: string, tab: string, signal: AbortSignal) {
    try {
      const read = reader(tab, signal);
      await read.identity();
      const { turns } = await read.history(40).catch((error) => {
        if (error?.code !== "overflow") throw error;
        return read.history(1);
      });
      const found = turns.map(fields).filter((t) => Array.isArray(t.sends) && t.sends.includes(sendId));
      if (!signal.aborted && found.length === 1 && Number.isSafeInteger(found[0].turnId))
        return update({ status: "confirmed", sendId, turnId: Number(found[0].turnId) });
    } catch {
      // Reconnect or Check delivery can read again. Never replay the write.
    }
    if (state.status !== "uncertain") update({ status: "uncertain", sendId });
  }

  return {
    current: () => state,
    review: matches,
    queued: () => question?.options.queued,
    dismiss() {
      if (!question) return;
      question = undefined;
      if (state.status === "blocked") update({ status: "idle" });
    },
    async check(tab: string, signal: AbortSignal) {
      if (checking || state.status !== "uncertain" || signal.aborted) return;
      checking = true;
      try {
        await reconcile(state.sendId, tab, signal);
      } finally {
        checking = false;
      }
    },
    async send(previous: DeliveryState, writer: Writer, grant: WriterState, content: string, signal: AbortSignal, options: Options = {}, choice?: Choice) {
      if (previous !== state || state.status === "pending" || state.status === "uncertain") return;
      const held = question;
      if (choice && (!held || !matches(grant, content, options.files, options.queued)?.choices.includes(choice))) return;
      if (choice && held) {
        options = held.options;
        if (held.fallback && !choice.fallback) choice = { ...choice, fallback: held.fallback };
      }
      question = undefined;
      if (signal.aborted || grant.status !== "mine" || !writer.owns(grant, device, chainId))
        return update({ status: "blocked", reason: "writer" });
      if (!writer.canSend(grant)) return update({ status: "blocked", reason: "unsupported" });
      const sendId = uuid.v4();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(sendId) || (state.status === "confirmed" && state.sendId === sendId))
        return update({ status: "blocked", reason: "unavailable" });

      let body = messageBody(content, sendId, options, choice);
      if (!body) return update({ status: "blocked", reason: options.files?.length ? "size" : "unavailable" });
      const { tab } = grant;
      update({ status: "pending", sendId });
      const read = reader(tab, signal);
      let key = "";
      let makingRoom = false;
      try {
        const access = await read.identity();
        if (access.scope !== "full") {
          writer.conflict(grant);
          return update({ status: "blocked", reason: "writer" });
        }
        const [head, idle] = await Promise.all([read.history(1), read.idle()]);
        if (head.turns.some((turn) => Array.isArray(turn?.sends) && turn.sends.includes(sendId)))
          return update({ status: "blocked", reason: "unavailable" });
        if (!idle || head.live !== null || head.paused !== null)
          return update({ status: "blocked", reason: "busy" });
        if (options.after !== undefined && !await read.follows(options.after, head.turns))
          return update({ status: "blocked", reason: "queue" });
        if (signal.aborted || !writer.owns(grant, device, chainId))
          return update({ status: "blocked", reason: "writer" });
        const [clear] = await Promise.all([read.clear(), writer.verify(grant)]);
        if (!clear)
          return update({ status: "blocked", reason: "busy" });
        const route = await read.routing();
        const signature = (turns: unknown[], hash: unknown) => typeof hash === "string" && hash
          ? JSON.stringify([hash, route.orderAgent, fields(turns.at(-1) ?? {}).turnId ?? null, turns.at(-1)]) : "";
        key = signature(head.turns, route.hash);
        if (!options.interpret && route.automatic) {
          if (options.queued !== undefined && key) {
            question = { grant, content, options: { ...options, interpret: true }, key, review: {
              title: "Use automatic accounts?", detail: "Check the queued message before sending on this machine.",
              choices: [{ title: "Send with routing", detail: "The computer will interpret chat commands. This may change settings or start paid work." }],
            } };
            return update({ status: "blocked", reason: "handoff" });
          }
          return update({ status: "blocked", reason: "route" });
        }
        if (choice && (!key || held?.key !== key || (choice.fallback && choice.fallback.hash !== route.hash)))
          return update({ status: "blocked", reason: "changed" });
        if (route.orderAgent) {
          body = messageBody(content, sendId, options, choice, route.orderAgent);
          if (!body) return update({ status: "blocked", reason: "size" });
        }
        if (options.after !== undefined || choice) {
          const fresh = await read.history(1);
          if (fresh.live !== null || fresh.paused !== null ||
              JSON.stringify(fresh.turns.at(-1)) !== JSON.stringify(head.turns.at(-1)))
            return update({ status: "blocked", reason: choice ? "changed" : "queue" });
        }
        if (choice?.compact) {
          if (!access.canApprove || !writer.owns(grant, device, chainId) || !writer.canSend(grant))
            return update({ status: "blocked", reason: "writer" });
          makingRoom = true;
          const result = await request({
            method: "writerPost", path: `${session}/compact` as const, tab,
            body: JSON.stringify({ ...choice.compact, sending: true, message: JSON.parse(body).content }),
          }, signal);
          const out = fields(JSON.parse(result.body));
          if (!(result.status === 409 && out.covered === true) && (result.status !== 200 || out.ok !== true || !out.compaction))
            return update({ status: "blocked", reason: "compaction" });
          await writer.verify(grant);
          const after = await read.history(1);
          if (after.live !== null || after.paused !== null || fields(after.turns.at(-1) ?? {}).turnId !== fields(head.turns.at(-1) ?? {}).turnId ||
              (await read.routing()).hash !== route.hash || !await read.idle() || !await read.clear() ||
              !(await read.identity()).canApprove) return update({ status: "blocked", reason: "changed" });
          key = signature(after.turns, route.hash);
        }
      } catch {
        return update({ status: "blocked", reason: makingRoom ? "compaction" : "unavailable" });
      }
      if (signal.aborted || !writer.owns(grant, device, chainId))
        return update({ status: "blocked", reason: "writer" });

      if (!writer.canSend(grant)) return update({ status: "blocked", reason: "unsupported" });

      try {
        const reply = await request({
          method: "guardedTurn", path: `${session}/turns` as const, tab,
          body,
        }, signal);
        if (reply.status === 400 && !options.interpret && /another machine's agents send a chat words/.test(reply.body))
          return update({ status: "blocked", reason: "command" });
        if (reply.status === 409) {
          const reason = fields(JSON.parse(reply.body));
          if (reason.needsCompaction === true) return update({ status: "blocked", reason: "room" });
          if (reason.accountUnavailable || reason.error === "The chat or the Fallback order changed. Check the next model again." ||
              reason.error === "The fallback connection or payment approval changed. Choose again.") return update({ status: "blocked", reason: "account" });
          if (reason.switchQuestion || reason.resumeQuestion || reason.fallbackQuestion) {
            if (reason.resumeQuestion && typeof reason.resumeQuestion === "object") {
              const q = fields(reason.resumeQuestion);
              if (q.why === "cold" && q.ways === undefined) q.ways = await read.roomOptions().catch(() => []);
            }
            const review = key && handoff(reason);
            if (review) question = { grant, content, options, review, key, fallback: choice?.fallback };
            return update({ status: "blocked", reason: reason.fallbackQuestion && !review ? "account" : "handoff" });
          }
          if (reason.readOnly === true) {
            writer.conflict(grant);
            return update({ status: "blocked", reason: "writer" });
          }
          if (reason.guard === "asks") return update({ status: "blocked", reason: "busy" });
          if (reason.holder && fields(reason.holder).window === "harness")
            return update({ status: "blocked", reason: "busy" });
        }
      } catch {
        // The host may have accepted this request before the connection failed.
      }
      await reconcile(sendId, tab, signal);
    },
  };
}
