// @ts-check
// How one of the person's machines that went to sleep is woken by another on its network: the magic packet, sent to
// everything on that network, which the sleeping machine's network adapter knows by its own address. Whether it wakes is
// that machine's to decide — its adapter, its system's settings, a Wi-Fi that lets no such packet through —, so it is
// known to be awake only once it answers.
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { lanIps } from "../lan-tls.js";

/** A network a machine is on: its adapter's own address there (`mac`), its IPv4 address and the network's mask. @typedef {{ mac: string, address: string, netmask: string }} Net */

/** The most networks of a machine kept. */
export const NETS_MOST = 4;
/** The port the packet goes to: its adapter reads what is in it, and no program need listen there. */
const WAKE_PORT = 9;
/** How many times it is sent, and how far apart: nothing says one was lost. */
const TIMES = 3;
const APART_MS = 150;

const MAC = /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/;
/** An IPv4 address as its number, or null. @param {unknown} v */
const ipOf = (v) => {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(v ?? ""))?.slice(1).map(Number);
  return parts?.every((n) => n < 256) ? parts.reduce((a, n) => a * 256 + n, 0) : null;
};
/** @param {number} n */
const ipText = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");

/** The networks this machine is on, the ones it makes for its own virtual machines left out (lan-tls.js `lanIps`). @param {NodeJS.Dict<import("node:os").NetworkInterfaceInfo[]>} [nets] @returns {Net[]} */
export function netsHere(nets = networkInterfaces()) {
  const real = new Set(lanIps(nets));
  return readNets(Object.values(nets).flatMap((list) => list ?? []).filter((n) => real.has(n.address)));
}
/** What another machine says of its networks, read. @param {unknown} v @returns {Net[]} */
export const readNets = (v) =>
  (Array.isArray(v) ? v : []).flatMap((n) => {
    const mac = String(n?.mac ?? "").toLowerCase().replaceAll("-", ":");
    return MAC.test(mac) && !/^(00:){5}00$/.test(mac) && ipOf(n?.address) !== null && ipOf(n?.netmask) ? [{ mac, address: String(n.address), netmask: String(n.netmask) }] : [];
  }).slice(0, NETS_MOST);

/** Whether two addresses are on one network, as both their masks say. @param {Net} a @param {Net} b */
const together = (a, b) => [a, b].every((n) => ((Number(ipOf(a.address)) & Number(ipOf(n.netmask))) >>> 0) === ((Number(ipOf(b.address)) & Number(ipOf(n.netmask))) >>> 0));
/** Each pair of networks, one of each machine's, that is one network. @param {readonly Net[]} from @param {readonly Net[]} to */
export const shared = (from, to) => from.flatMap((a) => to.filter((b) => together(a, b)).map((b) => ({ from: a, to: b })));

/** The packet: six bytes of ones, and the adapter's address sixteen times. @param {string} mac */
export const magicPacket = (mac) => {
  const one = Buffer.from(mac.replaceAll(":", ""), "hex");
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => one)]);
};

/**
 * The packet sent on each network this machine shares with one asleep. → whether any left here.
 * @param {readonly Net[]} to  the networks of the one asleep @param {{ here?: readonly Net[], socket?: typeof createSocket }} [o]
 */
export async function sendWake(to, { here = netsHere(), socket = createSocket } = {}) {
  const sent = await Promise.all(shared(here, to).map(({ from, to: net }) =>
    new Promise((/** @type {(ok: boolean) => void} */ done) => {
      const s = socket("udp4");
      const end = (/** @type {boolean} */ ok) => {
        try {
          s.close();
        } catch {}
        done(ok);
      };
      s.once("error", () => end(false));
      // From this machine's address on that very network: with another first, the packet would leave by it.
      s.bind(0, from.address, async () => {
        const mask = Number(ipOf(from.netmask));
        const everyone = ipText((Number(ipOf(from.address)) | ~mask) >>> 0);
        let ok = false;
        try {
          s.setBroadcast(true);
          for (let i = 0; i < TIMES; i++) {
            if (i) await new Promise((r) => setTimeout(r, APART_MS));
            for (const address of [everyone, "255.255.255.255"]) ok = (await new Promise((r) => s.send(magicPacket(net.mac), WAKE_PORT, address, (e) => r(!e)))) || ok;
          }
        } catch {}
        end(ok);
      });
    })));
  return sent.some(Boolean);
}
