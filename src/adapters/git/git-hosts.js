// @ts-check
// What GitHub and GitLab are asked for an account of the person's (app/git-logins.js): whose a token is and which
// organisations hold them, and — where Filament is registered there — signing in on the host's own page with a short
// code, a login made anew before it runs out. Every ask goes to the account's own host, over https, with the token in a
// header; a redirect is not followed, so no other host is handed it.
import { isLogin, lineOf, noreply } from "../../core/git-logins.js";

/** How long a host may take to answer one ask. */
export const HOST_ASK_MS = 15_000;
/** As many organisations as one account is read for: past them its owners are picked by hand, a repository at a time. */
const OWNERS_MAX = 300;
/** What the sign-in asks for: repositories, their workflow files, the organisations' names, and gists, as gh's own does. */
export const GITHUB_SCOPES = "repo read:org workflow gist offline_access";

/** A host's refusal, in words. `refused`: it does not take the token. */
export class HostError extends Error {
  /** @param {string} message @param {{ refused?: boolean, status?: number }} [o] */
  constructor(message, { refused = false, status = 0 } = {}) {
    super(message);
    this.refused = refused;
    this.status = status;
  }
}

/** @typedef {typeof fetch} Fetch */
/** Whose a token is. @typedef {{ id: string, login: string, name: string, email: string, owners: string[], scopes: string[] | null }} Whose */
/** A login the host gave: its token, and where it runs out, when and what makes it anew. @typedef {{ token: string, expiresAt?: number, refreshToken?: string, refreshBy?: number, scopes?: string[] }} Given */

/** Where a host's API is. @param {import("../../core/git-logins.js").GitHostKind} kind @param {string} host */
const apiOf = (kind, host) => (kind === "gitlab" ? `https://${host}/api/v4` : host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`);

/** @param {{ fetchImpl?: Fetch, now?: () => number, ms?: number }} [o] */
export function createGitHosts({ fetchImpl = fetch, now = Date.now, ms = HOST_ASK_MS } = {}) {
  /**
   * One ask of a host. Throws in words where it does not answer, or refuses.
   * @param {string} url @param {{ token?: string, form?: Record<string, string>, signal?: AbortSignal }} [o]
   */
  async function ask(url, { token = "", form, signal } = {}) {
    const host = new URL(url).host;
    /** @type {Response} */
    let r;
    try {
      r = await fetchImpl(url, {
        method: form ? "POST" : "GET",
        headers: { accept: "application/json", "user-agent": "Filament", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
        redirect: "manual",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms),
      });
    } catch (/** @type {any} */ e) {
      throw new HostError(e?.name === "TimeoutError" ? `${host} did not answer within ${Math.round(ms / 1000)} s` : `${host} could not be reached (${e?.cause?.code || e?.message || e})`);
    }
    const body = /** @type {any} */ (await r.json().catch(() => null));
    if (r.status === 401) throw new HostError(`${host} does not take this login: it was revoked, has run out, or is not whole`, { refused: true, status: 401 });
    if (!r.ok) throw new HostError(`${host} answered HTTP ${r.status}${typeof body?.message === "string" ? ` (${body.message.slice(0, 160)})` : ""}`, { status: r.status });
    return { body, headers: r.headers };
  }

  /** The names of what holds an account, in lower case; none where the token may not read them. @param {string} url @param {string} token @param {(row: any) => unknown} of */
  async function names(url, token, of) {
    /** @type {string[]} */
    const out = [];
    try {
      for (let page = 1; out.length < OWNERS_MAX; page++) {
        const { body } = await ask(`${url}${url.includes("?") ? "&" : "?"}per_page=100&page=${page}`, { token });
        const rows = Array.isArray(body) ? body : [];
        out.push(...rows.map((r) => lineOf(of(r), 100).toLowerCase()).filter(Boolean));
        if (rows.length < 100) break;
      }
    } catch (/** @type {any} */ e) {
      // A token narrowed to some repositories reads no organisations: the account is one all the same.
      if (e?.refused) throw e;
    }
    return [...new Set(out)];
  }

  /**
   * Whose a token is. Throws where the host does not take it.
   * @param {import("../../core/git-logins.js").GitHostKind} kind @param {string} host @param {string} token @returns {Promise<Whose>}
   */
  async function whose(kind, host, token) {
    const api = apiOf(kind, host);
    const { body: u, headers } = await ask(`${api}/user`, { token });
    const login = lineOf(kind === "gitlab" ? u?.username : u?.login);
    if (!isLogin(login) || u?.id == null) throw new HostError(`What answers at ${host} is no ${kind === "gitlab" ? "GitLab" : "GitHub"}`);
    const owners = await names(kind === "gitlab" ? `${api}/groups?min_access_level=10&top_level_only=true` : `${api}/user/orgs`, token, (r) => (kind === "gitlab" ? r?.path : r?.login));
    const said = headers.get("x-oauth-scopes");
    return {
      id: String(u.id),
      login,
      name: lineOf(u.name) || login,
      email: lineOf(kind === "gitlab" ? u.commit_email || u.public_email : u.email) || noreply(kind, host, u.id, login),
      owners,
      scopes: said === null ? null : said.split(",").map((s) => s.trim()).filter(Boolean),
    };
  }

  /** A sign-in's answer read as a login. @param {any} b @returns {Given} */
  const given = (b) => ({
    token: String(b.access_token),
    ...(Number(b.expires_in) > 0 ? { expiresAt: now() + Number(b.expires_in) * 1000 } : {}),
    ...(b.refresh_token ? { refreshToken: String(b.refresh_token) } : {}),
    ...(Number(b.refresh_token_expires_in) > 0 ? { refreshBy: now() + Number(b.refresh_token_expires_in) * 1000 } : {}),
    ...(typeof b.scope === "string" ? { scopes: b.scope.split(/[\s,]+/).filter(Boolean) } : {}),
  });

  return {
    whose,
    /**
     * A sign-in on GitHub's own page begun: the short code the person types there, and where.
     * @param {string} host @param {string} clientId
     */
    async signIn(host, clientId) {
      const { body: b } = await ask(`https://${host}/login/device/code`, { form: { client_id: clientId, scope: GITHUB_SCOPES } });
      if (!b?.device_code || !b?.user_code) throw new HostError(`${host} began no sign-in${b?.error_description ? `: ${String(b.error_description).slice(0, 160)}` : ""}`);
      return { device: String(b.device_code), code: String(b.user_code), url: `https://${host}/login/device`, every: Math.max(1, Number(b.interval) || 5) * 1000, until: now() + (Number(b.expires_in) || 900) * 1000 };
    },
    /**
     * Whether the person has signed in there yet: the login, or `wait` with how long to leave until the next look.
     * Throws where they refused it or the code ran out.
     * @param {string} host @param {string} clientId @param {{ device: string, every: number }} at
     * @returns {Promise<Given | { wait: number }>}
     */
    async signedIn(host, clientId, { device, every }) {
      const { body: b } = await ask(`https://${host}/login/oauth/access_token`, { form: { client_id: clientId, device_code: device, grant_type: "urn:ietf:params:oauth:grant-type:device_code" } });
      if (b?.access_token) return given(b);
      if (b?.error === "authorization_pending") return { wait: every };
      if (b?.error === "slow_down") return { wait: Math.max(every, Number(b.interval) * 1000 || 0) + 5000 };
      throw new HostError(b?.error === "access_denied" ? `The sign-in was refused at ${host}` : b?.error === "expired_token" ? "The code ran out before the sign-in: begin again" : `${host} gave no login${b?.error_description ? `: ${String(b.error_description).slice(0, 160)}` : ""}`);
    },
    /** A login made anew. The one it replaces, and what makes it anew, are spent. @param {string} host @param {string} clientId @param {string} refreshToken @returns {Promise<Given>} */
    async renew(host, clientId, refreshToken) {
      const { body: b } = await ask(`https://${host}/login/oauth/access_token`, { form: { client_id: clientId, grant_type: "refresh_token", refresh_token: refreshToken } });
      if (b?.access_token) return given(b);
      throw new HostError(`${host} renews this login no more${b?.error_description ? `: ${String(b.error_description).slice(0, 160)}` : ""}`, { refused: ["bad_refresh_token", "invalid_grant"].includes(String(b?.error)) });
    },
  };
}
