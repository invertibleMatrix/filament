// @ts-check
// How this machine is reached, for Settings › Machines: the presses of its network listener and its tailnet's share —
// Windows Firewall's Allow, a new key, Tailscale asked again —, what of the tailnet is said, and what keeps other
// machines from reaching it, each with the press that clears it.
import { NEW_KEY_WORDS } from "./machine-words.js";

/** @typedef {ReturnType<typeof createNet>} Net */
/** How one way in stands: `on`, its setting; `open`, whether others get in by it now; the words, a warning where they are one. @typedef {{ on: boolean, open: boolean, reading?: boolean, warn: boolean, words: string }} Reach */

/**
 * @param {{ live: import("./machine-reads.js").Live, call: (path: string, o?: any) => Promise<any>, ask: (q: any) => Promise<boolean>,
 *   toast: (msg: string, kind?: string) => void, said: (e: any) => string, draw: () => void }} io
 */
export function createNet({ live, call, ask, toast, said, draw }) {
  /** What was pressed and has no answer yet. @type {Set<"allow" | "key" | "tail" | "share">} */
  const busy = new Set();
  /** The tailnet's names and addresses shown: hidden until the person asks, as a page may be on a shared screen. */
  let shown = false;
  /** @param {"allow" | "key" | "tail" | "share"} what @param {() => Promise<unknown>} press @param {string} not  what a refusal says first */
  const once = async (what, press, not) => {
    if (busy.has(what)) return;
    busy.add(what);
    draw();
    try {
      await press();
    } catch (/** @type {any} */ e) {
      toast(`${not}: ${hush(said(e))}`, "err");
    }
    busy.delete(what);
    draw();
  };
  /** Words that may name the tailnet, its names left out while they are hidden. @param {string} words */
  const hush = (words) => {
    if (shown || !words) return words;
    const t = live.tail || {};
    let out = String(words);
    for (const id of [t.enable, t.artifacts, t.address, t.name, t.tailnet, t.login]) if (id) out = out.replaceAll(id, "…");
    return out.replace(/\b(?:[\w-]+\.)+ts\.net\b/gi, "…");
  };

  /** Filament's firewall rule for the port: Windows asks the person here to confirm. */
  const allow = () => once("allow", async () => {
    const got = await call("/remote/lan/firewall", { method: "POST", body: {} });
    live.lan = { ...live.lan, firewall: got?.firewall ?? live.lan?.firewall };
    toast(got?.firewall?.open ? "Windows Firewall lets this network reach Filament" : "The rule is made");
  }, "Not allowed");
  /**
   * New key: the network listener's key and certificate made anew (POST /remote/lan/new-key), once the person said so —
   * every device paired over the network pairs again. Renewal keeps the key; this alone changes it.
   */
  const newKey = async () => {
    if (busy.has("key") || !(await ask({ title: "Make a new key?", description: NEW_KEY_WORDS, confirmLabel: "New key", destructive: true }))) return;
    await once("key", async () => {
      live.lan = { ...live.lan, ...(await call("/remote/lan/new-key", { method: "POST", body: {} })) };
      toast("A new key and certificate: pair each device again");
    }, "No new key");
  };
  /** Tailscale asked again, after the person turned on what it asked for. */
  const retry = () => once("tail", async () => {
    const got = await live.retakeTail();
    if (got?.address) toast(shown ? `Shared on your tailnet at ${got.address}` : "Shared on your tailnet");
  }, "Not asked again");
  /**
   * How this machine stands on its network: whether others get to it now (`open`), and that, or what stands in the way,
   * in words. One verdict for the list, the details and a code's sheet: a setting that is on says nothing of it.
   * @param {import("../lib/config-rows.js").ConfigKit} kit @param {string} [it]  this machine, as a sentence names it @returns {Reach}
   */
  const onLan = (kit, it = "this computer") => {
    if (kit.cfg.server?.lan?.enabled !== true) return { on: false, open: false, warn: false, words: `Off: nothing on your network reaches ${it}` };
    const n = live.lanOf(kit);
    if (!n) return { on: true, open: false, reading: true, warn: false, words: "Reading where it listens…" };
    const why = n.unread ? `Where it listens could not be read: ${n.unread}` : n.error ? `It does not listen: ${n.error}`
      : !n.addresses?.length ? "On, but this computer is on no network now" : n.hostOnly || (n.firewall && !n.firewall.open ? n.firewall.words : "");
    return why ? { on: true, open: false, warn: true, words: why } : { on: true, open: !!n.listening, warn: false, words: `${n.addresses[0].replace(/^https:\/\//, "")}${n.firewall ? " · the firewall lets it through" : ""}` };
  };
  /** And over Tailscale. @param {import("../lib/config-rows.js").ConfigKit} kit @param {string} [it] @param {string} [there]  this machine's name, where the page is another machine's @returns {Reach} */
  const onTail = (kit, it = "this computer", there = "") => {
    const t = live.tailOf(kit);
    const on = kit.cfg.server?.tailscale?.serve === true;
    /** @param {string} words @param {boolean} [warn] */
    const no = (words, warn = on) => ({ on, open: false, warn, words });
    if (t?.installed === false) return no(`Tailscale is not installed on ${it}`);
    if (t?.installed && !t.running) return no(`Tailscale is ${t.stateSaid || "not running"} ${there ? `on ${there}: sign in from its icon there` : "here: sign in from its icon"}`);
    if (!on) return no("Off: turn on to reach it from anywhere you are signed in to Tailscale");
    if (!t) return { ...no("Reading Tailscale…", false), reading: true };
    const why = t.error || t.unread;
    // Said beside whatever else is wrong: the address may stand all the same.
    const funnel = t.funnel ? "Funnel is on: anyone on the internet reaches its address, and still pairs with a code" : "";
    const words = [why ? hush(why) : "", funnel].filter(Boolean).join(". ") || (t.address && !t.https ? "HTTPS certificates are off for your tailnet" : "");
    return { on, open: !!t.address, warn: !!words, words: words || (t.address ? (shown ? String(t.address).replace(/^https:\/\//, "") : "On · its name on your tailnet is hidden") : "On") };
  };
  /** The firewall read again. */
  const lookAgain = () => void live.readLan(true).then(draw);

  /**
   * What keeps other machines from reaching this one, each with the press that clears it, for where a code is made:
   * nothing shared yet, a listener that did not start, no network, addresses that open from here alone, Windows Firewall.
   * @param {import("../lib/config-rows.js").ConfigKit} kit @param {boolean} reached  a link of the code's shows, or waits on Show
   * @param {() => void} openNet  where a listener that did not start is set right
   * @returns {{ words: string, act?: { label: string, press: () => void, busy: boolean } }[]}
   */
  const steps = (kit, reached, openNet) => {
    /** @param {string} path */
    const turnOn = (path) => () => void once("share", () => kit.setField(path, true), "Not turned on");
    if (kit.cfg.server?.lan?.enabled !== true)
      return reached ? [] : [
        { words: "Nothing on your network reaches this computer yet. Turn it on, and others open Filament here over https; they still need a code.", act: { label: busy.has("share") ? "Turning on…" : "Turn on", press: turnOn("server.lan.enabled"), busy: busy.has("share") } },
        ...(live.tail?.installed && live.tail.running && kit.cfg.server?.tailscale?.serve !== true
          ? [{ words: "Or share it with your own machines on Tailscale.", act: { label: "Share on Tailscale", press: turnOn("server.tailscale.serve"), busy: busy.has("share") } }] : []),
      ];
    const n = live.lanOf(kit);
    if (!n) return reached ? [] : [{ words: "Reading where it listens…" }];
    if (n.unread || n.error) return reached ? [] : [{ words: `It does not listen on your network: ${n.unread || n.error}.`, act: { label: "Network settings", press: openNet, busy: false } }];
    if (n.listening && !n.addresses?.length && !reached) return [{ words: "This computer is on no network now: connect it to one, and its link shows here." }];
    if (n.hostOnly) return [{ words: n.hostOnly }];
    return n.firewall && !n.firewall.open ? [{ words: n.firewall.words, ...(n.firewall.fix ? { act: { label: busy.has("allow") ? "Allowing…" : "Allow", press: () => void allow(), busy: busy.has("allow") } } : {}) }] : [];
  };

  return {
    allow, newKey, retry, lookAgain, steps, hush, onLan, onTail,
    /** @param {"allow" | "key" | "tail" | "share"} what */
    busy: (what) => busy.has(what),
    shown: () => shown,
    show: () => {
      shown = !shown;
      draw();
    },
  };
}
