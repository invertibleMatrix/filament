// @ts-check
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromePage, chromeSkip } from "./helpers/chrome-page.js";

const PAGE = `<!doctype html><html data-motion="off"><meta charset="utf-8">
<link rel="stylesheet" href="/ui/harness/zc.css">
<link rel="stylesheet" href="/ui/harness.css">
<link rel="stylesheet" href="/ui/harness/instruments.css">
<link rel="stylesheet" href="/ui/lib/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/settings/settings.css">
<link rel="stylesheet" href="/ui/harness/library/library.css">
<link rel="stylesheet" href="/ui/harness/aqua.css">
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
    : String(url).endsWith("/fallback-order") ? response({ order: { rows: ["home", "work"].map(upstream => ({ upstream, model: null })) } })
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
    accountChoice: () => ({ model: "codex/gpt-test", onOrder: !!automatic, automatic, save: async () => true }),
  });
  document.body.append(picker.el);
  picker.setModels([{ id: "codex/gpt-test", upstream: "home" }]);
  picker.set("codex/gpt-test");
  const rows = ["home", "work"].map(upstream => ({
    upstream, agent: "codex", agentName: "Codex", label: upstream.padEnd(40, "W"),
    priority: { policy: { order: ["home", "work"] }, askHandoff: true },
  }));
  window.paid = async () => {
    const preview = window.fetch;
    const writes = [];
    const until = Date.now() - 900_000;
    const paymentRows = (active) => rows.map((r) => ({
      ...r, account: { identity: { email: "work@example.com" }, windows: [] },
      priority: { ...r.priority, payment: r.upstream === "work"
        ? { billing: "metered", review: active ? null : "work-review", until: active ? until : null, remainingMs: active ? 900_000 : null }
        : { billing: "plan" } },
    }));
    window.fetch = (url, o) => {
      if (!String(url).endsWith("/agent-accounts/work/payment")) return preview(url, o);
      writes.push([o.method, o.body ? JSON.parse(o.body) : null]);
      return response({ payment: paymentRows(o.method === "POST")[1].priority.payment });
    };
    const paymentReady = () => settled(() => document.querySelector(".fb-panel:not([inert]) .acl-paid"), "the payment decision");
    const action = () => document.querySelector(".acl-paid-action");
    picker.setAccounts(paymentRows(false));
    picker.open();
    document.querySelector(".mp-edit-order").click();
    await settled(action, "the payment button");
    action().focus();
    action().click();
    const confirm = document.querySelector(".acl-consent");
    const fits = confirm.scrollWidth <= confirm.clientWidth + 1 && confirm.getBoundingClientRect().bottom <= innerHeight;
    confirm.querySelector(".zc-dialog-foot button").click();
    await paymentReady();
    const cancelled = writes.length === 0 && document.activeElement === action();
    action().click();
    const before = Date.now();
    document.querySelectorAll(".acl-consent .zc-dialog-foot button")[1].click();
    await paymentReady();
    const localExpiry = [before, Date.now()].map(t => new Date(t + 900_000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    const active = action().textContent === "Revoke" && document.querySelector(".acl-sheet").textContent.includes("Approved until")
      && localExpiry.some(time => action().closest(".acl-paid").textContent.includes(time));
    picker.setAccounts(paymentRows(true));
    picker.setAccounts(paymentRows(false));
    await frame();
    const expired = action().textContent === "Allow paid use…" && !document.querySelector(".acl-sheet").textContent.includes("Approved until");
    picker.setAccounts(paymentRows(true));
    await frame();
    document.querySelector(".acl-return").click();
    await paymentReady();
    action().focus();
    action().click();
    await paymentReady();
    const restored = document.activeElement?.textContent === "Check again";
    document.querySelector(".zc-dialog-x").click();
    window.fetch = preview;
    return { fits, cancelled, active, expired, restored, writes };
  };
  window.meters = async (pin = false) => {
    const plans = rows.map((r, i) => ({
      ...r, account: { identity: { email: "sample@example.com" }, fullest: i ? null : "short",
        windows: i ? [] : [{ id: "short", label: "5-hour", state: "warning", usedPercent: 86, resetsAt: Date.now() + 600000 }] },
      priority: { ...r.priority, payment: { billing: i ? "metered" : "plan" } },
    }));
    picker.setAccounts(plans);
    picker.open();
    document.querySelector(pin ? ".mp-account" : ".mp-edit-order").click();
    if (pin) {
      await settled(() => document.querySelector(".fb-pin"), "pin choice");
      [...document.querySelectorAll(".fb-pins button")].find(b => b.textContent === "Edit fallback order…").click();
    }
    await settled(() => document.querySelector(".acl-rank"), "fallback rows");
    const sheet = document.querySelector(".fb-sheet");
    const entries = [...sheet.querySelectorAll(".acl-rank")];
    const bar = entries[0].querySelector("[role=meter]");
    const measured = {
      fits: [sheet, ...entries].every(el => el.scrollWidth <= el.clientWidth + 1),
      tiles: entries.filter(el => el.querySelector(".now-tile")).length,
      bills: entries.map(el => el.querySelector(".fb-billing")?.textContent),
      used: bar?.getAttribute("aria-valuenow"),
      warning: !!bar?.closest(".is-warn"),
      reset: /resets/.test(entries[0].textContent),
      noMeter: !entries[1].querySelector("[role=meter]"),
      columns: entries.every(el => {
        const bounds = cls => el.querySelector(cls).getBoundingClientRect();
        return bounds(".acl-who").right <= bounds(".fb-usage").left && bounds(".fb-usage").right <= bounds(".fb-carry").left;
      }),
      undoVisible: [...sheet.querySelectorAll("button")].some(b => b.textContent === "Undo" && b.offsetWidth),
    };
    plans[0].account.windows[0].usedPercent = 0;
    picker.setAccounts(plans);
    await frame();
    measured.updated = sheet.querySelector("[role=meter]")?.getAttribute("aria-valuenow");
    const call = window.fetch;
    const fresh = structuredClone(plans);
    fresh[0].account.windows[0].usedPercent = 14;
    window.fetch = (url, options) => String(url).endsWith("/agent-accounts") ? response({ agents: fresh }) : call(url, options);
    [...sheet.querySelectorAll("button")].find(b => b.textContent === "Check again").click();
    await settled(() => !sheet.querySelector("[inert]"), "fresh account readings");
    measured.reloaded = sheet.querySelector("[role=meter]")?.getAttribute("aria-valuenow");
    window.fetch = call;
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
    picker.open();
    document.querySelector(".mp-edit-order").click();
    await settled(() => document.querySelector(".acl-rank"), "mobile order");
    const sheet = document.querySelector(".fb-sheet");
    const actions = () => [...sheet.querySelectorAll(".acl-rank .acl-row-actions")].filter(el => el.offsetWidth);
    const tap = el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      document.elementFromPoint(x + width / 2, y + height / 2).click();
    };
    const expand = index => tap(sheet.querySelectorAll(".acl-rank .acl-name")[index]);
    const bottom = sheet.getBoundingClientRect().bottom === innerHeight;
    const compact = !actions().length && !sheet.querySelector(".acl-grip").offsetWidth;
    expand(1);
    const labels = actions()[0]?.innerText.trim().split(/\\s+/).join(" ");
    expand(0);
    const single = actions().length === 1 && !writes.length;
    if (single) {
      tap(actions()[0].querySelectorAll("button")[1]);
      await settled(() => writes.length && !sheet.querySelector("[inert]"), "move down");
    }
    const moved = actions()[0]?.closest(".acl-rank") === sheet.querySelectorAll(".acl-rank")[1];
    const fits = sheet.scrollWidth <= sheet.clientWidth && sheet.querySelector(".fb-order").scrollWidth <= sheet.querySelector(".fb-order").clientWidth;
    sheet.querySelector(".zc-dialog-x").click();
    window.fetch = call;
    return { bottom, compact, labels, single, writes, moved, fits };
  };
  window.measure = async (theme, active) => {
    automatic = active ? "codex" : null;
    document.documentElement.className = theme;
    picker.setAccounts([]);
    picker.open();
    picker.setAccounts(rows);
    await settled(() => {
      const note = document.querySelector(".mp-account-note");
      return note && (!active || note.textContent.includes("Next turn"));
    }, "the account preview");
    await document.fonts.ready;
    const button = document.querySelector(".mp-account");
    const fits = el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1 &&
      el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0;
    const note = document.querySelector(".mp-account-note");
    const pickerFits = [button, button.parentElement, note].every(fits);
    const preview = active ? note.textContent.includes("Next turn") : button.textContent.includes("Fallback order") && note.textContent.includes("Only");
    document.querySelector(".mp-edit-order").click();
    await settled(() => document.querySelector(".acl-rank"), "the account order");
    const names = [...document.querySelectorAll(".acl-name")];
    const sheetFits = names.length === 2 && names.every((el, i) => el.textContent.endsWith(rows[i].label) && fits(el));
    document.querySelector(".zc-dialog-x").click();
    return { pickerFits, sheetFits, preview, scheme: getComputedStyle(document.documentElement).colorScheme };
  };
</script>`;

describe("account order layout", { skip: chromeSkip }, () => {
  const { page, send } = chromePage(PAGE, "typeof window.measure === 'function'");
  test("payment in the picker requires a decision and follows expiry while open", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await page("paid()"), {
      fits: true, cancelled: true, active: true, expired: true, restored: true,
      writes: [["POST", { billing: "metered", review: "work-review", durationMs: 900_000, uncapped: true }], ["DELETE", null]],
    });
  });
  test("each login shows its reported limit, reset and billing, with no invented usage for a metered connection", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    for (const pin of [true, false]) assert.deepEqual(await page(`meters(${pin})`), {
      fits: true, tiles: 2, bills: ["Included", "Paid"], used: "86", warning: true, reset: true,
      noMeter: true, columns: true, updated: "0", reloaded: "14", undoVisible: false,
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
        assert.deepEqual(measured, { pickerFits: true, sheetFits: true, preview: true, scheme: theme });
      }
    });
  }
});
