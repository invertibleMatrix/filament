// @ts-check
// `filament embed`: the door a website's visitors come in by (`server.embed`, http/embed-door.js), as its owner sets it
// up: how it stands on the Filament that runs, a key pair for the website, and the example website Filament ships.
import { generateKeyPairSync } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CliError, EXIT } from "./client.js";
import { machineOf } from "./remotes.js";

export const EMBED_USAGE = "embed [keys | example <folder>]";
const EXAMPLE = fileURLToPath(new URL("../../starters/website", import.meta.url));

/**
 * Run `filament embed …`. → its answer in lines and as JSON.
 * @param {{ words: string[], flags: Record<string, string | true>, ready: () => Promise<{ client: any }> }} r
 *   `ready`: the Filament that runs, for how its door stands
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runEmbed({ words, flags, ready }) {
  const [verb, ...rest] = words;
  if (verb === "keys" && !rest.length) {
    const pair = generateKeyPairSync("ed25519");
    const json = { public: String(pair.publicKey.export({ format: "jwk" }).x), private: String(pair.privateKey.export({ type: "pkcs8", format: "pem" })) };
    return {
      json,
      lines: ["The public key, for this Filament's server.embed.keys:", `  ${json.public}`, "", "The private key, for your website's own secrets and nowhere else. Filament keeps no copy:", json.private.trimEnd()],
    };
  }
  if (verb === "example" && rest.length === 1) {
    if (machineOf(flags)) throw new CliError("the example is written on the machine you type at: leave --machine out", EXIT.usage);
    const dir = resolve(rest[0]);
    if (existsSync(dir) && readdirSync(dir).length) throw new CliError(`${dir} is not empty: name a new folder`, EXIT.failed);
    mkdirSync(dir, { recursive: true });
    for (const f of ["website.mjs", "page.html"]) cpSync(join(EXAMPLE, f), join(dir, f));
    return { json: { folder: dir }, lines: [`The example website is in ${dir}.`, `Start it: node "${join(dir, "website.mjs")}". It prints the line that starts a Filament for it.`] };
  }
  if (verb) throw new CliError(`usage: filament ${EMBED_USAGE}`, EXIT.usage);
  const { client } = await ready();
  const door = client.state?.embed || null;
  if (!door) return { json: { on: false }, lines: ["No website shows this Filament: server.embed is off. filament help embed says how to begin."] };
  return {
    json: door,
    lines: [
      door.listening ? `A website's visitors reach this Filament at ${door.listening.host}:${door.listening.port}.` : `The door for a website's visitors is on, and not open: ${door.error || "Filament is still starting"}.`,
      `  Named        ${door.name || "nothing yet (server.embed.name)"}`,
      `  Shown by     ${door.sites.join(", ") || "no website yet (server.embed.sites)"}`,
      `  Feed         ${door.feed || "none"}`,
      ...(door.full ? ["  Note         a ticket may open the whole of Filament (server.embed.full)"] : []),
    ],
  };
}
