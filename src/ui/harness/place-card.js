// @ts-check
// The git card (the owner's of 12-26), which the place chip under the message box opens: the branch, its name to copy and
// its folder; what stands in the way of ordinary work there; three comparisons, each told by what it is against — what is
// uncommitted, the branch against its base, the branch on its remote —; the last commits, the ones the remote lacks
// marked; where the agent works now and where else it wrote. Filament runs no git act of its own here (GW-D1): Commit…,
// Push…, Pull… and Finish… write the ask into the message box, which the person sends. It opens on what the header read
// last (`/git/place`), its facts (`/git/place/facts`) asked as the pointer comes to the chip, and is drawn again in place
// as either moves. The words are lib/place-words.js.
import { h, morphChildren } from "../lib/dom.js";
import { apiShared } from "./lib/api.js";
import { copyText } from "./lib/clipboard.js";
import { ICONS, icon } from "./lib/icons.js";
import { baseWords, branchWords, pathLike, placeName, uncommittedWords, worktreeWords } from "./lib/labels.js";
import { ageShort, askWords, baseSaid, heardWords, inTheWay, linesSaid, remoteSaid, uncommittedParts } from "./lib/place-words.js";
import { exactWords } from "./lib/thread-letters.js";
import { popover } from "./lib/ui.js";

/** @typedef {import("./lib/place-words.js").Facts} Facts */
/** What the card shows: the chat's folder and its place, and the others. @typedef {{ cwd: string, p: any, away: string | null, now: any, also: any[] }} Shown */

/** How long a place's facts serve a card opened again. */
const FACTS_MS = 5000;

/** `+N −N`, said in words to one who hears it. @param {number} added @param {number} removed */
const lines = (added, removed) => (added || removed ? h("span", { class: "zc-diff gc-lines", role: "img", "aria-label": linesSaid(added, removed) },
  added ? h("span", { class: "zc-diff-add" }, `+${added}`) : null, removed ? h("span", { class: "zc-diff-del" }, `−${removed}`) : null) : null);

/**
 * One place but the chat's own, in two lines: its folder and branch, then how far from its base and what is
 * uncommitted; or why it could not be read (GWC-55 to GWC-57). `act`: a press of its own.
 * @param {any} p  a `/git/place` answer @param {string} like  the chat's folder, for the slashes @param {HTMLElement | null} [act]
 */
export function otherPlace(p, like, act = null) {
  const where = p.place || p.cwd;
  const words = !p.ok ? p.error || "git could not read it" : [baseWords(p), p.uncommitted ? uncommittedWords(p.uncommitted) : ""].filter(Boolean).join(" · ");
  return h("div", { class: "gc-other", "data-key": where },
    h("div", { class: "gc-other-line", title: pathLike(where, like) },
      h("b", {}, placeName(where)),
      p.ok ? h("span", { class: "gc-other-branch" }, h("span", { class: "gc-mini", html: icon(p.worktree ? "gitFork" : "gitBranch") }), branchWords(p)) : null),
    h("div", { class: "gc-sub" }, words),
    act ? h("div", { class: "place-move" }, act) : null);
}

/**
 * @param {{ chip: HTMLElement, shown: () => Shown, read: () => Promise<any>,
 *   moveHere: (x: any, close: () => void) => HTMLElement | null, moveItem: () => { label: string, desc: string, disabled: boolean, onClick: () => void },
 *   onOpenChanges?: () => void, onAsk?: (words: string) => void }} o
 *   `shown`: what the header last read; `read`: it read again; `moveHere`: Move this chat there, for a place that may take
 *   it; `moveItem`: Move to a worktree…, the chat menu's too; `onAsk`: words into the message box
 */
export function createPlaceCard(o) {
  /** @type {{ el: HTMLElement, close: () => void, place?: () => void } | null} */
  let card = null;
  /** The card's own box, its parts drawn in place. @type {HTMLElement | null} */
  let body = null;
  /** The facts read last, and of which place. @type {{ key: string, at: number, facts: Facts | null }} */
  let had = { key: "", at: 0, facts: null };
  const close = () => card?.close();

  /** The facts of the chat's folder asked, unless they were a moment ago. @param {boolean} [anew] */
  async function ask(anew = false) {
    const { cwd } = o.shown();
    if (!cwd || (!anew && had.key === cwd && Date.now() - had.at < FACTS_MS)) return;
    const mine = (had = { key: cwd, at: Date.now(), facts: had.key === cwd ? had.facts : null });
    try {
      const facts = await apiShared(`/git/place/facts?cwd=${encodeURIComponent(cwd)}`, anew ? { since: mine.at } : {});
      if (had !== mine) return;
      mine.facts = facts;
      paint();
    } catch {
      // The rest of the card stands without them, and they are asked again as it opens.
      mine.at = 0;
    }
  }

  /** A press that writes an ask into the message box. @param {string} label @param {string} words */
  const asks = (label, words) => (o.onAsk
    ? h("button", { class: "gc-ask", type: "button", "data-writes": "", title: `Writes “${words}” in the message box. You send it.`, onclick: () => { close(); o.onAsk?.(words); } }, label)
    : null);
  /** One comparison. @param {string} key @param {string} label @param {any} said @param {any} sub @param {(HTMLElement | null)[]} [acts] */
  const row = (key, label, said, sub, acts = []) => h("div", { class: "gc-row", "data-key": key },
    h("dt", {}, label),
    h("dd", {}, h("span", { class: "gc-said" }, said), sub ? h("span", { class: "gc-sub" }, sub) : null),
    acts.some(Boolean) ? h("dd", { class: "gc-asks" }, acts) : null);

  /** @param {any} p @param {string} cwd */
  function head(p, cwd) {
    const name = p?.ok ? branchWords(p) || "No branch" : placeName(cwd);
    const copy = h("button", { class: "ghost icon gc-copy", type: "button", "aria-label": p?.branch ? "Copy the branch's name" : "Copy the path", title: p?.branch ? "Copy the branch's name" : "Copy the path", html: ICONS.copy });
    copy.onclick = () => void copyText(p?.branch || cwd, { what: p?.branch ? "the branch's name" : "the path", el: copy });
    return h("div", { class: "gc-head", "data-key": "head" },
      h("span", { class: "gc-ic", "aria-hidden": "true", html: icon(p?.worktree ? "gitFork" : p?.ok === false ? "folder" : "gitBranch") }),
      h("div", { class: "gc-who" },
        h("div", { class: "gc-name" }, name),
        h("div", { class: "gc-path" }, cwd),
        p?.worktree ? h("div", { class: "gc-sub" }, worktreeWords(p, cwd)) : null),
      copy);
  }

  /** @param {any} p @param {Facts | null} facts */
  function comparisons(p, facts) {
    const u = p.uncommitted;
    const base = baseSaid(p);
    const s = p.sinceBase;
    const there = remoteSaid(p, facts);
    return h("dl", { class: "gc-rows", "data-key": "rows" },
      u ? row("loose", "Uncommitted",
        u.files ? [`${u.files} file${u.files === 1 ? "" : "s"}`, lines(u.added, u.removed)] : "nothing",
        uncommittedParts(u), [u.files && !inTheWay(p)?.ask ? asks("Commit…", askWords("commit", p, null)) : null]) : null,
      base ? row("base", `Against ${p.base}`, base,
        s?.files ? [`${s.files} file${s.files === 1 ? "" : "s"}`, lines(s.added, s.removed),  " in all"] : "") : null,
      !p.base ? row("base", "Base branch", "none to compare with", "no main, master, trunk, develop or origin/HEAD") : null,
      there ? row("there", there.label, there.said,
        facts?.checkedAt ? h("span", { title: exactWords(facts.checkedAt) }, heardWords(facts.checkedAt, Date.now())) : "",
        [there.pull && there.name ? asks("Pull…", askWords("pull", p, there.name)) : null, there.push ? asks("Push…", askWords("push", p, there.name)) : null]) : null);
  }

  /** @param {Facts} facts */
  function commits(facts) {
    const some = facts.commits.some((c) => c.there === false);
    return h("div", { class: `gc-sec${some ? " has-mine" : ""}`, "data-key": "commits" },
      h("div", { class: "gc-sec-head" }, "Last commits", some ? h("span", { class: "gc-key" }, h("span", { class: "gc-dot", "aria-hidden": "true" }), "not pushed yet") : null),
      ...facts.commits.map((c) => {
        const mine = c.there === false;
        const url = !mine && c.there && facts.remote?.commit ? facts.remote.commit + c.hash : null;
        const title = `${c.hash} · ${exactWords(c.at)}\n${c.subject}${mine ? `\nNot on ${facts.remote?.name || "the remote"} yet` : ""}`;
        return h(url ? "a" : "div", { class: `gc-commit${mine ? " is-mine" : ""}`, title, "data-key": c.hash, ...(url ? { href: url, target: "_blank", rel: "noopener noreferrer" } : {}) },
          h("span", { class: "gc-dot", ...(mine ? { role: "img", "aria-label": "not pushed yet:" } : { "aria-hidden": "true" }) }),
          h("span", { class: "gc-subject" }, c.subject || "no message"),
          h("span", { class: "gc-age" }, ageShort(c.at, Date.now())));
      }));
  }

  /** @param {any} p @param {Facts | null} facts */
  function acts(p, facts) {
    /** @param {string} url @param {string} words @param {string} title */
    const out = (url, words, title) => h("a", { class: "gc-act", href: url, target: "_blank", rel: "noopener noreferrer", title, "data-key": words }, words, h("span", { class: "gc-mini", html: ICONS.externalLink }));
    const m = o.moveItem();
    const move = h("button", { class: "gc-act", type: "button", "data-writes": "", "data-key": "move", title: m.desc, onclick: () => { close(); m.onClick(); } }, h("span", { class: "gc-mini", html: icon("gitFork") }), m.label);
    if (m.disabled) move.setAttribute("disabled", "");
    const pages = facts?.ok ? facts.remote : null;
    const page = pages?.branch || pages?.home;
    return h("div", { class: "gc-acts", "data-key": "acts" },
      h("button", { class: "gc-act", type: "button", "data-key": "changes", onclick: () => { close(); o.onOpenChanges?.(); } }, h("span", { class: "gc-mini", html: icon("fileDiff") }), "Open Changes"),
      page && pages?.site ? out(page, pages.site, pages.branch ? `The branch on ${pages.site}` : `The repository on ${pages.site}`) : null,
      pages?.request ? out(pages.request, "Pull request", `Open one for ${p.branch}, or see the one there is`) : null,
      move,
      m.disabled ? h("span", { class: "gc-sub gc-why", "data-writes": "" }, m.desc) : null);
  }

  function paint() {
    if (!card || !body) return;
    const { cwd, p, away, now, also } = o.shown();
    const facts = had.key === cwd && had.facts?.ok ? had.facts : null;
    const way = inTheWay(p);
    /** @param {string} key @param {string} label @param {any[]} kids */
    const section = (key, label, kids) => h("div", { class: "gc-sec", "data-key": key }, h("div", { class: "gc-sec-head" }, label), ...kids);
    morphChildren(body, [
      head(p, cwd || "No folder yet"),
      way ? h("div", { class: "gc-way", role: "status", "data-key": "way" },
        h("span", { class: "gc-way-ic", "aria-hidden": "true", html: icon("circleAlert") }),
        h("div", { class: "gc-who" }, h("b", {}, way.title), h("div", { class: "gc-sub" }, way.sub)),
        way.ask ? asks("Finish…", way.ask) : null) : null,
      h("div", { class: "gc-mid", "data-key": "mid" },
        p && !p.ok ? h("div", { class: "gc-sub", "data-key": "error" }, p.error || "git could not read it") : null,
        p?.ok ? comparisons(p, facts) : null,
        facts?.commits.length ? commits(facts) : null,
        away ? section("now", "The agent works here now", [now ? otherPlace(now, cwd, o.moveHere(now, close)) : h("div", { class: "gc-other" }, h("b", {}, placeName(away)), h("div", { class: "gc-sub" }, pathLike(away, cwd)))]) : null,
        also.length ? section("also", "Also wrote in", also.map((x) => otherPlace(x, cwd, o.moveHere(x, close)))) : null),
      acts(p, facts),
    ].filter(Boolean));
    card.place?.();
  }

  return {
    paint, close,
    /** The chip hovered or reached by the keyboard: what the card says past the header's read is asked ahead of the press. */
    ready: () => void ask(),
    /** The place moved: an open card's facts are read again. */
    moved() {
      if (card) void ask(true);
      else had.at = 0;
    },
    open() {
      const box = h("div", { class: "place-card" });
      /** @type {typeof card} */
      const mine = popover(o.chip, box, { side: "top", align: "start", width: 372, label: "Where this chat works", onClose: () => { if (card === mine) card = body = null; } });
      // The chip pressed again: the card that stood is closed, and none opens.
      if (!mine?.el.isConnected) return;
      card = mine;
      body = box;
      paint();
      void ask();
      void o.read().then(paint, paint);
    },
  };
}
