// @ts-check
// Add, on Settings › Machines: what to add — a computer with Filament, a phone or a browser, a server without it —, and
// a code made here, good for five minutes and one claim: counted down, with a link for each address another machine
// reaches this one at, the tailnet's first, and its QR code for a phone's camera. A code lives with its sheet: closed,
// or the page left, it ends on the server too; the device that claims it closes the sheet.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { pill, segments } from "../lib/parts.js";
import { keepingPlace } from "../lib/keep-focus.js";
import { copyable, go, note, row, sheetHead } from "./machine-parts.js";
import { QR_LAN_WORDS, QR_MODULE, QR_TAILNET_WORDS, RAN_OUT_UNREAD_WORDS, leftWords, linksOf, onTailnet, qrSvg, tailnetLinkOf } from "./machine-words.js";

/** How often a page with a code open looks for the device that claimed it. */
export const CLAIM_LOOK_MS = 2000;

/**
 * @param {{ m: typeof h, live: import("./machine-reads.js").Live, net: import("./machine-net.js").Net, call: (path: string, o?: any) => Promise<any>, app: any,
 *   now: () => number, every: (fn: () => void, ms: number) => () => void, toast: (msg: string, kind?: string) => void, said: (e: any) => string, draw: () => void,
 *   copy: import("../lib/clipboard.js").Copier, body: any, qr?: () => Promise<any>, sshSetup: (o: { alias?: string }) => unknown,
 *   paired: (d: any) => void, openNet: () => void, closed: () => void }} io
 *   `qr`: the QR encoder loaded; `paired`: a device took the code; `openNet`: this computer's network settings shown;
 *   `closed`: the sheet went
 */
export function createCode({ m, live, net, call, app, now, every, toast, said, draw, copy, body, qr, sshSetup, paired, openNet, closed }) {
  /** What the sheet shows: what to add; a code for a computer, one the map named among them; one for a phone or a browser. @type {{ step: "add" | "computer" | "device", target: string } | null} */
  let sheet = null;
  /** @type {HTMLDialogElement | null} */
  let box = null;
  /** The step drawn last. */
  let drawn = /** @type {any} */ (null);
  /** What the next code lets the device do. */
  let scope = "full";
  /**
   * The code this page shows, as POST /remote/pair answered it — its id, by which its claim is told from another
   * code's — and when it runs out by this page's clock: now plus the time the server says it has left, so a page whose
   * clock is not the server's (an SSH tunnel's laptop) counts it right (the review of 35049d31f). @type {any}
   */
  let pairing = null;
  let deadline = 0;
  /** The code asked for last and not answered yet; 0 for none. */
  let asking = 0;
  let asked = 0;
  /** The address whose QR code shows, where the person picked another than the first. */
  let linkAt = "";
  /** What of the sheet was opened for more, which stays so as it is drawn again. @type {Set<string>} */
  const opened = new Set();
  /** Why the sheet shows no code, once its code is over or was refused. */
  let ended = "";
  let stopTick = () => {};
  /** The words that say the time left, as drawn last. @type {any} */
  let leftAt = null;
  /** The QR encoder once loaded, asked for once a code is for a phone; null till then, and where it would not load. @type {any} */
  let encoder = null;
  let encoderAsked = false;

  /** The codes open that this page does not show: another window's, `filament pair`'s, or this page's before a reload. */
  const others = () => (live.codes || []).filter((c) => c.id !== pairing?.id && Number(c.leftMs) - (now() - live.codesAt) > 0);
  /** Said with the press that closes them: a code nobody looks at is still a way in. @returns {{ words: string, act: any } | null} */
  const left = () => {
    const open = others();
    if (!open.length) return null;
    return { words: open.length === 1 ? "A code made earlier is still open" : `${open.length} codes made earlier are still open`,
      act: pill(m, open.length === 1 ? "Close it" : "Close them", () => void closeCodes(open.map((c) => String(c.id))), { class: "is-ghost" }) };
  };
  /** What the page draws of the server's lists: the codes open elsewhere and the devices, each as it stands. */
  const seen = () => JSON.stringify([others().map((c) => c.id), (live.devices || []).map((d) => `${d.id}:${d.revokedAt ?? ""}`)]);
  /** This page's code is over — run out, claimed, cancelled: never said again as open elsewhere. @returns {any} the code */
  const over = () => {
    const was = pairing;
    stopTick();
    pairing = null;
    if (live.codes) live.codes = live.codes.filter((c) => c.id !== was?.id);
    return was;
  };
  /** @param {string} id @returns {Promise<any>} */
  const endThere = (id) => call(`/remote/pair?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
  /** Codes closed on the server by their ids, and the list read again. @param {string[]} ids */
  const closeCodes = async (ids) => {
    for (const id of ids) await endThere(id);
    await live.readDevices();
    draw();
  };

  const start = async () => {
    const mine = (asking = ++asked);
    const was = over();
    ended = "";
    linkAt = "";
    draw();
    // One that was no longer open to end: a device took it a moment before.
    if (was?.id && (await endThere(was.id))?.closed === false) {
      await live.readDevices();
      const got = (live.devices || []).find((d) => d.pairing === was.id);
      if (got && asking === mine) return took(got);
    }
    try {
      const got = await call("/remote/pair", { method: "POST", body: { scope } });
      // The sheet closed, or another code asked for, while this one was made: nobody sees it, so it ends.
      if (asking !== mine) return void (got?.id && (await endThere(got.id)));
      // Its links are its own — the listener as the server read it — until the page reads the listener after it: one
      // read before may be of another address.
      pairing = { ...got, lanAt: live.lanTaken };
      deadline = now() + (Number.isFinite(Number(got?.leftMs)) ? Number(got.leftMs) : Number(got?.expiresAt) - now());
      tick();
      // Drawn at once; then the codes open, read again: the server keeps five, and a sixth lets the oldest go (the
      // review of fx-pair-settings).
      void live.readDevices().then(draw);
    } catch (/** @type {any} */ e) {
      if (asking !== mine) return;
      ended = `No code was made: ${said(e)}`;
      toast(`No code: ${said(e)}`, "err");
    }
    asking = 0;
    draw();
  };
  const close = () => {
    const was = over();
    asking = 0;
    sheet = null;
    draw();
    closed();
    if (was?.id) void closeCodes([was.id]);
  };
  /** @param {any} d  the device that took the code */
  const took = (d) => {
    toast(`${d.name} is paired`);
    // Another code asked for meanwhile goes with the sheet: nobody sees it.
    const more = over();
    asking = 0;
    if (more?.id) void closeCodes([more.id]);
    sheet = null;
    paired(d);
    draw();
    closed();
  };

  /**
   * The open code's countdown, and the look for its claim: the code runs out at 0:00; gone from the server's open codes
   * before that, it was claimed — by the device that names it (`pairing`), whose name is said — or closed elsewhere.
   * Another code's claim leaves this one open.
   */
  const tick = () => {
    stopTick();
    let n = 0;
    stopTick = every(() => {
      const mine = pairing;
      if (!mine) return stopTick();
      if (body.isConnected === false) {
        stopTick();
        return void endThere(mine.id);
      }
      const ms = deadline - now();
      if (leftAt) leftAt.textContent = leftWords(ms);
      if (ms <= 0) {
        over();
        // A claim in its last seconds, after the last look: the list read once more says whether a device took it — one
        // that did not land says it cannot tell (the review of fx-pair-settings); a page left by then says nothing.
        void live.readDevices().then((read) => {
          if (body.isConnected === false) return;
          const got = read ? (live.devices || []).find((d) => d.pairing === mine.id) : null;
          if (got) return took(got);
          if (!pairing && !asking) ended = read ? "The code ran out." : "The code's time is up.";
          if (!read) toast(RAN_OUT_UNREAD_WORDS);
          draw();
        });
        return draw();
      }
      if (++n % Math.max(1, Math.round(CLAIM_LOOK_MS / 1000))) return;
      const before = seen();
      void live.readDevices().then((read) => {
        if (!read || pairing !== mine || !live.codes) return;
        // Still open: drawn again only where another code or a device came or went.
        if (live.codes.some((c) => c.id === mine.id)) return void (seen() !== before && draw());
        over();
        const got = (live.devices || []).find((d) => d.pairing === mine.id);
        if (got) return took(got);
        ended = "The code is no longer open.";
        toast("The code is no longer open: it was used, or closed in another window");
        draw();
      });
    }, 1000);
  };

  /**
   * The open code's links: the network's where its listener answers now, as read since the code was made — the code's own
   * until then —, and the tailnet's, where Filament is served there as read now; the tailnet's first, which a phone
   * opens with no certificate warning. `hidden`: one names the tailnet, which is not shown.
   * @param {import("../lib/config-rows.js").ConfigKit} kit @returns {{ links: string[], hidden: boolean }}
   */
  const linksNow = (kit) => {
    if (!pairing) return { links: [], hidden: false };
    const { lan: heard, tail: ts } = live;
    /** @type {string[]} */
    const lan = heard && !heard.unread && live.lanTaken > Number(pairing.lanAt ?? Infinity) && kit.cfg.server?.lan ? linksOf(heard, String(pairing.code)) : Array.isArray(pairing.links) ? pairing.links : [];
    const tail = ts && !ts.unread ? tailnetLinkOf(ts, String(pairing.code)) : null;
    const onTail = (/** @type {string} */ l) => !!ts?.name && l.startsWith(`https://${ts.name}/`);
    const all = [...new Set([...(ts && !ts.unread ? lan.filter((l) => !onTail(l)) : lan), ...(tail ? [tail] : [])])];
    const links = all.filter((l) => net.shown() || !onTailnet(l)).sort((a, b) => Number(onTailnet(b)) - Number(onTailnet(a)));
    return { links, hidden: !net.shown() && (!!tail || lan.some(onTailnet)) };
  };
  /** The QR encoder asked for, once: the sheet drawn again as it comes; one that would not load leaves the links as words. */
  const wantQr = () => {
    if (encoderAsked) return;
    encoderAsked = true;
    const load = qr || (() => import(QR_MODULE).then((mod) => mod.qrcode || mod.default));
    void Promise.resolve().then(load).then((e) => {
      encoder = typeof e === "function" ? e : null;
      if (encoder) draw();
    }, () => {});
  };

  /** What to add, a press each. */
  const choices = () => {
    /** @param {keyof typeof ICONS} icon @param {string} label @param {string} sub @param {() => void} press */
    const one = (icon, label, sub, press) => go(m, label, sub, press, { icon });
    return [
      sheetHead(m, "Add", close),
      m("div", { class: "mch-card" },
        one("laptop", "A computer with Filament", "Yours, or a server you rent", () => open("computer")),
        one("smartphone", "A phone or a browser", "Scan a code, or type it there", () => open("device")),
        typeof app?.sshSetup === "function" ? one("server", "A server without Filament", "Filament sets it up over SSH", () => { close(); sshSetup({}); }) : null),
    ];
  };

  /** @param {string} key @param {string} title @param {...any} inside */
  const more = (key, title, ...inside) => m("details", { ...(opened.has(key) ? { open: "" } : {}), ontoggle: (/** @type {any} */ e) => void (e.currentTarget.open ? opened.add(key) : opened.delete(key)) }, m("summary", {}, title), ...inside);

  /** A code's sheet, for a computer or for a phone or a browser. @param {import("../lib/config-rows.js").ConfigKit} kit */
  const coded = (kit) => {
    const device = sheet?.step === "device";
    const target = sheet?.target || "";
    if (device) wantQr();
    const { links, hidden } = linksNow(kit);
    const first = links.find((l) => l === linkAt) ?? links[0];
    const rest = links.filter((l) => l !== first);
    const cert = first && !onTailnet(first) ? String(live.lan?.fingerprint || pairing?.fingerprint || "") : "";
    const svg = device && first ? qrSvg(encoder, first) : "";
    leftAt = pairing ? m("span", {}, leftWords(deadline - now())) : null;
    const earlier = left();
    const code = pairing
      ? m("div", { class: "mch-code" }, m("span", {}, String(pairing.code)), m("button", { class: "pt-x", type: "button", title: "Copy the code", "aria-label": "Copy the code", html: ICONS.copy, onclick: (/** @type {Event} */ e) => void copy(String(pairing.code), { what: "the code", el: /** @type {Element} */ (e.currentTarget), instead: "select it instead" }) }))
      : m("div", { class: "mch-code-none" }, asking ? "Making a code…" : pill(m, "Make a new code", () => void start(), { class: "is-blue" }));
    const good = pairing ? m("div", { class: "pt-d", role: "timer" }, "Good for ", leftAt, ", once") : ended ? m("div", { class: "pt-d", role: "status" }, ended) : null;
    return [
      sheetHead(m, device ? "A phone or a browser" : target ? `Link with ${target}` : "A computer with Filament", close),
      device
        ? m("div", { class: "mch-scan" },
          svg ? m("div", { class: "mch-qr", role: "img", "aria-label": first && onTailnet(first) ? "QR code of the link on your tailnet" : "QR code of the link on your network", html: svg }) : null,
          m("div", { class: "pt-grow" },
            m("p", { class: "pt-d" }, first ? (onTailnet(first) ? QR_TAILNET_WORDS : QR_LAN_WORDS) : "Open this computer's address on the device — through an SSH tunnel, the tunnel's own — and type"),
            code, good))
        : m("div", { class: "mch-type" },
          m("p", { class: "pt-d" }, `On ${target || "the other computer"}, open Settings › Machines › Add › A computer with Filament, press Enter a code…, and ${first ? "paste the link below: it holds the code. Or type this computer's address and the code there." : "type this computer's address and this code there."}`),
          code, good),
      m("div", { class: "mch-card" },
        device ? row(m, { label: "It may", end: segments(m, { label: "What the device may do", value: scope, options: [{ id: "full", label: "Do everything I can" }, { id: "view", label: "Only look" }], onChange: (v) => { scope = v; void start(); } }) }) : null,
        first ? row(m, { cls: "is-link", label: null, wide: [m("div", { class: "pt-d" }, device ? "Its link" : "The link, with the address and the code"), copyable(m, first, "the link", copy),
          rest.length ? more("links", `${rest.length} more address${rest.length === 1 ? "" : "es"}`, ...rest.map((l) => (device && svg ? m("div", { class: "mch-kv" }, m("div", { class: "pt-grow" }, copyable(m, l, "the link", copy)), pill(m, "Its QR code", () => { linkAt = l; draw(); }, { class: "is-ghost" })) : copyable(m, l, "the link", copy)))) : null,
          cert ? more("cert", "This computer's certificate", copyable(m, cert, "the fingerprint", copy, true)) : null,
          device ? more("cli", "A command line", copyable(m, `filament connect ${first}`, "the command", copy)) : null] }) : null,
        hidden ? note(m, "Its tailnet link is hidden", pill(m, "Show", net.show, { class: "is-ghost", label: "Show tailnet", attrs: { "aria-expanded": "false" } }))
          : net.shown() && links.some(onTailnet) ? note(m, "The link names your tailnet", pill(m, "Hide", net.show, { class: "is-ghost", label: "Hide tailnet", attrs: { "aria-expanded": "true" } })) : null,
        ...(pairing ? net.steps(kit, !!first || hidden, () => { close(); openNet(); }) : []).map(({ words, act }) => note(m, words, act ? pill(m, act.label, act.press, { disabled: act.busy, class: "is-blue" }) : null, act ? "is-warn" : "")),
        earlier ? note(m, earlier.words, earlier.act) : null),
      device ? null : m("p", { class: "pt-d mch-sheet-note" }, "It starts with chats and coding agents allowed. Models, keys, your browser and acting without asking stay off until you turn them on."),
      device ? null : m("div", { class: "mch-sheet-foot" }, typeof app?.addMachine === "function" ? pill(m, "Enter a code…", () => { close(); app.addMachine(); }, { class: "is-outline" }) : null, m("span", { class: "pt-grow" }), pill(m, "Cancel", close)),
    ];
  };

  /** @param {"add" | "computer" | "device"} step @param {string} [target]  the machine the map named */
  const open = (step, target = "") => {
    sheet = { step, target };
    // A computer that is linked does everything the person can: only a phone or a browser may be let look alone.
    if (step === "computer") scope = "full";
    if (step === "add") draw();
    else void start();
  };

  return {
    open, close, left,
    /** The sheet drawn into its place, which stands beside the page: its dialog is one while it is open. @param {any} place @param {import("../lib/config-rows.js").ConfigKit} kit */
    drawIn: (place, kit) => {
      if (!sheet) {
        box = null;
        place.replaceChildren();
        return;
      }
      const words = (sheet.step === "add" ? choices() : coded(kit)).filter(Boolean);
      if (!box) {
        const made = /** @type {HTMLDialogElement} */ (m("dialog", { class: "mch-sheet", "aria-label": "Add", autofocus: "", tabindex: "-1",
          onkeydown: (/** @type {KeyboardEvent} */ e) => {
            if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
          },
          onclick: (/** @type {MouseEvent} */ e) => { if (e.target === e.currentTarget && sheet?.step === "add") close(); },
          oncancel: (/** @type {Event} */ e) => { e.preventDefault(); close(); } }));
        box = made;
        place.replaceChildren(made);
        queueMicrotask(() => { if (made === box && made.isConnected) made.showModal?.(); });
      }
      const at = box;
      // Another step's sheet is read from its top.
      if (drawn !== sheet) at.focus?.();
      drawn = sheet;
      keepingPlace(at, () => at.replaceChildren(m("div", { class: "mch-sheet-in" }, ...words)));
    },
  };
}
