// @ts-check
// The lines on a chat's page that say a connector could not be reached, each an event of its turn's run (`agent-notice`).
// The turn has mostly ended by the time the connector answers again, so where each was said is kept on the chat until
// then, and its run is told (`agent-notice-over`): the line changes at once, after a reload and a restart alike.

/** The chat's meta key: by connector, the runs whose line stands. */
const KEY = "connectorLines";
/** The most runs kept for one connector, and the most chats held in memory. */
const RUNS_MOST = 20;
const CHATS_MOST = 500;

/**
 * @param {{
 *   archive: () => { metaOf: (chat: string, keys: string[]) => Record<string, any> | null, updateMeta: (chat: string, change: (meta: Record<string, any>) => void, keys: string[]) => any } | null | undefined,
 *   events: { publish: (topic: string, payload: any) => any }, hasRun: (id: string) => boolean,
 *   log?: (level: string, msg: string) => void,
 * }} o
 */
export function createConnectorLines({ archive, events, hasRun, log = () => {} }) {
  /** Each chat's lines as its meta holds them, read once. @type {Map<string, Record<string, string[]>>} */
  const chats = new Map();
  /** @param {string} chat */
  function linesOf(chat) {
    const had = chats.get(chat);
    if (had) return had;
    /** @type {any} */
    let kept = null;
    try {
      kept = archive()?.metaOf(chat, [KEY])?.[KEY];
    } catch (/** @type {any} */ e) {
      log("warn", `connector lines of chat ${chat} could not be read: ${e?.message || e}`);
    }
    const lines = kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
    chats.set(chat, lines);
    if (chats.size > CHATS_MOST) chats.delete(/** @type {string} */ (chats.keys().next().value));
    return lines;
  }
  /** @param {string} chat @param {Record<string, string[]>} lines */
  function keep(chat, lines) {
    chats.set(chat, lines);
    try {
      archive()?.updateMeta(chat, (meta) => {
        if (Object.keys(lines).length) meta[KEY] = lines;
        else delete meta[KEY];
      }, [KEY]);
    } catch (/** @type {any} */ e) {
      log("warn", `connector lines of chat ${chat} could not be kept: ${e?.message || e}`);
    }
  }
  return {
    /** The run's page shows the line for this connector. @param {string} chat @param {string} server @param {string} run */
    said(chat, server, run) {
      const lines = linesOf(chat);
      const runs = (lines[server] || []).filter((id) => id !== run);
      keep(chat, { ...lines, [server]: [...runs, run].slice(-RUNS_MOST) });
    },
    /** The connector answers this chat again: every line that said otherwise is told. @param {string} chat @param {string} server */
    answered(chat, server) {
      const { [server]: runs, ...rest } = linesOf(chat);
      if (!runs) return;
      keep(chat, rest);
      const event = { type: "agent-notice-over", server, title: `MCP server ${server} answers again` };
      const told = runs.filter((id) => hasRun(id));
      for (const id of told) events.publish(`run:${id}`, event);
      if (told.length) events.publish("turns", { type: "connector-answered", chainId: chat, runs: told, event });
    },
  };
}
