// @ts-check
// The ask to join Filament's community at the sidebar's foot, the update's and the star's kind of card (the owner's of
// 12-11): `GET /community` says whether it shows and the Discord invite it opens (http/admin/community.js — on until
// Join or Don't show again, the invite read from the public repository so it changes without a release), looked at as
// the page opens and each hour after, so an invite changed or taken away there reaches an open page too; never on a
// view-only device's page. Join opens the invite in the browser; it and Don't show again say so
// (`POST /community/seen`), and it never shows again.
import { h, setHtml } from "../../lib/dom.js";
import { ICONS } from "./icons.js";

/** The card's words. */
export const COMMUNITY_NOTICE = Object.freeze({
  title: "Join the community",
  sub: "Meet other Filament users on Discord: ask, share what you made, and shape what comes next.",
});

/** How often it looks again. */
export const COMMUNITY_LOOK_MS = 3600_000;

/** The invite the card opens for what `GET /community` answered; "" where it shows none. @param {any} v */
export const communityInvite = (v) => (!!v && v.shows === true && typeof v.discord === "string" && /^https:\/\//.test(v.discord) ? v.discord : "");

/**
 * @param {{ api: (path: string, o?: any) => Promise<any>, viewOnly?: () => boolean, open?: (url: string) => void,
 *   every?: (f: () => void, ms: number) => any, stopEvery?: (t: any) => void }} o
 *   `open`: opens an address in the browser (a new window, which the desktop app hands to the system's); `every` and
 *   `stopEvery`: the hourly look's timer, which never keeps a process alive by itself (a page built in node, a test's)
 * @returns {{ el: HTMLElement, look: () => Promise<void> }}
 */
export function communityNotice({
  api,
  viewOnly = () => false,
  open = (url) => void window.open(url, "_blank", "noopener,noreferrer"),
  every = (f, ms) => {
    const t = setInterval(f, ms);
    /** @type {any} */ (t)?.unref?.();
    return t;
  },
  stopEvery = (t) => clearInterval(t),
}) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-available community-notice", role: "status", "aria-live": "polite" }));
  el.hidden = true;
  if (viewOnly()) return { el, look: async () => {} };
  let invite = "";
  let done = false;
  /** @type {any} */
  let timer = null;
  /** Join or Don't show again: gone for good. @param {boolean} join */
  const seen = (join) => {
    if (join && invite) open(invite);
    done = true;
    el.hidden = true;
    if (timer !== null) stopEvery(timer), (timer = null);
    void Promise.resolve(api("/community/seen", { method: "POST", body: {} })).catch(() => {});
  };
  const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
  setHtml(icon, ICONS.users || ICONS.messagesSquare);
  el.replaceChildren(
    icon,
    h("div", { class: "upd-body" },
      h("div", { class: "upd-title" }, COMMUNITY_NOTICE.title),
      h("div", { class: "upd-sub" }, COMMUNITY_NOTICE.sub),
      h("div", { class: "upd-acts" },
        h("button", { class: "primary sm upd-go", type: "button", title: "Open Filament's Discord in your browser", onclick: () => seen(true) }, "Join Discord"),
        h("button", { class: "ghost sm upd-later", type: "button", title: "It won't show again", onclick: () => seen(false) }, "Don't show again"))),
  );
  const look = async () => {
    if (done) return;
    try {
      const v = await api("/community");
      if (done) return;
      invite = communityInvite(v);
      el.hidden = !invite;
    } catch {}
  };
  void look();
  timer = every(() => void look(), COMMUNITY_LOOK_MS);
  return { el, look };
}
