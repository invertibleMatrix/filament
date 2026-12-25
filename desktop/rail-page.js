// @ts-check
// The app's page's script (rail.html): draws the state the app sends — the popover's rows built and escaped by the app
// (lib/rail.js railState), each machine's gauges set in them as they come — and asks the app to show the machine picked, a
// machine's menu (its ⋯ or a right-click), what its buttons do, Settings › Machines, the popover closed (Escape, a press
// outside it), and the Add sheet: the address or the link Settings › Remote access
// shows on the other machine, and its code; who answers there, and its certificate's fingerprint to compare where
// nothing vouches for it; then the pairing, which the app makes — or, for ssh://<alias>, the tunnel the app holds, and
// no code: ssh's own sign-in let this computer in. Above the fields, the machines of this computer's tailnet that run
// Filament, a press filling the address; under them, Set it up over SSH, for a machine with no Filament yet — the setup
// sheet of This computer's page, the SSH host the address typed here names passed to it. A classic script: a module from
// a file:// page is refused. Its functions are tried on fakes in test/desktop-rail.test.js.
"use strict";

/** The popover's gap under the chip, and its least room from the window's edges. */
const POP_GAP = 6;
const POP_EDGE = 8;

/**
 * Where the popover stands under the chip pressed (`at`, in this page's pixels): its left edge at the chip's, kept
 * inside the window; its top under the chip, its height what is left under it.
 * @param {{ x: number, y: number, width: number, height: number }} at @param {{ width: number, height: number }} view
 * @param {number} [width]  the popover's
 */
function popPlace(at, view, width = 340) {
  const left = Math.max(POP_EDGE, Math.min(Math.round(at.x), Math.round(view.width - width - POP_EDGE)));
  const top = Math.round(at.y + at.height + POP_GAP);
  return { left, top, maxHeight: Math.max(120, Math.round(view.height - top - POP_EDGE)) };
}

/** The buttons the popover's rows hold, each known by what it is and the machine it is for. */
const KEYS = ["data-machine", "data-more", "data-act", "data-page", "data-add", "data-update-all"];
/** What a button of the rows is, for its like in the rows drawn anew; "" for anything else. @param {any} el */
const keyOf = (el) => {
  const k = KEYS.find((x) => el?.getAttribute?.(x) != null);
  return k ? `${k} ${el.getAttribute(k)} ${el.getAttribute("data-on") ?? ""}` : "";
};
/** The buttons in a part of the popover, in their order. @param {any} part */
const itemsIn = (part) => [...(part?.querySelectorAll?.("button") ?? [])];
/** The rows each list was last drawn with. @type {WeakMap<object, string>} */
const drawn = new WeakMap();

/**
 * @param {any} doc @param {{ list?: string, at?: { x: number, y: number, width: number, height: number } | null, dark?: boolean, bg?: string, fg?: string, bar?: number, adding?: boolean }} s
 */
function drawRail(doc, s) {
  const root = doc.documentElement;
  if (s.bg) root.style.setProperty("--bg", s.bg);
  if (s.fg) root.style.setProperty("--fg", s.fg);
  root.style.setProperty("--bar", `${Math.max(0, Number(s.bar) || 0)}px`);
  root.classList.toggle("dark", s.dark !== false);
  const list = doc.getElementById("pop-list");
  // The focused row or button kept across a draw: the arrows and Enter go on where they were.
  const had = keyOf(doc.activeElement);
  const hadOf = ["data-on", "data-more"].map((k) => doc.activeElement?.getAttribute?.(k)).find((id) => id != null);
  const was = doc.body.classList.contains("pop");
  // Rows that say what they said stay as they are, their gauges in them.
  const html = String(s.list || "");
  if (list && drawn.get(list) !== html) {
    list.innerHTML = html;
    drawn.set(list, html);
  }
  const open = !!s.at && !s.adding;
  doc.body.classList.toggle("pop", open);
  doc.body.classList.toggle("adding", !!s.adding);
  const pop = doc.getElementById("pop");
  if (open && pop && s.at) {
    const view = doc.defaultView;
    const at = popPlace(s.at, { width: Number(view?.innerWidth) || 0, height: Number(view?.innerHeight) || 0 }, Number(pop.offsetWidth) || 340);
    pop.style.left = `${at.left}px`;
    pop.style.top = `${at.top}px`;
    pop.style.maxHeight = `${at.maxHeight}px`;
  }
  if (!open || !list) return;
  const picks = [...list.querySelectorAll("[data-machine]")];
  // A button that did its work and is there no more — Connect, Cancel update — leaves them on its machine.
  const back = had ? itemsIn(list).find((b) => keyOf(b) === had) ?? picks.find((b) => b.getAttribute("data-machine") === hadOf) : null;
  // Opened: the keys on the machine showing, as a menu opens on its checked item.
  if (back) back.focus();
  else if (!was) (picks.find((b) => b.getAttribute("aria-checked") === "true") || picks[0])?.focus();
}

/** The popover's items in their order, for the arrows: the Machines page, each machine, then Add a machine. @param {any} doc */
const itemsOf = (doc) => [...(doc.getElementById("pop")?.querySelectorAll?.(".pick") ?? [])];

/**
 * How loaded each connected machine is, set in its row as it stands: a press or the keys on the row lose nothing to it.
 * @param {any} doc @param {Record<string, { system: string, words: string, gauges: { id: string, name: string, value: string, used: number | null, short: boolean, title: string }[] | null }>} loads
 */
function drawLoads(doc, loads) {
  /** @param {string} tag @param {string} cls */
  const el = (tag, cls) => Object.assign(doc.createElement(tag), { className: cls });
  for (const place of doc.querySelectorAll("[data-system]")) place.textContent = loads?.[place.getAttribute("data-system")]?.system || "";
  for (const place of doc.querySelectorAll("[data-load]")) {
    const l = loads?.[place.getAttribute("data-load")];
    const gauges = l?.gauges ?? [];
    if (!gauges.length) {
      place.replaceChildren(...(l?.words ? [Object.assign(el("span", "g-words"), { textContent: l.words })] : []));
      continue;
    }
    const had = [...place.children];
    // The same gauges are moved in place, so their bars glide; others are made.
    const same = had.length === gauges.length && had.every((/** @type {any} */ g, /** @type {number} */ i) => g.getAttribute("data-gauge") === gauges[i].id);
    if (!same) {
      place.replaceChildren(...gauges.map((g) => {
        const box = el("div", "g");
        box.setAttribute("data-gauge", g.id);
        box.setAttribute("role", "meter");
        const bar = el("i", "g-bar");
        bar.append(el("i", ""));
        box.append(el("span", "g-name"), el("span", "g-value"), bar);
        return box;
      }));
    }
    [...place.children].forEach((/** @type {any} */ box, /** @type {number} */ i) => {
      const g = gauges[i];
      const used = Math.round(Math.max(0, Math.min(100, Number(g.used) || 0)));
      box.classList.toggle("is-short", !!g.short);
      box.title = g.title;
      box.setAttribute("aria-label", g.title);
      box.setAttribute("aria-valuenow", String(used));
      const [name, value, bar] = box.children;
      name.textContent = g.name;
      value.textContent = g.value;
      bar.children[0].style.width = `${used}%`;
    });
  }
}

/** @param {any} doc @param {{ select: (id: string) => void, act?: (id: string, act: string) => void, openPage?: () => void, openAdd?: () => void, menu?: (id: string) => void, close?: () => void, updateAll?: () => void }} bridge */
function hearRail(doc, bridge) {
  doc.addEventListener("click", (/** @type {any} */ e) => {
    const t = e.target;
    if (t?.closest?.("[data-add]")) return bridge.openAdd?.();
    if (t?.closest?.("[data-update-all]")) return bridge.updateAll?.();
    if (t?.closest?.("[data-page]")) return bridge.openPage?.();
    const act = t?.closest?.("[data-act]");
    // The second press of a double-click is for the button that stood there, not the one its first press brought.
    if (act) return e.detail > 1 ? undefined : bridge.act?.(String(act.getAttribute("data-on")), String(act.getAttribute("data-act")));
    const more = t?.closest?.("[data-more]");
    if (more) return bridge.menu?.(String(more.getAttribute("data-more")));
    const b = t?.closest?.("[data-machine]");
    if (b) return bridge.select(String(b.getAttribute("data-machine")));
    if (t?.id === "scrim" && doc.body.classList.contains("pop")) bridge.close?.();
  });
  // A machine's own menu: its Colour and Icon, another machine's Remove too.
  doc.addEventListener("contextmenu", (/** @type {any} */ e) => {
    const b = e.target?.closest?.("[data-machine]");
    const id = b ? String(b.getAttribute("data-machine")) : "";
    e.preventDefault?.();
    if (id) bridge.menu?.(id);
  });
  // The popover's keys, as a menu's: the arrows, Home and End move between its items, Left and Right between a machine
  // and its buttons, Escape closes it.
  doc.addEventListener("keydown", (/** @type {any} */ e) => {
    if (!doc.body.classList.contains("pop") || doc.body.classList.contains("adding")) return;
    if (e.key === "Escape") {
      e.preventDefault?.();
      return bridge.close?.();
    }
    const on = doc.activeElement;
    const machine = on?.closest?.(".machine");
    if (machine && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault?.();
      const all = itemsIn(machine);
      return all[(all.indexOf(on) + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length]?.focus();
    }
    const items = itemsOf(doc);
    if (!items.length || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault?.();
    // From a machine's button, Up is its own row and Down the next machine's.
    const row = machine?.querySelector?.(".pick");
    if (row && row !== on && e.key === "ArrowUp") return row.focus();
    const at = items.indexOf(row ?? on);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1;
    items[next]?.focus();
  });
}

/**
 * `draw`, but never under a press: rows drawn anew between a button going down and up would take the press with them.
 * What came meanwhile is drawn, its newest, once the press is heard. @param {any} doc @param {(s: any) => void} draw
 */
function heldWhilePressed(doc, draw) {
  let pressed = false;
  /** @type {{ s: any } | null} */
  let held = null;
  const over = () => {
    pressed = false;
    const next = held;
    held = null;
    if (next) draw(next.s);
  };
  // The main button's alone: another's opens a menu over the page, which hears no more of it.
  doc.addEventListener("pointerdown", (/** @type {any} */ e) => void (pressed = e.button === 0), true);
  // The click comes after the pointer's up.
  const up = () => void (pressed && setTimeout(over, 0));
  doc.addEventListener("pointerup", up, true);
  doc.addEventListener("pointercancel", up, true);
  // A press that ends in a menu, or as the page loses the keys, has no up.
  doc.addEventListener("contextmenu", over, true);
  doc.defaultView?.addEventListener?.("blur", over);
  return (/** @type {any} */ s) => {
    // Shut or gone to the Add sheet: drawn at once, there is no row left to press.
    if (pressed && s?.at && !s.adding) held = { s };
    else {
      pressed = false;
      held = null;
      draw(s);
    }
  };
}

/**
 * @typedef {{ phase: "enter" | "compare" | "ready" | "choose", busy: boolean, words: string, err: boolean, who: any, seen: string, offer: any, as: "own" | "rented" | "window" }} SheetView
 */

/**
 * The Add sheet's steps, apart from the page: what it shows after each of the person's acts, and what it asks the app.
 * `enter`: the address or link and the code; `compare`: the certificate's fingerprint the app read, for the person to
 * say whether the machine shows the same — nothing is sent there before; `ready`: who answers, and Pair — Add, through
 * an SSH tunnel (`who.ssh`), where no code is asked; `choose`: it is paired, and what it is to the person is asked
 * (`offer`, lib/machine-group.js) — one of theirs, a server they rent, or this window's alone.
 * @param {{ add: (input: any) => Promise<any>, closeAdd: () => void, setupOverSsh?: (link: string) => void }} bridge @param {(v: SheetView) => void} show
 */
function addFlow(bridge, show) {
  /** @type {SheetView["phase"]} */
  let phase = "enter";
  let busy = false;
  /** The fingerprint the person said is the same; the one the app read, to compare. */
  let print = "";
  let seen = "";
  /** @type {any} */
  let who = null;
  let link = "";
  let code = "";
  /** @type {any} */
  let offer = null;
  /** @type {SheetView["as"]} */
  let as = "own";
  /** The sheet as opened: an answer to an ask from before Cancel or a reopening is not this sheet's (the review of p3-add). */
  let gen = 0;
  const view = (words = "", err = false) => show({ phase, busy, words, err, who, seen, offer, as });
  /** What a machine is to be, asked: one where no Filament app runs is a server until said otherwise, which opens none. @param {any} o */
  const choose = (o) => {
    phase = "choose";
    offer = o;
    as = o.old ? "window" : (o.role ?? (o.kind === "desktop" ? "own" : "rented"));
    view();
  };
  /** What it is to be, said. @param {{ network?: boolean, startAgents?: boolean }} o */
  const join = async ({ network = false, startAgents = false }) => {
    busy = true;
    const g = gen;
    const said = as;
    view(said === "window" ? "" : `Adding ${offer.name} to your machines…`);
    const got = await bridge.add({ op: "join", id: offer.id, as: said, ...(said === "own" && network ? { network } : {}), ...(said === "window" && startAgents ? { startAgents } : {}) }).catch((/** @type {any} */ e) => ({ ok: false, words: String(e?.message || e) }));
    if (g !== gen) return;
    busy = false;
    view(got?.ok ? `Added ${offer.name}.` : String(got?.words || "Not added."), !got?.ok);
  };
  return {
    reset() {
      gen++;
      phase = "enter";
      busy = false;
      print = seen = link = code = "";
      who = offer = null;
      view();
    },
    choose,
    /** One of what it may be, picked. @param {SheetView["as"]} what */
    pick(what) {
      if (busy || phase !== "choose") return;
      as = what;
      view();
    },
    /** The fields as they stand: another address starts over. @param {string} l @param {string} c */
    edit(l, c) {
      if (busy) return;
      if (String(l).trim() !== link.trim()) {
        const was = phase;
        phase = "enter";
        print = seen = "";
        who = null;
        if (was !== "enter") view();
      }
      link = String(l);
      code = String(c);
    },
    /**
     * The sheet's main button: Continue, It is the same, or Pair. `byEnter`: Enter pressed in a field, which never says
     * a fingerprint is the same — that is the button's alone, pressed after reading it (the review of p3-add).
     * @param {{ byEnter?: boolean, startAgents?: boolean, network?: boolean }} [o]
     */
    async go({ byEnter = false, startAgents = false, network = false } = {}) {
      if (busy) return;
      if (phase === "choose") return join({ network, startAgents });
      if (!link.trim()) return view("Paste the link, or type the address, that Settings › Remote access shows on the other machine.", true);
      if (phase === "compare" && byEnter) return view("Compare the fingerprint with the one that machine shows, then press It is the same — or Not the same.");
      if (phase === "compare") print = seen;
      const op = phase === "ready" ? "pair" : "check";
      if (op === "pair" && !who?.ssh && !who?.code && !code.trim()) return view(`Type the code Settings › Remote access shows on ${who?.name || "that machine"}.`, true);
      busy = true;
      const g = gen;
      view(op !== "pair" ? "Asking who answers there…" : who?.ssh ? `Pairing with ${who.name} over SSH…` : `Pairing with ${who?.name || "the machine"}…`);
      /** @type {any} */
      let got;
      try {
        // Pair goes to the machine Continue showed alone.
        got = await bridge.add({ op, link, code, fingerprint: print, ...(op === "pair" && who?.id ? { expect: who.id } : {}) });
      } catch (/** @type {any} */ e) {
        got = { ok: false, words: String(e?.message || e) };
      }
      if (g !== gen) return;
      busy = false;
      if (got?.ask === "fingerprint") {
        phase = "compare";
        seen = String(got.seen || "");
        return view(String(got.words || ""));
      }
      if (!got?.ok) {
        if (phase === "compare") phase = "enter";
        return view(String(got?.words || "Not added."), true);
      }
      if (op === "pair" && got.offer) return choose(got.offer);
      // Paired: the app closes the sheet and shows the machine — through an SSH tunnel, kept with no device there where
      // none could be made, and why.
      if (op === "pair") return view(got.note ? `Added ${got.name}, with no device there: ${got.note}` : `Paired with ${got.name}.`);
      phase = "ready";
      who = got;
      view();
    },
    /** The fingerprint is not the one the machine shows: nothing was sent, and nothing will be. */
    notSame() {
      phase = "enter";
      print = seen = "";
      view("Nothing was sent. Another fingerprint means something else answered at that address: check it, and the network you are on.", true);
    },
    /** Closed, but while a machine is being added: that goes on whatever the sheet says. */
    cancel: () => void (busy && phase === "choose" ? undefined : bridge.closeAdd()),
    /**
     * Set it up over SSH: This computer's setup sheet, the address typed here handed to the app, which reads the SSH
     * host it names (lib/ssh-route.js `sshHostOf`).
     */
    setup() {
      if (!busy) bridge.setupOverSsh?.(String(link || "").trim());
    },
  };
}

/** Names in a line of words. @param {string[]} names */
const named = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The sheet drawn as the flow says it. @param {any} doc @param {SheetView} v */
function paintSheet(doc, v) {
  const $ = (/** @type {string} */ id) => doc.getElementById(id);
  const w = v.phase === "ready" ? v.who : null;
  const o = v.phase === "choose" ? v.offer : null;
  $("add-title").textContent = o ? `What is ${o.name} to you?` : "Add a machine";
  for (const id of ["add-lead", "add-link-row", "add-code-row", "add-setup-row"]) $(id).hidden = !!o;
  if (o) $("add-peers").hidden = true;
  $("add-choose").hidden = !o;
  if (o) {
    for (const what of ["own", "rented", "window"]) {
      const b = $(`add-as-${what}`);
      b.checked = v.as === what;
      b.disabled = v.busy || (!!o.old && what !== "window");
    }
    $("add-as-old").hidden = !o.old;
    $("add-as-old").textContent = o.old ? `Filament on ${o.name} is from before your machines could be one group: update it there, then add it from Settings › Remote access.` : "";
    $("add-brings").hidden = !o.brings.length || v.as === "window";
    $("add-brings").textContent = o.brings.length ? `${o.name} brings ${named(o.brings)}: ${o.brings.length > 1 ? "they become yours" : "it becomes yours"} here too.` : "";
    $("add-network-row").hidden = v.as !== "own" || !o.unreached;
    $("add-network").disabled = v.busy;
    $("add-network-ask").hidden = !o.windows;
  }
  $("add-cancel").textContent = o ? "Not now" : "Cancel";
  $("add-cancel").disabled = !!o && v.busy;
  $("add-go").textContent = { enter: "Continue", compare: "It is the same", ready: "Pair", choose: v.as === "window" ? "Done" : "Add" }[v.phase];
  $("add-go").disabled = v.busy;
  $("add-link").disabled = v.busy;
  // Through an SSH tunnel no code is typed — it is made there over SSH —: its field is held.
  $("add-code").disabled = v.busy || !!w?.ssh;
  $("add-back").hidden = v.phase !== "compare";
  $("add-print").hidden = v.phase !== "compare";
  $("add-print-fp").textContent = v.phase === "compare" ? v.seen : "";
  $("add-who").hidden = !w;
  $("add-agents-row").hidden = !o || v.as !== "window" || !!o.kept;
  $("add-agents").disabled = v.busy;
  $("add-who-name").textContent = !w ? "" : w.ssh ? `${w.name} answers through an SSH tunnel to ${w.ssh}` : `${w.name} answers at ${w.url}`;
  $("add-who-print").textContent = w?.ssh
    ? "No code to type: Pair makes one there over SSH (filament pair, signed in with your keys) and claims it through the tunnel, which this computer holds while the machine is in this window."
    : w?.fingerprint
      ? `Its certificate: ${w.fingerprint}`
      : w
        ? "Its certificate is one an authority vouches for."
        : "";
  $("add-who-print").classList.toggle("prose", !w?.fingerprint);
  $("add-who-kept").hidden = !w?.kept;
  $("add-who-kept").textContent = w?.ssh ? "It is in this window already: this SSH way goes first." : "It is in this window already: pairing again replaces this window's sign-in there.";
  $("add-said").textContent = v.words;
  $("add-said").hidden = !!o && !v.words;
  $("add-said").classList.toggle("err", v.err);
  for (const b of $("add-peers-list")?.querySelectorAll?.("button") ?? []) b.disabled = v.busy;
  if ($("add-setup")) $("add-setup").disabled = v.busy;
}

/** How long the ask for the tailnet's machines goes before the sheet says it is looking. */
const SLOW_MS = 150;

/**
 * The machines of this computer's tailnet that answer as a Filament (lib/tailnet-peers.js), drawn in the sheet: each a
 * button with its host name as Tailscale says it, its address on the tailnet, its owner where that is not you, and
 * marked where it is in this window already. Made of elements, never markup. `got` null: still looking. None found and
 * nothing to say — no Tailscale here —: hidden.
 * @param {any} doc @param {{ found?: any[], words?: string } | null} got @param {(url: string) => void} pick
 */
function drawPeers(doc, got, pick) {
  const $ = (/** @type {string} */ id) => doc.getElementById(id);
  const box = $("add-peers");
  const list = $("add-peers-list");
  const said = $("add-peers-said");
  if (!box || !list || !said) return;
  const found = Array.isArray(got?.found) ? got.found : [];
  box.hidden = got !== null && !found.length && !got?.words;
  said.textContent = got === null ? "Looking for Filament on your tailnet…" : found.length ? "On your tailnet — press one to fill its address:" : String(got?.words || "");
  const busy = !!$("add-link")?.disabled;
  list.replaceChildren(
    ...found.map((f) => {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "peer";
      b.disabled = busy;
      const name = doc.createElement("b");
      name.textContent = String(f?.name || f?.host || "");
      const at = doc.createElement("span");
      at.textContent = [String(f?.host || ""), f?.owner ? `shared by ${f.owner}` : "", f?.kept ? "added" : ""].filter(Boolean).join(" · ");
      b.append(name, at);
      b.addEventListener("click", () => pick(String(f?.url || "")));
      return b;
    }),
  );
}

/**
 * The sheet's list of the tailnet's machines, asked of the app each time the sheet opens: hidden at first, "Looking…"
 * once the ask has taken `SLOW_MS` — a computer with no Tailscale answers at once, and shows nothing —, then what it
 * found. An answer for a sheet since closed or opened anew is not drawn.
 * @param {any} doc @param {{ tailnet?: () => Promise<any> }} bridge @param {(url: string) => void} pick
 * @param {{ later?: (fn: () => void, ms: number) => any, stop?: (t: any) => void }} [o]
 */
function peerLook(doc, bridge, pick, { later = setTimeout, stop = clearTimeout } = {}) {
  let gen = 0;
  return {
    open() {
      const g = ++gen;
      drawPeers(doc, { found: [], words: "" }, pick);
      const ask = bridge.tailnet;
      if (!ask) return;
      const slow = later(() => void (g === gen && drawPeers(doc, null, pick)), SLOW_MS);
      const done = (/** @type {any} */ got) => {
        stop(slow);
        if (g === gen) drawPeers(doc, got ?? { found: [], words: "" }, pick);
      };
      Promise.resolve()
        .then(() => ask())
        .then(done, () => done({ found: [], words: "" }));
    },
    close() {
      gen++;
    },
  };
}

/**
 * A machine of the tailnet pressed: its address in the field, as if typed — another address starts the sheet over —,
 * and the code's field next. Not while a step is under way.
 * @param {any} doc @param {{ edit: (link: string, code: string) => void }} flow
 */
function peerPick(doc, flow) {
  return (/** @type {string} */ url) => {
    const link = doc.getElementById("add-link");
    const code = doc.getElementById("add-code");
    if (!link || link.disabled || !url) return;
    link.value = url;
    flow.edit(url, String(code?.value ?? ""));
    code?.focus?.();
  };
}

/** The sheet's fields and buttons, heard. @param {any} doc @param {ReturnType<typeof addFlow>} flow */
function hearSheet(doc, flow) {
  const $ = (/** @type {string} */ id) => doc.getElementById(id);
  const fields = () => flow.edit($("add-link").value, $("add-code").value);
  $("add-link").addEventListener("input", fields);
  $("add-code").addEventListener("input", fields);
  // Enter in a field submits the form as the button would: said apart, as it accepts no fingerprint.
  let byEnter = false;
  $("add-form").addEventListener("keydown", (/** @type {any} */ e) => {
    byEnter = e.key === "Enter" && e.target?.tagName === "INPUT";
  });
  $("add-form").addEventListener("submit", (/** @type {any} */ e) => {
    e.preventDefault();
    fields();
    const enter = byEnter;
    byEnter = false;
    void flow.go({ byEnter: enter, startAgents: $("add-agents").checked === true, network: !$("add-network-row").hidden && $("add-network").checked === true });
  });
  $("add-cancel").addEventListener("click", () => flow.cancel());
  $("add-back").addEventListener("click", () => flow.notSame());
  for (const what of /** @type {const} */ (["own", "rented", "window"])) $(`add-as-${what}`).addEventListener("change", () => flow.pick(what));
  $("add-setup")?.addEventListener("click", () => {
    fields();
    flow.setup();
  });
  doc.addEventListener("keydown", (/** @type {any} */ e) => {
    if (e.key === "Escape" && doc.body.classList.contains("adding")) flow.cancel();
  });
}

if (typeof window !== "undefined" && /** @type {any} */ (window).filamentRail) {
  const bridge = /** @type {any} */ (window).filamentRail;
  const flow = addFlow(bridge, (v) => paintSheet(document, v));
  const peers = peerLook(document, bridge, peerPick(document, flow));
  hearRail(document, bridge);
  hearSheet(document, flow);
  const draw = heldWhilePressed(document, (/** @type {any} */ s) => {
    drawRail(document, s);
    drawLoads(document, loads);
  });
  /** @type {any} */
  let loads = {};
  bridge.onLoads((/** @type {any} */ l) => drawLoads(document, (loads = l)));
  let open = false;
  bridge.onState((/** @type {any} */ s) => {
    draw(s);
    if (!!s.adding === open) return;
    open = !!s.adding;
    if (!open) return peers.close();
    // Opened anew: an empty sheet, its first field ready, and the tailnet asked who runs Filament.
    /** @type {any} */ (document.getElementById("add-form"))?.reset?.();
    flow.reset();
    if (s.choose) {
      flow.choose(s.choose);
      return void (/** @type {any} */ (document.querySelector("#add-choose input:checked"))?.focus());
    }
    peers.open();
    /** @type {any} */ (document.getElementById("add-link"))?.focus();
  });
}
if (typeof module !== "undefined") module.exports = { popPlace, drawRail, drawLoads, heldWhilePressed, hearRail, addFlow, paintSheet, hearSheet, drawPeers, peerLook, peerPick };
