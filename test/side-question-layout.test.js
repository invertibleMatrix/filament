// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
<link rel="stylesheet" href="/ui/harness.css">
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/harness/views/side.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
<body class="harness">
<div class="composer"><div class="composer-asks"></div><textarea></textarea></div>
<script type="module">
  import { sideQuestionCard } from "/ui/harness/views/side-question.js";
  const input = document.querySelector("textarea");
  window.acts = [];
  window.card = sideQuestionCard({
    quote: s => input.value += s, ask: () => acts.push("ask"), open: id => acts.push(id), focus: () => input.focus()
  });
  document.querySelector(".composer-asks").append(card.el);
  window.click = word => [...card.el.querySelectorAll("button")].find(b => b.textContent.startsWith(word)).click();
  window.chat = { chainId: "test", side: { questions: [{ id: "btw:1", question: "why".repeat(80), answer: { text: "**Two**\\nlines", model: "alpha", usage: { input: 90, output: 20 } } }] } };
  card.paint(chat);
</script>`;

describe("Side question above the composer in Chrome", { skip: chromeSkip }, () => {
  const { page, send, press } = chromePage(html, "!!document.querySelector('.btw-body')");
  test("Markdown and usage fit, Escape folds, Quote only adds to the draft and Open names the question", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: false });
    assert.equal(await page("document.querySelector('.btw-body b').textContent"), "Two");
    assert.match(await page("card.el.textContent"), /90 in · 20 out/);
    assert.equal(await page("card.el.scrollWidth <= card.el.clientWidth + 1"), true);
    await page("document.querySelector('.btw-body').focus()");
    await press("Escape");
    assert.equal(await page("!!document.querySelector('.btw-body')"), false);
    await page("click('/btw'); click('Quote')");
    assert.equal(await page("document.querySelector('textarea').value"), "> **Two**\n> lines\n\n");
    assert.deepEqual(await page("acts"), []);
    await page("click('Ask another'); click('Open in Agents')");
    assert.deepEqual(await page("acts"), ["ask", "btw:1"]);
    assert.equal(await page("card.paint(null); card.el.textContent"), "");
  });
});
