// @ts-check
// The words of Settings › Machines and what makes them: a device's and a code's time, what each permission lets another
// machine do, what is asked before the ones that cannot be taken back, a pairing's links and their QR codes. Pure: it
// reads nothing and draws nothing.
import { PAIR_PAGE } from "../../lib/standing.js";
import { maskEmail } from "../../lib/accounts.js";
import { deviceName } from "../../pair.js";
import { listWords } from "../lib/agent-words.js";

/** Settings search's words for this page (search.js, HS-D68): each row it draws, checked against its code by a test. `start`: what the page opens on to show it. */
export const SEARCH_ROWS = Object.freeze([
  { path: "server.lan.enabled", label: "On my network", words: "remote access reach this machine lan local network https tls wifi address ip listen phone", start: "here" },
  { path: "server.lan.port", label: "Port", words: "network lan https port", start: "here:net" },
  { label: "Windows Firewall", words: "firewall allow network lan port blocked", start: "here:net" },
  { label: "Certificate", words: "tls https fingerprint self-signed warning new key renew rotate copied pair again", start: "here:net" },
  { path: "server.tailscale.serve", label: "Over Tailscale", words: "remote access share on my tailnet ts.net serve https vpn", start: "here" },
  { path: "server.tailscale.trustOwnLogin", label: "My own login", words: "tailscale tailnet login sign in trust without a code pairing", start: "here:tail" },
  { path: "server.link.enabled", label: "From anywhere", words: "remote access reach home away internet outside wan router upnp port forward direct line hotel travel", start: "here" },
  { path: "server.link.outsidePort", label: "Port outside", words: "router upnp port forward internet", start: "here:link" },
  { path: "server.link.name", label: "Name outside", words: "dynamic dns ddns duckdns hostname domain home address changes internet", start: "here:link" },
  { path: "server.link.port", label: "Port here", words: "link door listen port forward to", start: "here:link" },
  { label: "Notifications", words: "phone iphone push key apple p8 authkey apns alert told finished needs you", start: "here" },
  { path: "server.same.memories", label: "Memories", words: "same on your machines sync synchronize share memory learned rules decisions all my computers", start: "here" },
  { path: "server.same.settings", label: "Settings, skills and agents", words: "same on your machines sync synchronize share settings skills saved agents differ pick keep all my computers", start: "here" },
  { label: "Programs on this computer", words: "server.loopbackTrust loopback trust owner key token legacy local programs scripts other accounts security calls without the owner key curl command line api", start: "here" },
  { label: "Chats others may watch", words: "thread views requests read-only watch remote threads approve deny end", start: "here" },
  { path: "server.awake", label: "Stay awake while chats work", words: "sleep asleep suspend standby hibernate power battery plugged in keep awake caffeinate lid energy", start: "here" },
  { path: "ui.desk.overload", label: "Say when a machine is overloaded", words: "cpu memory disk full busy load slow mark badge machines button", start: "here" },
  { label: "Leave your machines", also: ["Leave your machines…"], words: "group mine own machines forget sell give away remove this machine", start: "here" },
  { label: "This device", words: "sign out remote", start: "here" },
  { label: "A computer with Filament", words: "add a machine link pair code another computer workstation laptop connect", start: "add" },
  { label: "A phone or a browser", words: "pair with a code new code device phone tablet iphone android browser qr link view-only command line terminal filament connect", start: "add" },
  { label: "A server without Filament", words: "set up a machine over ssh cloud vm linux install service systemd setup headless remote user@host", start: "add" },
  { label: "Run its chats here", words: "agents grant let in what another machine may do here threads commands run on", start: "machine" },
  { label: "Run chats I send from it", words: "run on copy of a project copies grant another machine", start: "machine" },
  { label: "Use my models and keys", words: "models grant another machine may use picker", start: "machine" },
  { label: "Use my coding agents", words: "claude code codex cursor grant another machine", start: "machine" },
  { label: "Act without asking", words: "auto full access ask grant another machine", start: "machine" },
  { label: "Full control", words: "yolo act as you any folder grant another machine", start: "machine" },
  { label: "Use my browser", words: "this app's browser another machine remote pages", start: "machine" },
  { label: "List its chats in the left bar", words: "ui.desk.hidden left bar sidebar show hide chats threads declutter", start: "machine" },
  { label: "Browsers and command lines", words: "paired devices sign out revoke forget phone laptop tablet terminal view-only", start: "here" },
]);

/** How long ago, in a few words. @param {number} ms */
export const agoWords = (ms) => {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.floor(m / 60);
  return hrs < 48 ? `${hrs} h ago` : `${Math.floor(hrs / 24)} days ago`;
};

/** A sentence's words with their first letter large. @param {string} s */
export const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** A size said in GB, or MB below one, as the copies' line says it. @param {unknown} n  bytes */
export const sizeWords = (n) => {
  const b = Math.max(0, Number(n) || 0);
  return b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`;
};

/** A code's time left as the page counts it: m:ss, never below 0:00. @param {number} ms */
export const leftWords = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** What New key asks the person to confirm: what it cuts off, and that renewal never does. */
export const NEW_KEY_WORDS =
  "This machine's network listener gets a new key and certificate now. Every machine and command line paired over the network pinned the old one: each stops reaching this machine there until it pairs again with a new code. A browser warns of the certificate once more: compare the new fingerprint. Devices on your tailnet or an SSH tunnel go on. Renewing the certificate keeps the key: this is only for a key that may have been copied.";

/**
 * This computer's calls without Filament's owner key since it started (/state `ownerless`, services/owner.js), in
 * words: none, or how many and the programs that made them, newest first — refused (`server.loopbackTrust` "token"),
 * or answered all the same ("legacy").
 * @param {{ count?: number, programs?: { agent: string, count: number }[], refused?: boolean } | null | undefined} o
 */
export const ownerlessWords = (o) => {
  const n = Number(o?.count) || 0;
  if (!n) return "No program on this computer reached Filament's admin API, run socket, terminal or browser's host without its owner key or a pairing since it started: the Filament app, the filament command line and a browser paired by filament open send one.";
  /** Each program once, a browser by its name. @type {Map<string, number>} */
  const calls = new Map();
  for (const p of o?.programs || []) {
    const name = /^Mozilla\//.test(p.agent) ? deviceName(p.agent) : String(p.agent);
    calls.set(name, (calls.get(name) || 0) + p.count);
  }
  const named = [...calls].slice(0, 3).map(([name, count]) => `${name} (${count})`).join(", ");
  return `${n} call${n === 1 ? "" : "s"} since Filament started came from a program here without its owner key, ${o?.refused ? "refused" : "answered all the same"}${named ? `: ${named}` : ""}. The Filament app and the filament command line send it; a browser pairs with filament open; a script sends owner.key from Filament's data folder as the x-filament-owner header.`;
};

/** What each choice of `server.loopbackTrust` lets in, as Settings says it: in its row's line, and whole in its title. */
export const TRUST_CHOICES = Object.freeze([
  { id: "token", label: "Owner key", says: "Need your owner key to use Filament", title: "The Filament app, the filament command line, a script that sends owner.key and a browser paired by filament open (or the tray's Open in browser) reach this Filament; any other program here is refused." },
  { id: "legacy", label: "Any", says: "Any program here uses Filament as you, with no key", title: "Any program here reaches this Filament as you, with no key: every other account on this computer, and whatever hands calls on over its loopback, too." },
]);

/** When this machine is held awake while chats work on it (`server.awake`), as Settings says it. */
export const AWAKE_CHOICES = Object.freeze([
  { id: "power", label: "Plugged in", title: "While chats work here, as long as it is plugged in" },
  { id: "always", label: "Always", title: "While chats work here, on battery too, until 20% of it is left" },
  { id: "off", label: "Off", title: "It sleeps as its own settings say, whatever works here" },
]);
/** What that comes to now (services/awake.js `Awake`), in its row's line. @param {{ state: string, work: string } | undefined} now @param {string} mode */
export const awakeWords = (now, mode) =>
  mode === "off" ? "It sleeps as its own settings say, whatever works here"
  : now?.state === "held" ? (now.work ? `Held awake: ${now.work}` : "Held awake for a few minutes more")
  : now?.state === "battery" ? "On battery now, so it may sleep"
  : now?.state === "low" ? "Its battery is nearly empty, so it may sleep"
  : now?.state === "refused" ? "Its system does not let Filament hold it awake"
  : "Its screen still goes dark, and a closed lid still puts it to sleep";

/** What may be the same on the person's machines: its switch, what that is, and what the row says when pointed at. */
export const SAME = Object.freeze({
  memories: { path: "server.same.memories", label: "Memories", what: "Your rules and decisions, and what was learned in each project",
    title: "A project is the same by its repository's address, wherever its folder is. One you delete is deleted on each." },
  settings: { path: "server.same.settings", label: "Settings, skills and agents", what: "How Filament and its agents behave, your skills and your saved agents",
    title: "Folders, ports, limits, models, sign-ins and what agents may do without asking stay each machine's own." },
});
/**
 * What of this machine's goes to the person's others (`server.same.*`), in its switch's line: what that is, where it is
 * the same, then each machine it is not yet, by its name and why (app/memory-sync.js, same-sync.js `standing`).
 * @param {string | null} kept  null for switched off; else why this machine keeps its own though it is on, "" for shared
 * @param {any[]} machines  as GET /group lists them @param {string} it  this machine, as its page names it
 * @param {keyof typeof SAME} [of] @param {number} [but]  how many things stand differently, said under it
 */
export function sameWords(kept, machines, it, of = "memories", but = 0) {
  const { what } = SAME[of];
  if (kept === null) return { words: `${what}. Off: ${it} keeps its own and hears none of the others'`, warn: false };
  if (kept) return { words: `${what}. ${kept}`, warn: false };
  /** @type {string[]} */
  const same = [], rest = [];
  let warn = false;
  for (const { name, [of]: m, last } of machines.filter((x) => x[of] && !x.blocked)) {
    if (m.asking) rest.push(`taking in ${name}'s now`);
    else if (m.off) rest.push(`${name} keeps its own`);
    else if (m.same) same.push(name);
    else if (m.left) rest.push(`${name} could not take ${m.left === 1 ? "one of them" : `${m.left} of them`}: its own page says why`);
    else if (last && !last.answered) rest.push(`${name} is not reached: it hears what is new once it answers`);
    else if (m.words) rest.push(`${name}'s could not be read: ${m.words}`), (warn = true);
    else if (m.at) rest.push(`${name} has yet to take in what is new here`);
    else if (last) rest.push(`${name}'s Filament is older and shares none: update it`);
  }
  return { words: [what, same.length ? `the same on ${listWords(same)}${but ? `, but for the ${but === 1 ? "one" : but} below` : ""}` : "", ...rest].filter(Boolean).join(" · "), warn };
}

/** When a device lapses unused, as its row says it. @param {number} at */
const lapsesOn = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
/**
 * When a person's device lapses unused, in words (services/devices.js `expiresAt`, moved on by each use): "" where it
 * never does — an agents' device, a revoked one. @param {number | null | undefined} at @param {number} now
 */
export const expiryWords = (at, now) =>
  typeof at !== "number" ? "" : at <= now ? "Ran out: it went unused, pair it again" : `${lapsesOn(at)}, if unused`;

/** What a device paired here is, and what it may do. @param {{ kind?: string, scope?: string }} d */
export const mayWords = (d) => (d.scope === "agent" ? "Its agents' own sign-in" : d.scope === "view" ? "View-only: reads, changes nothing" : "Full: does everything you can");

/** When a device was last here, in its row of the list: what it may not do beside it. @param {{ scope?: string, lastSeenAt?: number | null, revokedAt?: number | null, expiresAt?: number | null }} d @param {number} now */
export const deviceWords = (d, now) =>
  d.revokedAt != null ? `Signed out ${agoWords(now - d.revokedAt)}`
    : typeof d.expiresAt === "number" && d.expiresAt <= now ? "Ran out unused"
      : [d.lastSeenAt ? sentence(agoWords(now - d.lastSeenAt)) : "Not used yet", d.scope === "view" ? "view-only" : ""].filter(Boolean).join(" · ");

/**
 * A code's links where the network's listener answers now, as the server makes them (admin/remote.js `pairLinks`): one
 * for each of its addresses, the code and the certificate's fingerprint in the fragment — so the listener turned on
 * after the code was made brings them, and turned off takes them away. @param {any} net  GET /remote/lan's answer
 * @param {string} code
 */
export const linksOf = (net, code) => {
  if (!net?.listening || !net.fingerprint) return [];
  const fp = String(net.fingerprint).replace(/[^0-9a-f]/gi, "").toUpperCase();
  return (Array.isArray(net.addresses) ? net.addresses : []).map((/** @type {string} */ u) => `${u}${PAIR_PAGE}#code=${encodeURIComponent(code)}&fp=${fp}`);
};
/**
 * A code's link on the tailnet, where Filament is served there (admin/remote.js `tailnetLink`): the code in the fragment,
 * no fingerprint. @param {any} ts  GET /remote/tailscale's answer @param {string} code
 */
export const tailnetLinkOf = (ts, code) => (ts?.address ? `${ts.address}${PAIR_PAGE}#code=${encodeURIComponent(code)}` : null);
/**
 * Whether a code's link is the tailnet's: the one with no fingerprint, an authority signing its certificate — a link on
 * the network's address always carries its own (admin/remote.js `pairLinks`). @param {string} link
 */
export const onTailnet = (link) => !/[#&]fp=/.test(String(link));

/** What the page says as its code's time is up and the list could not be read: whether a device took it is not known. */
export const RAN_OUT_UNREAD_WORDS = "The code's time is up, and whether a device took it in its last seconds could not be read: the list says, once Filament answers";
/** Where Tailscale is installed from, and where a tailnet's HTTPS certificates are turned on (services/tailscale.js). */
export const TAILSCALE_DOWNLOAD = "https://tailscale.com/download";
export const TAILSCALE_HTTPS = "https://login.tailscale.com/admin/dns";
/** What a phone says of a link's QR code on the tailnet: nothing, an authority signs its certificate. */
export const QR_TAILNET_WORDS = "Scan it with a phone signed in to your tailnet, or open the link there.";
/** And of one on the network's address: its own certificate warned of first, its fingerprint the one to compare. */
export const QR_LAN_WORDS = "Scan it with a phone on the same network, or open the link there. Its browser warns once about this computer's own certificate: go on where the fingerprint is the certificate's below.";

/** Where the QR encoder is (vendor/qr, qrcode-generator, MIT), loaded once a code's links are drawn. */
export const QR_MODULE = "../vendor/qr/qrcode.mjs";
/** The quiet zone round a QR code, in its modules: the four the standard asks, so a camera finds its edge. */
const QR_QUIET = 4;
/**
 * A link's QR code as an SVG's markup, for a phone's camera to open the link by: its dark modules one path, each row's
 * runs joined, inside its quiet zone, dark on white whatever the page's look. Built from numbers alone; "" where the
 * words fit no code or no encoder is given. @param {any} encoder  qrcode-generator's `qrcode` @param {string} text
 * @returns {string}
 */
export function qrSvg(encoder, text) {
  if (typeof encoder !== "function") return "";
  /** @type {any} */
  let q;
  try {
    // The smallest version the words fit, at level M: a phone's screen shot of it still reads.
    q = encoder(0, "M");
    q.addData(String(text), "Byte");
    q.make();
  } catch {
    return "";
  }
  const n = Number(q.getModuleCount());
  if (!Number.isInteger(n) || n < 21) return "";
  const size = n + QR_QUIET * 2;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c)) continue;
      let run = 1;
      while (c + run < n && q.isDark(r, c + run)) run++;
      d += `M${c + QR_QUIET} ${r + QR_QUIET}h${run}v1h-${run}z`;
      c += run - 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/**
 * What another machine's agents' device may do here, a switch each (services/devices.js GRANTS): its words, a quiet line
 * under them, and what it lets them do whole (`says`), of that machine by its name. `models` is read by the network's
 * door (front-door.js `lanDoor`, the remote-agents plan's m-door); `unasked` by their chats' and commands' mode (turn.js
 * `sessionMode`, exec.js `judged`); `codingAgents` by their chats' turn on a coding agent (acp-turn.js). `full`, on top
 * of `agents`, by all of them: their chats run as yours (devices.js `fullControl`), Act without asking and Use my coding
 * agents with it (`heldGrant`). `copies` by the admin gate (remote.js `COPY_ROUTES`): Run on from that machine alone;
 * `agents` holds it with it.
 */
export const GRANT_ROWS = Object.freeze([
  { grant: "agents", label: "Run its chats here", says: (/** @type {string} */ n) => `${n}'s agents may start chats here and run commands as you, in your project folders. What they ask comes to you on ${n}.` },
  { grant: "copies", label: "Run chats I send from it", sub: "by Run on there, in a copy of the project", says: (/** @type {string} */ n) => `${n} may send a copy of a project here for a chat of yours to run in, and bring its changes back (Run on). No agent of ${n}'s works here by it.` },
  { grant: "codingAgents", label: "Use my coding agents", says: (/** @type {string} */ n) => `${n}'s chats may run on the coding agents here (Claude Code, Codex, Cursor), on their sign-ins here, without your own MCP servers; Cursor still loads its own.` },
  { grant: "models", label: "Use my models and keys", sub: "what it runs counts in my usage", says: (/** @type {string} */ n) => `${n}'s chats may use the models set up here, on this machine's keys, sign-ins or its own GPU; never its coding agents. Usage counts what they spend.` },
  { grant: "unasked", label: "Act without asking", says: (/** @type {string} */ n) => `${n}'s threads here, and the single commands ${n} sends, run without asking when the chat on ${n} that sent them is in Full access. Off, Full access runs as Edit for them: their commands ask, and their command tasks and checks don't run.` },
  { grant: "full", label: "Full control", sub: "acts here as you, in any folder", says: (/** @type {string} */ n) => `On top of Run its chats here: ${n}'s agents act here as you, in any folder but Filament's own, with your settings, tools and memory, without asking. A command they run can read and change whatever your account can. Asks first.` },
]);
/** The grants Full control holds while it is on (services/devices.js `heldGrant`): their switches show on, and still. */
export const FULL_HOLDS = Object.freeze(["unasked", "codingAgents"]);

/**
 * What the confirm before Full control goes on says, on either machine: what it lets, and the line it crosses.
 * @param {string} who  whose agents, as the sentence opens @param {string} where  the machine they act on
 */
export const fullConfirmWords = (who, where) =>
  `${who} act on ${where} as you: their chats run with your settings, tools, MCP servers, skills and memory in any folder but Filament's own, their commands run without asking, and they use its coding agents. A command they run can read and change whatever your account on ${where} can, Filament's own keys and settings among it, and what it changes stays when you switch Full control off. Switch it on only for a machine of yours.`;

/** What another machine lets this one do, as its line says it; `short`, on the map's line between the two. */
export const THERE_GRANTS = Object.freeze([
  { grant: "agents", words: "run chats", short: "Run chats" },
  { grant: "codingAgents", words: "use its coding agents", short: "Coding agents" },
  { grant: "models", words: "use its models and keys", short: "Models" },
  { grant: "unasked", words: "act without asking", short: "Without asking" },
  { grant: "full", words: "act there as you", short: "Full control" },
]);

/** This machine's agents on another: its switch, and what it lets them do there. */
export const THERE_LABEL = "Run my chats there";
/** @param {string} name */
export const thereWords = (name) => `This machine's agents may start chats on ${name} and run commands there as you. What they ask comes to you here.`;
/** A machine's models in this Filament's chats (the remote-agents plan's m-ui): its switch, and what it does. */
export const MODELS_LABEL = "Use its models and keys";
/** @param {string} name */
export const modelsWords = (name) => `${name}'s models join the model picker here, on its keys and sign-ins: your conversation goes to ${name} for each call.`;
/** What Full control lets this Filament's agents do on another machine. @param {string} name */
export const fullWords = (name) =>
  `On top of ${THERE_LABEL}: this machine's agents act on ${name} as you, in any folder but Filament's own, with your settings, tools and memory there, without asking. A command they run there can read and change whatever your account can. Asks first.`;
/** Another machine's chats use this app's browser (b-remote): its switch, and what it does. */
export const BROWSER_LABEL = "Use my browser";
/** @param {string} name */
export const browserWords = (name) =>
  `Web pages agents open for your chats on ${name} show in this app, signed in to nothing of yours, where you watch them and take them over. Off, they open in Chrome on ${name}.`;
/** A machine's chats in this computer's left bar: its switch. */
export const LEFT_BAR_LABEL = "List its chats in the left bar";

/**
 * One coding agent's account on another machine, as its card says it (desktop/lib/machine-agents.js `AccountLine`): an
 * email it names masked, as this page masks one. @param {{ name: string, state: string, who: string | null }} a
 */
export const accountWords = (a) => {
  const who = a.who ? (a.who.includes("@") ? maskEmail(a.who) : a.who) : "";
  const state = a.state === "in" ? (who ? `signed in as ${who}` : "signed in") : a.state === "out" ? "nobody signed in" : a.state === "off" ? "off" : "not said yet";
  return `${a.name} ${state}`;
};
