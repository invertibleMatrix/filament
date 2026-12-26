// @ts-check
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { HARNESS_SHEETS } from "./helpers/page-source.js";

const html = `<!doctype html><html lang="en" class="theme-zai-dark"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
${HARNESS_SHEETS}
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/harness/views/views.css">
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
    assert.equal(await page(`[...card.el.querySelectorAll(".btw-row button")].every(b => b.scrollWidth <= b.clientWidth + 1)`), true, "each action label fits its own button");
    await page("document.querySelector('.btw-body').focus()");
    await press("Escape");
    assert.equal(await page("!!document.querySelector('.btw-body')"), false);
    await page("click('btw'); click('Quote')");
    assert.equal(await page("document.querySelector('textarea').value"), "> **Two**\n> lines\n\n");
    assert.deepEqual(await page("acts"), []);
    await page("click('Ask another'); click('Open in Agents')");
    assert.deepEqual(await page("acts"), ["ask", "btw:1"]);
    assert.equal(await page("card.paint(null); card.el.textContent"), "");
  });
  test("quoting a long answer keeps Send in the window", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
    await page(`(async () => {
      const { createComposer } = await import("/ui/harness/composer/composer.js");
      const { sideQuestionCard } = await import("/ui/harness/views/side-question.js");
      document.body.innerHTML = '<div class="frame"><div style="height:80px;flex:none"></div><div class="transcript"></div><div class="dock"></div></div>';
      const c = createComposer(document.querySelector(".dock"), { onSend() {}, onStop() {}, getChat: () => chat });
      const answer = sideQuestionCard({ quote: text => c.add(text), focus: () => c.focus() });
      c.asks.append(answer.el);
      chat.side.questions[0].answer.text = "A long answer with many lines. ".repeat(90);
      answer.paint(chat);
      [...answer.el.querySelectorAll("button")].find(b => b.textContent === "Quote in message").click();
      await new Promise(requestAnimationFrame);
    })()`);
    assert.match(await page("document.querySelector('.composer-input').textContent"), /A long answer/);
    assert.equal(await page(`(() => {
      const send = document.querySelector(".send").getBoundingClientRect();
      return send.height > 0 && send.bottom <= innerHeight && send.right <= innerWidth;
    })()`), true);
  });
});
