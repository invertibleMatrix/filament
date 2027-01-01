// @ts-check
// Settings › Machines (the owner's of 12-25, one page in place of Machines and Remote access): every machine and device in
// one list — this computer, the person's machines, the servers they rent, those this window alone opens, the browsers and
// command lines —, and the one picked beside it, with how it is reached, what it may do here and what this one may do
// there; the same as a map; and Add. Read from another machine, it is that machine's page: what only that machine's own
// window may do is left to it, and the device it is read by signs itself out. Built with an injected `h`, `api`,
// clipboard, dialog and clock, so it runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { onBus } from "../lib/bus.js";
import { copyText } from "../lib/clipboard.js";
import { configKit } from "../lib/config-rows.js";
import { ICONS } from "../lib/icons.js";
import { keepingPlace } from "../lib/keep-focus.js";
import { pill, segments } from "../lib/parts.js";
import { routeFor } from "../lib/router.js";
import { confirmDialog } from "../lib/ui.js";
import { manageThreadViews } from "../panes/thread-view.js";
import { openSshSetup } from "../ssh-setup.js";
import { deskHidden, onConfigMoved, setDeskHidden } from "../state.js";
import { createActs } from "./machine-acts.js";
import { groupsOf, heldThere, machinesOf } from "./machine-cards.js";
import { createCode } from "./machine-code.js";
import { deviceDetail, machineDetail } from "./machine-detail.js";
import { hereDetail } from "./machine-here.js";
import { machineMap } from "./machine-map.js";
import { createNet } from "./machine-net.js";
import { createReads } from "./machine-reads.js";

/** This computer's key in the list. */
const HERE = "here";
/** From this many entries the list has a filter over it. */
export const FILTER_FROM = 12;

/**
 * What the parts of the page share. `at`: where it stands — this machine's name, whether it is read from another
 * machine (`elsewhere`), by a device that only looks (`view`), in this computer's own window (`local`), by which device
 * (`me`), and this machine as a sentence names it (`here`). `open`, `toggle`: the rows opened for more. `asked`: how a
 * machine the app asked is; `held`: what it lets this one do. `field`: a text field that stands as long as its value
 * does, and while it is typed in, whatever is drawn round it. `goThere`: its page opened in this window, at a section of
 * its Settings.
 * @typedef {{ m: typeof h, live: import("./machine-reads.js").Live, acts: import("./machine-acts.js").Acts, net: import("./machine-net.js").Net, app: any,
 *   copy: import("../lib/clipboard.js").Copier, toast: (msg: string, kind?: string) => void, now: () => number, desk: { hidden: () => ReadonlySet<string> },
 *   at: () => { name: string, elsewhere: boolean, view: boolean, local: boolean, me: string | null, here: string },
 *   open: (key: string) => boolean, toggle: (key: string) => void, asked: (c: import("./machine-cards.js").Card) => any, held: (c: import("./machine-cards.js").Card) => Set<string>,
 *   ask: (q: any) => Promise<boolean>, draw: () => void, field: (key: string, value: string, make: () => any) => any,
 *   refresh: () => void, watchers: () => void, goThere: (id: string, section?: string) => Promise<void> }} Page
 */

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, onChanged?: () => void, start?: string | null }} [cb]
 *   `start`: what the page opens on — `here`, a row of it opened (`here:net`), the first `machine`, `add`
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, copy?: import("../lib/clipboard.js").Copier, confirm?: (q: any) => Promise<boolean>,
 *   now?: () => number, every?: (fn: () => void, ms: number) => () => void, go?: (path: string) => void, qr?: () => Promise<any>,
 *   app?: { addMachine?: () => void, machineMap?: () => Promise<any>, machineLoads?: () => Promise<any>, agentMachines?: () => Promise<any>, agentsOn?: (id: string, on: boolean) => Promise<any>, agentsModels?: (id: string, on: boolean) => Promise<any>, agentsFull?: (id: string, on: boolean) => Promise<any>, agentsForget?: (id: string) => Promise<any>,
 *     browserOn?: (id: string, on: boolean) => Promise<any>, onBrowserLink?: (fn: (row: any) => void) => () => void, sshSetup?: (input: any) => Promise<any>,
 *     openOn?: (id: string, route: string) => Promise<boolean>, copyKeys?: (id: string, ids: string[]) => Promise<any>,
 *     chooseMachine?: (id: string) => Promise<any>, missingMachines?: () => Promise<any> } | null,
 *   bus?: typeof onBus, askRemove?: (x: any) => Promise<{ lost: boolean, also: string[] } | null>, sshSetup?: (o: { alias?: string }) => unknown, pickKeys?: (o: { name: string, providers: any[] }) => Promise<string[] | null>,
 *   watchers?: () => unknown, kept?: (fn: (d: any) => void) => () => void,
 *   desk?: { hidden: () => ReadonlySet<string>, move: (moves: Record<string, boolean>) => Promise<{ ok: boolean, error?: string }>, onMoved?: (fn: () => void) => () => void } }} [io]
 *   `every`: a timer that runs `fn` each `ms` until stopped; `go`: where a device that signed itself out goes (the
 *   pairing page); `app`: the desktop app's bridge (harness-preload.cjs `filamentApp`); `bus`: Filament's events; `desk`:
 *   the machines whose chats this computer's left bar leaves out, their move, and what hears them move (state.js);
 *   `kept`: hears the machines this window keeps as they come, go and answer (the app's desk)
 */
export function renderMachines(body, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const now = io.now || (() => Date.now());
  const every = io.every || ((fn, ms) => {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  });
  const app = io.app === undefined ? /** @type {any} */ (globalThis).filamentApp : io.app;
  const toast = cb.onToast || (() => {});
  /** @param {any} e */
  const said = (e) => String(e?.body?.error || e?.message || e);
  const desk = io.desk || { hidden: () => deskHidden(), move: setDeskHidden, onMoved: onConfigMoved };

  // The page, and beside it the place a sheet stands in: a page drawn again never takes an open dialog away.
  const page = m("div", { class: "mch-page" });
  const over = m("div", { class: "mch-over" });
  body.replaceChildren(m("div", { class: "nset mch" }, page, over));

  /** The schema and the configuration as read last, with the rows' writes; null before the first read. @type {import("../lib/config-rows.js").ConfigKit | null} */
  let kit = null;
  /** @type {any} */
  let schema = null;
  let reads = 0;
  /** Filament's configuration read, and the page drawn; a page's write has it read again. */
  const read = async () => {
    const mine = ++reads;
    /** @type {any} */
    let state;
    try {
      [schema, state] = await Promise.all([schema || call("/schema"), call("/state")]);
    } catch (/** @type {any} */ e) {
      if (mine === reads) page.replaceChildren(m("p", { class: "set-error" }, `Filament's settings could not be read: ${said(e)}`));
      return;
    }
    if (mine !== reads) return;
    const first = !kit;
    kit = configKit(schema, state, read, cb, io);
    if (first && at().local) void live.check();
    draw();
  };

  const live = createReads({ call, app, now, every, said, draw: () => draw(), body });
  const at = () => {
    const s = kit?.state || {};
    const elsewhere = s.viewer === "remote";
    const name = String(s.machine?.name || "This computer");
    return { name, elsewhere, view: s.device?.scope === "view", local: !elsewhere && !s.device, me: s.device?.id ?? null, here: elsewhere ? name : "this computer" };
  };
  const shared = { m, live, call, app, now, every, toast, said, draw: () => draw() };
  const ask = io.confirm || confirmDialog;
  const net = createNet({ ...shared, ask });
  // A machine's own words may name its address on the tailnet, hidden till the person shows it.
  const acts = createActs({ ...shared, toast: (words, kind) => toast(net.hush(words), kind), ask, desk, here: () => at().here, askRemove: io.askRemove, pickKeys: io.pickKeys,
    go: io.go || ((path) => globalThis.location?.assign(path)) });
  const code = createCode({ ...shared, net, body, copy: io.copy || copyText, qr: io.qr, sshSetup: io.sshSetup || openSshSetup,
    // The device that took the code is what the person looks at next, by its machine where it is one's.
    paired: (d) => {
      const c = groups().flatMap((g) => g.entries).find((e) => e.device?.id === d.id || e.card?.app?.id === d.id);
      if (c) pickOf(c.key);
    },
    openNet: () => { pickOf(HERE); opened.add("net"); draw(); },
    closed: () => queueMicrotask(() => {
      if (globalThis.document?.activeElement === globalThis.document?.body) /** @type {HTMLElement | null} */ (body.querySelector?.(".mch-add"))?.focus();
    }) });

  /** The one picked, and whether the person picked it: a narrow page shows the list until then. */
  let picked = HERE;
  let chose = false;
  let asMap = false;
  /** The rows opened for more. @type {Set<string>} */
  const opened = new Set();
  let filter = "";
  /** @param {string} key */
  const pickOf = (key) => {
    picked = key;
    chose = true;
    asMap = false;
  };
  /** @param {string} key */
  const pick = (key) => {
    // The person's own pick stands: what the page was to open on comes too late.
    start = "";
    pickOf(key);
    draw();
  };

  /** A machine's state as the app asked it, on this computer's own page. @param {import("./machine-cards.js").Card} c */
  const asked = (c) => (at().local ? live.map?.nodes?.find((/** @type {any} */ n) => n.id === (c.row?.id || c.key))?.outgoing ?? null : null);
  const groups = () => {
    const { local, me } = at();
    const there = local ? (live.there || []).map((x) => ({ ...x, words: net.hush(x.words), browserWords: net.hush(x.browserWords) })) : [];
    // One the app has and has not said what may be done there is a machine of the window all the same.
    const more = local ? (live.map?.nodes || []).filter((/** @type {any} */ n) => n.outgoing && !there.some((x) => x.id === n.id)).map((/** @type {any} */ n) => ({ id: n.id, name: n.name })) : [];
    const { cards, loose } = machinesOf(live.devicesWhy ? [] : live.devices || [], [...there, ...more], live.yours());
    const device = kit?.state?.device;
    // The device this page is read by stands in the list, though it may not read the others: it is here now.
    if (device && !(live.devices || []).some((d) => d.id === device.id)) loose.push({ lastSeenAt: now(), ...device });
    return groupsOf({ cards, loose, asked, now: now(), me });
  };

  /** The page's text fields, each with the value it was made for. @type {Map<string, { value: string, el: any }>} */
  const fields = new Map();
  /** @type {Page} */
  const p = {
    m, live, acts, net, app, toast, now, desk, at, asked, ask, draw: () => draw(), copy: io.copy || copyText,
    held: (c) => heldThere(c.row, asked(c), !!c.row && !!live.upOf(c.row) && (c.row.models === true || !c.row.ready || !c.row.kept)),
    field: (key, value, make) => {
      const had = fields.get(key);
      const typedIn = !!had && globalThis.document?.activeElement === had.el;
      const el = had && (typedIn || had.value === value) ? had.el : make();
      fields.set(key, { value, el });
      return el;
    },
    open: (key) => opened.has(key),
    toggle: (key) => {
      if (!opened.delete(key)) opened.add(key);
      draw();
    },
    refresh: () => {
      const { local, view } = at();
      void read();
      if (!view) void Promise.all([live.lan && live.readLan(true), live.tail && live.readTail(), live.link && live.readLink(true)]).then(draw);
      void (local ? live.check(true) : Promise.all([live.readDevices(), live.readGroup({ anew: true })]).then(draw));
    },
    watchers: () => void (io.watchers ? io.watchers() : manageThreadViews(call)),
    goThere: async (id, section) => {
      const there = await Promise.resolve(app.openOn(id, section ? routeFor("settings", { section }) : "#/")).catch(() => false);
      if (!there) toast(section ? `Not opened: it is in Settings › ${section === "agents" ? "Coding agents" : "Machines"} there` : "Not opened: connect it from the machines menu at the top", "err");
    },
  };

  /** The filter's field, one for as long as the page stands: what is typed and where stays. */
  const field = m("input", { class: "zc-input mch-filter", type: "search", placeholder: "Filter", "aria-label": "Filter the machines and devices", value: "",
    oninput: (/** @type {any} */ e) => {
      filter = String(e.target.value || "");
      list.replaceChildren(...listed(groups()));
    } });
  const list = m("div", { class: "mch-groups" });

  /** @param {import("./machine-cards.js").Entry} e @param {boolean} [me] */
  const item = (e, me = false) =>
    m("button", { type: "button", class: `mch-it${picked === e.key ? " is-on" : ""}`, "data-pick": e.key, "aria-current": picked === e.key ? "true" : null, onclick: () => pick(e.key) },
      m("span", { class: `mch-tile${me ? " is-me" : ""}`, "aria-hidden": "true", html: ICONS[e.icon] }),
      m("span", { class: "mch-names" }, m("span", { class: "mch-nm" }, e.name), m("span", { class: "mch-st" }, e.words)),
      e.dot ? m("i", { class: `mch-dot is-${e.dot}`, "aria-hidden": "true" }) : null);
  /** How this computer is reached, in its row. @returns {[import("./machine-cards.js").Entry["dot"], string]} */
  const reached = () => {
    const { elsewhere, view } = at();
    if (!kit || elsewhere || view) return ["up", "Open here"];
    const [lan, tail, far] = [net.onLan(kit), net.onTail(kit), net.onLink(kit)];
    if (lan.open || tail.open || far.open) return ["up", lan.open ? "Open on your network" : tail.open ? "Open on your tailnet" : "Open to your machines"];
    if (!lan.on && !tail.on && !far.on) return ["off", "Open to nothing else"];
    return lan.reading || tail.reading || far.reading ? ["off", "Reading how it is reached…"] : ["warn", "Not reachable yet"];
  };
  /** The list's rows: this computer first, then each group under its name, by the filter's words. @param {ReturnType<typeof groups>} all */
  const listed = (all) => {
    const { name, elsewhere, view, local } = at();
    const q = all.reduce((n, g) => n + g.entries.length, 0) < FILTER_FROM ? "" : filter.trim().toLowerCase();
    const [dot, words] = reached();
    // None is none only once each of them was read.
    const none = !all.length && !!live.devices && !live.devicesWhy && !live.thereWhy && (!local || typeof app?.agentMachines !== "function" || !!live.there);
    const shown = all.map((g) => ({ ...g, entries: g.entries.filter((e) => !q || e.name.toLowerCase().includes(q)) })).filter((g) => g.entries.length);
    return [
      m("h3", { class: "mch-gh" }, elsewhere ? "The machine you view" : "This computer"),
      item({ key: HERE, name, icon: "monitor", dot, words }, true),
      ...shown.flatMap((g) => [m("h3", { class: "mch-gh" }, g.title), ...g.entries.map((e) => item(e))]),
      q && !shown.length ? m("p", { class: "mch-none" }, "None is named so.") : null,
      view ? m("p", { class: "mch-none" }, "A view-only device sees no list of machines or devices.") : null,
      none && !view ? m("p", { class: "mch-none" }, elsewhere ? "No other machine or device yet." : "No other machine or device yet. Add one, and you open this computer from it.") : null,
    ].filter(Boolean);
  };
  /** What is to be known first, over the list: a code left open, and what could not be read. */
  const firsts = () => {
    const { view, local } = at();
    const earlier = local ? code.left() : null;
    const say = (/** @type {string} */ words, title = "") => m("p", { class: "mch-none is-warn", title: title || null }, words);
    return [
      earlier ? m("div", { class: "mch-left" }, m("span", { class: "pt-grow" }, earlier.words), earlier.act) : null,
      live.devices === null || (live.checking && !live.map && !live.there && local) ? m("p", { class: "mch-none" }, "Reading your machines…") : null,
      live.devicesWhy && !view ? say(`Who is paired here could not be read: ${live.devicesWhy}`) : live.devicesStale ? say("Shown as last read: it could not be read again just now", live.devicesStale) : null,
      local && (live.mapWhy || live.thereWhy) ? say(live.mapWhy || "Your other machines could not be asked what they let", live.thereWhy || "") : null,
    ];
  };

  const bar = () => {
    const { name, elsewhere, local } = at();
    const checked = live.map?.at ? `Checked ${new Date(live.map.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
    return m("div", { class: "mch-bar" },
      m("h2", {}, "Machines"),
      segments(m, { label: "Show machines as", class: "mch-as", value: asMap ? "map" : "list", options: [{ id: "list", label: "List" }, { id: "map", label: "Map" }], onChange: (v) => { asMap = v === "map"; draw(); } }),
      m("span", { class: "pt-grow" }),
      m("button", { type: "button", class: `pt-x mch-again${live.checking ? " is-busy" : ""}`, "aria-label": "Ask your machines again", title: ["Ask your machines again", checked].filter(Boolean).join(" · "), disabled: live.checking ? "" : null, onclick: p.refresh },
        m("span", { class: "mch-ic", "aria-hidden": "true", html: ICONS.refreshCw })),
      pill(m, [m("span", { class: "mch-ic", "aria-hidden": "true", html: ICONS.plus }), "Add"], () => code.open("add"), { class: "is-blue mch-add", label: "Add a machine or a device", disabled: !local,
        title: local ? undefined : elsewhere ? `A code is made on ${name} itself: open Filament there, in Settings › Machines` : "A code is made in this computer's own window" }));
  };

  /** The page drawn as everything read stands now. */
  function draw() {
    if (!kit) return;
    const k = kit;
    const { name, elsewhere, local } = at();
    const all = groups();
    const entries = all.flatMap((g) => g.entries);
    if (start === "machine" && live.devices && (!local || live.there || typeof app?.agentMachines !== "function")) {
      pickOf(entries.find((e) => e.card)?.key ?? HERE);
      start = "";
    }
    // One that went — removed, forgotten — leaves this computer picked, and a narrow page its list.
    const it = entries.find((e) => e.key === picked);
    if (!it && picked !== HERE && live.devices && !live.checking) {
      picked = HERE;
      chose = false;
    }
    if (asMap && local) live.watchLoads();
    const detail = (it ? (it.device ? deviceDetail(p, it) : machineDetail(p, it)) : hereDetail(p, k)).flat(2).filter(Boolean);
    keepingPlace(page, () => {
      list.replaceChildren(...listed(all));
      page.replaceChildren(
      bar(),
      ...(asMap ? [machineMap(m, {
        here: name, elsewhere, facts: local ? live.map?.here : null, loads: local ? live.loads : null, entries: entries.filter((e) => e.card), asked, held: p.held, pick,
        notes: firsts().filter(Boolean), known: !!live.devices && !live.devicesWhy && !live.checking,
        link: local ? (target) => code.open("computer", target) : undefined,
      })] : []),
      m("div", { class: `mch-two${asMap ? " is-behind" : ""}${chose ? " is-picked" : ""}` },
        m("nav", { class: "mch-list", "aria-label": "Machines and devices", onkeydown: walk }, ...[entries.length >= FILTER_FROM ? field : null, ...firsts(), list].filter(Boolean)),
        m("section", { class: "mch-det", "aria-label": it?.name || name },
          m("button", { type: "button", class: "mch-back", onclick: () => { chose = false; draw(); } }, m("span", { class: "mch-ic", "aria-hidden": "true", html: ICONS.chevronLeft }), "All machines"),
          m("div", { class: "mch-in", "data-of": it?.key || HERE }, ...detail))));
    });
    code.drawIn(over, k);
  }
  /** Up and Down go through the list, picking as they go; on a narrow page, where a pick hides the list, Enter picks. @param {KeyboardEvent} e */
  function walk(e) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const items = /** @type {HTMLElement[]} */ (Array.from(list.querySelectorAll("[data-pick]")));
    const i = items.indexOf(/** @type {HTMLElement} */ (e.target));
    if (!by || i < 0 || !items[i + by]) return;
    e.preventDefault();
    items[i + by].focus();
    if (page.querySelector(".mch-det")?.getClientRects().length) pick(String(items[i + by].dataset.pick));
  }

  // One added, removed or shut out, here or on another of them: drawn as it stands. A page left stops hearing it.
  const unheardGroup = (io.bus || onBus)((/** @type {any} */ msg) => {
    if (msg?.type !== "group" && msg?.type !== "push") return;
    if (body.isConnected === false) return void unheardGroup();
    if (msg.type === "push") return void (live.push && live.readPush().then(draw));
    // Its own way in moves with them: a port opened, one of theirs that came in by it.
    void Promise.all([live.readGroup(), live.readDevices(), live.link && live.readLink()]).then(draw);
  });
  // A browser link's state as it moves, said on its machine's switch: a press answers with it as it was then —
  // connecting — and the link is up a moment after (the owner's of 11-09).
  /** @type {(() => void) | null} */
  let unhear = null;
  if (typeof app?.onBrowserLink === "function")
    unhear = app.onBrowserLink((/** @type {any} */ row) => {
      if (body.isConnected === false) return void unhear?.();
      if (!row?.id || !(live.there || []).some((y) => y.id === row.id)) return;
      live.tookThere({ id: row.id, browser: row.browser === true, browserLink: row.browserLink, browserWords: row.browserWords ?? null });
      draw();
    });
  // The app's own list of machines moves after what moved it — one added by a code there, one removed for every machine:
  // what it knows of them is read again then.
  const keptKey = (/** @type {any} */ d) => JSON.stringify((d?.machines || []).map((/** @type {any} */ k) => [k.id, k.name, k.status, k.refused]));
  /** @type {string | null} */
  let keptSeen = null;
  const hearKept = io.kept || (typeof app?.agentMachines === "function" ? /** @type {any} */ (globalThis).filamentMachines?.onDesk : null);
  /** @type {(() => void) | null} */
  const unheardKept = hearKept?.((/** @type {any} */ d) => {
    if (body.isConnected === false) return void unheardKept?.();
    const was = keptSeen;
    keptSeen = keptKey(d);
    if (was == null || was === keptSeen) return;
    void Promise.all([live.readApp(), live.readGroup()]).then(draw);
  }) || null;
  // The machines this computer's left bar leaves out, moved elsewhere (the left bar's Machines, the machines menu,
  // another window, `filament desk`): their switch drawn again as it stands.
  const deskKey = () => [...desk.hidden()].sort().join(" ");
  let deskSeen = deskKey();
  /** @type {(() => void) | null} */
  const unheardDesk = desk.onMoved?.(() => {
    if (body.isConnected === false) return void unheardDesk?.();
    if (deskKey() === deskSeen) return;
    deskSeen = deskKey();
    draw();
  }) || null;

  let start = String(cb.start || "");
  if (start.startsWith(`${HERE}:`)) opened.add(start.slice(HERE.length + 1));
  if (start.startsWith(HERE)) chose = true;
  void read().then(() => {
    if (start === "add" && kit && at().local) code.open("add");
  });
  void live.readDevices().then(() => draw());
  void live.readGroup().then((moved) => moved && draw());
}
