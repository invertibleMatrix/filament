// @ts-check
// Signing in to a remote MCP server reads no answer without bound (adapters/tools/mcp-oauth.js): the probe takes the
// status and challenge from the headers and lets the body go unread — an SSE stream that never ends holds nothing —, and
// so does the DELETE that closes the session it opened; a document a sign-in reads (resource and authorization-server
// metadata, the registration's answer, the token answers) is read to `SIGN_IN_DOC_MAX` and no further, and one past it
// fails its step in words (core/lines.js `bodyWords`). A sign-in whose answers are within the bound goes through as
// before. Fake servers only: the OAuth fake on 127.0.0.1 (helpers/oauth-mcp-fake.js), answers past the bound given in
// its place by a fetch of the test's own, and a server of the test's own whose streams never end.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { bodyWords } from "../src/core/lines.js";
import { authorizeUrl, pkcePair } from "../src/core/oauth.js";
import { BACK_PATH } from "../src/app/sessions/mcp-sign-in.js";
import { SIGN_IN_DOC_MAX, SignInError, discover, exchange, probe, refresh, register, revoke } from "../src/adapters/tools/mcp-oauth.js";
import { startOAuthMcp, pressAllow } from "./helpers/oauth-mcp-fake.js";
import { scaledMs, until } from "./helpers/wait.js";

const BACK = `http://127.0.0.1:4321${BACK_PATH}`;
/** What a step past the bound says of the answer. */
const PAST = bodyWords(SIGN_IN_DOC_MAX);
/** What one piece of a body a fake answer sends holds. */
const PIECE = 64 * 1024;
/** How long a body past the bound is here: eight times it, so one read whole is plain from the tally. */
const LONG = 8 * SIGN_IN_DOC_MAX;
const encoder = new TextEncoder();

/** A stream of `text` in pieces, as a server's comes, `tally.pulled` the characters it gave so far. @param {string} text @param {{ pulled: number }} tally */
const piecesOf = (text, tally) => {
  let at = 0;
  return new ReadableStream({
    pull(c) {
      if (at >= text.length) return c.close();
      const piece = text.slice(at, (at += PIECE));
      tally.pulled += piece.length;
      c.enqueue(encoder.encode(piece));
    },
  });
};
/**
 * An answer of `doc` as JSON with a field past the bound after its own — a document that reads whole, were it read
 * whole —, in pieces, `tally.pulled` what was read of it.
 * @param {number} status @param {Record<string, unknown>} doc @param {{ pulled: number }} tally
 */
const longJson = (status, doc, tally) => new Response(piecesOf(JSON.stringify({ ...doc, padding: "x".repeat(LONG) }), tally), { status, headers: { "content-type": "application/json" } });
/**
 * Read no further than the bound: what came of it is the bound, the piece that took it past, and the one the stream
 * had queued ahead of the read.
 * @param {{ pulled: number }} tally
 */
const readToBound = (tally) => assert.ok(tally.pulled > SIGN_IN_DOC_MAX && tally.pulled <= SIGN_IN_DOC_MAX + 2 * PIECE, `${tally.pulled} characters were read`);

/**
 * Fetch to the fake, the answers `turned` names by path given in its place.
 * @param {Record<string, (init: RequestInit | undefined) => Response | Promise<Response>>} turned @returns {typeof fetch}
 */
const fetchWith = (turned) => async (url, init) => {
  const own = turned[new URL(String(url)).pathname];
  return own ? own(init) : fetch(url, init);
};

/** @type {{ close: () => Promise<unknown> }[]} */
const fakes = [];
const fake = async (/** @type {any} */ o = {}) => {
  const f = await startOAuthMcp(o);
  fakes.push(f);
  return f;
};
after(() => Promise.all(fakes.map((f) => f.close())));

/** The fake's sign-in found and Filament registered, as a sign-in's start does. @param {any} f @param {typeof fetch} [fetchImpl] */
const registered = async (f, fetchImpl = fetch) => {
  const found = await discover(f.url, { challenge: (await probe(f.url, {}, { fetchImpl })).challenge, fetchImpl });
  const client = await register(found.auth, { redirectUri: BACK, fetchImpl });
  return { found, client, rec: { tokenEndpoint: found.auth.token_endpoint, ...(found.auth.revocation_endpoint ? { revocationEndpoint: found.auth.revocation_endpoint } : {}), ...client, resource: found.resource } };
};
/** The code the fake's page sends the browser back with, and its verifier. @param {any} found @param {string} clientId */
const codeBack = async (found, clientId) => {
  const { verifier, challenge } = pkcePair(randomBytes(32));
  const back = await pressAllow(authorizeUrl(found.auth.authorization_endpoint, { clientId, redirectUri: BACK, challenge, state: "s", resource: found.resource }));
  return { code: String(back.searchParams.get("code")), verifier };
};

describe("the probe reads the headers alone", () => {
  // (fails before: yes — the probe read the answer's body to its end, `res.text()`, and an SSE stream that never ends
  // has none: it waited for ever, holding what the server sent)
  test("an answer that is an SSE stream that never ends: its status and challenge at once, the stream and the session's DELETE answer let go of", async () => {
    /** @type {string[]} */
    const closed = [];
    /** @type {string[]} */
    const asked = [];
    const server = createServer((req, res) => {
      asked.push(`${req.method} ${req.headers["mcp-session-id"] || ""}`);
      req.resume();
      res.on("close", () => closed.push(String(req.method)));
      const challenge = req.method === "POST" ? { "www-authenticate": 'Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource", scope="read"' } : {};
      res.writeHead(req.method === "POST" ? 401 : 200, { "content-type": "text/event-stream", "mcp-session-id": "s-1", ...challenge });
      res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: { data: "x".repeat(1000) } })}\n\n`);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(null)));
    const url = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}/mcp`;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    try {
      const answer = await Promise.race([probe(url, {}), new Promise((resolve) => (timer = setTimeout(resolve, scaledMs(5_000), "still waiting")))]);
      assert.deepEqual(answer, { status: 401, challenge: { resourceMetadata: "https://mcp.example/.well-known/oauth-protected-resource", scope: "read" } });
      assert.deepEqual(asked, ["POST ", "DELETE s-1"], "the session it opened was closed");
      await until(() => closed.length === 2, "both streams let go of");
    } finally {
      clearTimeout(timer);
      server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve(null)));
    }
  });
});

describe("a document past the bound fails its step in words", () => {
  // (fails before: yes — each document was read whole, `res.json()`, and one past 1 MiB went through: the sign-in found)
  test("resource metadata, and authorization server metadata: read to the bound and no further, said with its host", async () => {
    const f = await fake();
    const host = new URL(f.origin).host;
    const prm = { pulled: 0 };
    const challenge = (await probe(f.url, {})).challenge;
    await assert.rejects(
      discover(f.url, { challenge, fetchImpl: fetchWith({ "/.well-known/oauth-protected-resource/mcp": () => longJson(200, { resource: f.url, authorization_servers: [`${f.origin}/as`] }, prm) }) }),
      (e) => e instanceof SignInError && e.message === `${host} sent its resource metadata as ${PAST}`,
    );
    readToBound(prm);
    const meta = { pulled: 0 };
    const as = { issuer: `${f.origin}/as`, authorization_endpoint: `${f.origin}/as/authorize`, token_endpoint: `${f.origin}/as/token`, code_challenge_methods_supported: ["S256"] };
    await assert.rejects(
      discover(f.url, { challenge, fetchImpl: fetchWith({ "/.well-known/oauth-authorization-server/as": () => longJson(200, as, meta) }) }),
      (e) => e instanceof SignInError && e.message === `${host} sent its authorization server metadata as ${PAST}`,
    );
    readToBound(meta);
  });

  // (fails before: yes — the page was read whole, all 8 MiB of it, before it was found no JSON; that it is no document
  // and the next address is asked held before too, and is kept)
  test("a site's own page past the bound at an address guessed for the metadata is no document: read no further, the next address asked", async () => {
    const f = await fake({ challenge: "bare" });
    const page = { pulled: 0 };
    const found = await discover(f.url, {
      challenge: (await probe(f.url, {})).challenge,
      fetchImpl: fetchWith({
        "/.well-known/oauth-protected-resource/mcp": () => new Response(piecesOf(`<!doctype html><title>Our site</title>${"<p>x</p>".repeat(LONG / 8)}`, page), { headers: { "content-type": "text/html" } }),
        "/.well-known/oauth-protected-resource": (init) => fetch(`${f.origin}/.well-known/oauth-protected-resource/mcp`, init),
      }),
    });
    readToBound(page);
    assert.equal(found.auth.token_endpoint, `${f.origin}/as/token`);
  });

  // (fails before: yes — the registration was read whole and its client_id taken: Filament registered)
  test("a registration's answer: read to the bound, said as no registration, the client made on its site asked for", async () => {
    const f = await fake();
    const tally = { pulled: 0 };
    const { found } = await registered(f);
    const fetchImpl = fetchWith({ "/as/register": () => longJson(201, { client_id: "client-x", token_endpoint_auth_method: "none" }, tally) });
    await assert.rejects(register(found.auth, { redirectUri: BACK, fetchImpl }), (e) => {
      assert.ok(e instanceof SignInError);
      assert.equal(e.message, `${new URL(f.origin).host} answered Filament's registration with ${PAST}: give the client ID you made on its site`);
      assert.deepEqual([e.needsClient, e.turnedDown, e.refused], [true, null, false]);
      return true;
    });
    readToBound(tally);
  });

  // (fails before: yes — the token answers were read whole and their tokens taken: the code exchanged, the sign-in renewed)
  test("a token answer, the code's exchange's and a renewal's: read to the bound, said in words, no refusal", async () => {
    const f = await fake();
    const host = new URL(f.origin).host;
    const { found, client, rec } = await registered(f);
    const tokens = { access_token: "at-x", token_type: "Bearer", expires_in: 3600, refresh_token: "rt-x" };
    const exchanged = { pulled: 0 };
    const { code, verifier } = await codeBack(found, client.clientId);
    await assert.rejects(exchange(rec, { code, verifier, redirectUri: BACK, fetchImpl: fetchWith({ "/as/token": () => longJson(200, tokens, exchanged) }) }), (e) => {
      assert.ok(e instanceof SignInError);
      assert.deepEqual([e.message, e.refused], [`${host} answered the token request with ${PAST}`, false]);
      return true;
    });
    readToBound(exchanged);
    const renewed = { pulled: 0 };
    await assert.rejects(refresh({ ...rec, refreshToken: "rt-1" }, { fetchImpl: fetchWith({ "/as/token": () => longJson(200, tokens, renewed) }) }), (e) => {
      assert.ok(e instanceof SignInError);
      assert.deepEqual([e.message, e.refused], [`${host} answered the token request with ${PAST}`, false]);
      return true;
    });
    readToBound(renewed);
  });

  // (fails before: yes — the refusal's body was read whole, all 8 MiB of it; that it is still a refusal by its status,
  // which ends the sign-in, held before too, and is kept)
  test("a refusal past the bound is still a refusal, by its status", async () => {
    const f = await fake();
    const { rec } = await registered(f);
    const tally = { pulled: 0 };
    const fetchImpl = fetchWith({ "/as/token": () => new Response(piecesOf("x".repeat(LONG), tally), { status: 400 }) });
    await assert.rejects(refresh({ ...rec, refreshToken: "rt-1" }, { fetchImpl }), (e) => {
      assert.ok(e instanceof SignInError);
      assert.deepEqual([e.message, e.refused], [`${new URL(f.origin).host} refused (HTTP 400)`, true]);
      return true;
    });
    readToBound(tally);
  });
});

// (fails before: no — a guard that a sign-in whose answers are within the bound goes through as it did)
test("a sign-in within the bound goes through: found, registered, the code exchanged, renewed, and signed out of", async () => {
  const f = await fake();
  const answer = await probe(f.url, {});
  assert.equal(answer.status, 401);
  assert.equal(answer.challenge?.resourceMetadata, `${f.origin}/.well-known/oauth-protected-resource/mcp`);
  const { found, client, rec } = await registered(f);
  assert.deepEqual([found.resource, found.auth.issuer, found.auth.registration_endpoint, client.clientId], [f.url, `${f.origin}/as`, `${f.origin}/as/register`, "client-1"]);
  const { code, verifier } = await codeBack(found, client.clientId);
  const tokens = await exchange(rec, { code, verifier, redirectUri: BACK, now: () => 1_000 });
  assert.match(tokens.accessToken, /^at-1-\d+$/);
  assert.equal(tokens.expiresAt, 1_000 + 3600 * 1000);
  const renewed = await refresh({ ...rec, refreshToken: tokens.refreshToken });
  assert.match(renewed.accessToken, /^at-1-\d+$/);
  assert.notEqual(renewed.accessToken, tokens.accessToken);
  assert.equal(await revoke({ ...rec, refreshToken: renewed.refreshToken }), true);
  assert.deepEqual(f.seen.revoked, [renewed.refreshToken]);
  assert.equal(await revoke({ ...rec, revocationEndpoint: `${f.origin}/as/nowhere`, refreshToken: "rt-0" }), false, "an address that answers 404 was not told");
});
