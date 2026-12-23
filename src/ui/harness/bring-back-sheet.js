// @ts-check
// Bring back changes, its sheet: what changed in the project on the machine its chat is on, read and fetched beside the
// one here as the sheet opens; the files both changed, each with what the person says of it; the others, listed; and one
// press that puts them in place. Nothing here is changed before it. Closed, what was fetched goes; closed while the files
// are put, that goes on, and the chat's bar says how it ended.
import { h } from "../lib/dom.js";
import { icon } from "./lib/icons.js";
import { keepingFocus } from "./lib/keep-focus.js";
import { button, collapsible, dialog } from "./lib/ui.js";
import { sizeWords } from "./lib/labels.js";
import { bothWords, bringWords, bringingWords, broughtWords, choicesOf, leftWords, nameOf } from "./lib/bring-back.js";

/**
 * @param {{ transfer: string, machine: { id: string, name: string }, since: string, folder: string, calls: import("./lib/bring-back.js").BringCalls, newBring: () => string,
 *   hear: (fn: (msg: any) => void) => () => void, onDone: (said: string) => void }} o
 *   `since`: when the chat went there, in words; `folder`: the project here; `hear`: the events feed while the sheet is
 *   open (lib/bus.js `onBus`); `onDone`: they are in place, in words
 */
export function bringBackSheet({ transfer, machine, since, folder, calls, newBring, hear, onDone }) {
  let bring = "";
  /** The bring as the server says it. @type {any} */
  let b = null;
  /** The lists read so far, by which they are. @type {Map<string, { files: any[], next: string }>} */
  const lists = new Map();
  /** Which of them the person opened. @type {Set<string>} */
  const open = new Set();
  let words = "";
  let pressing = false;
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
    goBtn.disabled = !read || pressing || !(read.takes || b.sheet.plan.open.keep);
    goBtn.setAttribute("aria-busy", pressing || b?.state === "putting" ? "true" : "false");
    const failed = words || (b?.error ? String(b.error.words) : "");
    if (failed) {
      say(failed, "err");
      if (!read) what.replaceChildren(button({ label: "Try again", size: "sm", variant: "outline", onClick: () => void (b?.state === "putting" ? go() : look()) }));
      return;
    }
    if (!read) return say(b ? bringingWords(b) : `Asking ${machine.name}…`, "wait");
    keepingFocus(what, () => what.replaceChildren(...sheet(read)));
    say(read.none ? `Nothing changed in the project on ${machine.name} since it was last brought back or went there.` : read.said);
  }

  /** @param {any} f  one file as a page lists it */
  const sizes = (f) => [f.there ? `${sizeWords(f.there.size)} there` : "", f.here ? `${sizeWords(f.here.size)} here` : ""].filter(Boolean).join(" · ");
  /** One of the lists, a page at a time. @param {string} of @param {(f: any) => HTMLElement} row */
  const listed = (of, row) => {
    const l = lists.get(of);
    if (!l) return [h("p", { class: "mo-sub" }, "Reading the list…")];
    return [...l.files.map(row), ...(l.next ? [button({ label: "Show more", size: "sm", variant: "outline", onClick: () => void more(of) })] : [])];
  };

  /** @param {ReturnType<typeof bringWords>} w @returns {HTMLElement[]} */
  function sheet(w) {
    const all = (/** @type {string} */ label, /** @type {string} */ act) => button({ label, size: "sm", variant: "outline", disabled: pressing, writes: true, onClick: () => void choose({ act }) });
    /** A file both changed, and what the person says of it. @param {any} f */
    const asks = (f) => {
      const pick = /** @type {HTMLSelectElement} */ (h("select", { class: "zc-input bb-pick", "aria-label": `Which ${nameOf(f.path)} stays` },
        ...choicesOf(f, machine.name).map((c) => h("option", { value: c.act, ...(c.act === f.act ? { selected: "" } : {}) }, c.label))));
      pick.value = f.act;
      pick.disabled = pressing;
      pick.addEventListener("change", () => void choose({ path: f.path, act: pick.value }));
      return h("div", { class: "mo-line bb-line" }, h("div", { class: "bb-name" }, h("b", {}, nameOf(f.path)), h("span", {}, [bothWords(f, machine.name), sizes(f), f.meta && f.why === "both" ? "its .meta file with it" : ""].filter(Boolean).join(" · "))), pick);
    };
    return /** @type {HTMLElement[]} */ ([
      w.both
        ? h("section", {}, h("div", { class: "bb-head" }, h("div", { class: "chg-sect" }, `Changed on both: which one stays?`), all(`Take all ${machine.name}'s`, "take"), all("Keep all here", "keep")),
            h("div", { class: "chg-block bb-list" }, ...listed("open", asks)))
        : null,
      ...w.parts.map((p) => {
        const c = collapsible(h("span", {}, `${p.head} (${p.n.toLocaleString()})`), h("div", { class: "bb-list" }, ...listed(p.of, (f) => h("div", { class: "mo-line bb-line" }, h("div", { class: "bb-name" }, h("b", {}, nameOf(f.path)), h("span", {}, sizes(f)))))), { open: open.has(p.of) });
        c.el.addEventListener("click", () => {
          if (!c.open) return void open.delete(p.of);
          open.add(p.of);
          if (!lists.has(p.of)) void more(p.of);
        });
        return h("div", { class: "chg-block bb-part" }, c.el);
      }),
      ...w.notes.map((n) => h("p", { class: "mo-note" }, n)),
      w.left.length ? h("p", { class: "mo-note is-err" }, "These cannot be put here:") : null,
      ...w.left.map((l) => h("p", { class: "mo-note is-err" }, l)),
    ].filter(Boolean));
  }

  /** The next page of a list. @param {string} of */
  async function more(of) {
    const at = bring;
    const had = lists.get(of);
    try {
      const page = await calls.files(transfer, { bring, of, after: had?.next ?? "" });
      if (at !== bring) return;
      lists.set(of, { files: [...(had?.files ?? []), ...page.files], next: page.next });
    } catch (e) {
      words = String(/** @type {any} */ (e)?.message || e);
    }
    draw();
  }
  /** What the person says of a file both changed, or of all. @param {{ path?: string, act: string }} o */
  async function choose(o) {
    pressing = true;
    draw();
    try {
      heard(await calls.choose(transfer, { bring, ...o }));
      const l = lists.get("open");
      // One by one what they said stands where they said it; all at once, the list is read anew: not each can be merged.
      if (o.path) for (const f of l?.files ?? []) if (f.path === o.path) f.act = o.act;
      if (!o.path) for (const f of l?.files ?? []) f.act = o.act;
    } catch (e) {
      words = String(/** @type {any} */ (e)?.message || e);
    }
    pressing = false;
    draw();
  }

  /** The server's word on it. @param {{ now: any, last: any }} s */
  function heard({ now, last }) {
    if (gone) return;
    const mine = [now, last].find((x) => x?.bring === bring);
    if (!mine) return;
    const was = b?.state;
    b = { ...mine, sheet: mine.sheet ?? b?.sheet };
    if (b.state === "done") {
      if (!b.outcome.left.length) return d.close(true), onDone(broughtWords(b));
      // What could not be put is named before the sheet goes.
      goBtn.hidden = true;
      what.replaceChildren(...b.outcome.left.map((/** @type {any} */ f) => h("p", { class: "mo-note is-err" }, leftWords(f))));
      return say(`${broughtWords(b)}. These stay as they are here, and are listed again next time.`);
    }
    if (b.state === "asked" && was !== "asked" && b.sheet && Object.keys(b.sheet.plan.open).length) void more("open");
    draw();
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
    if (pressing || !b) return;
    pressing = true;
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
