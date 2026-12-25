// @ts-check
// The person's accounts at GitHub and GitLab (Settings › Git accounts), kept in `git-accounts.json` in Filament's data
// folder: each with its token, which account a repository uses where the person picked one, the repositories whose SSH
// address goes over https instead, whether their other machines may ask for these logins, and when each last did; and
// whose accounts each of those machines lends this one, no login among them. The tokens are sealed with `secret.key`, as
// the configuration's secrets are, unless `server.encryptSecrets` is off.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tryRemoveFileSync } from "../files/remove-tree.js";
import { replaceFileSync } from "../files/replace-file.js";
import { loadKey, seal, open, isSealed } from "./config/secrets.js";

export const GIT_ACCOUNTS_FILE = "git-accounts.json";
/** The fields kept sealed. */
const SEALED = Object.freeze(["token", "refreshToken"]);

/**
 * An account as it is kept. `how`: a token typed (`token`), taken from gh's or git's own login on this computer (`gh`,
 * `git`), or signed in with the host's own page (`oauth`), which alone runs out (`expiresAt`) and is made anew by
 * `refreshToken` until `refreshBy`.
 * @typedef {import("../core/git-logins.js").GitAccount & { token?: string, refreshToken?: string, expiresAt?: number, refreshBy?: number, scopes?: string[], how: "token" | "gh" | "git" | "oauth", at: number }} KeptAccount
 */
/** @typedef {{ accounts: KeptAccount[], picks: Record<string, string>, https: { host: string, path: string, from: string[] }[], heard: Record<string, unknown>, lend: boolean, notTo: string[], used: Record<string, { at: number, repo: string, account: string }> }} GitAccountsState */

/** @returns {GitAccountsState} */
const none = () => ({ accounts: [], picks: {}, https: [], heard: {}, lend: true, notTo: [], used: {} });

/**
 * @param {{ dataDir: string | null, encrypt?: () => boolean, log?: (level: string, msg: string) => void }} o
 *   `encrypt`: whether secrets are sealed on disk now (`server.encryptSecrets`)
 */
export function createGitAccountStore({ dataDir, encrypt = () => true, log = () => {} }) {
  const file = dataDir ? join(dataDir, GIT_ACCOUNTS_FILE) : null;
  let state = none();

  /** An account's sealed fields opened; without its token where that cannot be (another key sealed it). @param {any} a @param {Buffer | null} key @returns {KeptAccount} */
  const opened = (a, key) => {
    const out = { ...a };
    for (const f of SEALED)
      if (isSealed(out[f])) {
        try {
          if (!key) throw new Error("no key");
          out[f] = open(out[f], key);
        } catch {
          delete out[f];
          out.ended = { at: Date.now(), why: "its login was sealed with another secret.key" };
        }
      }
    return out;
  };

  if (file)
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      const key = dataDir ? loadKey(dataDir, { create: false }) : null;
      state = {
        accounts: (Array.isArray(raw?.accounts) ? raw.accounts : []).filter((/** @type {any} */ a) => a && typeof a.id === "string" && typeof a.host === "string" && typeof a.login === "string").map((/** @type {any} */ a) => opened({ ...a, owners: Array.isArray(a.owners) ? a.owners.map(String) : [] }, key)),
        picks: Object.fromEntries(Object.entries(raw?.picks || {}).filter(([, v]) => typeof v === "string")),
        https: (Array.isArray(raw?.https) ? raw.https : []).filter((/** @type {any} */ r) => typeof r?.host === "string" && typeof r?.path === "string").map((/** @type {any} */ r) => ({ host: r.host, path: r.path, from: (Array.isArray(r.from) ? r.from : []).map(String) })),
        heard: raw?.heard && typeof raw.heard === "object" && !Array.isArray(raw.heard) ? raw.heard : {},
        lend: raw?.lend !== false,
        notTo: (Array.isArray(raw?.notTo) ? raw.notTo : []).map(String),
        used: Object.fromEntries(Object.entries(raw?.used || {}).filter(([, u]) => Number(/** @type {any} */ (u)?.at) > 0).map(([k, /** @type {any} */ u]) => [k, { at: Number(u.at), repo: String(u.repo ?? ""), account: String(u.account ?? "") }])),
      };
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") log("warn", `git accounts: ${GIT_ACCOUNTS_FILE} could not be read (${e.message}); every account must be added again`);
    }

  return {
    /** What is kept now. Read only. @returns {Readonly<GitAccountsState>} */
    get: () => state,
    /** Write the next state, then make it the store's: a save the disk refuses changes nothing. @param {Partial<GitAccountsState>} change */
    set(change) {
      const next = { ...state, ...change };
      if (file && dataDir) {
        mkdirSync(dataDir, { recursive: true });
        const key = encrypt() ? loadKey(dataDir) : null;
        const accounts = next.accounts.map((a) => (key ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, SEALED.includes(k) && typeof v === "string" ? seal(v, key) : v])) : a));
        const tmp = `${file}.${process.pid}.tmp`;
        try {
          writeFileSync(tmp, JSON.stringify({ version: 1, ...next, accounts }, null, 2), { mode: 0o600, flush: true });
          replaceFileSync(tmp, file);
        } catch (e) {
          tryRemoveFileSync(tmp);
          throw e;
        }
      }
      state = next;
    },
  };
}
