// @ts-check
// This computer, as Settings › Machines shows it: how the person's other devices reach it — on the network, over
// Tailscale, from anywhere, each a switch that opens for its address, its port, the firewall and the certificate —, what a program here
// needs, the chats others may watch, what is the same on the person's machines, whether it stays awake while chats work, and leaving the person's machines. Read from another machine, that machine's.
import { keptField } from "../lib/fields.js";
import { pill, segments, toggle } from "../lib/parts.js";
import { banner, card, copyable, fold, foot, go, head, kv, note, press, row, sec } from "./machine-parts.js";
import { AWAKE_CHOICES, TAILSCALE_DOWNLOAD, TAILSCALE_HTTPS, TRUST_CHOICES, awakeWords, ownerlessWords, sameWords } from "./machine-words.js";

/** @typedef {import("./machines.js").Page} Page */
/** @typedef {import("../lib/config-rows.js").ConfigKit} ConfigKit */

/** @param {Page} p @param {ConfigKit} kit */
export function hereDetail(p, kit) {
  const { m, live, acts, net } = p;
  const s = kit.state || {};
  const { name, elsewhere, view } = p.at();
  const lan = view ? null : network(p, kit);
  const tail = view ? null : tailnet(p, kit);
  const far = view ? null : anywhere(p, kit);
  const ways = [lan?.reach, tail?.reach, far?.reach].filter((x) => x?.on);
  const open = ways.some((x) => x?.open);
  const reached = open ? "your other devices can reach it" : ways.some((x) => x?.reading) ? "reading how it is reached" : ways.length ? "nothing else can reach it yet" : "nothing else can reach it";
  const what = elsewhere ? "The machine you view" : "This computer";
  const it = elsewhere ? name : "this computer";
  const trust = String(kit.value("server.loopbackTrust") || "token");
  const chosen = TRUST_CHOICES.find((c) => c.id === trust) || TRUST_CHOICES[0];
  const calls = Number(s.ownerless?.count) || 0;
  const warns = kit.leaf("ui.desk.overload") && !view;
  const shares = kit.leaf("server.same.memories") && !view && live.yours().some((x) => x.memories);
  return [
    head(m, { icon: "monitor", name, me: true, dot: elsewhere || open ? "up" : ways.some((x) => x?.warn) ? "warn" : "off", words: view ? what : `${what} · ${reached}` }),
    live.group?.strange && !view ? banner(m, `Your other machines do not know the key ${it} signs with now: the one it had could not be opened. Add one of them here again, and the others hear of it. Until then none is removed from here.`) : null,
    live.group?.unread && !view ? banner(m, `The list of your machines on ${it} could not be read, so it knows none of them now. Add one of them here again: the rest come with it.`) : null,
    s.device ? [sec(m, "This device"), card(m, row(m, { label: "This device", sub: `You reach ${name} as ${s.device.name}. ${s.device.scope === "view" ? "It only looks." : "It does everything you can."}`, end: press(m, "Sign out…", () => void acts.signOut(), { red: true }) }))] : null,
    lan || tail || far ? [sec(m, "How your other devices reach it"), card(m, lan?.rows ?? null, tail?.rows ?? null, far?.rows ?? null)] : null,
    shares ? [sec(m, "The same on your machines"), card(m, sameMemories(p, kit, it))] : null,
    s.ownerless || (!s.device && !elsewhere) ? [sec(m, "Safety"), card(m,
      s.ownerless ? row(m, { label: "Programs on this computer", title: `${chosen.title} ${ownerlessWords(s.ownerless)}`,
        sub: `${chosen.says}${calls ? ` · ${calls} call${calls === 1 ? "" : "s"} without it ${s.ownerless.refused ? "refused" : "answered"}` : ""}`, warn: trust === "legacy",
        end: segments(m, { label: "What a program on this computer needs", value: chosen.id, options: TRUST_CHOICES.map(({ id, label, title }) => ({ id, label, title })), onChange: (v) => void kit.setField("server.loopbackTrust", v) }) }) : null,
      !s.device && !elsewhere ? go(m, "Chats others may watch", "Who asks to watch a chat here, and who watches one now", p.watchers) : null)] : null,
    kit.leaf("server.awake") && !view ? [sec(m, "Sleep"), card(m, row(m, { label: "Stay awake while chats work", path: "server.awake", sub: awakeWords(s.awake, String(kit.value("server.awake"))),
      end: segments(m, { label: "Stay awake while chats work", value: String(kit.value("server.awake")), options: [...AWAKE_CHOICES], onChange: (v) => void kit.setField("server.awake", v) }) }))] : null,
    warns ? [sec(m, "In the left bar"), card(m, row(m, { label: "Say when a machine is overloaded", path: "ui.desk.overload", sub: "A card when memory, CPUs or a disk run out while chats work there, with the chats to move away",
      end: toggle(m, { label: "Say when a machine is overloaded", on: kit.value("ui.desk.overload") === true, onChange: (on) => void kit.setField("ui.desk.overload", on) }) }))] : null,
    live.yours().length && !view ? foot(m, press(m, "Leave your machines…", () => void acts.leaveYours(), { red: true }), m("span", { class: "pt-d" }, "Before you sell it or give it away.")) : null,
  ];
}

/** What the person's machines learn, the same on each (app/memory-sync.js). @param {Page} p @param {ConfigKit} kit @param {string} it */
function sameMemories(p, kit, it) {
  const { m, live } = p;
  const on = kit.value("server.same.memories") !== false;
  // The page may know that it was switched on before the machines' own answer does.
  const kept = String(live.group?.memories?.kept ?? "");
  const { words, warn } = sameWords(on ? (kept === "switched off" ? "" : kept) : null, live.yours(), it);
  return row(m, { label: "Memories", path: "server.same.memories", title: "A project is the same by its repository's address, wherever its folder is. One you delete is deleted on each.", sub: words, warn,
    end: toggle(m, { label: "Memories", on, onChange: (v) => void kit.setField("server.same.memories", v) }) });
}

/**
 * One of this machine's own ways in set. Read from another machine, what may end the way this page itself comes in by
 * (`ends`) is asked first: only that machine's own window has it back.
 * @param {Page} p @param {ConfigKit} kit @param {string} path @param {any} v @param {boolean} [ends] @returns {Promise<boolean>}
 */
async function set(p, kit, path, v, ends = true) {
  const { name, elsewhere } = p.at();
  if (ends && elsewhere && !(await p.ask({ title: "Change how this page reaches it?", description: `You read this from another machine. If it comes in this way, it stops reaching ${name} at once, and only ${name}'s own window sets it back.`, confirmLabel: "Change it", destructive: true }))) {
    p.draw();
    return false;
  }
  return kit.setField(path, v);
}

/**
 * On my network (Part 2 of the owner's remote Filament): the switch, kept at once like any setting; what stands in the
 * way is its line, with the press that clears it; opened, its addresses, its port, the firewall and its certificate.
 * @param {Page} p @param {ConfigKit} kit @returns {{ reach: import("./machine-net.js").Reach, rows: any[] } | null}
 */
function network(p, kit) {
  const { m, live, net, copy } = p;
  if (!kit.leaf("server.lan.enabled")) return null;
  const { name, elsewhere } = p.at();
  const it = elsewhere ? name : "this computer";
  const reach = net.onLan(kit, it);
  const n = live.lanOf(kit);
  const fw = n?.firewall;
  const win = n?.platform === "win32";
  const addresses = /** @type {string[]} */ (n?.addresses || []);
  const allow = win && fw?.fix && !elsewhere ? pill(m, net.busy("allow") ? "Allowing…" : "Allow", () => void net.allow(), { class: "is-blue", disabled: net.busy("allow") }) : null;
  const port = String(kit.value("server.lan.port") ?? "");
  const usual = kit.leaf("server.lan.port")?.default;
  const more = () => [
    ...addresses.map((u, i) => kv(m, i ? "" : addresses.length > 1 ? "Addresses" : "Address", copyable(m, u, "the address", copy), { title: "Open it in the other device's browser, and pair there with a code from Add." })),
    kv(m, "Port", p.field("port", port, () => keptField(m, port, async (v) => {
      const n = Number(v);
      if (v !== "" && Number.isFinite(n)) return set(p, kit, "server.lan.port", n);
      p.toast("Port is a number", "err");
      return false;
    }, { class: "zc-input mch-num", inputmode: "decimal", "aria-label": "Port" })), { path: "server.lan.port", title: "Its own port, never the one this computer's apps call Filament at.",
      end: typeof usual === "number" && port !== String(usual) ? pill(m, `Back to ${usual}`, () => void set(p, kit, "server.lan.port", usual), { class: "is-ghost" }) : null }),
    // Read only while it listens (http/admin/remote.js `firewallNow`).
    win && (fw || n?.listening) ? kv(m, "Windows Firewall", fw ? `${fw.words}${fw.fix && elsewhere ? ` Allow it on ${name} itself: Windows asks the person there to confirm.` : ""}` : "Reading what it lets through…", { end: fw?.fix && !elsewhere ? null : pill(m, "Check again", net.lookAgain, { class: "is-ghost" }) }) : null,
    n?.fingerprint ? kv(m, "Certificate", copyable(m, String(n.fingerprint), "the fingerprint", copy, true), {
      title: "Made for this computer by Filament: no authority vouches for it, so a browser warns once. The fingerprint in the warning's certificate details must be this one; another means something else answered.",
      end: elsewhere ? null : pill(m, "New key…", () => void net.newKey(), { class: "is-ghost", disabled: net.busy("key"), title: "Only where this computer's key may have been copied: renewing the certificate keeps it, a new one has every device pair again." }) }) : null,
    n && !win && !n.unread ? m("p", { class: "pt-d" }, n.platform === "darwin" ? "If macOS asks whether Filament may accept incoming network connections, say Allow." : `If ${it} runs a firewall (ufw, firewalld), open TCP port ${n.listening?.port ?? kit.value("server.lan.port")} to your network.`) : null,
  ];
  return {
    reach,
    rows: fold(m, { icon: "wifi", label: "On my network", path: "server.lan.enabled", sub: reach.words, warn: reach.warn, open: p.open("net"), toggle: () => p.toggle("net"), more,
      end: [allow, toggle(m, { label: "On my network", on: reach.on, onChange: (v) => void set(p, kit, "server.lan.enabled", v, !v) })] }),
  };
}

/**
 * Over Tailscale: the switch; Tailscale here as GET /remote/tailscale reads it — installed, signed in —, what it asks
 * the person to turn on, with Try again; opened, its address once shown, and whether the person's own login needs a code.
 * @param {Page} p @param {ConfigKit} kit @returns {{ reach: import("./machine-net.js").Reach, rows: any[] } | null}
 */
function tailnet(p, kit) {
  const { m, live, net, copy } = p;
  if (!kit.leaf("server.tailscale.serve")) return null;
  const { name, elsewhere } = p.at();
  const it = elsewhere ? name : "this computer";
  const t = live.tailOf(kit);
  const on = kit.cfg.server?.tailscale?.serve === true;
  const why = t?.error || t?.unread;
  const reach = net.onTail(kit, it, elsewhere ? name : "");
  const named = t?.name || t?.login || t?.address || t?.tailnet || t?.enable || why;
  const show = named ? pill(m, net.shown() ? "Hide" : "Show", net.show, { class: "is-ghost", label: net.shown() ? "Hide tailnet" : "Show tailnet", attrs: { "aria-expanded": String(net.shown()) } }) : null;
  const again = on && t?.error ? pill(m, net.busy("tail") ? "Asking…" : "Try again", () => void net.retry(), { disabled: net.busy("tail") }) : null;
  const more = () => [
    t?.installed === false ? kv(m, "Tailscale", copyable(m, TAILSCALE_DOWNLOAD, "the address", copy), { title: "Install it, sign in, then turn this on." }) : null,
    named ? kv(m, "Address", !net.shown() ? m("span", { class: "pt-d" }, "Hidden") : t.address ? copyable(m, t.address, "the address", copy) : t.name ? `https://${t.name}` : "None yet", { end: show, title: net.shown() && t?.address ? `Artifacts are at ${t.artifacts || "port 8443 of the same name"}.` : "Its name on your tailnet, hidden until you show it." }) : null,
    net.shown() && on && t?.enable ? kv(m, "Turn it on", copyable(m, t.enable, "the address", copy), { title: "Where Tailscale asks for it: open it in a browser signed in to your tailnet, turn it on, then Try again." }) : null,
    t?.address && !t.https ? kv(m, "Certificates", copyable(m, TAILSCALE_HTTPS, "the address", copy), { title: "Turn HTTPS certificates on in your tailnet's admin console." }) : null,
    t?.unread && t.error && t.unread !== t.error ? note(m, `Tailscale could not be read: ${net.hush(t.unread)}`, null, "is-warn") : null,
    kv(m, "My own login", m("span", {}, "Comes in without a code"), { path: "server.tailscale.trustOwnLogin", title: `A machine signed in to Tailscale as ${(net.shown() && t?.login) || "you"} drives this Filament without pairing; while the Filament app runs, a browser there answers asks once it is paired with a code. Another person's machine on your tailnet still pairs with a code.`,
      end: toggle(m, { label: "My own login comes in without a code", on: kit.value("server.tailscale.trustOwnLogin") === true, onChange: (v) => void set(p, kit, "server.tailscale.trustOwnLogin", v, !v) }) }),
  ];
  return {
    reach,
    rows: fold(m, { icon: "network", label: "Over Tailscale", path: "server.tailscale.serve", sub: reach.words, warn: reach.warn, open: p.open("tail"), toggle: () => p.toggle("tail"), more,
      end: [again, toggle(m, { label: "Over Tailscale", on, onChange: (v) => void set(p, kit, "server.tailscale.serve", v, !v) })] }),
  };
}

/**
 * From anywhere: the switch, and how it stands with the router that hands a port on to it; opened, this home's address
 * once shown, both ports, the firewall, and who gets in.
 * @param {Page} p @param {ConfigKit} kit @returns {{ reach: import("./machine-net.js").Reach, rows: any[] } | null}
 */
function anywhere(p, kit) {
  const { m, live, net, copy } = p;
  if (!kit.leaf("server.link.enabled")) return null;
  const { name, elsewhere } = p.at();
  const reach = net.onLink(kit, elsewhere ? name : "this computer", p.now());
  const n = live.linkOf(kit);
  const fw = n?.firewall;
  const allow = fw?.fix && !elsewhere ? pill(m, net.busy("allowFar") ? "Allowing…" : "Allow", () => void net.allowFar(), { class: "is-blue", disabled: net.busy("allowFar") }) : null;
  const usual = kit.leaf("server.link.port")?.default;
  const port = String(kit.value("server.link.port") ?? "");
  const outside = Number(kit.value("server.link.outsidePort")) || 0;
  const at = n?.address ? `${n.address}:${n.outside}` : "";
  const called = String(kit.value("server.link.name") ?? "");
  /** @param {string} path @param {string} label @param {string} value @param {string} [placeholder]  what an empty one means */
  const portField = (path, label, value, placeholder) =>
    p.field(path, value || placeholder || "", () => keptField(m, value, async (v) => {
      const to = Number(v || 0);
      if ((v !== "" || placeholder) && Number.isFinite(to)) return set(p, kit, path, to);
      p.toast("Port is a number", "err");
      return false;
    }, { class: "zc-input mch-num", inputmode: "decimal", "aria-label": label, ...(placeholder ? { placeholder } : {}) }));
  const more = () => [
    at ? kv(m, "Address", net.homeShown() ? copyable(m, at, "the address", copy) : m("span", { class: "pt-d" }, "Hidden"), { title: "This home's address from outside, and the port its router hands on. Your machines are told it by themselves.",
      end: pill(m, net.homeShown() ? "Hide" : "Show", net.showHome, { class: "is-ghost", label: net.homeShown() ? "Hide this home's address" : "Show this home's address", attrs: { "aria-expanded": String(net.homeShown()) } }) }) : null,
    kv(m, "Port outside", portField("server.link.outsidePort", "Port outside", outside ? String(outside) : "", n?.outside ? String(n.outside) : "any"), { path: "server.link.outsidePort", title: "Empty: Filament picks one and keeps it." }),
    kv(m, "Name outside", p.field("server.link.name", called || "none", () => keptField(m, called, (v) => set(p, kit, "server.link.name", v.trim().replace(/^https?:\/\//i, "").replace(/[/:].*$/, "")), { class: "zc-input mch-host", "aria-label": "Name outside", placeholder: "none", spellcheck: "false", autocomplete: "off" })), { path: "server.link.name", title: "Dynamic DNS from your router, or a service such as DuckDNS. Your machines find this home by it after your provider changes its address." }),
    n?.named && !n.named.here ? note(m, n.named.address ? `${n.named.name} leads to another address now, not to this home: whatever keeps it up to date is behind.` : `${n.named.name} leads nowhere now: check the name.`, null, "is-warn") : null,
    kv(m, "Port here", portField("server.link.port", "Port here", port), { path: "server.link.port", title: "Where Filament listens on this computer for it.",
      end: typeof usual === "number" && port !== String(usual) ? pill(m, `Back to ${usual}`, () => void set(p, kit, "server.link.port", usual), { class: "is-ghost" }) : null }),
    // Read only while it listens (http/admin/remote.js `firewallNow`).
    n?.platform === "win32" && fw ? kv(m, "Windows Firewall", `${fw.words}${fw.fix && elsewhere ? ` Allow it on ${name} itself: Windows asks the person there to confirm.` : ""}`, { end: fw.fix && !elsewhere ? null : pill(m, "Look again", net.lookAgainFar, { class: "is-ghost" }) }) : null,
    n?.behind === "router" && !n.reachedAt ? m("p", { class: "pt-d" }, `Your router stands behind another one. If your machines do not get in, forward port ${n.outside} on that one to yours.`) : null,
    m("p", { class: "pt-d" }, "Only your own machines get in, each by its key, with no server of anyone's between. Turn it on where a machine stays at home: the one you take along needs nothing."),
  ];
  return {
    reach,
    rows: fold(m, { icon: "globe", label: "From anywhere", path: "server.link.enabled", sub: reach.words, warn: reach.warn, open: p.open("link"), toggle: () => p.toggle("link"), more,
      end: [allow, toggle(m, { label: "From anywhere", on: reach.on, onChange: (v) => void set(p, kit, "server.link.enabled", v, !v) })] }),
  };
}
