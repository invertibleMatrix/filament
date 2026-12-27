// @ts-check
// What the chat made and what its agent looked at, over the box (the owner's of 12-24): one quiet line for the whole
// chat, "Made 4 · Looked at 12", and the two lists it opens above itself. *Made*: every artifact its agents published
// and every picture they drew, the newest change first. *Looked at*: the pictures its agent saw, under the message each
// was looked at for, one message's open at a time. The line is not there while there is neither, and no list opens by
// itself; Close, Escape or its word pressed again folds it, and nothing in it moves. A thing cleared goes off the list
// alone, never out of the chat: it is put back from Cleared, and comes back by itself once it changes; the whole list
// goes by its ⋯ alone, where no press meant to close it lands (the owner's of 12-27). Filament keeps what was cleared
// (`closed`) and what was seen, with the chat (app/sessions/made-list.js).
import { h, morphChildren } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { button, menu, pageViewOnly } from "../lib/ui.js";
import { markOf, typeWord } from "../lib/artifacts.js";
import { pictureLost, pictureThumb, pictureUrl } from "../lib/picture-view.js";
import { agoEl } from "./turn.js";

/**
 * The chat's lists, as Filament answers them (app/sessions/made-list.js says what each field is).
 * @typedef {{ key: string, title: string, at: number, turn: number | null, helper: string | null, exchange: number | null, closed?: true, fresh?: true }} Made
 * @typedef {Made & { kind: "artifact", name: string, icon: string, type: string, v: number, call: string | null, visual: string | null }} MadeArtifact
 * @typedef {Made & { kind: "picture", id: string, own: boolean }} MadePicture
 * @typedef {{ key: string, turn: number, at: number, pictures: { ref: string, name: string, at: number }[], gone: number, closed?: true }} LookedAt
 * @typedef {{ made: (MadeArtifact | MadePicture)[], looked: LookedAt[] }} Lists
 */

/** How long after what moved a list it is read again: a run of calls is one read. */
const READ_AFTER_MS = 600;
/** How many chats' lists the page holds, to draw at once as one is shown again. */
const CHATS_HELD = 20;

const count = (/** @type {number} */ n, /** @type {string} */ thing) => `${n} ${thing}${n === 1 ? "" : "s"}`;
/** A thing's name as a person reads it: a drawing's is its agent's own, `difficulty_curve`. @param {MadeArtifact | MadePicture} x */
export const madeName = (x) => (x.kind === "artifact" ? x.title : x.title.replace(/_+/g, " ").trim().replace(/^./, (c) => c.toUpperCase()));
/** The pictures of the open groups, the newest first. @param {LookedAt[]} groups */
const newestFirst = (groups) => groups.flatMap((g) => [...g.pictures].reverse());

/**
 * @param {{ ask: (chat: string) => Promise<Lists>, send: (chat: string, change: any) => Promise<Lists>,
 *   words: (turn: number) => string, onOpen: (name: string) => void, onView: (picture: MadePicture) => void,
 *   onShow: (item: MadeArtifact | MadePicture) => void, onError: (why: unknown) => void }} o
 *   `ask`, `send`: the chat's lists from Filament, and the person's marks on them, answered by the lists as they stand;
 *   `words`: a turn's message; `onOpen`: an artifact beside the chat; `onView`: a drawing whole; `onShow`: where in the
 *   chat a thing was made
 */
export function createSeenLine({ ask, send, words, onOpen, onView, onShow, onError }) {
  /** The chat shown, null for one not sent yet. @type {string | null} */
  let chat = null;
  /** Each chat's lists as last read, the least lately shown let go of first. @type {Map<string, Lists>} */
  const held = new Map();
  /** @type {"made" | "looked" | null} */
  let open = null;
  /** The message whose pictures stand open: the newest's until one is chosen; "" for none. @type {string | null} */
  let group = null;
  /** Whether the cleared ones show too, under the rest. */
  let clearedToo = false;
  /** What was cleared last, for its Undo. @type {{ keys: string[], words: string } | null} */
  let undo = null;
  /** The things that were new as the list was opened: they keep their dot while it is. @type {Set<string>} */
  const news = new Set();
  /** The newest thing said to Filament as seen since the list was opened: said once, whatever Filament answers. */
  let seenTo = -1;

  const list = h("div", { class: "seen-list hidden" });
  const bar = h("div", { class: "seen-bar" });
  const el = h("div", {
    class: "seen-line hidden", role: "region", "aria-label": "Made and looked at",
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Escape" || !open) return;
      e.preventDefault();
      e.stopPropagation();
      fold();
    },
  }, list, bar);

  /** The lists of the chat shown. @returns {Lists} */
  const lists = () => (chat && held.get(chat)) || { made: [], looked: [] };
  /** @param {string} of @param {Lists} read */
  const hold = (of, read) => {
    held.delete(of);
    held.set(of, read);
    if (held.size > CHATS_HELD) held.delete(/** @type {string} */ (held.keys().next().value));
  };

  // ---- the reads -----------------------------------------------------------------------------------------------------
  /** @type {ReturnType<typeof setTimeout> | null} */
  let due = null;
  let reading = false;
  /** How many marks were sent: a read begun before the last one says the lists as they were. */
  let sent = 0;
  /** The chats of those Filament has not answered yet, one for each. @type {string[]} */
  const sending = [];
  const read = async () => {
    due = null;
    if (!chat || reading) return;
    const of = chat;
    const at = sent;
    reading = true;
    /** @type {Lists | null} */
    let got = null;
    // One that failed leaves the lists as they stand: what moves next asks again.
    try {
      got = await ask(of);
    } catch {}
    reading = false;
    if (got && at === sent) hold(of, got);
    if (of !== chat || at !== sent) soon();
    else if (got) paint();
  };
  /** The lists read again in a moment, once for all that asks for it meanwhile. */
  const soon = () => {
    if (chat) due ??= setTimeout(() => (reading || (chat && sending.includes(chat)) ? ((due = null), soon()) : void read()), READ_AFTER_MS);
  };
  /**
   * The person's marks sent, the lists drawn as they will stand at once. @param {any} change
   * @param {(x: any) => any} as  each thing as the marks leave it
   * @param {(why: unknown) => void} [refused]  told of a refusal, the lists read again after it
   */
  const mark = async (change, as, refused = onError) => {
    const of = chat;
    if (!of) return;
    const { made, looked } = lists();
    hold(of, { made: made.map(as), looked: looked.map(as) });
    const mine = ++sent;
    sending.push(of);
    paint();
    try {
      const got = await send(of, change);
      if (mine !== sent) return;
      hold(of, got);
      if (of === chat) paint();
    } catch (e) {
      refused(e);
      soon();
    } finally {
      sending.splice(sending.indexOf(of), 1);
    }
  };

  // ---- the person's presses ------------------------------------------------------------------------------------------
  /** @param {"made" | "looked" | null} to */
  const turnTo = (to) => {
    open = to;
    undo = null;
    clearedToo = false;
    news.clear();
    seenTo = -1;
    list.scrollTop = 0;
    paint();
  };
  /** The open list folded, its word in the line given the keys. */
  const fold = () => {
    const tab = open;
    turnTo(null);
    /** @type {HTMLElement | null} */ (bar.querySelector(`[data-key="${tab}"]`))?.focus();
  };
  /** @param {(MadeArtifact | MadePicture | LookedAt)[]} things @param {string} said */
  const clear = (things, said) => {
    const at = new Map(things.map((x) => [x.key, x.at]));
    const mine = undo = { keys: [...at.keys()], words: said };
    void mark({ close: [...at].map(([key, t]) => ({ key, at: t })) }, (x) => (at.has(x.key) ? { ...x, closed: true } : x), (e) => {
      // What did not take place has no Undo.
      if (undo === mine) undo = null;
      onError(e);
    });
  };
  /** @param {string[]} keys */
  const putBack = (keys) => {
    undo = null;
    void mark({ open: keys }, (x) => (keys.includes(x.key) ? { ...x, closed: undefined } : x));
  };
  /** What is new in the list the person looks at is seen, its dot kept while the list is open. */
  const seeNews = () => {
    const fresh = lists().made.filter((x) => x.fresh && !x.closed);
    if (open !== "made" || !fresh.length) return;
    for (const x of fresh) news.add(x.key);
    const to = Math.max(...fresh.map((x) => x.at));
    if (pageViewOnly() || to <= seenTo) return;
    seenTo = to;
    // The person pressed nothing: refused, it is news again as the list is next opened, and nothing is said.
    void mark({ seen: to }, (x) => (x.fresh ? { ...x, fresh: undefined } : x), () => {});
  };

  // ---- the drawing ---------------------------------------------------------------------------------------------------
  /** A quiet press of the line's. @param {string} key @param {string} label @param {string} title @param {() => void} fn @param {{ link?: boolean, writes?: boolean }} [how] */
  const act = (key, label, title, fn, { link = false, writes = false } = {}) =>
    h("button", {
      class: `seen-act${link ? " is-link" : ""}`, type: "button", "data-key": key, title, ...(writes ? { "data-writes": "" } : {}),
      onclick: (/** @type {Event} */ e) => {
        e.stopPropagation();
        fn();
      },
    }, label);
  /** @param {string} title @param {() => void} fn */
  const clearer = (title, fn) =>
    h("button", {
      class: "seen-x", type: "button", "data-key": "clear", "data-writes": "", title, "aria-label": "Take off this list", html: ICONS.x,
      onclick: (/** @type {Event} */ e) => {
        e.stopPropagation();
        fn();
      },
    });
  const dot = (/** @type {string} */ title) => h("span", { class: "seen-new", "data-key": "new", title, role: "img", "aria-label": "New" });
  /** The newest three of some pictures, small. @param {{ ref: string }[]} pictures  the newest first */
  const stack = (pictures) =>
    h("span", { class: "seen-stack", "data-key": "stack", "aria-hidden": "true" },
      ...pictures.filter((p) => !pictureLost(pictureUrl(p.ref))).slice(0, 3).map((p) =>
        h("img", { "data-key": p.ref, src: pictureUrl(p.ref), alt: "", loading: "lazy", decoding: "async", onerror: (/** @type {Event} */ e) => /** @type {HTMLElement} */ (e.target).remove() })));

  /** @param {MadeArtifact | MadePicture} x */
  const row = (x) => {
    const go = () => (x.kind === "artifact" ? onOpen(x.name) : onView(x));
    const opens = x.kind === "artifact" ? "Open it beside the chat" : "See it whole";
    return h("div", { class: `seen-row${x.closed ? " is-closed" : ""}`, "data-key": x.key, onclick: go },
      x.kind === "artifact" ? h("span", { class: "artifact-tile", "aria-hidden": "true", html: ICONS[markOf(x.icon)] || "" }) : h("span", { class: "seen-drawn", "aria-hidden": "true", html: ICONS.palette }),
      h("span", { class: "seen-words" },
        h("span", { class: "seen-title" },
          h("button", { class: "seen-name", type: "button", title: opens, onclick: (/** @type {Event} */ e) => { e.stopPropagation(); go(); } }, madeName(x)),
          !x.closed && (x.fresh || news.has(x.key)) ? dot("New since you looked") : null),
        h("span", { class: "seen-sub" }, x.kind === "artifact" ? `${typeWord(x.type)} · v${x.v}` : "Drawing")),
      agoEl(x.at, "seen-ago"),
      h("span", { class: "seen-acts", "data-key": "acts" },
        x.turn === null ? null : act("show", "Show in chat", "Bring the chat to where it was made", () => onShow(x)),
        button({ label: x.kind === "artifact" ? "Open" : "View", title: opens, variant: "secondary", size: "sm", key: "open", onClick: (e) => { e.stopPropagation(); go(); } })),
      x.closed ? act("back", "Put back", "Put it back on the list", () => putBack([x.key]), { link: true, writes: true }) : clearer("Take it off this list. It stays in the chat.", () => clear([x], madeName(x))));
  };

  /** @param {LookedAt} g @param {boolean} on */
  const groupOf = (g, on) => {
    const said = words(g.turn) || "An earlier message";
    const pictures = newestFirst([g]);
    const set = pictures.map((p) => ({ src: pictureUrl(p.ref), alt: p.name }));
    const turn = () => {
      group = on ? "" : g.key;
      paint();
    };
    return h("div", { class: `seen-group${on ? " is-open" : ""}${g.closed ? " is-closed" : ""}`, "data-key": g.key },
      h("div", { class: "seen-group-head", onclick: turn },
        h("button", { class: "seen-group-name", type: "button", "aria-expanded": String(on), title: said, onclick: (/** @type {Event} */ e) => { e.stopPropagation(); turn(); } },
          h("span", { class: "seen-chev", "aria-hidden": "true", html: ICONS.chevronRight }), h("span", { class: "seen-group-words" }, said)),
        on ? null : stack(pictures),
        h("span", { class: "seen-count", "data-key": "count", ...(g.gone ? { title: `${count(g.gone, "more picture")} no longer kept` } : {}) }, `${count(pictures.length, "picture")} · `, agoEl(g.at, "")),
        g.closed ? act("back", "Put back", "Put them back on the list", () => putBack([g.key]), { link: true, writes: true }) : clearer("Take these off this list. They stay in the chat.", () => clear([g], count(pictures.length, "picture")))),
      on
        ? h("div", { class: "seen-strip", "data-key": "strip" }, ...pictures.map((p, i) => {
          const img = pictureThumb(set[i].src, p.name, (gone) => gone.remove(), { list: set, at: i });
          img.setAttribute("data-key", p.ref);
          return img;
        }))
        : null);
  };

  /** What the open list's ⋯ holds now. @param {(MadeArtifact | MadePicture | LookedAt)[]} standing @param {number} cleared */
  const moreOf = (standing, cleared) => [
    ...(cleared ? [{ label: `${clearedToo ? "Hide" : "Show"} cleared (${cleared})`, icon: "eye", onClick: () => { clearedToo = !clearedToo; paint(); } }] : []),
    ...(standing.length && !pageViewOnly()
      ? [{ label: "Clear the list", icon: "x", desc: "It all stays in the chat", writes: true, onClick: () => clear(standing, open === "made" ? count(standing.length, "thing") : count(newestFirst(/** @type {LookedAt[]} */ (standing)).length, "picture")) }]
      : []),
  ];
  /** @param {"made" | "looked"} key @param {string} label @param {number} n @param {any} mark @param {any} [after] */
  const tab = (key, label, n, mark, after = null) =>
    h("button", { class: `seen-tab${open === key ? " is-on" : ""}`, type: "button", "data-key": key, "aria-expanded": String(open === key), onclick: () => turnTo(open === key ? null : key) },
      mark, h("span", { "data-key": "words" }, `${label} `, h("b", {}, String(n))), after);

  /** The lists drawn as they stand. Where the button with the focus went with its row, the next row takes it for one who uses the keys, else the open tab, so Escape still folds the list. */
  const paint = () => {
    const at = /** @type {HTMLElement | null} */ (el.contains(document.activeElement) ? document.activeElement : null);
    const place = at?.matches(":focus-visible") ? [...list.querySelectorAll(".seen-row, .seen-group")].findIndex((r) => r.contains(at)) : -1;
    draw();
    if (!at || !open || el.contains(document.activeElement)) return;
    const names = list.querySelectorAll(".seen-name, .seen-group-name");
    const next = (place >= 0 && names[Math.min(place, names.length - 1)]) || bar.querySelector(`[data-key="${open}"]`);
    /** @type {HTMLElement | null} */ (next)?.focus({ preventScroll: true });
  };
  const draw = () => {
    const all = lists();
    if (open && !all[open].length) open = null;
    el.classList.toggle("hidden", !all.made.length && !all.looked.length);
    el.classList.toggle("is-open", !!open);
    list.classList.toggle("hidden", !open);
    const made = all.made.filter((x) => !x.closed);
    const seen = all.looked.filter((x) => !x.closed);
    const shut = open ? all[open].filter((x) => x.closed) : [];
    if (!shut.length) clearedToo = false;

    const shown = group === null ? seen[0]?.key : group;
    /** @param {any} x */
    const rowFor = (x) => (open === "made" ? row(x) : groupOf(x, x.key === shown));
    const standing = open === "made" ? made : seen;
    morphChildren(list, !open ? [] : [
      ...(standing.length ? standing.map(rowFor) : [h("div", { class: "seen-empty", "data-key": "empty" }, `Everything here is cleared. What the agent ${open === "made" ? "makes" : "looks at"} next shows here.`)]),
      ...(clearedToo ? [h("div", { class: "seen-cap", "data-key": "cleared" }, "Cleared"), ...shut.map(rowFor)] : []),
    ]);

    const last = undo;
    const more = open ? moreOf(standing, shut.length) : [];
    morphChildren(bar, [
      all.made.length ? tab("made", "Made", made.length, h("span", { class: "seen-ic", "aria-hidden": "true", html: ICONS.sparkles }), open !== "made" && made.some((x) => x.fresh) ? dot("Something new since you looked") : null) : null,
      all.looked.length ? tab("looked", "Looked at", seen.reduce((n, g) => n + g.pictures.length, 0), stack(newestFirst(seen))) : null,
      open
        ? h("span", { class: "seen-end", "data-key": "end" },
          last ? h("span", { class: "seen-undo", "data-key": "undo", role: "status" }, h("span", { class: "seen-undo-words" }, `Cleared ${last.words}`), act("undo", "Undo", "Put it back on the list", () => putBack(last.keys), { link: true, writes: true })) : null,
          more.length
            ? h("button", {
              class: "seen-x", type: "button", "data-key": "more", title: "More", "aria-label": "More", "aria-haspopup": "menu", html: ICONS.ellipsis,
              onclick: (/** @type {Event} */ e) => {
                e.stopPropagation();
                menu(more, { anchor: /** @type {HTMLElement} */ (e.currentTarget), align: "end", side: "top" });
              },
            })
            : null,
          act("fold", "Close", "Close this list. Nothing on it changes.", fold))
        : null,
    ].filter(Boolean));
    seeNews();
  };

  return {
    el,
    /** The chat shown: its lists as the page holds them, read again. A chat shown before keeps none of what was open. @param {string | null} id */
    show(id) {
      if (id === chat) return;
      chat = id;
      group = null;
      if (due) clearTimeout(due);
      due = null;
      turnTo(null);
      soon();
    },
    /** Something a list says may have moved. */
    soon,
    /** Whether an artifact is on the list of the chat shown. @param {string} name */
    has: (name) => lists().made.some((x) => x.kind === "artifact" && x.name === name),
  };
}
