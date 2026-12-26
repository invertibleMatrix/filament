// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { HARNESS_SHEETS } from "./helpers/page-source.js";

const SHEETS = `<link rel="stylesheet" href="/ui/harness/zc.css">
${HARNESS_SHEETS}
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/harness/views/views.css">
<link rel="stylesheet" href="/ui/harness/panes/panes.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">`;

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
${SHEETS}
<body class="harness">
<script type="module">
  import { createHeader } from "/ui/harness/header.js";
  import { viewTabs } from "/ui/harness/views/tabs.js";
  const noop = () => {};
  const hd = createHeader({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, getChat: () => null, onToast: noop });
  document.body.append(hd.el);
  hd.setChat({ chainId: "t1", cwd: "/work/Mobile application", title: "Review all the project changes" });
  const views = ["Chat", "Plan", "Threads"].map(label => ({ id: label, label, icon: "messagesSquare", kbd: () => "", tip: label }));
  const tabs = viewTabs({ views, value: () => "Chat", onChange: noop });
  hd.viewsSlot.append(tabs.el);
  window.layout = () => {
    const box = sel => document.querySelector(sel).getBoundingClientRect();
    const bar = box(".c-bar"), folder = box(".ws-chip"), title = box(".c-title"), tabs = box(".view-tabs");
    return { title: title.width, below: tabs.top >= title.bottom && tabs.top >= folder.bottom,
      inside: tabs.right <= bar.right && tabs.left >= bar.left && tabs.bottom <= bar.bottom && title.left >= folder.right };
  };
</script>`;

describe("Chat header in Chrome", { skip: chromeSkip }, () => {
  const { page, send } = chromePage(html, "!!window.layout");
  for (const width of [320, 1100]) test(`the folder, title and view tabs fit at ${width}px`, async () => {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 640, deviceScaleFactor: 1, mobile: false });
    const result = await page("layout()");
    assert.equal(result.below, width === 320, JSON.stringify(result));
    assert.ok(result.title > 20 && result.inside, JSON.stringify(result));
  });
});

// The bar with everything it can hold at once, as the owner's own had it (12-26): a long name, another machine, the
// chat's threads, a pane's button out of ⋯ for its work, two columns of panes.
const full = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
${SHEETS}
<body class="harness" style="margin:0"><div class="app-shell" style="display:block"></div>
<script type="module">
  import { createHeader } from "/ui/harness/header.js";
  import { viewTabs } from "/ui/harness/views/tabs.js";
  import { createPaneButtons } from "/ui/harness/panes/pane-buttons.js";
  const noop = () => {};
  window.filamentMachines = { onState: (cb) => (window.machine = cb, noop), open: noop };
  const shell = document.querySelector(".app-shell");
  const hd = createHeader({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, getChat: () => null, onToast: noop, platform: () => "win32" });
  shell.append(hd.el);
  const pane = (id, label, icon, more) => ({ id, label, icon, ...more });
  const panes = [pane("threads", "Threads", "messagesSquare", { byChat: true }), pane("changes", "Changes", "fileText"), pane("terminal", "Terminal", "code"), pane("browser", "Browser", "globe"), pane("plan", "Plan", "listTodo")];
  const host = { panes: () => panes, front: () => [], whereIs: () => "none", toggle: noop, columns: 2, arrange: "grid", place: "auto", shown: true, setOpen: noop, setArrange: noop, setPlace: noop };
  const buttons = createPaneButtons({ host, slot: hd.paneSlot, layoutSlot: hd.layoutSlot, header: hd.el, folded: hd.foldedItems });
  const tab = (id, label, icon) => ({ id, label, icon, kbd: () => "", tip: label });
  const tabs = viewTabs({ views: [tab("chat", "Chat", "messageSquare"), tab("side", "Agents", "users"), tab("plan", "Plan", "listTodo")], value: () => "chat", onChange: noop });
  hd.viewsSlot.append(tabs.el);
  tabs.badge("plan", { text: "79/120", words: "79 of 120 done" });
  hd.setChat({ chainId: "t1", cwd: "/work/ShaderBall project" });
  hd.titleEl.textContent = "Work moves freely between the machines I have at home";
  hd.setThreads({ from: { id: "lead", title: "Ship remote access version two" }, started: [{ id: "a", title: "A", of: "" }, { id: "b", title: "B", of: "" }], archived: [] });
  buttons.shows("threads", true, 2);
  hd.threadsCounted(true);
  buttons.works("plan", "2 tasks under way");
  buttons.works("browser", "The agent is on a page");
  window.machine({ shown: true, status: "online", name: "MAK's MacBook Pro", icon: "laptop", color: "teal", waiting: 2 });
  window.dock = (w) => { shell.classList.toggle("panes-docked", !!w); if (w) shell.style.setProperty("--pane-w", w + "px"); };
  const frames = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 30))));
  window.look = async () => {
    await frames();
    const bar = document.querySelector(".c-bar");
    const box = (e) => e.getBoundingClientRect();
    const seen = [...bar.querySelectorAll("button, .ws-chip, .c-title-btn, .pbtn-n, .view-badge, .mc-count")].filter((e) => box(e).width > 0 && getComputedStyle(e).display !== "none");
    const cut = [];
    for (const e of seen) {
      const half = e.closest(".c-left, .c-right");
      if (half && (box(e).right > box(half).right + 1 || box(e).left < box(half).left - 1)) cut.push(e.className + " " + e.textContent.trim());
    }
    const inRow = [...document.querySelectorAll(".c-left > *, .c-right > *")].filter((e) => box(e).width > 0).sort((a, b) => box(a).left - box(b).left);
    for (let i = 1; i < inRow.length; i++) if (box(inRow[i]).left + 1 < box(inRow[i - 1]).right) cut.push("over: " + inRow[i - 1].className + " / " + inRow[i].className);
    return { cut, title: box(document.querySelector(".c-title")).width, folds: [...bar.classList].filter((c) => c.startsWith("fold-")).map((c) => c.slice(5)), more: hd.foldedItems().map((i) => i.label), over: bar.scrollWidth > bar.clientWidth + 1 };
  };
  // The left bar's top row, which takes the crumb while that bar shows.
  const side = document.createElement("div");
  side.className = "sess-top-crumb";
  shell.append(side);
  window.sideRow = async (w, title) => {
    side.style.width = w + "px";
    hd.titleEl.textContent = title;
    hd.crumbIn(w ? side : null);
    await frames();
    const name = document.querySelector(".c-title");
    return { whole: name.clientWidth + 1 >= name.scrollWidth, project: document.querySelector(".ws-leaf").getBoundingClientRect().width > 0 };
  };
  window.ready = true;
</script>`;

describe("the top bar with all it can hold, in Chrome", { skip: chromeSkip }, () => {
  const { page, send } = chromePage(full, "!!window.ready");
  /** @param {number} width @param {number} docked */
  const at = async (width, docked) => {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 400, deviceScaleFactor: 1, mobile: false });
    await page(`dock(${docked})`);
    return /** @type {{ cut: string[], title: number, folds: string[], more: string[], over: boolean }} */ (await page("look()"));
  };

  // (fails before: yes — the words went at widths written down for two pane buttons: at 1280 px beside the threads' and
  // the plan's buttons and a machine's name, Open in and Help stood past the bar's edge, cut off with nothing in ⋯)
  test("nothing is cut off at an edge or laid over another, at any width; the chat's name keeps its room", async () => {
    for (const [width, docked] of [[1700, 0], [1500, 0], [1280, 0], [1100, 0], [980, 0], [860, 0], [760, 0], [680, 0], [1700, 560], [1500, 480], [1280, 420], [1100, 360], [1000, 280]]) {
      const r = await at(width, docked);
      assert.deepEqual(r.cut, [], `${width}px, panes ${docked || "not docked"}: ${JSON.stringify(r)}`);
      assert.equal(r.over, false, `${width}px`);
      assert.ok(r.title >= 100, `${width}px, panes ${docked}: the title ${r.title} px, ${r.folds}`);
    }
  });

  test("it gives way in its order — Help and Open in into ⋯ first —, and takes it all back as the room comes", async () => {
    const wide = await at(2200, 0);
    assert.deepEqual([wide.folds, wide.more], [[], []], "room for all: nothing gives way");
    const mid = await at(1100, 0);
    assert.deepEqual(mid.more, ["Open in", "Help"], "what gave way is in ⋯");
    assert.ok(mid.folds.includes("names") === false || mid.folds.includes("help"), "no name goes before Help does");
    assert.deepEqual((await at(2200, 0)).folds, [], "and comes back");
    // Beside docked panes each half has its own room: a narrow pane takes nothing from the chat's side.
    const docked = await at(2200, 340);
    assert.ok(docked.folds.includes("names") && !docked.folds.includes("tabs") && !docked.folds.includes("linked"), String(docked.folds));
  });

  // (fails before: yes — the owner's top bar of 12-26, at the left bar's usual width: "crab-…  ›  Arena l…", both cut)
  test("in the left bar's row the project's name gives way whole before the chat's is cut, and comes back", async () => {
    await at(1700, 0);
    assert.deepEqual(await page(`sideRow(300, "Arena lights")`), { whole: true, project: true }, "room for both");
    assert.deepEqual(await page(`sideRow(175, "Arena lights")`), { whole: true, project: false });
    assert.deepEqual(await page(`sideRow(300, "Arena lights")`), { whole: true, project: true });
    // Another chat's longer name in the same row, no part of it a pixel wider: fitted all the same.
    assert.deepEqual(await page(`sideRow(175, "New")`), { whole: true, project: true });
    await page(`sideRow(175, "Arena lights")`);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(await page(`sideRow(175, "Arena lights")`), { whole: true, project: false });
    assert.deepEqual(await page(`sideRow(0, "Arena lights")`), { whole: true, project: true }, "back in the header, whose own room it goes by");
  });

  test("a thread's own chip says the way up alone while the Threads button counts them", async () => {
    await at(1700, 0);
    assert.equal(await page(`document.querySelector(".c-thread-words").textContent`), "Thread of Ship remote access version two");
    assert.equal(await page(`document.querySelector('.pbtn[data-pane="threads"]').textContent`), "Threads2");
  });
});
