// What a pairing's code says, scanned or typed: where the computer answers, the code that works once, and the
// certificate that proves the computer. The computer writes it (src/http/admin/remote.js pairLinks, tailnetLink).

/** The port a computer is asked at on a network where none is said: src/services/lan-tls.js LAN_PORT. */
const PORT = 20343;
/** The page a link opens in a browser: src/http/guards.js PAIR_PAGE. */
const PAGE = "/ui/pair.html";
const CODE_LETTERS = 8;

export type Link = {
  origin: string;
  /** The certificate's fingerprint. On a network, without one, the person compares it. */
  print?: string;
  code: string;
};

const SHAPE = /^(?:(https?):\/\/)?(\[[0-9a-f:.]+\]|[^\s/?#:@[\]\\]+)(?::(\d{1,5}))?(\/[^\s?#]*)?(?:\?[^\s#]*)?(?:#(\S*))?$/i;

/** On the tailnet an authority vouches for the certificate, and the connection checks it as any site's. */
export const onTailnet = (origin: string) => /^https:\/\/[^/:]+\.ts\.net(:|$)/i.test(origin);
/** One that is its home's door, from anywhere (src/services/link/phone.js). */
export const fromAnywhere = (origin: string) => origin.startsWith("line://");
export const hostOf = (origin: string) => origin.replace(/^(?:https|line):\/\//, "").replace(/:\d+$/, "");

/** A code as the computer writes it, while it is typed too. */
export function codeOf(text: string) {
  const letters = text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LETTERS);
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}
export const isCode = (code: string) => code.length === CODE_LETTERS + 1;

/** An address or a whole link as the person typed it. `plain`: one that goes in the clear, which pairs nothing. */
export function readAddress(text: string): (Link & { plain: boolean; page: boolean }) | null {
  const [, scheme, host, port, path, words = ""] = SHAPE.exec(text.trim()) ?? [];
  if (!host) return null;
  const said = Object.fromEntries(words.split("&").map((pair) => pair.split("=")));
  const name = `https://${host.toLowerCase()}`;
  const at = port ?? (scheme || onTailnet(name) ? "443" : String(PORT));
  const print = String(said.fp ?? "").toLowerCase();
  return {
    origin: at === "443" ? name : `${name}:${at}`,
    ...(/^[0-9a-f]{64}$/.test(print) ? { print } : {}),
    code: codeOf(String(said.code ?? "")),
    plain: scheme?.toLowerCase() === "http",
    page: path === PAGE,
  };
}

/** A scanned code. `other`: none of Filament's. `plain`: one for a browser on the computer itself. */
export function readScan(text: string): Link | "other" | "plain" {
  const link = readAddress(text);
  if (!link?.page || !isCode(link.code)) return "other";
  return link.plain ? "plain" : link;
}

/** A fingerprint as the computer shows it, in four lines a person can compare. */
export const printLines = (print: string) =>
  (print.toUpperCase().match(/.{16}/g) ?? []).map((line) => line.match(/../g)!.join(":"));
