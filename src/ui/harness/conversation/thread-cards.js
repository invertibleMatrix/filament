// @ts-check
// The cards of a chat's threads in its transcript (the owner's design of 11-30, "Left bar, limits and threads", screens
// 6 and 7), each a row in the work of the turn it happened in, at its round, or after that turn where it came once the
// turn was over (timeline.js `placeCards`): a letter with a thread or with the lead — which way it went, with whom,
// when, its text plain, a long one held to six lines until Show all, as a long message is held until its chevron opens
// it; the threads a turn started, each by its maker's tile, its name and what it runs on; and the line after the last
// turn while the chat waits on threads at work. Their words are lib/thread-letters.js's.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { chatLinkEl, chatThereEl } from "../lib/chat-open.js";
import { whenShown } from "../lib/when-shown.js";
import { makerNamed, makerTile } from "../lib/makers.js";
import { LETTER_LINES, letterHead, letterNote, runnerWords, startedHead, startedRowWords, threadsWaitWords } from "../lib/thread-letters.js";
import { agoEl } from "./turn.js";
import { state } from "../state.js";

/**
 * A letter's card: from or to whom, when, its text as plain text — six lines of a long one, its Show all opening the
 * rest, shown only where they hold less than it has (measured once it is laid out, near the screen) — and what of it is
 * not kept or could not be read (lib/thread-letters.js `letterNote`). One the chat shown received is marked as a
 * thread's indigo; one it wrote, neutral. The other chat's name opens it: a lead on another machine, there.
 * @param {import("../lib/thread-letters.js").LetterRow} l
 */
export function letterCard(l) {
  const head = letterHead(l);
  const shown = l.words && !!l.text;
  const text = h("div", { class: "lt-text" }, shown ? l.text : "");
  const more = h("button", { class: "lt-more hidden", type: "button", "aria-expanded": "false" }, "Show all");
  more.addEventListener("click", () => {
    const open = text.classList.toggle("open");
    more.textContent = open ? "Show less" : "Show all";
    more.setAttribute("aria-expanded", String(open));
  });
  if (shown) whenShown(text, () => { if (text.scrollHeight > text.clientHeight + 2) more.classList.remove("hidden"); });
  const note = letterNote(l);
  return h("div", { class: `lt-card${l.way === "out" ? " out" : ""}`, "data-letter": l.id, style: `--lt-lines:${LETTER_LINES}` },
    h("div", { class: "lt-head", title: head.subject ? `Subject: ${head.subject}` : null },
      h("span", { class: "lt-ic", html: ICONS.mail }),
      h("span", { class: "lt-way" }, head.way),
      head.machine ? chatThereEl(head.name, l.with.id, head.machine, "lt-name") : chatLinkEl(head.name, l.with.id, { class: "ref-chip is-chat lt-name" }),
      head.machine ? h("span", { class: "lt-way lt-on" }, `on ${head.machine.name}`) : null,
      agoEl(l.at, "lt-time")),
    ...(shown ? [text, more] : []),
    note ? h("div", { class: "lt-note" }, note) : null);
}

/**
 * The card of the threads a turn started — in one round, where its work holds it —: how many and the permissions they
 * took, then a row each — its maker's tile, its name, which opens it, and what it runs on. `known`: what names who runs
 * each (lib/thread-letters.js `runnerWords`), the page's own lists where none is handed.
 * @param {import("../lib/thread-letters.js").ThreadsRow} r
 * @param {Parameters<typeof runnerWords>[1]} [known]
 */
export function startCard(r, known = { accounts: state.accounts, models: state.models, upstreams: state.config?.upstreams }) {
  const head = startedHead(r);
  return h("div", { class: "tc-card" },
    h("div", { class: "tc-head" },
      h("span", { class: "tc-ic", html: ICONS.messagesSquare }),
      h("b", { class: "tc-count" }, head.lead),
      head.mode ? h("span", { class: "tc-mode" }, head.mode) : null),
    ...r.threads.map((t) => {
      const w = startedRowWords(t, runnerWords(t.on, known));
      return h("div", { class: "tc-row", "data-thread": t.id },
        makerNamed(w.maker) ? makerTile(h, w.maker) : h("span", { class: "now-tile t-lead", html: ICONS.messagesSquare }),
        chatLinkEl(w.title, t.id, { class: "ref-chip is-chat tc-name" }),
        w.sub ? h("span", { class: "tc-sub" }, w.sub) : null);
    }));
}

/** The line after the chat's last turn while it waits on `n` threads at work. @param {number} n */
export const threadsWaitRow = (n) =>
  h("div", { class: "threads-wait", "data-threads": String(n) }, h("span", { class: "threads-wait-ic", html: ICONS.clock3 }), h("span", { class: "threads-wait-words" }, threadsWaitWords(n)));
