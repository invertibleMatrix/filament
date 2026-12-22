// @ts-check
// Signing in to a remote MCP server (HarnessV4_Settings_Plan HS-7, HS-D82 to HS-D91): a sign-in started from a
// server's row, the browser sent to the server's own page and back to Filament's address, the code exchanged and the
// tokens kept sealed by the server's address; the token handed to each engine — Filament's own agent asks for it with
// each request and has it renewed on a 401, a coding agent is given it as its server's header when its session opens
// (HS-D88) — and a sign-out. A sign-in in progress has no clock (HS-D87): it waits for the browser, Cancel, another
// Sign in, or Filament's stop. An address keeps several accounts (HarnessV4_Space_Plan S4b, SG-D2), each by the name the
// person gave it, under `signInKey`: the main one under the address alone, as every sign-in was kept before.
import { randomBytes } from "node:crypto";
import { ACCOUNT_RE, MAIN_ACCOUNT, accountOf, accountWords, accountsAt, addressOf, authorizeUrl, hostOf, ownAuthorization, pkcePair, signInKey, unguessable } from "../../core/oauth.js";
import { SignInError, discover, exchange, probe, refresh as renewTokens, register, revoke } from "../../adapters/tools/mcp-oauth.js";
import { refusal } from "./service.js";

/** Where the server's page sends the browser back to (HS-D85), under Filament's own address. */
export const BACK_PATH = "/api/mcp-servers/sign-in/back";
const CHAT_SIGN_IN_MS = 10 * 60_000;

/**
 * A sign-in in progress, or just finished and not yet read by the page that started it: `key`, what it is kept under —
 * its address and `account`, "" for main (S4b).
 * @typedef {{ id: string, name: string, address: string, key: string, account: string, host: string, state: string, verifier: string, redirectUri: string,
 *   client: import("../../services/mcp-sign-ins.js").Client, clientKey: string, resource: string, scope?: string,
 *   auth: import("../../adapters/tools/mcp-oauth.js").AuthServer, page: string, status: "waiting" | "done" | "failed",
 *   words: string, onDone?: () => void, from?: string, active?: () => boolean, expiresAt?: number, tab?: string, timer?: ReturnType<typeof setTimeout> }} Pending
 *   `from`: the place whose row started it (a list's scope), whose rows alone show it where it is for another account
 */
/**
 * What a row shows of a server's sign-in (HS-D91): signed in, ended by the server and why, waiting for the browser,
 * or asked for by the server (a test's or a chat's connect met its challenge, HS-D83, or a look did) — or, where the
 * place picks an account no sign-in is kept for, beside others at the address; `refused`: its registration turned
 * Filament down (`why`, `at`, its `docs`), until a registration goes through. `account`: the one the place uses, as
 * words; `accounts`: those kept at the address, main first (S4b); `states`: each of those signed in or ended by its
 * server (a connector's Details lists them, Product's redesign of 12-10).
 * @typedef {{ state: "in" | "ended" | "waiting" | "asks" | "refused", host: string, account: string, accounts: string[], states: Record<string, "in" | "ended">,
 *   why?: string, at?: number, docs?: string, id?: string, page?: string }} SignInState
 */

/**
 * Filament's MCP door as a turn reaches it (http/mcp-connector.js, s6 g-gateway): `set` gives the chat's servers as its
 * turn lists them, each at the door's address and by its own name, and holds what the turn gave for their questions
 * (`ask`), their folder (`cwd`), the environment one over stdio starts from (`env`), the record (`said`), how long
 * they stay unasked (`idleMs`), whether a turn of the chat runs (`busy`), the clock of a turn nobody watches on a call
 * of a server with none of its own (`idle`, core/call-clock.js `unwatchedClock`) and what hears of a call its agent
 * made itself handed back (`handedBack`, s6 g-time) and how its agent was given each server (`reach`, s6 g-ui), and
 * what judges each call where its agent's program asks nobody for them (`judge`, Cursor's SDK); `drop` lets go of a
 * chat's servers,
 * settled once they have gone; `stopCalls` stops the calls its agent was handed back to wait on (s6 g-time), at the
 * person's stop; `close` of all.
 * @typedef {{ set: (base: string, chat: string, list: readonly any[], o?: { cwd?: string, roots?: string[], env?: Record<string, string | undefined> | null, ask?: ((form: any, o: { signal?: AbortSignal | null }) => Promise<any>) | null, said?: (line: string) => void, idleMs?: number, busy?: (() => boolean) | null, idle?: { ms: number, words: string } | null, redact?: (() => ((text: string) => string) | null) | null, handedBack?: ((h: import("../../core/ports.js").HandedBack) => void) | null, reach?: ((r: import("../../core/ports.js").McpReach) => void) | null, judge?: ((calls: { name: string, input: Record<string, any>, reads: boolean }[], what: string, o: { signal?: AbortSignal | null }) => Promise<unknown>) | null, off?: ((server: string) => string | null) | null }) => Promise<import("../../adapters/agents/turn-bridge.js").ChatServer[]>,
 *   drop: (chat: string, why?: string) => Promise<void>, stopCalls?: (chat: string, why: string) => void, close: () => Promise<void> }} ConnectorDoor
 */

/** How long a sign-in's page was open before its silence says anything of its registration. */
const UNANSWERED_MS = 5_000;

/**
 * @param {{ store: ReturnType<typeof import("../../services/mcp-sign-ins.js").createSignInStore>, selfBase: () => string,
 *   fetchImpl?: typeof fetch, now?: () => number, random?: (n: number) => Buffer, log?: (level: string, msg: string) => void }} deps
 *   `selfBase`: where Filament reaches itself (AppDeps), which the browser comes back to
 */
export function createMcpSignIns({ store, selfBase, fetchImpl = fetch, now = Date.now, random = randomBytes, log = () => {} }) {
  /** @type {Map<string, Pending>} */
  const pending = new Map();
  /** A waiting sign-in's id by its `state`, taken away at its return: a state is good once. @type {Map<string, string>} */
  const byState = new Map();
  /** A chat's sign-in holds its account through discovery and registration, before a browser can wait for it. @type {Set<string>} */
  const starting = new Set();
  /** Renewals in flight by sign-in: two requests that meet a 401 at once renew once. @type {Map<string, Promise<{ ok: boolean, words?: string }>>} */
  const renewing = new Map();
  /**
   * The sign-ins (an address and an account) whose server asks for one Filament does not hold, since Filament started:
   * one it asked, or one signed out of, until a sign-in or a test that meets no ask.
   * @type {Set<string>}
   */
  const asking = new Set();
  /** @param {string} key */
  const signInHost = (key) => {
    const at = key.indexOf("#");
    return `${hostOf(key)}${at >= 0 ? ` (${key.slice(at + 1)})` : ""}`;
  };
  // A fresh token the resource still refused. Keep the grant until the person signs in again or signs out.
  /** @type {Set<string>} */
  const rejected = new Set();
  /** A new grant retires failures across aliases and chats, even after an immediate sign-out.
   * Token renewal is the same grant. @type {Map<string, number>} */
  const grants = new Map();
  /** The sign-ins whose server `look` asked since Filament started, and the looks under way: one look each. */
  const looked = new Set();
  /** @type {Map<string, Promise<boolean>>} */
  const looking = new Map();

  const redirectUri = () => `${selfBase()}${BACK_PATH}`;

  /**
   * A sign-in with new tokens: when they run out is theirs alone, never the old ones' (nor a `life` kept before 11-07).
   * @param {import("../../services/mcp-sign-ins.js").SignIn} rec @param {{ accessToken: string, refreshToken?: string, expiresAt?: number, scope?: string }} t
   */
  const withNew = (rec, t) => {
    const { expiresAt: _ran, life: _lived, ...kept } = rec;
    return { ...kept, ...t };
  };

  /** @param {string} id */
  const forget = (id) => {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(id);
    byState.delete(p.state);
  };

  /**
   * The registration the server no longer knows let go, so the next sign-in makes a new one; a client given stays.
   * @param {string} clientKey @param {string} clientId
   */
  const dropClient = (clientKey, clientId) => {
    const kept = store.client(clientKey);
    if (kept && !kept.given && kept.clientId === clientId) store.dropClient(clientKey);
  };
  /**
   * The kept registrations whose page opened and never came back, by their key, and since when: a server that forgot one
   * says so on its own page alone. The next sign-in registers anew, unless it replaces the page at once
   * (`UNANSWERED_MS`). @type {Map<string, { clientId: string, at: number }>}
   */
  const unanswered = new Map();

  /** Library waits until cancelled. An abandoned chat request must release the account. @param {Pending} p */
  const waiting = (p) => {
    if (p.status !== "waiting" || pending.get(p.id) !== p) return false;
    if (!p.active) return true;
    const expired = p.expiresAt != null && now() >= p.expiresAt;
    if (!expired && p.active()) return true;
    p.status = "failed";
    p.words = expired ? "The sign-in request expired. Start again in the chat." : "The chat’s connector changed.";
    forget(p.id);
    return false;
  };

  /**
   * Start a sign-in for a server (HC-143): what it asks for found, Filament registered where it was not yet (or the
   * client given, HS-D86), and the address of the server's page to open. One already waiting for the same account at
   * the address is replaced (HC-158).
   * @param {{ name: string, url: string, headers?: Record<string, string>, clientId?: string, clientSecret?: string, remote?: boolean, account?: string, onDone?: () => void, from?: string, active?: () => boolean, recovery?: boolean, tab?: string }} o
   *   `remote`: the page asking is on another computer (HC-156); `account`: the account it is kept as (S4b), main
   *   where it names none; `onDone`: what follows once it is kept (the place that asked picks the new account); `from`:
   *   the place that asked. A bound selection must remain `active` through the return. Only chat recovery expires.
   */
  async function start({ name, url, headers = {}, clientId = "", clientSecret = "", remote = false, account = "", onDone, from = "", active, recovery = !!active, tab = "" }) {
    const host = hostOf(url);
    if (remote) throw refusal(400, `Sign in from a browser on Filament's computer: ${host}'s page sends the browser back to 127.0.0.1, which is Filament only there`);
    if (ownAuthorization(headers)) throw refusal(409, `${name} carries its own Authorization header, which goes as written: take it off in Edit to sign in instead`);
    const acct = accountOf(account);
    if (acct && !ACCOUNT_RE.test(acct)) throw refusal(400, `An account's name is letters, digits, space, . _ -, 32 at most ("${MAIN_ACCOUNT}" is the first's), not "${acct.slice(0, 40)}"`);
    const address = addressOf(url);
    const key = signInKey(address, acct);
    const busy = () => [...pending.values()].some((p) => p.key === key && waiting(p));
    const check = () => {
      if (active && (!active() || (recovery && busy()))) throw refusal(409, "This sign-in request has changed. Check the chat’s connectors again.");
    };
    if (recovery) {
      if (starting.has(key) || busy())
        throw refusal(409, "Sign-in for this account is already in progress.");
      starting.add(key);
    }
    /** The page the server's metadata names for how to use it, for a refusal to point to. */
    let docs = "";
    try {
      const answer = await probe(url, headers, { fetchImpl });
      check();
      if (answer.status < 400) throw new SignInError(`${host} lets Filament in as it is: it needs no sign-in`, { none: true });
      const found = await discover(url, { challenge: answer.challenge, fetchImpl });
      check();
      docs = found.docs || "";
      const back = redirectUri();
      const clientKey = `${found.auth.issuer}|${back}`;
      /** @type {import("../../services/mcp-sign-ins.js").Client | null} */
      let client = clientId ? { clientId, ...(clientSecret ? { clientSecret } : {}), authMethod: clientSecret ? "client_secret_basic" : "none", at: now(), given: true } : store.client(clientKey);
      const kept = client && !client.given ? client : null;
      const opened = unanswered.get(clientKey);
      if (kept && opened?.clientId === kept.clientId && now() - opened.at >= UNANSWERED_MS) client = await register(found.auth, { redirectUri: back, fetchImpl, now }).catch(() => kept);
      if (!client) client = await register(found.auth, { redirectUri: back, fetchImpl, now });
      check();
      if (client !== kept) {
        store.putClient(clientKey, client);
        unanswered.delete(clientKey);
      } else if (opened?.clientId !== kept.clientId) unanswered.set(clientKey, { clientId: kept.clientId, at: now() });
      // Registered, or a client given: a refusal kept from before no longer stands.
      store.dropRefusal(address);
      for (const p of [...pending.values()]) if (p.key === key) forget(p.id);
      const { verifier, challenge } = pkcePair(random(32));
      const state = unguessable(random(32));
      const id = unguessable(random(12));
      const page = authorizeUrl(found.auth.authorization_endpoint, { clientId: client.clientId, redirectUri: back, challenge, state, resource: found.resource, ...(found.scope ? { scope: found.scope } : {}) });
      // A closed tab may never collect its result. Drop the registration at the chat request's deadline.
      const owner = recovery ? { tab, expiresAt: now() + CHAT_SIGN_IN_MS, timer: setTimeout(() => forget(id), CHAT_SIGN_IN_MS).unref() } : {};
      pending.set(id, { id, name, address, key, account: acct, host, state, verifier, redirectUri: back, client, clientKey, resource: found.resource, ...(found.scope ? { scope: found.scope } : {}), auth: found.auth, page, status: "waiting", words: "", ...(active ? { active } : {}), ...owner, ...(onDone ? { onDone } : {}), ...(from ? { from } : {}) });
      byState.set(state, id);
      log("info", `mcp sign-in: ${name}${acct ? ` (${acct})` : ""} waits for its page on ${hostOf(found.auth.authorization_endpoint)}`);
      return { id, url: page, host };
    } catch (e) {
      if (!(e instanceof SignInError)) throw e;
      check();
      // A client made by hand is made with the address the browser comes back to, so the page is told it; a registration
      // turned down, with the service's own words and its documentation, says so before that route — and is kept, so
      // its row says so after a restart too, over what a look finds.
      const turned = e.turnedDown ? { turnedDown: e.turnedDown, ...(docs ? { docs } : {}) } : {};
      if (e.turnedDown) {
        store.putRefusal(address, { at: now(), why: e.turnedDown.said || `HTTP ${e.turnedDown.status}`, ...(docs ? { docs } : {}) });
        log("info", `mcp sign-in: ${name}'s registration was turned down: ${e.message}`);
      }
      throw refusal(e.needsClient ? 409 : 400, `${name}: ${e.message}`, e.needsClient ? { needsClient: true, host: hostOf(url), redirectUri: redirectUri(), ...turned } : e.none ? { none: true } : {});
    } finally {
      if (recovery) starting.delete(key);
    }
  }

  /**
   * The browser back from the server's page (HS-D85): a `state` Filament is waiting for, once; the code exchanged and
   * the sign-in kept. The words are what its tab says.
   * @param {URLSearchParams} q @param {unknown} [expected]  the particular browser sheet accepting a paste
   * @returns {Promise<{ ok: boolean, words: string, none?: boolean }>}
   */
  async function back(q, expected) {
    const state = q.get("state") || "";
    const id = byState.get(state);
    const p = id ? pending.get(id) : null;
    // `none`: no sign-in of this Filament's waits for it — a return another machine's Filament may wait for.
    if (!p || p.status !== "waiting")
      return { ok: false, none: true, words: "Filament is not waiting for this sign-in: it was cancelled or started again, or Filament restarted since. Press Sign in again on the server's row." };
    if (expected !== undefined && expected !== id)
      return { ok: false, words: "This address belongs to another sign-in. Paste it in the sheet that opened that page." };
    byState.delete(state);
    unanswered.delete(p.clientKey);
    const fail = (/** @type {string} */ why) => {
      p.status = "failed";
      p.words = why;
      log("info", `mcp sign-in: ${p.name}'s did not finish: ${why}`);
      return { ok: false, words: `${p.name}'s sign-in did not finish: ${why}.` };
    };
    const changed = "the request was cancelled or the chat’s connector changed";
    if (!waiting(p)) return fail(p.words || changed);
    const error = q.get("error");
    if (error) return fail(error === "access_denied" ? "you said no on its page" : `its page answered ${error}${q.get("error_description") ? ` (${q.get("error_description")})` : ""}`);
    const iss = q.get("iss");
    if (iss && iss.replace(/\/+$/, "") !== p.auth.issuer.replace(/\/+$/, "")) return fail(`the page that answered names another server (${iss})`);
    const code = q.get("code");
    if (!code) return fail("its page came back with no code");
    const rec = {
      issuer: p.auth.issuer,
      tokenEndpoint: p.auth.token_endpoint,
      ...(p.auth.revocation_endpoint ? { revocationEndpoint: p.auth.revocation_endpoint } : {}),
      clientId: p.client.clientId,
      ...(p.client.clientSecret ? { clientSecret: p.client.clientSecret } : {}),
      authMethod: p.client.authMethod,
      resource: p.resource,
      ...(p.scope ? { scope: p.scope } : {}),
    };
    try {
      const tokens = await exchange(rec, { code, verifier: p.verifier, redirectUri: p.redirectUri, fetchImpl, now });
      if (!waiting(p)) return fail(p.words || changed);
      store.put(p.key, withNew({ ...rec, at: now() }, tokens));
      grants.set(p.key, (grants.get(p.key) || 0) + 1);
      renewing.delete(p.key);
      rejected.delete(p.key);
      asking.delete(p.key);
    } catch (e) {
      if (!(e instanceof SignInError)) throw e;
      if (!waiting(p)) return fail(p.words || changed);
      if (/invalid_client/.test(e.message)) dropClient(p.clientKey, p.client.clientId);
      return fail(e.message);
    }
    const as = p.account ? ` as ${p.account}` : "";
    p.status = "done";
    p.words = `Signed in on ${p.host}${as}`;
    log("info", `mcp sign-in: ${p.name} signed in on ${p.host}${as}`);
    try {
      p.onDone?.();
    } catch (e) {
      log("warn", `mcp sign-in: ${p.name} signed in${as}, but its place could not be set to use it: ${/** @type {any} */ (e)?.message || e}`);
    }
    return { ok: true, words: `Signed in to ${p.name}${as}: you can close this tab and go back to Filament.` };
  }

  /**
   * Where a sign-in started from a page stands; a finished one is told once, then forgotten. `account`: the one it
   * signs in as, where that is not main (S4b).
   * @param {string} id @param {string} [tab] Only the initiating tab follows a chat sign-in with its bound Test.
   */
  function status(id, tab = "") {
    const p = pending.get(id);
    const gone = { status: "gone", words: "Filament is not waiting for this sign-in any more: press Sign in again" };
    if (!p) return gone;
    if (p.status !== "waiting" && p.expiresAt != null && now() >= p.expiresAt) {
      forget(id);
      return gone;
    }
    if (!waiting(p)) {
      // Library follows the wait too. Let it refresh without consuming the composer's result.
      if (p.tab !== undefined && p.tab !== tab) return gone;
      forget(id);
    }
    return { status: p.status, words: p.words, name: p.name, host: p.host, ...(p.account ? { account: p.account } : {}) };
  }

  /** @param {string} id */
  const cancel = (id) => {
    const p = pending.get(id);
    if (!p || !waiting(p)) return { cancelled: false };
    forget(id);
    return { cancelled: true };
  };

  /**
   * What a server's row shows of the sign-in of the account its place picks (main where it picks none), or null: none
   * at the address, or the server carries its own Authorization header.
   * @param {string} url @param {Record<string, string> | null | undefined} headers @param {unknown} [account]
   * @param {string} [from]  the place whose row asks: a wait for another account shows on that place's row alone
   * @returns {SignInState | null}
   */
  function stateOf(url, headers, account = "", from = "") {
    if (!url || ownAuthorization(headers)) return null;
    let address;
    try {
      address = addressOf(url);
    } catch {
      return null;
    }
    const key = signInKey(address, account);
    const kept = accountsAt(address, store.addresses());
    /** @type {Record<string, "in" | "ended">} */
    const states = Object.fromEntries(kept.map((a) => [accountWords(a), store.get(signInKey(address, a))?.ended || rejected.has(signInKey(address, a)) ? "ended" : "in"]));
    const said = { host: hostOf(url), account: accountWords(account), accounts: kept.map(accountWords), states };
    // A sign-in waiting at the address — of this account, else of another one started from a row of this place (Sign in
    // with another account…) — is the row's to show, with its page and Cancel, until it ends. Another place's wait for
    // another account is not (found by the Hunter on S4b: project B's row showed A's wait, with A's Cancel).
    const waits = [...pending.values()].filter((p) => p.address === address && waiting(p));
    const wait = waits.find((p) => p.key === key) || (from ? waits.find((p) => p.from === from) : undefined);
    if (wait) return { state: "waiting", ...said, account: accountWords(wait.account), id: wait.id, page: wait.page };
    const rec = store.get(key);
    // A registration turned down stands over an ask: Sign in tries again, and its sheet says why.
    const turned = rec ? null : store.refusal(address);
    if (turned) return { state: "refused", ...said, why: turned.why, at: turned.at, ...(turned.docs ? { docs: turned.docs } : {}) };
    // An account the place picks with no sign-in, beside others at the address: it asks for its own.
    if (!rec) return asking.has(key) || said.accounts.length ? { state: "asks", ...said } : null;
    if (rejected.has(key)) return { state: "ended", ...said, why: "The server refused its renewed sign-in." };
    return rec.ended ? { state: "ended", ...said, why: rec.ended.why } : { state: "in", ...said };
  }

  /**
   * Sign out of one account at a server's address (HS-D90, S4b): its tokens forgotten now, the server told where it
   * offers that, not waited on; its row asks for a sign-in again. The address's other accounts stay. False when it
   * was not signed in.
   * @param {string} url @param {unknown} [account]
   */
  function signOut(url, account = "") {
    const key = signInKey(addressOf(url), account);
    const rec = store.get(key);
    if (!rec) return { signedOut: false, told: false };
    store.drop(key);
    rejected.delete(key);
    renewing.delete(key);
    asking.add(key);
    const as = accountOf(account) ? ` as ${accountOf(account)}` : "";
    void revoke(rec, { fetchImpl }).then((told) => log("info", `mcp sign-in: signed out of ${hostOf(url)}${as}${told ? "; it was told" : ""}`));
    return { signedOut: true, told: !!rec.revocationEndpoint && !rec.ended };
  }

  /**
   * Sign out of every account at a server's address (S4b): what removing the last server at it does (HC-152).
   * @param {string} url
   */
  function signOutEvery(url) {
    const address = addressOf(url);
    let signedOut = false;
    for (const a of accountsAt(address, store.addresses())) signedOut = signOut(url, a).signedOut || signedOut;
    return { signedOut };
  }

  /**
   * Whether a server wants a sign-in, asked before anyone presses anything (the owner's of 10-26: Linear's row said
   * nothing of one until a test): one MCP request with no sign-in, once per sign-in since Filament started, where Filament
   * holds none, the server asked for none yet and it carries no Authorization of its own. A 401 with a Bearer challenge
   * has its row ask, as a chat's connect reads one (adapters/tools/mcp-client.js); any other answer, or none, leaves the
   * row as it was, for its test to say. True where it asks now.
   * @param {string} url @param {Record<string, string> | null | undefined} headers @param {unknown} [account]
   * @returns {Promise<boolean>}
   */
  function look(url, headers, account = "") {
    if (!url || ownAuthorization(headers)) return Promise.resolve(false);
    let key;
    try {
      key = signInKey(addressOf(url), account);
    } catch {
      return Promise.resolve(false);
    }
    if (store.get(key) || asking.has(key)) return Promise.resolve(asking.has(key));
    const under = looking.get(key);
    if (under || looked.has(key)) return under || Promise.resolve(false);
    looked.add(key);
    const run = probe(url, headers || {}, { fetchImpl })
      .then((a) => {
        if (a.status !== 401 || !a.challenge || store.get(key)) return false;
        asking.add(key);
        return true;
      }, () => false)
      .finally(() => looking.delete(key));
    looking.set(key, run);
    return run;
  }

  /**
   * A server reached at an address answered a test as one account: with no sign-in Filament holds for it, it does not
   * ask for one.
   * @param {string} url @param {unknown} [account]
   */
  function answered(url, account = "") {
    const key = signInKey(addressOf(url), account);
    if (!store.get(key)) asking.delete(key);
  }

  /**
   * New tokens for one sign-in (an address and an account, `signInKey`), one renewal at a time; a refusal ends the
   * sign-in (HS-D89), `ended`; one that failed otherwise (the server's sign-in page not answering) may go through later.
   * `asks`: there is no sign-in to renew.
   * @param {string} key
   * @returns {Promise<{ ok: boolean, words?: string, asks?: boolean, ended?: boolean }>}
   */
  function renew(key) {
    const inFlight = renewing.get(key);
    if (inFlight) return inFlight;
    const host = signInHost(key);

    // A sign-out or a new grant supersedes this request, including a late refusal.
    const current = () => renewing.get(key) === run;
    const changed = { ok: false, words: "The account changed while signing in. Try again." };
    const run = (async () => {
      const rec = store.get(key);
      if (!rec) return { ok: false, asks: true };
      if (rec.ended || rejected.has(key)) return { ok: false, ended: true, words: `signed out by ${host}: sign in again in Library › Plugins & Connectors` };
      try {
        const t = await renewTokens(/** @type {any} */ (rec), { fetchImpl, now });
        if (!current()) return changed;
        store.put(key, withNew(rec, t));
        log("info", `mcp sign-in: the token for ${host} was renewed`);
        return { ok: true };
      } catch (e) {
        if (!(e instanceof SignInError)) throw e;
        if (!current()) return changed;
        if (!e.refused) return { ok: false, words: `its sign-in on ${host} could not be renewed just now. Try again later.` };
        if (/invalid_client/.test(e.message)) dropClient(`${rec.issuer}|${redirectUri()}`, String(rec.clientId));
        store.end(key, e.message, now());
        log("info", `mcp sign-in: ${host} ended its sign-in`);
        return { ok: false, ended: true, words: `signed out by ${host}: sign in again in Library › Plugins & Connectors` };
      }
    })().finally(() => {
      if (current()) renewing.delete(key);
    });
    renewing.set(key, run);
    return run;
  }

  /**
   * The token of one sign-in, renewed first when it has run out; null with why when there is none to send.
   * @param {string} key
   * @returns {Promise<{ token: string | null, words?: string, renewed?: boolean, ended?: boolean }>}
   */
  async function tokenFor(key) {
    const rec = store.get(key);
    if (rec?.ended || rejected.has(key)) {
      const host = signInHost(key);
      const why = rec?.ended ? `signed out by ${host}` : `${host} refused its renewed sign-in`;
      return { token: null, ended: true, words: `${why}: sign in again in Library › Plugins & Connectors` };
    }
    if (!rec?.accessToken) return { token: null };
    if (!(rec.expiresAt && rec.expiresAt <= now())) return { token: rec.accessToken };
    const r = await renew(key);
    return r.ok ? { token: store.get(key)?.accessToken || null, renewed: true } : { token: null, words: r.words, ended: r.ended };
  }

  /**
   * Filament's own agent's door to the sign-ins (the MCP client's `auth`): the header for a request, asked for each
   * time, and a renewal when the server answers 401 — where Filament holds no sign-in, the server's ask is kept for its
   * row (HS-D83). Each of the account the server's place picks (S4b).
   * @type {import("../../adapters/tools/mcp-client.js").McpAuth}
   */
  const auth = {
    grant(url, account = "") {
      return grants.get(signInKey(addressOf(url), account)) || 0;
    },
    current(url, headers, account = "") {
      if (ownAuthorization(headers)) return null;
      const key = signInKey(addressOf(url), account);
      const token = store.get(key)?.accessToken;
      return token && !rejected.has(key) ? `Bearer ${token}` : null;
    },
    rejected(url, account, bearer) {
      const key = signInKey(addressOf(url), account);
      const token = store.get(key)?.accessToken;
      if (token && bearer === `Bearer ${token}`) rejected.add(key);
    },
    prepare(url, headers, account = "") {
      if (ownAuthorization(headers)) return Promise.resolve({ token: null });
      return tokenFor(signInKey(addressOf(url), account));
    },
    async header(url, headers, account = "") {
      if (ownAuthorization(headers)) return null;
      const t = await tokenFor(signInKey(addressOf(url), account));
      return t.token ? `Bearer ${t.token}` : null;
    },
    async renew(url, headers, account = "") {
      if (ownAuthorization(headers)) return { ok: false, asks: true };
      const key = signInKey(addressOf(url), account);
      if (!store.get(key)) asking.add(key);
      return renew(key);
    },
  };

  /**
   * The chat's servers a coding agent is given, each through Filament's door (http/mcp-connector.js, s6 g-gateway; HS-D88,
   * HC-149; the owner's of 11-07), whose client adds a signed-in one's token — of the account its place picks (S4b) — to
   * each request and renews it there: the agent holds no token, and a renewal changes nothing it was given, so its
   * session goes on. One whose sign-in ended, or that holds no token, is left out, since the agent would meet only a
   * refusal there. The record's words name each signed-in one, never a token.
   * @template {{ name: string, url?: string, headers?: Record<string, string>, account?: string }} S
   * @param {readonly S[]} list
   * @returns {{ list: S[], words: string[] }}
   */
  function forAgent(list) {
    /** @type {S[]} */
    const out = [];
    /** @type {string[]} */
    const words = [];
    for (const s of list) {
      if (!s?.url || ownAuthorization(s.headers)) {
        out.push(s);
        continue;
      }
      let address;
      try {
        address = addressOf(s.url);
      } catch {
        out.push(s);
        continue;
      }
      const key = signInKey(address, s.account);
      const rec = store.get(key);
      if (!rec) {
        out.push(s);
        continue;
      }
      const host = `${hostOf(s.url)}${accountOf(s.account) ? ` as ${accountOf(s.account)}` : ""}`;
      if (rec.ended || !rec.accessToken) {
        words.push(`mcp: the chat's server ${s.name} is left out: ${rec.ended ? `signed out by ${host} (sign in again in Library › Plugins & Connectors)` : `no token for ${host}`}`);
        continue;
      }
      out.push(s);
      words.push(rejected.has(key)
        ? `mcp: the chat's server ${s.name} needs a new sign-in on ${host}`
        : `mcp: the chat's server ${s.name} is given through Filament, with its sign-in on ${host}`);
    }
    return { list: out, words };
  }

  /**
   * The address a server's page sends the browser back to, which an app made by hand on a service's site is made with:
   * a sign-in's sheet shows it before anything starts (Product's redesign of 12-10, 16).
   */
  const backAt = redirectUri;

  return { start, back, status, cancel, stateOf, look, signOut, signOutEvery, answered, auth, forAgent, backAt };
}
