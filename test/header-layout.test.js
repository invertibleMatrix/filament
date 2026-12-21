// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
<link rel="stylesheet" href="/ui/harness.css">
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/harness/views/views.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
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
