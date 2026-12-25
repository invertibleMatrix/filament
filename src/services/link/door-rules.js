// @ts-check
// How the two ends of a line know each other (services/link/door.js): each by the key its certificate carries, which its
// handshake proved it holds. The one that dials shows its key of the group. The door shows one that is its own alone:
// the process strangers talk to holds nothing that speaks for this machine anywhere else. The certificate says no name,
// as whoever scans the internet reads it.
import { createPrivateKey, createPublicKey } from "node:crypto";
import { selfSigned } from "../../core/x509.js";
import { isKey } from "../group/keys.js";

/**
 * What a stranger may take of the door. `under`: handshakes under way, `underEach` of them one address's; `each`, `all`:
 * begun a minute by one address and by every one; `addresses`: how many are counted at once; `held`: machines let in.
 */
export const DOOR_LIMITS = Object.freeze({ under: 64, underEach: 6, each: 40, all: 600, addresses: 5000, held: 64, handshakeMs: 10_000 });

/** One end's certificate for the line, by its key. @param {import("../group/keys.js").KeyPair} own @returns {{ key: string, cert: string }} */
export function linkIdentity(own) {
  const privateKey = createPrivateKey({ key: Buffer.from(own.private, "base64url"), type: "pkcs8", format: "der" });
  const { pem } = selfSigned({ privateKey, publicKey: createPublicKey(privateKey), name: "localhost", dns: ["localhost"] });
  return { key: /** @type {string} */ (privateKey.export({ type: "pkcs8", format: "pem" })), cert: pem };
}

/** The key the other end of a TLS connection proved it holds, as the group writes one; "" for none. @param {import("node:tls").TLSSocket} c */
export function keyOfPeer(c) {
  try {
    const key = c.getPeerX509Certificate()?.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
    return isKey(key) ? key : "";
  } catch {
    return "";
  }
}
