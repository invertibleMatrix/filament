// @ts-check
// An event stream (SSE, the WHATWG format) read as its chunks come, for MCP's streams: the client's (adapters/tools/
// mcp-client.js) and the stdio relay's (adapters/agents/acp/mcp-relay.js), which runs on Node's own modules, this one
// and core/lines.js, which import nothing else. Each chunk is searched for its line ends once, and a line that came in
// many chunks is joined once, at its end, as core/lines.js reads lines: added to one buffer and searched from its start
// at every chunk, an event carrying a large result cost the square of its length. Not core/wire/sse.js's readers, which
// read a model's stream: lines ended by LF alone, values trimmed.
// An event is held to `LINE_MAX` characters, as core/lines.js holds a line: past that it is no message an MCP server
// sends, and held whole — a line that never ends, data lines with no blank line after them — a server's stream would
// take the memory it names. What it held is let go of as it passes, the ends of its data kept, and its reader is told
// of it at its blank line (`onOver`), in its place: the stream goes on with the next event.
import { ENDS_KEPT, LINE_MAX, endOf, extended, startOf } from "./lines.js";

/** @typedef {{ start: string, end: string }} Ends */
/**
 * An event dropped for its size, as its reader is told of it: its name and the stream's last `id`, as its dispatch would
 * have had them; how long it came to, its lines as they came; the first and last characters of its data, its lines
 * joined, from which core/lines.js `overFields` reads a JSON-RPC message's id and method; and the most it could have been.
 * @typedef {import("./lines.js").Over & { event: string, id: string, max: number }} EventOver
 */

/** A length in characters as words: in MiB from one on, as core/lines.js's readers say a line's. @param {number} n */
const lengthWords = (n) => (n >= 2 ** 20 ? `${Math.round(n / 2 ** 20)} MiB` : `${n.toLocaleString("en-US")} characters`);

/** What a dropped event was, in words: how long, past the most an event is held to. @param {EventOver} over */
export const overWords = (over) => `an event of ${lengthWords(over.length)}, past the ${lengthWords(over.max)} Filament reads of one`;

/** No characters yet. @type {Ends} */
const NONE = { start: "", end: "" };

/**
 * Lines ended by CRLF, CR or LF, as SSE allows each; an event's `data` lines joined, dispatched at its blank line with
 * its `event` name ("message" where none) and the stream's last `id`; `retry` kept. A CR a chunk ends on ends its line
 * there, and an LF the next chunk begins with is the rest of it. A last event the stream ended without its blank line
 * is dispatched at `end`, where WHATWG drops it: an MCP server that ends its answer so still answers. An event whose
 * lines come to more than `max` is dropped, and `onOver` told of it in its place where it had data — one without
 * dispatches nothing.
 * @param {(e: { event: string, data: string, id: string }) => void} onEvent
 * @param {{ max?: number, onOver?: (over: EventOver) => void }} [o]  `max`: the most characters of its lines an event is
 *   held to, `LINE_MAX` but in a test; `onOver`: told of each event with data past it, at its blank line or the stream's
 *   end
 */
export function eventStreamReader(onEvent, { max = LINE_MAX, onOver = () => {} } = {}) {
  /** The line under way: its pieces, from the chunks that held no line end since it began. @type {string[]} */
  let head = [];
  /** How long the line under way is so far. */
  let headLength = 0;
  /** The ends of the line under way in an event past `max`, its pieces let go of. @type {Ends | null} */
  let cut = null;
  /** The chunk before ended on a CR, which may be half a CRLF. */
  let afterCR = false;
  /** @type {string[]} */
  let data = [];
  let event = "";
  let id = "";
  let retry = 0;
  /** How long the event under way is so far: its lines as they came, their ends aside. */
  let size = 0;
  /** The ends of the event's data once it is past `max`, what it held let go of. @type {Ends | null} */
  let over = null;
  /** The event past `max` had a data line. */
  let overData = false;
  /** One more data line of an event past `max`, by its value's ends, joined to its data's as a dispatch joins them. @param {Ends} value */
  const more = (value) => {
    over = over && overData ? { start: startOf([over.start, "\n", value.start]), end: endOf([over.end, "\n", value.end]) } : value;
    overData = true;
  };
  /** The event under way passes `max`: its data and the line under way are let go of, their ends kept. */
  const drop = () => {
    const joined = data.flatMap((d, i) => (i ? ["\n", d] : [d]));
    over = { start: startOf(joined), end: endOf(joined) };
    overData = data.length > 0;
    data = [];
    cut = head.length ? { start: startOf(head), end: endOf(head) } : null;
    head = [];
  };
  /** @param {string} l */
  const line = (l) => {
    if (l === "") {
      if (over) {
        if (overData) onOver({ event: event || "message", id, length: size, start: over.start, end: over.end, max });
      } else if (data.length) onEvent({ event: event || "message", data: data.join("\n"), id });
      data = [];
      event = "";
      size = 0;
      over = null;
      overData = false;
      return;
    }
    if (l.startsWith(":")) return;
    const at = l.indexOf(":");
    const field = at < 0 ? l : l.slice(0, at);
    const value = at < 0 ? "" : l.slice(at + 1).replace(/^ /, "");
    if (field === "data") {
      // Past `max`, a line comes here only short (`lineEnd`): its value is its own ends.
      if (over) more({ start: value, end: value });
      else data.push(value);
    } else if (field === "event") event = value;
    else if (field === "id" && !value.includes("\0")) id = value;
    else if (field === "retry" && /^\d+$/.test(value)) retry = Number(value);
  };
  /**
   * A line of an event past `max` too long to read whole, by its ends and its length: a data line's value joins its
   * data's ends; any other is let go of, as no event's name or id is that long.
   * @param {Ends} ends @param {number} length
   */
  const longLine = (ends, length) => {
    if (!ends.start.startsWith("data:")) return;
    const from = ends.start.startsWith("data: ") ? 6 : 5;
    more({ start: ends.start.slice(from), end: ends.end.slice(Math.max(0, ends.end.length - (length - from))) });
  };
  /** The line under way ends with `tail`: read whole, or, once its event is past `max`, whole where short, else by its ends. @param {string} tail */
  const lineEnd = (tail) => {
    size += tail.length;
    const length = headLength + tail.length;
    if (!over && size > max) drop();
    if (!over) line(head.length ? head.join("") + tail : tail);
    else if (length <= ENDS_KEPT) line(cut ? cut.start + tail : tail);
    else longLine(cut ? extended(cut, tail) : { start: startOf([tail]), end: endOf([tail]) }, length);
    head = [];
    headLength = 0;
    cut = null;
  };
  /** One more piece of the line under way: once its event is past `max`, only its ends are kept. @param {string} piece */
  const take = (piece) => {
    size += piece.length;
    headLength += piece.length;
    if (over) cut = extended(cut || NONE, piece);
    else {
      head.push(piece);
      if (size > max) drop();
    }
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
        lineEnd(tail);
      }
      if (from < text.length) take(text.slice(from));
    },
    end() {
      afterCR = false;
      if (headLength) lineEnd("");
      line("");
    },
    get id() {
      return id;
    },
    get retry() {
      return retry;
    },
    /** How many characters of the event under way it holds — its data, its name and the line under way —, `max` at most. */
    get held() {
      return data.reduce((n, d) => n + d.length, 0) + event.length + head.reduce((n, p) => n + p.length, 0);
    },
  };
}
