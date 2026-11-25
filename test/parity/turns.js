// @ts-check
// A turn's start and end, and the task graph's answers (the contract's TS, TE and GR items), for the conformance
// harness: each step brings an item about on a chat of its own, and its probe finds what reached the agent.

/** @typedef {import("../../src/core/parity/harness.js").Probe} Probe */
/** @typedef {import("./stage.js").Stage} Stage */
/** @typedef {import("./stage.js").Step} Step */

/** @type {Record<string, Step>} */
export const STEPS = {};

/** @param {Stage} stage @returns {Record<string, Probe>} */
export const probes = (stage) => (void stage, {});
