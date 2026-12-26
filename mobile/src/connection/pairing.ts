import type { Device, FilamentTransport } from "../../modules/filament-transport";

export type PairingInput =
  { link: string; name: string } | { address: string; code: string; fingerprint: string; name: string };

export type PairingReview = Readonly<{
  origin: string;
  fingerprint: string;
  name: string;
  pair(transport: Pick<FilamentTransport, "pair">, confirmed: PairingReview | null): Promise<Device>;
}>;

// Parse the fragment locally. Never pass a claim link to a browser, a network API or an error.
function readLink(link: string) {
  const match = /^(https:\/\/[^/?#]+)\/ui\/pair\.html#code=([^&#]+)&fp=([^&#]+)$/.exec(link.trim());
  if (!match || link.length > 1024) throw new Error("Invalid Filament link");
  return { address: match[1], code: match[2], fingerprint: match[3] };
}

function originOf(address: string) {
  const match = /^(?:https:\/\/)?([a-z0-9.-]+|\[[a-f0-9:.]+\])(?::([0-9]{1,5}))?\/?$/i.exec(address.trim());
  if (!match || address.length > 300) throw new Error("Invalid Filament address");
  const [, host, port] = match;
  if (port && (Number(port) < 1 || Number(port) > 65535)) throw new Error("Invalid Filament address");
  if (
    !host.startsWith("[") &&
    (host.length > 253 ||
      host.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))
  ) {
    throw new Error("Invalid Filament address");
  }
  try {
    const url = new URL("https://" + host + (port ? ":" + port : ""));
    // URL parsers can reinterpret shortened, octal and hexadecimal IPv4 strings.
    if (!host.startsWith("[") && url.hostname !== host.toLowerCase()) throw new Error();
    return url.origin;
  } catch {
    throw new Error("Invalid Filament address");
  }
}

function pinOf(value: string) {
  const pin = value.trim();
  if (!/^(?:[0-9a-f]{64}|(?:[0-9a-f]{2}:){31}[0-9a-f]{2})$/i.test(pin)) {
    throw new Error("Invalid Filament fingerprint");
  }
  return pin.toUpperCase().replace(/:/g, "").match(/../g)!.join(":");
}

export function reviewPairing(input: PairingInput): PairingReview {
  const fields = "link" in input ? readLink(input.link) : input;
  const origin = originOf(fields.address);
  const fingerprint = pinOf(fields.fingerprint);
  const raw = fields.code.trim();
  if (!/^[A-HJKMNP-Z2-9]{4}[- ]?[A-HJKMNP-Z2-9]{4}$/i.test(raw)) throw new Error("Invalid Filament code");
  const code = raw.toUpperCase().replace(/[- ]/, "");
  const typed = input.name.trim();
  if (!typed || typed.length > 64 || /[\p{Cc}\p{Cf}]/u.test(input.name))
    throw new Error("Invalid Filament device name");
  // Match the paired device label saved by cleanName in services/machine.js.
  const name = typed
    .replace(/[[［]/g, "(")
    .replace(/[\]］]/g, ")")
    .replace(/\s+/g, " ");

  // A rescan or edit creates a new review, even when the visible fields match.
  let submitted = false;
  const review: PairingReview = Object.freeze({
    origin,
    fingerprint,
    name,
    async pair(transport: Pick<FilamentTransport, "pair">, confirmed: PairingReview | null) {
      if (confirmed !== review) throw new Error("Confirm the fingerprint on this machine first");
      if (submitted) throw new Error("Pairing already attempted. Get a fresh code.");
      submitted = true;
      try {
        return await transport.pair({ origin, fingerprint, code, name });
      } catch {
        throw new Error("Could not pair. Check the machine and get a fresh code.");
      }
    },
  });
  return review;
}
