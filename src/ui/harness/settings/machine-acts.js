// @ts-check
// What a press on Settings › Machines does: a sign-in ended or forgotten, what another machine may do here, what this one
// may do there (by the desktop app, with its sign-in there), the person's own machines shut out, removed or left, and
// the sheets that ask first. Each says how it went, reads again what it moved, and has the page drawn.
import { h } from "../../lib/dom.js";
import { dialog } from "../lib/ui.js";
import { fullConfirmWords, sizeWords } from "./machine-words.js";

/** The providers whose key Copy keys offers: an API's, as another machine adds one (http/admin/keys-copy.js `KEY_TYPES`). */
const KEY_TYPES = new Set(["openai-compatible", "anthropic-compatible", "openai", "anthropic"]);

/** @typedef {ReturnType<typeof createActs>} Acts */

/**
 * @param {{ m: typeof h, live: import("./machine-reads.js").Live, call: (path: string, o?: any) => Promise<any>, app: any, now: () => number,
 *   ask: (q: any) => Promise<boolean>, toast: (msg: string, kind?: string) => void, said: (e: any) => string, draw: () => void, go: (path: string) => void,
 *   here: () => string, desk: { move: (moves: Record<string, boolean>) => Promise<{ ok: boolean, error?: string }> },
 *   askRemove?: (x: any) => Promise<{ lost: boolean, also: string[] } | null>, pickKeys?: (o: { name: string, providers: any[] }) => Promise<string[] | null> }} io
 *   `here`: this machine as the page says it — "this machine" on its own page, its name on another machine's
 */
export function createActs({ m, live, call, app, ask, toast, said, draw, go, here, desk, ...io }) {
  const { readDevices, readGroup, readUps, tookThere, upOf } = live;
  /** Another machine's agents' grants asked to change, not answered yet: `<device id>:<grant>`. @type {Set<string>} */
  const granting = new Set();
  /** Each device's grant saves, one after another, by its id: the newest's end. @type {Map<string, Promise<unknown>>} */
  const grantTurns = new Map();
  /** The machines whose switch was moved, not answered yet. @type {Set<string>} */
  const thereBusy = new Set();
  /** The machines whose chats' place in the left bar moves now. @type {Set<string>} */
  const deskMoving = new Set();

  /**
   * A sign-in ended here, asked first; a machine's ends its app's device, and its agents' go with it
   * (services/devices.js `revoke`). @param {any} d @param {string} [machine]  the card's machine, by its name
   * @param {boolean} [agents]  its agents' device goes with it, and is said to
   */
  const revoke = async (d, machine, agents = false) => {
    const name = machine || d.name;
    // One of the person's own machines' agents, let in for its key, let themselves in again: revoked, it is shut out here.
    const keyed = d.scope === "agent" && !!d.member;
    const description = machine
      ? keyed
        ? `${machine} is one of your machines, so it is shut out of ${here()}: its app and its agents are signed out at once, and it opens nothing here until you let it in again.`
        : d.scope === "agent"
        ? `Its agents are signed out of ${here()} at once, and what they have open here ends. They come back when it is let run its chats here again, on ${machine}.`
        : `${agents ? "Its app and its agents are" : "Its app is"} signed out of ${here()} at once. To undo, pair it again with a code.`
      : d.phone
        ? "The phone is signed out at once, here and on each of your machines this pairing let it in at. It comes back with a new code."
        : "It stops now, and what it has open here (a terminal, the live view) closes. It comes back with a new code.";
    if (!(await ask({ title: machine ? `Unlink ${name}?` : `Sign ${name} out?`, description, confirmLabel: machine ? "Unlink" : "Sign out", destructive: true }))) return;
    try {
      await call(`/remote/devices/${encodeURIComponent(d.id)}`, { method: "DELETE" });
      toast(`${name} is ${machine ? "unlinked" : "signed out"}`);
    } catch (/** @type {any} */ e) {
      toast(`Not ${machine ? "unlinked" : "signed out"}: ${said(e)}`, "err");
    }
    await readDevices();
    draw();
  };
  /**
   * Clear copies: a machine's copies here go, busy ones too, with the chats its agents worked in there (POST
   * /remote/devices/:id/copies/clear). @param {any} d  its agents' device @param {string} machine
   */
  const clearCopies = async (d, machine) => {
    const n = Number(d.copies?.count) || 0;
    // Chats of yours that run in copies placed for them (Run on) go too: named, so none is deleted unsaid.
    const yours = (Array.isArray(d.copies?.chats) ? d.copies.chats : []).map((/** @type {any} */ c) => `“${String(c?.title || "Untitled chat")}”`);
    const also = yours.length ? ` Your ${yours.length === 1 ? "chat" : `${yours.length} chats`} running there from ${machine} ${yours.length === 1 ? "is" : "are"} deleted too: ${yours.slice(0, 5).join(", ")}${yours.length > 5 ? `, and ${yours.length - 5} more` : ""}.` : "";
    const description = `${n === 1 ? "Its copy" : `Its ${n} copies`} on ${here()} ${n === 1 ? "is" : "are"} deleted, with the chats its agents worked in there: one at work there stops.${also} The next time they work here, ${machine} sends a new copy.`;
    if (!(await ask({ title: `Clear ${machine}'s copies?`, description, confirmLabel: "Clear copies", destructive: true }))) return;
    try {
      const r = await call(`/remote/devices/${encodeURIComponent(d.id)}/copies/clear`, { method: "POST" });
      // A folder a file still holds open stays on disk a while: the hourly sweep removes it.
      if (Array.isArray(r?.failed) && r.failed.length) toast(`${machine}'s copies are cleared; a file there is still in use on ${here()}, so what holds it goes within the hour`);
      else toast(`${machine}'s copies are cleared${r?.bytes ? `: ${sizeWords(r.bytes)} freed` : ""}`);
    } catch (/** @type {any} */ e) {
      toast(`Not cleared: ${said(e)}`, "err");
    }
    await readDevices();
    draw();
  };
  /** @param {any} d */
  const forget = async (d) => {
    try {
      await call(`/remote/devices/${encodeURIComponent(d.id)}?forget=1`, { method: "DELETE" });
    } catch (/** @type {any} */ e) {
      toast(`Not forgotten: ${said(e)}`, "err");
    }
    await readDevices();
    draw();
  };
  /**
   * One of another machine's agents' grants switched here, as the server keeps it; one refused is said, and the list read
   * again. @param {any} d @param {string} grant @param {boolean} on @param {string} [machine]  whose agents, by its name
   */
  const setGrant = async (d, grant, on, machine) => {
    const key = `${d.id}:${grant}`;
    if (granting.has(key)) return;
    // Full control asks first: its agents then act here as the person.
    if (grant === "full" && on && !(await ask({ title: `Full control for ${machine || d.name}?`, description: fullConfirmWords(machine ? `${machine}'s agents` : d.name, here()), confirmLabel: "Switch on", destructive: true }))) return;
    granting.add(key);
    draw();
    // One device's saves go one after another: each answer holds every grant saved before it, and none read late takes
    // back one saved after it.
    const save = () => call(`/remote/devices/${encodeURIComponent(d.id)}`, { method: "PATCH", body: { grants: { [grant]: on } } });
    const run = (grantTurns.get(d.id) ?? Promise.resolve()).then(save, save);
    const turn = run.catch(() => {});
    grantTurns.set(d.id, turn);
    void turn.then(() => void (grantTurns.get(d.id) === turn && grantTurns.delete(d.id)));
    try {
      const got = await run;
      if (got?.device) live.keptGrants(got.device);
    } catch (/** @type {any} */ e) {
      toast(`Not changed: ${said(e)}`, "err");
      await readDevices();
    }
    granting.delete(key);
    draw();
  };

  /**
   * This Filament's upstream of a machine's models removed here, where there is one: null where none is left, else why
   * it stays, in words (a route of the person's that names it). @param {any} x
   */
  const dropUp = async (x) => {
    const u = upOf(x);
    if (!u) return null;
    try {
      await call(`/upstreams/${encodeURIComponent(u.id)}`, { method: "DELETE" });
      live.ups = (live.ups || []).filter((y) => y.id !== u.id);
      return null;
    } catch (/** @type {any} */ e) {
      return said(e);
    }
  };
  /**
   * A machine's models used in this Filament's chats, or not. On: the app switches its agents' device's grant `models`
   * on there, then this Filament adds its upstream of them (one there already stays). Off: the upstream removed here
   * first — even where the machine does not answer, so its models leave the picker at once —, then the grant switched
   * off there, where this Filament keeps a device to switch it by. A removal refused here moves nothing there: said,
   * the pill stays pressed, and a press asks again. @param {any} x @param {boolean} on
   */
  const useModels = async (x, on) => {
    if (thereBusy.has(x.id)) return;
    thereBusy.add(x.id);
    draw();
    try {
      if (on) {
        const got = await app.agentsModels(x.id, true);
        tookThere(got);
        if (got?.failed) toast(got.said || `Not switched on: ${x.name} did not say why`, "err");
        else {
          // Lent there, and not added here: the switch shows off, and a press adds it.
          const added = upOf(x) ? null : await call("/upstreams", { method: "POST", body: { type: "filament", machine: x.id } }).catch((/** @type {any} */ e) => ({ refused: said(e) }));
          if (added?.upstream) live.ups = [...(live.ups || []), added.upstream];
          if (added?.refused) toast(`${x.name} lends its models, and this Filament did not add them: ${added.refused}`, "err");
          else toast(`${x.name}'s models are in the model picker`);
        }
      } else {
        const stays = await dropUp(x);
        if (stays) toast(`${x.name}'s models stay in the model picker: ${stays}`, "err");
        else {
          // Removed here: the grant there, asked off, says how it went — a bridge that fails, as a machine that does not answer.
          const got = x.kept ? await app.agentsModels(x.id, false).catch((/** @type {any} */ e) => ({ said: `Not switched off: ${said(e)}`, failed: true })) : null;
          tookThere(got);
          toast([`${x.name}'s models left the model picker`, got?.failed ? got.said : null].filter(Boolean).join(". "), got?.failed ? "err" : undefined);
        }
      }
    } catch (/** @type {any} */ e) {
      toast(`Not changed: ${said(e)}`, "err");
      await readUps();
    }
    thereBusy.delete(x.id);
    draw();
  };
  /** This Filament's agents let work on a machine, or not, by the app. @param {any} x @param {boolean} on */
  const letThere = async (x, on) => {
    if (thereBusy.has(x.id)) return;
    thereBusy.add(x.id);
    draw();
    try {
      const got = await app.agentsOn(x.id, on);
      tookThere(got);
      toast(got?.said || (on ? `This Filament's agents may work on ${x.name}` : `This Filament's agents work on ${x.name} no more`), got?.failed ? "err" : undefined);
    } catch (/** @type {any} */ e) {
      toast(`Not changed: ${said(e)}`, "err");
    }
    thereBusy.delete(x.id);
    draw();
  };
  /**
   * A machine let use this app's browser, or not, by the app: its answer — the switch kept, its link's state — taken
   * into the machine's row. @param {any} x @param {boolean} on
   */
  const useBrowser = async (x, on) => {
    if (thereBusy.has(x.id)) return;
    thereBusy.add(x.id);
    draw();
    try {
      const got = await app.browserOn(x.id, on);
      tookThere(got);
      if (got?.said) toast(got.said, got.failed ? "err" : undefined);
    } catch (/** @type {any} */ e) {
      toast(`Not changed: ${said(e)}`, "err");
    }
    thereBusy.delete(x.id);
    draw();
  };
  /**
   * A machine's chats listed in this computer's left bar, or left out (the owner's of 12-02): moved in the page at once,
   * then kept in the data folder's `ui.desk.hidden`, as the left bar's Machines and the machines menu move it; a move
   * refused is said, the pill as the setting last read. @param {any} x @param {boolean} show
   */
  const leftBar = async (x, show) => {
    const id = String(x.id).toLowerCase();
    if (deskMoving.has(id)) return;
    deskMoving.add(id);
    const going = desk.move({ [id]: !show });
    draw();
    const got = await going;
    deskMoving.delete(id);
    if (!got.ok) toast(`Not changed: ${got.error}`, "err");
    draw();
  };
  /**
   * Full control on a machine, or not, by the app: on asks first, as its agents then act there as the person; its answer
   * taken into the machine's row. @param {any} x @param {boolean} on
   */
  const fullThere = async (x, on) => {
    if (thereBusy.has(x.id)) return;
    if (on && !(await ask({ title: `Full control on ${x.name}?`, description: fullConfirmWords("This Filament's agents", x.name), confirmLabel: "Switch on", destructive: true }))) return;
    thereBusy.add(x.id);
    draw();
    try {
      const got = await app.agentsFull(x.id, on);
      tookThere(got);
      toast(got?.said || (on ? `This Filament's agents act on ${x.name} as you` : `Full control on ${x.name} is off`), got?.failed ? "err" : undefined);
    } catch (/** @type {any} */ e) {
      toast(`Not changed: ${said(e)}`, "err");
    }
    thereBusy.delete(x.id);
    draw();
  };

  /**
   * The sheet Copy keys opens: this computer's providers with a key, none ticked; → the ids ticked at Copy, or null where
   * it closed. The keys themselves never reach this page: the app reads them where it sends them.
   * @param {{ name: string, providers: any[] }} o @returns {Promise<string[] | null>}
   */
  const keysSheet = (o) =>
    new Promise((resolve) => {
      /** @type {Set<string>} */
      const ticked = new Set();
      let done = false;
      const rows = o.providers.map((u) =>
        m("label", { class: "mch-tick" },
          m("input", { type: "checkbox", onchange: (/** @type {any} */ e) => void (e.target.checked ? ticked.add(String(u.id)) : ticked.delete(String(u.id))) }),
          m("span", {}, String(u.name || u.id)),
          m("span", { class: "prov-masked" }, String(u.key?.masked || ""))));
      /** @param {string[] | null} ids */
      const end = (ids) => {
        done = true;
        d.close(true);
        resolve(ids);
      };
      const d = dialog({
        title: `Copy keys to ${o.name}`,
        description: `Each key ticked goes to ${o.name} as your device there, over the way this app reaches it, and is sealed there as its own. ${o.name} says it came from here. Nothing else goes: not this computer's secret.key, sign-ins or memory.`,
        body: m("div", { class: "mch-ticks" }, ...rows),
        actions: [
          { label: "Cancel", variant: "outline", onClick: () => end(null) },
          { label: "Copy", onClick: () => end([...ticked]) },
        ],
        onClose: () => void (done || resolve(null)),
      });
    });
  const pickKeys = io.pickKeys || keysSheet;
  /**
   * Copy keys: this computer's providers with a key listed, those ticked copied to the machine by the app, which reads
   * each key here and sends it as your full device there (desktop/lib/machine-agents.js `copyKeys`). @param {any} x
   */
  const copyKeysThere = async (x) => {
    if (thereBusy.has(x.id)) return;
    // Its card's buttons wait while the sheet is open too: one sheet at a time.
    thereBusy.add(x.id);
    draw();
    try {
      /** @type {any[]} */
      let ups;
      try {
        ups = ((await call("/upstreams"))?.upstreams || []).filter((/** @type {any} */ u) => KEY_TYPES.has(u.type) && !u.agent && !u.machine && u.key?.stored && !u.key?.unreadable);
      } catch (/** @type {any} */ e) {
        return void toast(`No key copied: ${said(e)}`, "err");
      }
      if (!ups.length) return void toast("This machine keeps no provider's key to copy: add one under Settings › Providers", "err");
      const ids = await pickKeys({ name: String(x.name), providers: ups });
      if (!ids) return;
      if (!ids.length) return void toast("No key copied: none was ticked", "err");
      const got = await app.copyKeys(x.id, ids);
      tookThere(got);
      toast(got?.said || `Copied to ${x.name}`, got?.failed ? "err" : undefined);
    } catch (/** @type {any} */ e) {
      toast(`No key copied: ${said(e)}`, "err");
    } finally {
      thereBusy.delete(x.id);
      draw();
    }
  };

  /**
   * What a machine of the person's goes for, asked before it goes from all of them: out of use, or lost; and the
   * machines it alone added, each ticked to go too. Null where the person let it be.
   * @param {any} x @returns {Promise<{ lost: boolean, also: string[] } | null>}
   */
  const removeSheet = (x) =>
    new Promise((resolve) => {
      let lost = false;
      let done = false;
      /** Those it brought, each with whether it goes too, and whether the person said so themself. @type {{ mark: string, box: any, said: boolean }[]} */
      const brought = (x.brought || []).map((/** @type {any} */ b) => {
        const it = { mark: b.mark, said: false, box: /** @type {any} */ (null) };
        it.box = m("input", { type: "checkbox", onchange: () => void (it.said = true) });
        return it;
      });
      /** @param {boolean} is @param {string} label @param {string} sub */
      const why = (is, label, sub) =>
        m("label", { class: "mch-why" },
          m("input", { type: "radio", name: "mch-why", ...(is ? {} : { checked: "" }), onchange: () => {
            lost = is;
            // Whoever has a lost machine may have added one of their own on it: each goes with it, unless kept.
            for (const it of brought) if (!it.said) it.box.checked = is;
          } }),
          m("span", {}, m("b", {}, label), m("span", {}, sub)));
      /** @param {{ lost: boolean, also: string[] } | null} said */
      const end = (said) => {
        done = true;
        d.close(true);
        resolve(said);
      };
      const d = dialog({
        title: `Remove ${x.name}?`,
        description: `None of your machines opens it any more, and it opens none of them. What it copied before stays on it. To have it back, add it again.`,
        body: m("div", { class: "mch-ticks" },
          why(false, "Not used any more", "Sold, given away, or just put aside."),
          why(true, "Lost or stolen", "Also sign out its coding agents and change the providers' keys it held: Filament cannot do that from here."),
          ...(x.brought || []).map((/** @type {any} */ b, /** @type {number} */ i) =>
            m("label", { class: "mch-tick" }, brought[i].box, m("span", {}, `Also remove ${b.name}, added on ${x.name}`)))),
        actions: [
          { label: "Cancel", variant: "outline", onClick: () => end(null) },
          { label: "Remove", variant: "destructive", onClick: () => end({ lost, also: brought.filter((/** @type {any} */ it) => it.box.checked).map((/** @type {any} */ it) => it.mark) }) },
        ],
        onClose: () => void (done || resolve(null)),
      });
    });
  const askRemove = io.askRemove || removeSheet;
  /** A press on the person's machines, and what it came to. @param {() => Promise<any>} press @param {string | ((got: any) => string)} done @param {string} not */
  const pressGroup = async (press, done, not) => {
    try {
      const got = await press();
      if (live.group && Array.isArray(got?.machines)) live.group = { ...live.group, machines: got.machines };
      toast(typeof done === "string" ? done : done(got));
    } catch (/** @type {any} */ e) {
      toast(`${not}: ${said(e)}`, "err");
    }
    await Promise.all([readGroup(), readDevices()]);
    draw();
  };
  /** @param {any} x */
  const removeYours = async (x) => {
    const why = await askRemove(x);
    if (why) await pressGroup(() => call(`/group/machines/${encodeURIComponent(x.mark)}`, { method: "DELETE", body: why }), `${x.name} is removed from your machines`, "Not removed");
  };
  /** One that is asleep asked to wake: its row says when it did. @param {any} x */
  const wakeYours = (x) => pressGroup(() => call(`/group/machines/${encodeURIComponent(x.mark)}/wake`, { method: "POST", body: {} }), `${x.name} was asked to wake`, "Not woken");
  /** Shut out here alone, or let in again. @param {any} x */
  const blockYours = async (x) => {
    const on = !x.blocked;
    if (on && !(await ask({ title: `Shut ${x.name} out of ${here()}?`, description: `It no longer opens ${here()}, and its agents no longer work here. Your other machines still let it in.${x.brought?.length ? ` ${x.brought.map((/** @type {any} */ b) => b.name).join(", ")}, added on ${x.name}, ${x.brought.length === 1 ? "is" : "are"} shut out here with it.` : ""}`, confirmLabel: "Shut out", destructive: true }))) return;
    await pressGroup(() => call(`/group/machines/${encodeURIComponent(x.mark)}/block`, { method: "POST", body: { on } }), on ? `${x.name} is shut out here` : `${x.name} is let in here again`, "Not changed");
  };
  const leaveYours = async () => {
    // One of them that hears it tells the rest; where none is on, they let this one in till it is removed on one.
    const own = live.yours().filter((x) => x.role === "own");
    const off = own.length && !own.some((x) => x.last?.answered) ? ` ${own.map((x) => x.name).join(" and ")} ${own.length === 1 ? "is" : "are"} not reached now and would not hear it: leave once ${own.length === 1 ? "it" : "one of them"} is on, or remove ${here()} there too.` : "";
    if (!(await ask({ title: "Leave your machines?", description: `${here()} and your others forget each other: none opens the other any more, and their agents stop working on it. Its own chats and settings stay. Add it again to undo.${off}`, confirmLabel: "Leave", destructive: true }))) return;
    await pressGroup(
      () => call("/group/leave", { method: "POST", body: {} }),
      (got) => (got?.unheard?.length ? `${here()} left, and none of the others heard it: remove ${here()} on ${got.unheard.join(" or ")} too` : `${here()} left your machines`),
      "Not left",
    );
  };
  /** Whose is to stand of what differs, not answered yet. */
  let picks = false;
  /**
   * The person picked whose stands: this machine's (`from` null) or another's; every machine takes it.
   * @param {string[]} keys @param {{ mark: string, machine: string } | null} from @param {string} name  what they are, as the toast says it
   */
  const stands = async (keys, from, name) => {
    if (picks) return;
    picks = true;
    draw();
    const whose = from ? `${from.machine}'s` : `${here()}'s`;
    try {
      const got = await call("/group/differs", { method: "POST", body: { keys, from: from?.mark ?? null } });
      live.differs = got.differs;
      if (got.used) toast(`${name}: ${whose} on every machine`);
      if (got.not?.length) toast(`Not taken: ${got.not.map((/** @type {any} */ x) => x.why).join("; ")}`, "err");
    } catch (/** @type {any} */ e) {
      toast(`Not picked: ${said(e)}`, "err");
    }
    picks = false;
    await readGroup();
    draw();
  };
  /** The same of all that differs, asked first. @param {string[]} keys @param {{ mark: string, machine: string } | null} from */
  const standsAll = async (keys, from) => {
    const whose = from ? `${from.machine}'s` : `${here()}'s`;
    if (await ask({ title: `Use ${whose} for all ${keys.length}?`, description: from ? `What ${here()} and your other machines have for them is written over.` : "What your other machines have for them is written over.", confirmLabel: `Use ${whose}`, destructive: true })) await stands(keys, from, `All ${keys.length}`);
  };
  /** One of this window's made one of the person's, on the app's own sheet. @param {string} id */
  const chooseYours = async (id) => {
    const got = await Promise.resolve(app.chooseMachine(id)).catch((/** @type {any} */ e) => ({ words: said(e) }));
    if (got?.words) toast(got.words, "err");
  };

  /** Forget: this Filament's agents' device revoked on that machine, its token let go here — by the app. @param {any} x */
  const forgetThere = async (x) => {
    if (!(await ask({ title: `Forget this Filament's agents on ${x.name}?`, description: `${x.name} revokes their device now, and this Filament lets its token go. Switched on again, ${x.name} makes a new one.`, confirmLabel: "Forget", destructive: true }))) return;
    thereBusy.add(x.id);
    draw();
    try {
      const got = await app.agentsForget(x.id);
      tookThere(got);
      // Its token let go here: this Filament's upstream of its models can reach it no more, and goes too.
      const stays = got && got.kept === false ? await dropUp(x) : null;
      if (stays) toast([got?.said, `${x.name}'s models stay in the model picker: ${stays}`].filter(Boolean).join(". "), "err");
      else if (got?.said) toast(got.said, got.failed ? "err" : undefined);
    } catch (/** @type {any} */ e) {
      toast(`Not forgotten: ${said(e)}`, "err");
    }
    thereBusy.delete(x.id);
    draw();
  };

  const signOut = async () => {
    if (!(await ask({ title: "Sign this device out?", description: "This browser stops reaching this Filament now. It pairs again with a new code from the machine Filament runs on.", confirmLabel: "Sign out", destructive: true }))) return;
    try {
      await call("/remote/sign-out", { method: "POST", body: {} });
      go("/ui/pair.html");
    } catch (/** @type {any} */ e) {
      toast(`Not signed out: ${said(e)}`, "err");
    }
  };

  let keys = false;
  /** The push key's file, chosen by the person: read here and given to this Filament, which asks Apple whether it takes it. @param {{ name: string, text: () => Promise<string> }} file */
  const pushKey = async (file) => {
    if (keys) return;
    keys = true;
    draw();
    try {
      const got = await call("/push/key", { method: "POST", body: { name: file.name, text: await file.text() } });
      live.push = got;
      toast(got?.unasked ? `The key is kept. ${got.unasked}, so the first note tells whether it takes it` : "Your phones hear of your chats now");
    } catch (/** @type {any} */ e) {
      toast(`Not added: ${said(e)}`, "err");
    }
    keys = false;
    draw();
  };
  const pushKeyGone = async () => {
    if (!(await ask({ title: "Remove the push key?", description: "It goes from all your machines, and none of them tells your phones of a chat any more. Apple gives a key's file once: keep yours, or make another there.", confirmLabel: "Remove", destructive: true }))) return;
    try {
      live.push = await call("/push/key", { method: "DELETE" });
    } catch (/** @type {any} */ e) {
      toast(`Not removed: ${said(e)}`, "err");
    }
    draw();
  };

  return {
    revoke, clearCopies, forget, setGrant, signOut, pushKey, pushKeyGone,
    /** Whether the push key is being given. */
    keying: () => keys,
    letThere, useModels, fullThere, useBrowser, leftBar, copyKeysThere, forgetThere,
    removeYours, blockYours, leaveYours, wakeYours, chooseYours, stands, standsAll,
    /** Whether a pick of whose stands has no answer yet. */
    picking: () => picks,
    /** Whether a grant of a device's is being saved. @param {any} d @param {string} grant */
    saving: (d, grant) => granting.has(`${d.id}:${grant}`),
    /** Whether a machine's switch was moved and has no answer yet. @param {any} x */
    busy: (x) => thereBusy.has(x.id),
    /** @param {string} id  in lower case */
    deskMoves: (id) => deskMoving.has(id),
  };
}
