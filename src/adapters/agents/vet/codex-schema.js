// @ts-check
// Codex's app-server protocol as a program of it writes it out (`codex app-server generate-json-schema`, the stable
// API): the methods each side sends, the items a thread holds, and what a thread and a turn take — the pin Filament
// speaks (codex/schema-pin.js, written by scripts/codex-schema.mjs), and what a newer Codex is checked against before
// Filament moves to it (check.js).
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The bundle with every definition of the protocol's second version, the one Filament speaks. */
const BUNDLE = "codex_app_server_protocol.v2.schemas.json";

/** The methods a union of messages carries. @param {any} union @returns {string[]} */
const methodsOf = (union) => (union?.oneOf || union?.anyOf || []).map((/** @type {any} */ v) => v?.properties?.method?.enum?.[0]).filter(Boolean);

/**
 * The pin from a folder `generate-json-schema` wrote: what each side sends, the items a thread holds, and the fields
 * `thread/start`, `thread/resume`, `thread/fork` and `turn/start` take.
 * @param {string} dir @param {string} version
 */
export function pinOf(dir, version) {
  /** @param {string} f */
  const read = (f) => JSON.parse(readFileSync(join(dir, f), "utf8"));
  const defs = read(BUNDLE).definitions || {};
  /** @param {string} name */
  const fields = (name) => Object.keys(defs[name]?.properties || {}).sort();
  return {
    codex: version,
    requests: methodsOf(read("ClientRequest.json")).sort(),
    serverRequests: methodsOf(read("ServerRequest.json")).sort(),
    notifications: methodsOf(read("ServerNotification.json")).sort(),
    items: /** @type {string[]} */ ((defs.ThreadItem?.oneOf || []).map((/** @type {any} */ v) => v?.properties?.type?.enum?.[0]).filter(Boolean)),
    threadStart: fields("ThreadStartParams"),
    threadResume: fields("ThreadResumeParams"),
    threadFork: fields("ThreadForkParams"),
    turnStart: fields("TurnStartParams"),
  };
}

/** @typedef {ReturnType<typeof pinOf>} CodexPin */

/**
 * What of a pin another one lacks, by part (`requests: thread/goal/set`): the names Filament speaks that a newer Codex
 * no longer has. Empty where it has them all.
 * @param {Omit<CodexPin, "codex">} pinned @param {Omit<CodexPin, "codex">} other @returns {string[]}
 */
export function pinLacks(pinned, other) {
  /** @type {(keyof Omit<CodexPin, "codex">)[]} */
  const parts = ["requests", "serverRequests", "notifications", "items", "threadStart", "threadResume", "threadFork", "turnStart"];
  return parts.flatMap((part) => pinned[part].filter((name) => !other[part].includes(name)).map((name) => `${part}: ${name}`));
}
