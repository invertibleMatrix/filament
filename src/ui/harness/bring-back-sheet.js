// @ts-check
// Bring back changes, its sheet: what changed in the project on the machine its chat is on, read and fetched beside the
// one here as the sheet opens; the files both changed, each with what the person says of it; the others, listed; and one
// press that puts them in place. Nothing here is changed before it. Closed, what was fetched goes; closed while the files
// are put, that goes on, and the chat's bar says how it ended.
import { h, morphChildren } from "../lib/dom.js";
import { icon } from "./lib/icons.js";
import { button, collapsible, dialog } from "./lib/ui.js";
import { sizeWords } from "./lib/labels.js";
import { bothWords, bringWords, bringingWords, broughtWords, choicesOf, leftWords, nameOf, sizesOf } from "./lib/bring-back.js";

/**
 * @param {{ transfer: string, machine: { id: string, name: string }, since: string, folder: string, calls: import("./lib/bring-back.js").BringCalls, newBring: () => string,
 *   clock: (at: number) => string, hear: (fn: (msg: any) => void) => () => void, onDone: (said: string) => void }} o
 *   `since`: when the chat went there, in words; `folder`: the project here; `hear`: the events feed while the sheet is
 *   open (lib/bus.js `onBus`); `onDone`: they are in place, in words
 */
export function bringBackSheet({ transfer, machine, since, folder, calls, newBring, clock, hear, onDone }) {
  let bring = "";
  /** The bring as the server says it. @type {any} */
  let b = null;
  /** The lists read so far, by which they are: `box` stands from draw to draw, so it keeps where it was scrolled to and
   * whether it is open. @type {Map<string, { files: any[], next: string, read: boolean, failed: boolean, asking: boolean, box: HTMLElement, el: HTMLElement }>} */
  const lists = new Map();
  let words = "";
  let pressing = false;
  /** What the person said of the files, sent one after another, and how many are not taken yet. */
  let taken = Promise.resolve();
  let choosing = 0;
  let gone = false;

  const what = h("div", { class: "mo-what" });
  const said = h("div", { class: "mv-said", role: "status" });
  /** @type {any} */
  const d = dialog({
    title: "Bring back changes",
    glyph: h("span", { class: "chg-sheet-glyph", html: icon("laptop") }),
    description: `What changed in the project on ${machine.name} since ${since} comes into ${folder}. The chat stays on ${machine.name}, and what stands here now is kept, so you can take it back.`,
    body: h("div", { class: "chg-sheet mv-sheet" }, what, said),
    wide: true,
    actions: [
      { label: "Cancel", variant: "outline", onClick: () => d.close() },
      { label: "Bring back", onClick: () => void go() },
    ],
    onClose: () => {
      gone = true;
      off();
      if (bring && !["putting", "done"].includes(b?.state)) void calls.cancel(transfer, bring).catch(() => {});
    },
  });
  const goBtn = /** @type {HTMLButtonElement} */ ([...d.el.querySelectorAll(".zc-dialog-foot button")].at(-1));
  const goLabel = h("span", {}, "Bring back");
  goBtn.replaceChildren(h("span", { class: "mv-spin", "aria-hidden": "true", html: icon("loader") }), goLabel);

  /** What it waits on, or what came of it. @param {string} text @param {"" | "wait" | "err"} [as] */
  const say = (text, as = "") => {
    said.classList.toggle("is-waiting", as === "wait");
    said.classList.toggle("is-err", as === "err");
    said.replaceChildren(...(as === "wait" ? [h("span", { class: "mv-wait-spin", "aria-hidden": "true", html: icon("loader") })] : []), h("span", {}, text));
  };

  function draw() {
    if (gone) return;
    const read = b?.state === "asked" ? bringWords(b) : null;
    goLabel.textContent = read?.press ?? "Bring back";
    goBtn.disabled = !read || pressing || choosing > 0 || !(read.takes || b.sheet.plan.open.keep);
    goBtn.setAttribute("aria-busy", pressing || b?.state === "putting" ? "true" : "false");
    const failed = words || (b?.error ? String(b.error.words) : "");
    if (!read) {
      if (!failed && b?.state !== "putting") what.replaceChildren();
      if (!failed) return say(b ? bringingWords(b) : `Asking ${machine.name}…`, "wait");
      what.replaceChildren(button({ label: "Try again", size: "sm", variant: "outline", onClick: () => void (b?.state === "putting" ? go() : look()) }));
      return say(failed, "err");
    }
    morphChildren(what, sheet(read));
    if (failed) return say(failed, "err");
    say(read.none ? `Nothing changed in the project on ${machine.name} since it was last brought back or went there.` : read.said);
  }

  /** One of the lists: made once, its rows drawn as they are read. @param {string} of @param {(box: HTMLElement) => HTMLElement} [around] */
  const list = (of, around = (box) => box) => {
    let l = lists.get(of);
    if (!l) {
      const box = h("div", { class: "bb-list" });
      lists.set(of, (l = { files: [], next: "", read: false, failed: false, asking: false, box, el: around(box) }));
    }
    const press = (/** @type {string} */ label) => button({ label, size: "sm", variant: "outline", onClick: () => void page(of) });
    morphChildren(l.box, l.read ? [...l.files.map(of === "open" ? asks : row), l.next ? press("Show more") : null] : [l.failed ? press("Read the list again") : h("p", { class: "mo-sub" }, "Reading the list…")]);
    return l.el;
  };
  /** A file nobody has to say anything of. @param {any} f */
  const row = (f) => h("div", { class: "mo-line bb-line", "data-key": f.path }, h("b", { class: "bb-name" }, nameOf(f.path)), h("span", {}, sizeWords((f.there ?? f.here).size)));
  /** A file both changed, and what the person says of it. @param {any} f */
  const asks = (f) => {
    const pick = /** @type {HTMLSelectElement} */ (h("select", { class: "zc-input bb-pick", "aria-label": `Which ${nameOf(f.path)} stays`, disabled: pressing ? "" : null, onchange: (/** @type {any} */ e) => void choose({ path: f.path, act: e.currentTarget.value }) },
      choicesOf(f, machine.name).map((c) => h("option", { value: c.act }, c.label))));
    pick.value = f.act;
    const what = [bothWords(f, machine.name), f.meta && f.why === "both" ? "its .meta file with it" : ""].filter(Boolean).join(", ");
    return h("div", { class: "mo-line bb-line", "data-key": f.path }, h("div", { class: "bb-name" }, h("b", {}, nameOf(f.path)), h("span", {}, what), h("span", {}, sizesOf(f, machine.name, clock))), pick);
  };

  /** @param {ReturnType<typeof bringWords>} w @returns {HTMLElement[]} */
  function sheet(w) {
    const all = (/** @type {string} */ label, /** @type {string} */ act) => button({ label, size: "sm", variant: "outline", disabled: pressing, writes: true, onClick: () => void choose({ act }) });
    return /** @type {HTMLElement[]} */ ([
      w.both
        ? h("section", {}, h("div", { class: "bb-head" }, h("div", { class: "chg-sect" }, "Changed on both: which one stays?"), all(`Take all ${machine.name}'s`, "take"), all("Keep all here", "keep")),
            list("open", (box) => h("div", { class: "chg-block" }, box)))
        : null,
      ...w.parts.map((p) =>
        list(p.of, (box) => {
          const c = collapsible(h("span", {}, `${p.head} (${p.n.toLocaleString()})`), box);
          c.el.addEventListener("click", () => c.open && !lists.get(p.of)?.read && void page(p.of));
          return h("div", { class: "chg-block bb-part" }, c.el);
        })),
      ...w.notes.map((n) => h("p", { class: "mo-note" }, n)),
      w.left.length ? h("p", { class: "mo-note is-err" }, "These cannot be put here:") : null,
      ...w.left.map((l) => h("p", { class: "mo-note is-err" }, l)),
    ].filter(Boolean));
  }

  /** The next page of a list. @param {string} of */
  async function page(of) {
    const l = lists.get(of);
    if (!l || l.asking) return;
    words = "";
    l.asking = true;
    try {
      const { files, next } = await calls.files(transfer, { bring, of, after: l.next });
      if (lists.get(of) !== l) return;
      Object.assign(l, { files: l.read ? [...l.files, ...files] : files, next, read: true });
    } catch (e) {
      l.failed = true;
      words = String(/** @type {any} */ (e)?.message || e);
    }
    l.asking = false;
    draw();
  }
  /** What the person says of a file both changed, or of all: shown at once, and once all are heard, what was taken (`sure`). @param {{ path?: string, act: string }} o */
  function choose(o) {
    const l = lists.get("open");
    const of = (l?.files ?? []).filter((f) => !o.path || f.path === o.path);
    for (const f of of) {
      f.sure ??= f.act;
      f.act = o.act;
    }
    words = "";
    choosing++;
    draw();
    const at = bring;
    taken = taken.then(async () => {
      try {
        if (at === bring && !gone) heard(await calls.choose(transfer, { bring, ...o }));
        for (const f of of) f.sure = o.act;
      } catch (e) {
        words = String(/** @type {any} */ (e)?.message || e);
      }
      choosing--;
      if (!choosing) for (const f of l?.files ?? []) f.act = f.sure ?? f.act;
      draw();
      // A draw leaves the one the keyboard is on as it is: what stands is said there too.
      if (l) l.files.forEach((f, i) => {
        const pick = /** @type {any} */ (l.box.children[i])?.querySelector("select");
        if (pick && pick.value !== f.act) pick.value = f.act;
      });
    });
  }

  /** The server's word on it. @param {{ now: any, last: any }} s */
  function heard({ now, last }) {
    if (gone) return;
    const mine = [now, last].find((x) => x?.bring === bring);
    if (!mine) {
      if (!b || ["failed", "done"].includes(b.state)) return; // not heard there yet, or over
      b = null;
      words = now ? "It was opened in another place meanwhile, and goes on there. Try again to look here." : "What was read here is let go of. Read it again.";
      return draw();
    }
    const was = b?.state;
    b = { ...mine, sheet: mine.sheet ?? b?.sheet };
    if (b.state === "done") {
      if (!b.outcome.left.length) return d.close(true), onDone(broughtWords(b));
      // What could not be put is named before the sheet goes.
      goBtn.hidden = true;
      what.replaceChildren(...b.outcome.left.map((/** @type {any} */ f) => h("p", { class: "mo-note is-err" }, leftWords(f))));
      return say(`${broughtWords(b)}. These stay as they are here, and are listed again next time.`);
    }
    draw();
    if (b.state === "asked" && was !== "asked") void page("open");
  }
  const read = () => calls.get(transfer).then(heard, () => {});

  async function look() {
    bring = newBring();
    b = null;
    words = "";
    lists.clear();
    draw();
    try {
      heard(await calls.look({ machine: machine.id, transfer, bring }));
    } catch (e) {
      words = String(/** @type {any} */ (e)?.message || e);
      draw();
    }
  }
  async function go() {
    if (pressing || choosing || !b) return;
    pressing = true;
    words = "";
    draw();
    try {
      heard(await calls.put(transfer, bring));
    } catch (e) {
      words = /** @type {any} */ (e)?.body?.changed ? "" : String(/** @type {any} */ (e)?.message || e);
      if (!words) void look();
    }
    pressing = false;
    if (b?.state !== "done") draw();
  }

  const off = hear((msg) => {
    if (msg?.type === "hello") void read();
    if (msg?.type === "chat-bring" && msg.bring?.of === transfer) heard(msg.bring);
  });
  void look();
  return d;
}
