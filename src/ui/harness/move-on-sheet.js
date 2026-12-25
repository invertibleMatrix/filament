// @ts-check
// Continue on another machine, its sheet: the machines the chat can go on on, each asked by itself, the one that suits
// it best picked as they answer; then, read there and here before anything goes, the folder it comes to, what goes and
// what stays, and Continue. A machine picked has a move of its own, read and never begun: those not taken end as the
// sheet closes. The server checks it all again at the press, by the print of what this sheet showed
// (app/chat-handover.js).
import { h } from "../lib/dom.js";
import { icon } from "./lib/icons.js";
import { keepingFocus } from "./lib/keep-focus.js";
import { button, dialog } from "./lib/ui.js";
import { bestOf, commitWords, newBranchWords, open, placeWords, readingWords, roomWords, sheetWords, startWords, turnsWords, waysWords } from "./lib/move-on.js";
import { moveLook } from "./lib/move-look.js";

/** How long the machines still asked are waited for, once one the chat can go on on answered, before the best is picked. */
const PICK_AFTER_MS = 800;

/**
 * @param {{ chat: { id: string, title: string, model: string, live: boolean }, comes?: { id: string, name: string } | null, first?: string, branch?: string, calls: import("./lib/move-on.js").MoveCalls, newTransfer: () => string,
 *   hear: (fn: (msg: any) => void) => () => void, onGoing: (move: any) => void, onPair: () => void, pickAfterMs?: number }} o
 *   `comes`: the machine that has the chat, where it is to continue here: that one alone is asked;
 *   `first`: the machine picked as the sheet opens, and no other in its place where it cannot take the chat;
 *   `branch`: a new branch asked for there already;
 *   `hear`: the events feed while the sheet is open (lib/bus.js \`onBus\`); `onGoing`: the move, once it is on its way;
 *   `onPair`: Settings › Remote access, where no machine is kept
 */
export function moveOnSheet({ chat, comes = null, first = "", branch = "", calls, newTransfer, hear, onGoing, onPair, pickAfterMs = PICK_AFTER_MS }) {
  /** @type {Map<string, { name: string, place: import("./lib/run-on.js").Place | null, row: HTMLElement, input: HTMLInputElement, why: HTMLElement, best: HTMLElement }>} */
  const machines = new Map();
  /** @type {Map<string, import("./lib/move-look.js").MoveLook>} */
  const looks = new Map();
  let picked = "";
  /** Whose sheet is on the page. @type {import("./lib/move-look.js").MoveLook | null} */
  let shown = null;
  let gone = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let soon = null;

  // One a link or a menu names that no list here holds goes by no name.
  const name = chat.title ? `“${chat.title}”` : "The chat";
  const list = h("div", { class: "mo-machines", role: "radiogroup", "aria-label": "Machine" });
  const what = h("div", { class: "mo-what" });
  const said = h("div", { class: "mv-said", role: "status" });
  /** @type {any} */
  const d = dialog({
    title: comes ? "Continue here" : "Continue on another machine",
    glyph: h("span", { class: "chg-sheet-glyph", html: icon("laptop") }),
    description: comes
      ? `${name} comes from ${comes.name} with all it holds. The project there stays as it is; the chat there is then read only.`
      : `${name} goes on there with all it holds. Its project goes along and stays here too; the chat here is then read only.`,
    body: h("div", { class: "chg-sheet mv-sheet" }, list, what, said),
    wide: true,
    actions: [
      { label: "Cancel", variant: "outline", onClick: () => d.close() },
      { label: comes ? "Continue here" : "Continue", onClick: () => void lookOf()?.go() },
    ],
    onClose: () => {
      gone = true;
      off();
      if (soon) clearTimeout(soon);
      // What was only looked at ends, here and there; one on its way is no more in the list.
      for (const l of looks.values()) l.end();
    },
  });
  const goBtn = /** @type {HTMLButtonElement} */ ([...d.el.querySelectorAll(".zc-dialog-foot button")].at(-1));
  const goLabel = h("span", {}, comes ? "Continue here" : "Continue");
  goBtn.replaceChildren(h("span", { class: "mv-spin", "aria-hidden": "true", html: icon("loader") }), goLabel);

  /** What it waits on, or what came of it. @param {string} words @param {"" | "wait" | "err"} [as] */
  const say = (words, as = "") => {
    said.classList.toggle("is-waiting", as === "wait");
    said.classList.toggle("is-err", as === "err");
    said.replaceChildren(...(as === "wait" ? [h("span", { class: "mv-wait-spin", "aria-hidden": "true", html: icon("loader") })] : []), h("span", {}, words));
  };
  const lookOf = () => looks.get(picked);

  function draw() {
    if (gone) return;
    const l = lookOf();
    for (const [id, m] of machines) {
      m.input.checked = id === picked;
      m.row.classList.toggle("is-on", id === picked);
    }
    if (!comes) goLabel.textContent = l ? `Continue on ${machines.get(l.machine)?.name}` : "Continue";
    const s = l?.isRead() ? l.move.sheet : null;
    goBtn.disabled = !s?.there || !!l?.pressing || s.blockers.length > 0;
    goBtn.setAttribute("aria-busy", l?.pressing ? "true" : "false");
    // A sheet read anew stays on the page, dimmed, till the new one stands or the read failed.
    what.classList.toggle("is-stale", !!l && !s && !l.words);
    // One machine's sheet is never under another's words.
    if (!l || shown !== l) what.replaceChildren();
    shown = l ?? null;
    if (!l) return;
    if (l.words) {
      keepingFocus(what, () => what.replaceChildren(...(s ? sheet(l) : [button({ label: "Try again", size: "sm", variant: "outline", onClick: () => void l.look() })])));
      return say(l.words, "err");
    }
    if (!s) return say(readingWords(l.move), "wait");
    keepingFocus(what, () => what.replaceChildren(...sheet(l)));
    if (l.pressing) return say(`Asking ${machines.get(l.machine)?.name}…`, "wait");
    const no = s.blockers[0]?.words;
    say(no ?? (l.then || (chat.live ? "A turn runs now: the move waits until it ends." : "")), no ? "err" : "");
  }

  /** The sheet of a machine, as it was read. @param {import("./lib/move-look.js").MoveLook} l @returns {HTMLElement[]} */
  function sheet(l) {
    const { sheet: s } = l.move;
    // The first thing in the way is under the list; the others here.
    const said = [...s.notes.map((/** @type {any} */ n) => h("p", { class: "mo-note" }, n.words)), ...s.blockers.slice(1).map((/** @type {any} */ b) => h("p", { class: "mo-note is-err" }, b.words))];
    // No project was found to go: no machine was asked for a place for it.
    if (!s.there) return said;
    const w = sheetWords(l.move);
    const there = comes ? "here" : "there";
    const folder = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input mv-name", type: "text", spellcheck: "false", autocomplete: "off", "aria-label": `Its folder ${there}`, value: l.typed ?? s.there.folder }));
    folder.addEventListener("input", () => void (l.typed = folder.value));
    folder.addEventListener("change", () => {
      l.typed = folder.value;
      l.typedIn();
    });
    const branch = s.branch && /** @type {HTMLInputElement} */ (h("input", { class: "zc-input mv-name", type: "text", spellcheck: "false", autocomplete: "off", "aria-label": `A new branch ${there}`, placeholder: s.branch.on ? `None: it stays on ${s.branch.on}` : "None", value: l.named ?? l.branch }));
    branch?.addEventListener("input", () => void (l.named = branch.value));
    branch?.addEventListener("change", () => {
      l.named = branch.value;
      l.typedIn();
    });
    const rows = (/** @type {string} */ head, /** @type {{ head: string, sub: string }[]} */ all) =>
      h("div", { class: "mo-col" }, h("div", { class: "chg-sect" }, head), h("div", { class: "chg-block" }, ...all.map((r) => h("div", { class: "mo-line" }, h("b", {}, r.head), h("span", {}, r.sub)))));
    /** A tick, its words and what is said beside them. @param {boolean} on @param {string} name @param {string} sub @param {(on: boolean) => void} set */
    const tick = (on, name, sub, set) => {
      const input = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
      input.checked = on;
      input.addEventListener("change", () => set(input.checked));
      return h("label", { class: "check mo-tick" }, input, h("span", {}, name), sub ? h("span", { class: "mo-sub" }, sub) : null);
    };
    // Those it takes are in what goes now, and named by it no more: ticked still, each at its place, to be left out again.
    for (const f of w.folders) l.folders.set(f.path, f);
    const folders = [...l.folders.values()].filter((f) => l.take.has(f.path) || w.folders.some((x) => x.path === f.path));
    /** Those not sent, for one reason. @param {import("./lib/move-on.js").Unsent["as"]} as @param {string} head @param {string} [more] */
    const unsent = (as, head, more = "") => {
      const of = folders.filter((f) => f.as === as);
      if (!of.length) return null;
      return h("div", { class: "mo-folders" }, h("div", { class: "chg-sect" }, `${head}. Tick one to ${comes ? "bring" : "send"} it too.`),
        ...of.map((f) => f.none ? h("p", { class: "mo-sub" }, `${f.name}: ${f.sub}`) : tick(l.take.has(f.path), f.name, f.sub, (on) => {
          if (on) l.take.add(f.path);
          else l.take.delete(f.path);
          void l.look();
        })), more ? h("p", { class: "mo-sub" }, more) : null);
    };
    const starts = startWords(l.move);
    const ways = waysWords(l.move);
    return /** @type {HTMLElement[]} */ ([
      h("div", { class: "mo-folder" }, h("span", {}, `Folder ${there}`), folder, s.there.instead ? button({ label: `Use ${s.there.instead}`, size: "sm", variant: "outline", onClick: () => {
        l.typed = s.there.instead;
        l.typedIn();
      } }) : null),
      h("div", { class: "mv-where" }, roomWords(s.there)),
      ways && h("div", { class: "mo-folders", role: "radiogroup", "aria-label": ways.head }, h("div", { class: "chg-sect" }, ways.head), ...ways.ways.map((x) => {
        const input = /** @type {HTMLInputElement} */ (h("input", { type: "radio", name: `move-way-${l.machine}`, "aria-label": x.name }));
        input.checked = x.on;
        input.disabled = x.off;
        input.addEventListener("change", () => l.pick(x.way));
        return h("label", { class: `check mo-tick${x.off ? " is-off" : ""}` }, input, h("span", {}, x.name), h("span", { class: "mo-sub" }, x.sub));
      })),
      branch && h("div", { class: "mo-folder" }, h("span", {}, "New branch"), branch),
      s.branch?.name && !s.blockers.some((/** @type {any} */ b) => b.code === "BRANCH") ? h("div", { class: "mv-where" }, newBranchWords(s.branch)) : null,
      h("div", { class: "mo-cols" }, rows(comes ? "Comes" : "Goes", w.goes), rows(comes ? `Stays on ${comes.name}` : "Stays here", w.stays)),
      w.both
        ? h("div", { class: "mo-folders" }, h("div", { class: "chg-sect" }, w.both.head),
            h("div", { class: "chg-block" }, ...w.both.files.map((f) => h("div", { class: "mo-line bb-line" }, h("b", {}, f.name), h("span", {}, f.sub)))),
            w.both.more ? h("p", { class: "mo-sub" }, `and ${w.both.more.toLocaleString()} more`) : null)
        : null,
      turnsWords(l.move) ? h("p", { class: "mo-note" }, turnsWords(l.move)) : null,
      commitWords(l.move) ? h("p", { class: "mo-note" }, commitWords(l.move)) : null,
      unsent("missed", `Left out, and not made again ${there}`),
      unsent("ignored", "Left out, as git ignores it", w.ignoredMore),
      unsent("made", `Left out, as they are made again ${there}`),
      w.foldersMore ? h("p", { class: "mo-sub" }, `and ${w.foldersMore.toLocaleString()} more left out`) : null,
      starts && s.leaving.summary ? tick(l.summary, starts, "", (on) => void (l.summary = on)) : starts ? h("p", { class: "mo-sub" }, starts) : null,
      ...said,
    ].filter(Boolean));
  }

  /** @param {string} id */
  function pick(id) {
    if (id === picked || lookOf()?.pressing) return;
    picked = id;
    const had = looks.get(id);
    if (had) return draw();
    const l = moveLook({
      chat: chat.id, machine: id, comes: !!comes, branch, calls, newTransfer,
      paint: () => void (l === lookOf() && draw()),
      onGoing: (move) => {
        looks.delete(id);
        d.close(true);
        onGoing(move);
      },
    });
    looks.set(id, l);
    void l.look();
  }

  const off = hear((msg) => {
    for (const l of [...looks.values()]) l.heard(msg);
  });

  /** The one that suits the chat best is said so, and picked where the person picked none. @param {boolean} all  every machine answered, or was waited for */
  const weigh = (all) => {
    const best = bestOf([...machines.values()].flatMap((m) => (m.place ? [m.place] : [])), chat.model);
    for (const [id, m] of machines) m.best.hidden = !all || machines.size < 2 || id !== best?.id;
    if (all && best && !picked && !first) pick(best.id);
    if (all && !best && [...machines.values()].every((m) => m.place)) say(machines.size > 1 ? "No machine can take this chat now." : "");
  };
  /** @param {string} id @param {any} place */
  const answered = (id, place) => {
    const m = machines.get(id);
    if (!m || gone) return;
    m.place = place;
    m.why.textContent = placeWords(place, chat.model);
    m.input.disabled = !open(place);
    m.row.classList.toggle("is-off", !open(place));
    const left = [...machines.values()].some((x) => !x.place);
    if (id === first && !picked) {
      if (open(place)) pick(id);
      else say(`${m.name} cannot take this chat now: pick another machine.`, "err");
    }
    weigh(!left);
    if (left && open(place)) soon ??= setTimeout(() => weigh(true), pickAfterMs);
  };
  /** A machine's row in the list. @param {{ id: string, name: string }} m */
  const listed = ({ id, name }) => {
    const input = /** @type {HTMLInputElement} */ (h("input", { type: "radio", name: "move-on" }));
    input.disabled = true;
    input.addEventListener("change", () => pick(id));
    const why = h("span", { class: "mo-sub" }, "Asking it…");
    const best = h("span", { class: "zc-badge success", hidden: true }, "Recommended");
    const row = h("label", { class: "mo-machine is-off" }, input, h("b", {}, name), best, why);
    machines.set(id, { name, place: null, row, input, why, best });
    return row;
  };
  void (async () => {
    if (comes) {
      listed(comes);
      list.hidden = true;
      return pick(comes.id);
    }
    say("Looking for your machines…", "wait");
    /** @type {{ id: string, name: string }[]} */
    let all;
    try {
      all = await calls.places();
    } catch (e) {
      return say(String(/** @type {any} */ (e)?.message || e), "err");
    }
    if (gone) return;
    say("");
    if (!all.length) {
      list.replaceChildren(h("p", {}, "No other machine is paired with this one yet."), button({ label: "Pair a machine…", size: "sm", variant: "outline", onClick: () => {
        d.close();
        onPair();
      } }));
      return;
    }
    for (const m of all) list.append(listed(m));
    if (first && !machines.has(first)) say("That machine is not paired with this one any more: pick another.", "err");
    for (const { id, name } of all) {
      const none = (/** @type {string} */ words) => ({ id, name, answers: false, words });
      void calls.place(id).then((p) => answered(id, p ?? none("It does not answer")), (e) => answered(id, none(String(e?.message || e))));
    }
  })();
  draw();
  return d;
}
