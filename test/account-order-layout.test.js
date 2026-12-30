// @ts-check
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";
import { HARNESS_SHEETS } from "./helpers/page-source.js";

const PAGE = `<!doctype html><html data-motion="off"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
${HARNESS_SHEETS}
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/lib/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/library/library.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
<link rel="stylesheet" href="/ui/harness/parts.css">
<link rel="stylesheet" href="/ui/harness/fallback.css">
<body class="harness"><script>
  const originalFetch = window.fetch;
  const frame = () => new Promise(requestAnimationFrame);
  async function response(data) {
    await frame();
    await frame();
    return Response.json(data);
  }
  window.fetch = (url, options) => String(url).endsWith("/account-priorities/codex/preview")
    ? response({ chosen: { upstream: "work" }, current: "home", backup: "home", rows: [] })
    : String(url).endsWith("/fallback-order") ? response({ order: { rows: ["home", "work"].map(upstream => ({ upstream, model: null })) }, rows: window.payments || [] })
    : String(url).endsWith("/fallback-order/chats") ? response({ alone: 0 })
    : String(url).endsWith("/models?all=1") ? response({ models: [] }) : originalFetch(url, options);
</script><script type="module">
  import { createModelSelect } from "/ui/harness/composer/model.js";
  async function settled(ready, what) {
    const deadline = performance.now() + 5000;
    do {
      await frame();
      if (ready()) return;
    } while (performance.now() < deadline);
    throw new Error("Still waiting for " + what);
  }
  let automatic;
  const picker = createModelSelect({
    accountChoice: () => ({ model: "codex/gpt-test", upstream: "home", onOrder: !!automatic, automatic, save: async () => true }),
  });
  document.body.append(picker.el);
  picker.setModels([{ id: "codex/gpt-test", upstream: "home" }]);
  picker.set("codex/gpt-test");
  const rows = ["home", "work"].map(upstream => ({
    upstream, added: true, agent: "codex", agentName: "Codex", label: upstream.padEnd(40, "W"),
    priority: { policy: { order: ["home", "work"] }, askHandoff: true },
  }));
  const inSheet = (sel) => document.querySelector(".fb-sheet " + sel);
  const say = (root, words) => [...root.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(words));
  const openSheet = async () => {
    document.querySelectorAll(".zc-toast").forEach(el => el.remove());
    picker.open();
    document.querySelector(".mp-edit-order").click();
    await settled(() => inSheet(".fb-row") && !inSheet("[inert]"), "the order");
    return document.querySelector(".fb-sheet");
  };
  window.paid = async () => {
    const preview = window.fetch;
    const writes = [];
    const until = Date.now() - 900_000;
    const paymentRows = (active) => rows.map((r) => ({
      ...r, account: { identity: { email: "work@example.com" }, windows: [] },
      priority: { ...r.priority, payment: r.upstream === "work"
        ? { billing: "metered", review: active ? null : "work-review", until: active ? until : null, remainingMs: active ? 3_600_000 : null }
        : { billing: "plan" } },
    }));
    window.fetch = (url, o) => {
      if (!String(url).endsWith("/agent-accounts/work/payment")) return preview(url, o);
      writes.push([o.method, o.body ? JSON.parse(o.body) : null]);
      return response({ payment: paymentRows(o.method === "POST")[1].priority.payment });
    };
    window.payments = paymentRows(false).map(r => ({ upstream: r.upstream, model: null, payment: r.priority.payment }));
    picker.setAccounts(paymentRows(false));
    await openSheet();
    const choice = () => inSheet(".fb-paid .pt-seg [aria-checked=true]").textContent;
    const free = () => settled(() => !inSheet("[inert]") && !document.querySelector(".acl-consent"), "the payment decision");
    const allow = () => { const b = say(inSheet(".fb-paid"), "Allow"); b.focus(); b.click(); };
    allow();
    await settled(() => document.querySelector(".acl-consent"), "the question");
    const confirm = document.querySelector(".acl-consent");
    const fits = confirm.scrollWidth <= confirm.clientWidth + 1 && confirm.getBoundingClientRect().bottom <= innerHeight;
    say(confirm, "Not now").click();
    await free();
    const cancelled = writes.length === 0 && choice() === "Ask me" && document.activeElement?.textContent === "Allow for 1 hour";
    allow();
    await settled(() => document.querySelector(".acl-consent"), "the question again");
    say(document.querySelector(".acl-consent"), "Allow for 1 hour").click();
    await settled(() => choice().startsWith("Allowed"), "the approval");
    await free();
    const active = /^Allowed · (59|60) min left$|^Allowed · 1 h/.test(choice()) && inSheet(".fb-paid").textContent.includes("Allowed until");
    picker.setAccounts(paymentRows(false));
    await frame();
    const expired = choice() === "Ask me" && !inSheet(".fb-paid").textContent.includes("Allowed until");
    picker.setAccounts(paymentRows(true));
    await frame();
    const ask = say(inSheet(".fb-paid"), "Ask me");
    ask.focus();
    ask.click();
    await settled(() => writes.length === 2 && choice() === "Ask me", "the approval taken back");
    await free();
    const restored = document.activeElement?.textContent === "Ask me";
    document.querySelector(".zc-dialog-x").click();
    window.fetch = preview;
    window.payments = null;
    return { fits, cancelled, active, expired, restored, writes };
  };
  window.meters = async (pin = false) => {
    const plans = rows.map((r, i) => ({
      ...r, account: { identity: { email: "sample@example.com" }, fullest: i ? null : "short",
        windows: i ? [] : [{ id: "short", label: "5-hour", state: "warning", usedPercent: 86, resetsAt: Date.now() + 600000 }] },
      priority: { ...r.priority, payment: { billing: i ? "metered" : "plan" } },
    }));
    picker.setAccounts(plans);
    let sheet;
    if (pin) {
      picker.open();
      document.querySelector(".mp-account").click();
      await settled(() => document.querySelector(".fb-pins [role=radio]"), "the choices of the chat");
      say(document.querySelector(".fb-pinmenu"), "Edit orders and presets…").click();
      await settled(() => inSheet(".fb-row") && !inSheet("[inert]"), "the order");
      sheet = document.querySelector(".fb-sheet");
    } else sheet = await openSheet();
    const entries = [...sheet.querySelectorAll(".fb-row")];
    const bar = entries[0].querySelector("[role=meter]");
    const measured = {
      fits: [sheet, sheet.querySelector(".fb-scroll")].every(el => el.scrollWidth <= el.clientWidth + 1),
      tiles: entries.filter(el => el.querySelector(".pt-tile svg")).length,
      bills: entries.map(el => el.querySelector(".fb-bill")?.textContent),
      used: bar?.getAttribute("aria-valuenow"),
      warning: !!bar?.matches(".is-high"),
      reset: /resets/.test(entries[0].textContent),
      noMeter: !entries[1].querySelector("[role=meter]"),
      columns: entries.every(el => {
        const bounds = cls => el.querySelector(cls).getBoundingClientRect();
        return bounds(".fb-who").right <= bounds(".fb-use").left && bounds(".fb-use").right <= bounds(".fb-carry").left && bounds(".fb-carry").right <= bounds(".fb-bill").left;
      }),
    };
    plans[0].account.windows[0].usedPercent = 0;
    picker.setAccounts(plans);
    await frame();
    measured.updated = sheet.querySelector("[role=meter]")?.getAttribute("aria-valuenow");
    document.querySelector(".zc-dialog-x").click();
    return measured;
  };
  window.mobileOrder = async () => {
    const call = window.fetch;
    const writes = [];
    let order = { rows: rows.map(({ upstream }) => ({ upstream, model: null })) };
    window.fetch = (url, options) => {
      if (!String(url).endsWith("/fallback-order")) return call(url, options);
      if (options?.method === "PUT") {
        order = JSON.parse(options.body).order;
        writes.push(order.rows.map(row => row.upstream));
      }
      return response({ order });
    };
    picker.setAccounts(rows);
    const sheet = await openSheet();
    const actions = () => [...sheet.querySelectorAll(".fb-acts")].filter(el => el.offsetWidth);
    const tap = el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      document.elementFromPoint(x + width / 2, y + height / 2).click();
    };
    const expand = index => tap(sheet.querySelectorAll(".fb-row")[index].querySelector(".fb-short"));
    const bottom = sheet.getBoundingClientRect().bottom === innerHeight;
    const compact = !actions().length && !sheet.querySelector(".fb-grip").offsetWidth;
    expand(1);
    const labels = actions()[0]?.innerText.trim().split(/\\s+/).join(" ");
    expand(0);
    const single = actions().length === 1 && !writes.length;
    if (single) {
      tap(actions()[0].querySelectorAll("button")[1]);
      await settled(() => writes.length && !inSheet("[inert]"), "move down");
    }
    const moved = actions()[0]?.closest(".fb-row") === sheet.querySelectorAll(".fb-row")[1];
    const fits = sheet.scrollWidth <= sheet.clientWidth && [...sheet.querySelectorAll(".fb-row, .fb-foot")].every(el => el.scrollWidth <= el.clientWidth + 1);
    sheet.querySelector(".zc-dialog-x").click();
    window.fetch = call;
    return { bottom, compact, labels, single, writes, moved, fits };
  };
  window.keyboardOrder = async () => {
    const call = window.fetch;
    let order = { rows: rows.map(({ upstream }) => ({ upstream, model: null })) };
    window.fetch = (url, options) => {
      if (!String(url).endsWith("/fallback-order")) return call(url, options);
      if (options?.method === "PUT") order = JSON.parse(options.body).order;
      return response({ order });
    };
    picker.setAccounts(rows);
    await openSheet();
    inSheet(".fb-row").focus();
    const said = [];
    for (const key of [" ", "ArrowDown", " "]) {
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await settled(() => !inSheet("[inert]"), "the key's change");
      picker.setAccounts(rows);
      for (let i = 0; i < 8; i++) await frame();
      said.push(document.activeElement.getAttribute("aria-label")?.replace(/W+/g, ""));
    }
    document.querySelector(".zc-dialog-x").click();
    window.fetch = call;
    return { said, rows: order.rows.map(r => r.upstream) };
  };
  window.measure = async (theme, active) => {
    automatic = active ? "codex" : null;
    document.documentElement.className = theme;
    picker.setAccounts([]);
    picker.open();
    picker.setAccounts(rows);
    const note = () => document.querySelector(".mp-foot-note")?.textContent || "";
    await settled(() => document.querySelector(".mp-account") && (!active || note().includes("next turn on")), "the account preview");
    await document.fonts.ready;
    const menu = document.querySelector(".is-model-picker").getBoundingClientRect(), chipAt = picker.el.getBoundingClientRect();
    const placed = menu.bottom <= innerHeight && menu.top >= 0 && (menu.top >= chipAt.bottom || menu.bottom <= chipAt.top);
    const button = document.querySelector(".mp-account");
    const fits = el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1 &&
      el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0;
    const pickerFits = [button.parentElement, document.querySelector(".mp-foot-note"), document.querySelector(".mp-edit-order")].every(fits)
      && (button.getBoundingClientRect().right <= document.querySelector(".mp-edit-order").getBoundingClientRect().left || button.getBoundingClientRect().bottom <= document.querySelector(".mp-edit-order").getBoundingClientRect().top);
    const chip = button.textContent, said = note();
    document.querySelector(".mp-edit-order").click();
    await settled(() => inSheet(".fb-row") && !inSheet("[inert]"), "the order");
    const names = [...document.querySelectorAll(".fb-sheet .fb-who")];
    const sheetFits = names.length === 2 && names.every(fits);
    document.querySelector(".zc-dialog-x").click();
    return { placed, pickerFits, sheetFits, chip, said, scheme: getComputedStyle(document.documentElement).colorScheme };
  };
</script>`;

describe("account order layout", { skip: chromeSkip }, () => {
  const { page, send } = chromePage(PAGE, "typeof window.measure === 'function'");
  test("payment in the picker requires a decision and follows expiry while open", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await page("paid()"), {
      fits: true, cancelled: true, active: true, expired: true, restored: true,
      writes: [["POST", { billing: "metered", review: "work-review", durationMs: 3_600_000, uncapped: true }], ["DELETE", null]],
    });
  });
  test("each login shows its reported limit, reset and billing, with no invented usage for a metered connection", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    for (const pin of [true, false]) assert.deepEqual(await page(`meters(${pin})`), {
      fits: true, tiles: 2, bills: ["Included", "Paid"], used: "86", warning: true, reset: true,
      noMeter: true, columns: true, updated: "0",
    });
  });
  // (fails before: yes — the sheet drawn again after each key left the focus on the page)
  test("a row moved with the keyboard keeps the focus through the save and the reads after it", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await page("keyboardOrder()"), {
      said: ["Codex · home, position 1 of 2, picked up", "Codex · home, position 2 of 2, picked up", "Codex · home, position 2 of 2"], rows: ["work", "home"],
    });
  });
  for (const [width, theme] of [[320, "dark"], [390, "light"], [540, "dark"]]) {
    test(`the bottom sheet moves the selected row without dragging at ${width}px`, async () => {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 780, deviceScaleFactor: 1, mobile: false });
      assert.deepEqual(await page("mobileOrder()"), {
        bottom: true, compact: true, labels: "Move up Move down Leave out", single: true, writes: [["work", "home"]], moved: true, fits: true,
      });
    });
    test(`long account names fit in the open picker and the order at ${width}px`, async () => {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
      for (const automatic of [false, true]) {
        const measured = await page(`measure("theme-zai-${theme}", ${automatic})`);
        const { chip, said, ...rest } = measured;
        assert.deepEqual(rest, { placed: true, pickerFits: true, sheetFits: true, scheme: theme });
        assert.match(chip, automatic ? /^Fallback order$/ : /^Only homeW+$/);
        assert.match(said, automatic ? /^homeW+ is out of room · next turn on workW+$/ : /^Stays on Codex · homeW+$/);
      }
    });
  }
});
