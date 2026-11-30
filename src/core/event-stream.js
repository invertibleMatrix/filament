// @ts-check
// An event stream (SSE, the WHATWG format) read as its chunks come, for MCP's streams: the client's (adapters/tools/
// mcp-client.js) and the stdio relay's (adapters/agents/acp/mcp-relay.js), which runs on Node's own modules and this
// one alone. Each chunk is searched for its line ends once, and a line that came in many chunks is joined once, at its
// end, as core/lines.js reads lines: added to one buffer and searched from its start at every chunk, an event carrying
// a large result cost the square of its length. Not core/wire/sse.js's readers, which read a model's stream: lines
// ended by LF alone, values trimmed.

/**
 * Lines ended by CRLF, CR or LF, as SSE allows each; an event's `data` lines joined, dispatched at its blank line with
 * its `event` name ("message" where none) and the stream's last `id`; `retry` kept. A CR a chunk ends on ends its line
 * there, and an LF the next chunk begins with is the rest of it. A last event the stream ended without its blank line
 * is dispatched at `end`, where WHATWG drops it: an MCP server that ends its answer so still answers.
 * @param {(e: { event: string, data: string, id: string }) => void} onEvent
 */
export function eventStreamReader(onEvent) {
  /** The line under way: its pieces, from the chunks that held no line end since it began. @type {string[]} */
  let head = [];
  /** The chunk before ended on a CR, which may be half a CRLF. */
  let afterCR = false;
  /** @type {string[]} */
  let data = [];
  let event = "";
  let id = "";
  let retry = 0;
  /** @param {string} l */
  const line = (l) => {
    if (l === "") {
      if (data.length) onEvent({ event: event || "message", data: data.join("\n"), id });
      data = [];
      event = "";
      return;
    }
    if (l.startsWith(":")) return;
    const at = l.indexOf(":");
    const field = at < 0 ? l : l.slice(0, at);
    const value = at < 0 ? "" : l.slice(at + 1).replace(/^ /, "");
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id" && !value.includes("\0")) id = value;
    else if (field === "retry" && /^\d+$/.test(value)) retry = Number(value);
  };
  return {
    /** @param {string} text */
    push(text) {
      if (!text) return;
      let from = afterCR && text[0] === "\n" ? 1 : 0;
      afterCR = text.endsWith("\r");
      const ends = /\r\n|\r|\n/g;
      ends.lastIndex = from;
      for (let m = ends.exec(text); m; m = ends.exec(text)) {
        const tail = text.slice(from, m.index);
        from = ends.lastIndex;
        const whole = head.length ? head.join("") + tail : tail;
        head = [];
        line(whole);
      }
      if (from < text.length) head.push(text.slice(from));
    },
    end() {
      const rest = head.join("");
      head = [];
      afterCR = false;
      if (rest) line(rest);
      line("");
    },
    get id() {
      return id;
    },
    get retry() {
      return retry;
    },
  };
}
