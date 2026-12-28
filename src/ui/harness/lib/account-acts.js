// @ts-check
// What can be done with a coding agent's account (HarnessV3-ACP AC3-7), one set of acts for every page that shows one —
// Settings › Coding agents and the Library's Accounts & limits: its route asked (Turn off, Turn on, Cancel a sign-in,
// Sign out), Check now, one of a spent plan's reset credits, an account added (named, then signed in at once), renamed
// or removed, and its ⋯ menu. While an act runs its account is busy (`busy`: its buttons wait); while a menu of the
// page's is open the page stands as it is (`menusOn`), then draws what was read meanwhile — a card drawn anew under a
// menu took its ⋯ away, and the menu with it (the owner's of 11-05: every menu here closed a couple of seconds after
// it opened, at the accounts' next read). Built with an injected `h`, `api`, menu and dialogs, so it runs on the fake DOM.
import { h, standing } from "../../lib/dom.js";
import { accountName, accountState, cap, whoOf } from "../../lib/accounts.js";
import { api } from "./api.js";
import { confirmDialog, dialog, menu } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../../lib/accounts.js").AccountKeeper} AccountKeeper */

/** @param {unknown} e */
const errText = (e) => String(/** @type {any} */ (e)?.message || e);

/**
 * @param {{ keeper: AccountKeeper, signIn: (upstream: string) => void, useResetCredit: (upstream: string) => Promise<unknown>,
 *   toast: (msg: string, kind?: string) => void, paint: () => void }} cb
 *   `signIn`: the sign-in sheet, for an account; `useResetCredit`: one of a Codex account's reset credits, once the
 *   person says so; `paint`: the page drawn again
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, confirm?: typeof confirmDialog, dialog?: typeof dialog, menu?: typeof menu }} [io]
 */
export function accountActs(cb, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const ask = io.confirm || confirmDialog;
  const openDialog = io.dialog || dialog;
  const menuOf = io.menu || menu;
  const { keeper, toast, paint } = cb;
  /** The accounts a person is acting on (a check, a sign-out…), by upstream: their buttons wait. @type {Set<string>} */
  const busy = new Set();
  /** The ⋯ buttons a menu of the page's stands on. @type {Set<HTMLElement>} */
  const menusOn = new Set();

  /** @param {any[]} items @param {{ anchor: HTMLElement, align?: "start" | "end", width?: number }} at */
  const openMenu = (items, at) => {
    const o = { ...at, anchor: standing(at.anchor) };
    // A second press on its ⋯ closes the menu there, and opens none.
    if (menusOn.has(o.anchor)) return void menuOf(items, o);
    menusOn.add(o.anchor);
    const letGo = () => {
      menusOn.delete(o.anchor);
      paint();
    };
    menuOf(items, { ...o, onClose: () => {
      // A press elsewhere closed it: the page holds until that press ends, so the button it began on is the one it
      // ends on.
      const ev = typeof window === "undefined" ? null : window.event;
      if (ev?.type !== "pointerdown") return letGo();
      const later = () => {
        window.removeEventListener("pointerup", later, true);
        window.removeEventListener("pointercancel", later, true);
        setTimeout(letGo, 0);
      };
      window.addEventListener("pointerup", later, true);
      window.addEventListener("pointercancel", later, true);
    } });
  };

  /**
   * Codex run from its app's own folder, where Filament's threads show in the Codex app: said until a sign-in gives it a
   * folder of its own (the owner's of 12-27). @param {AgentRow} r
   */
  const inAppFolder = (r) => r.workerHistory === "blocked" || r.workerHistory === "shared";

  /** @param {AgentRow} r @param {string} cls @param {boolean} [explain] */
  const historyLine = (r, cls, explain = false) => {
    if (!inAppFolder(r) || ["off", "out"].includes(accountState(r))) return null;
    const hint = r.workerHistory === "blocked"
      ? "Sign in once more to give it a folder of its own. Until then a sub-agent on Codex asks you first."
      : "Sub-agents show there too. Sign in once more to give it a folder of its own.";
    return m("div", { class: cls, title: hint }, "Filament's threads show in the Codex app" + (explain ? ". " + hint : ""));
  };

  /** An act on an account, its buttons waiting while it runs. @param {AgentRow} r @param {() => Promise<void>} act */
  const holding = async (r, act) => {
    busy.add(r.upstream);
    paint();
    try {
      await act();
    } finally {
      busy.delete(r.upstream);
      paint();
    }
  };

  /**
   * Ask of an account through its route; the account as it then stands replaces the page's copy, a refusal is said.
   * @param {AgentRow} r @param {string} path @param {string} failed
   */
  const word = (r, path, failed) =>
    holding(r, async () => {
      try {
        const out = await call(`/agent-accounts/${encodeURIComponent(r.upstream)}${path}`, { method: "POST" });
        if (out?.agent) keeper.keep(out.agent);
      } catch (e) {
        toast(`${failed}: ${errText(e)}`, "err");
      }
    });

  /**
   * A name asked for on a dialog and handed to `submit`; the server's refusal stays on the dialog, under the field.
   * @param {{ title: string, description: string, value?: string, confirm: string, submit: (name: string) => Promise<void> }} x
   */
  const askName = (x) => {
    const input = /** @type {HTMLInputElement} */ (m("input", {
      class: "zc-input cag-name-input", type: "text", value: x.value || "", maxlength: "40", spellcheck: "false",
      placeholder: "Work", "aria-label": "The account's name",
    }));
    const error = m("p", { class: "cag-error", role: "alert" });
    let sending = false;
    const go = async () => {
      if (sending) return;
      const name = String(input.value || "").trim();
      if (!name) return void error.replaceChildren("Name the account.");
      sending = true;
      try {
        await x.submit(name);
        d.close();
      } catch (e) {
        error.replaceChildren(`${cap(errText(e))}.`);
      } finally {
        sending = false;
      }
    };
    input.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void go();
      }
    });
    const d = openDialog({
      title: x.title,
      description: x.description,
      body: m("div", { class: "cag-ask" }, input, error),
      actions: [{ label: "Cancel", variant: "outline", onClick: () => d.close() }, { label: x.confirm, onClick: () => void go() }],
    });
    input.focus();
  };

  /** Said once, on the first start after an update: Codex can have a folder of its own. @param {any} start @param {AgentRow[]} rows */
  const ownFolderOffer = async (start, rows) => {
    if (!start?.codexWorkerUpgrade || start.viewer !== "local" || start.device || start.config?.ui?.welcome?.codexWorkersSeen !== false) return;
    const base = rows.find((r) => r.type === "codex" && !r.added && r.here !== false && accountState(r) === "in" && inAppFolder(r));
    if (!base) return;
    // Only the first window to record the notice opens it.
    const saved = await call("/config/fields", { method: "PATCH", body: { set: { "ui.welcome.codexWorkersSeen": true } } });
    if (!saved.changes?.length) return;
    if (await ask({
      title: "Keep Filament's threads out of the Codex app",
      description: "Sign in to Codex once more and Filament's Codex gets a folder of its own. Your chats go on where they are, and the Codex app stays signed in with its own threads. You can do this later in Settings › Coding agents.",
      confirmLabel: "Sign in",
    })) cb.signIn(base.upstream);
  };

  /** A new account of the agent `base` runs: named, then signed in at once. @param {AgentRow} base */
  const add = (base) =>
    askName({
      title: `Add a ${base.agentName} account`,
      description: base.style === "key"
        ? "Name it so you can tell it apart — Work, Personal. You sign it in next, on Cursor's page."
        : "Name it so you can tell it apart — Work, Personal. You sign it in next; it keeps a login of its own.",
      confirm: "Add and sign in",
      submit: async (name) => {
        const out = await call("/agent-accounts", { method: "POST", body: { from: base.upstream, name } });
        keeper.keep(out.agent);
        cb.signIn(out.agent.upstream);
      },
    });

  /** @param {AgentRow} r */
  const rename = (r) =>
    askName({
      title: `Rename ${accountName(r)}`,
      description: `The name tells it apart from ${r.agentName}'s other accounts.`,
      value: r.label,
      confirm: "Rename",
      submit: async (name) => {
        const out = await call(`/agent-accounts/${encodeURIComponent(r.upstream)}`, { method: "PATCH", body: { name } });
        keeper.keep(out.agent);
      },
    });

  /** @param {AgentRow} r */
  const remove = async (r) => {
    const yes = await ask({
      title: `Remove ${accountName(r)}?`,
      description: r.style === "key"
        ? "Filament forgets its key. The key stays valid at Cursor until it expires, or until you revoke it in Cursor's dashboard."
        : "Its sign-in on this computer goes with it.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!yes) return;
    await holding(r, async () => {
      try {
        await call(`/agent-accounts/${encodeURIComponent(r.upstream)}`, { method: "DELETE" });
      } catch (e) {
        toast(`Couldn't remove ${accountName(r)}: ${errText(e)}`, "err");
      }
    });
  };

  /** @param {AgentRow} r */
  const signOut = async (r) => {
    const yes = await ask({
      title: `Sign out of ${accountName(r)}?`,
      description: r.style === "key"
        ? "Filament forgets the key Cursor made for this account. The key stays valid at Cursor until it expires, or until you revoke it in Cursor's dashboard."
        : r.keyKept
          ? "Filament forgets the key it keeps for this account. Sign in takes one again."
          : r.added || r.home
            ? "Its sign-in goes from the folder Filament keeps for it. Sign in brings one back."
            : `This signs ${r.agentName} out on this computer — its own CLI too, wherever you use it.`,
      confirmLabel: "Sign out",
      destructive: true,
    });
    if (yes) await word(r, "/sign-out", "Couldn't sign out");
  };

  /** @param {AgentRow} r */
  const workerHistory = async (r) => {
    const share = r.workerHistory === "blocked";
    if (share && !await ask({
      title: "Show sub-agents in the Codex app?",
      description: `Sub-agents of every chat on ${accountName(r)} then start with no question, and their threads show in the Codex app's list. You can stop this later in Settings › Coding agents; threads already there stay.`,
      confirmLabel: "Show sub-agents",
    })) return;
    await holding(r, async () => {
      try {
        const out = await call(`/agent-accounts/${encodeURIComponent(r.upstream)}`, { method: "PATCH", body: { shareWorkerHistory: share } });
        if (out?.agent) keeper.keep(out.agent);
      } catch (e) {
        toast(`Couldn't change where sub-agents show: ${errText(e)}`, "err");
      }
    });
  };

  /** One of a spent plan's reset credits, asked on the app's sheet. @param {AgentRow} r */
  const resetCredit = (r) => holding(r, async () => void (await cb.useResetCredit(r.upstream)));

  /** Check now. @param {AgentRow} r */
  const check = (r) => holding(r, () => keeper.check(r.upstream));

  /**
   * An account's ⋯ menu: Sign in again where someone is signed in and its agent signs in here, Turn off (the owner's
   * of 11-05: set aside without signing out — Filament stops using it, and its sign-in stays), and Rename and Remove for
   * an account added here. Where its agent's program is gone (`gone`), nothing that starts it. `signOut`: Sign out too,
   * on a page whose row has no button for it — where someone is signed in and the agent signs out itself, and wherever
   * Filament keeps a pasted key for it (`keyKept`), signed in or not: it is how the key is forgotten.
   * @param {AgentRow} r @param {boolean} [gone] @param {{ signOut?: boolean }} [has]
   */
  const items = (r, gone = false, has = {}) => {
    const state = accountState(r);
    // A key from outside the account holds who it runs as (HarnessV3-ACP AF1): no Sign in reaches it.
    const fixed = whoOf(r)?.held || null;
    return [
      state === "in" && r.ways.length > 0 && !gone && !fixed
        ? inAppFolder(r) && !r.added
          ? { label: "Sign in to a folder of its own…", desc: "Filament's threads leave the Codex app", onClick: () => cb.signIn(r.upstream) }
          : { label: "Sign in again…", desc: "As someone else, or afresh", onClick: () => cb.signIn(r.upstream) } : null,
      has.signOut && !gone && !fixed && state !== "off" && state !== "signing" && (r.keyKept || (state === "in" && r.signsOut)) ? { label: "Sign out…", icon: "logOut", desc: r.keyKept ? "Filament forgets the key it keeps for it" : "Nobody is signed in to it after that", onClick: () => void signOut(r) } : null,
      !gone && state !== "off" && state !== "signing" ? { label: "Turn off", icon: "circleSlash", desc: "Filament stops using it; its sign-in is kept", onClick: () => void word(r, "/off", `Couldn't turn ${accountName(r)} off`) } : null,
      r.added ? { label: "Rename…", onClick: () => rename(r) } : null,
      r.workerHistory === "blocked" ? { label: "Show sub-agents in the Codex app…", desc: "They start there with no question", onClick: () => workerHistory(r) } : null,
      r.workerHistory === "shared" ? { label: "Keep sub-agents out of the Codex app", desc: "New ones ask first; threads there stay", onClick: () => workerHistory(r) } : null,
      r.added ? { label: "Remove…", variant: "destructive", onClick: () => void remove(r) } : null,
    ].filter(Boolean);
  };

  return { busy, menusOn, openMenu, word, add, rename, remove, signOut, resetCredit, check, workerHistory, ownFolderOffer, inAppFolder, historyLine, items };
}
