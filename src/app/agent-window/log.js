// @ts-check
// What a chat's turn puts into its coding agent's session, written to the chat's log as it goes in (services/memory/
// given-log.js): the blocks its session opened with or its prompt carried, the words said while it works, and where the
// agent compacted its own context. A write that fails costs the turn nothing.
import { givenBlocks } from "../../adapters/agents/context.js";
import { estimateTokens } from "../../core/tokens.js";
import { kindLabel } from "./pieces.js";

/** @typedef {import("../../services/memory/given-log.js").Given} Given */

/**
 * @param {{ archive: any, chain: string, turn: () => number | null, session: () => string | null, upstream: string }} o
 */
export function turnLog({ archive, chain, turn, session, upstream }) {
  /** @param {readonly Given[]} given @returns {number[]} */
  const write = (given) => {
    try {
      return archive.given.add({ chain, turn: turn(), session: session(), upstream }, given);
    } catch {
      return [];
    }
  };
  return {
    /** What the turn's first prompt gave the session, by the bridge's own account of it. @param {any} given */
    began(given) {
      const blocks = givenBlocks(given);
      if (!blocks.length) return;
      write(blocks.map((b) => ({ way: b.way, what: b.id, tokens: b.tokens ?? estimateTokens(b.text || ""), ...(b.text ? { text: b.text } : {}) })));
      try {
        archive.given.trim(chain);
      } catch {}
    },
    /**
     * Words said while it worked. `back`: what its compaction took, put back. The answer takes them out again, where
     * they did not go in after all. @param {string} text @param {{ way?: "turn" | "tail", back?: boolean }} [o]
     */
    said(text, { way = "turn", back = false } = {}) {
      const words = text.trim();
      if (!words) return () => {};
      const ids = write([{ way, what: back ? "back" : "note", tokens: estimateTokens(words), text: words }]);
      return () => {
        try {
          archive.given.drop(ids);
        } catch {}
      };
    },
    /** The agent compacted its own context. @param {{ tokensBefore?: number, tokensAfter?: number, manual?: boolean, compactionId?: string, result?: string }} e */
    compacted(e) {
      if (e.result === "failed") return;
      write([{ way: "compaction", what: String(e.compactionId || ""), tokens: 0, detail: { ...(e.tokensBefore ? { before: e.tokensBefore } : {}), ...(e.tokensAfter ? { after: e.tokensAfter } : {}), ...(e.manual ? { manual: true } : {}) } }]);
    },
  };
}

/** Words that rode the end of one of Filament's tool answers, in the session the log last named. @param {any} archive @param {string} chain @param {string} text */
export function tailLogged(archive, chain, text) {
  const last = archive?.given?.newest(chain);
  if (last) turnLog({ archive, chain, turn: () => last.turnId, session: () => last.session, upstream: String(last.upstream || "") }).said(text, { way: "tail" });
}

/** What a row of the log is, in a few words. @param {import("../../services/memory/given-log.js").GivenRow} row */
export function rowLabel(row) {
  if (row.what === "back") return "What came back after its compaction";
  if (row.way === "copy") return "Filament's copy of the chat";
  if (row.what === "note") return row.way === "tail" ? "Said beside its tool call" : "A note as it worked";
  const kind = row.what.split(":")[0];
  return kind === "recall" ? "Memory for this message" : kindLabel(kind);
}
