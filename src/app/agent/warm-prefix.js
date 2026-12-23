// @ts-check
// Native turns keep the descriptions shown to the model. Execution still uses the current turn's tools and grants.
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "../../core/hash.js";
import { namesBack } from "../../core/mcp-door.js";
import { ONE_WRITER_WORDS } from "../../core/meta-words.js";
import { PARALLEL_CONSENT } from "../../core/task-graph.js";
import { promptChoice, promptEdit } from "../../services/memory/prompt-settings.js";
export { promptChoice };
import { buildPrint } from "./prefix.js";
import { wordsFor } from "./prompt.js";
import { SYSTEM_LAYOUT, laidOut } from "./system.js";

const digest = value => sha256(JSON.stringify(value));

// The system as it goes out in `layout`, and what rides the head of the conversation from layout 3: a chat with no
// memory part sends the same bytes in every layout, and one in layout 2 the bytes it was kept by.
const sentBytes = (p, layout = SYSTEM_LAYOUT) => {
  const { system, head } = laidOut(p.request, p.system, layout);
  return digest(head ? [system, [...p.tools, ...p.memory], head] : [system, [...p.tools, ...p.memory]]);
};

/**
 * A prefix with memory first (layout 1), or a briefing still in the system prompt (layout 2),
 * is migrated once. Chats without those bytes need no rewrite.
 * @param {any} pin @param {any} held
 */
/** What a chat's prefix is kept by of its agent's words in the prompt; absent where the default prompt leads it. @param {string} [persona] */
export const personaPrint = (persona) => (persona ? { persona: digest(persona) } : {});

const relaidBy = (pin, held) => !!pin && !!held?.request && ((pin.layout ?? 1) < 2
  ? !!String(held.request).trim()
  : pin.layout < SYSTEM_LAYOUT && !!laidOut(held.request, held.system).head);

/** The prefix kept under `hash`, undefined where it is missing or not what was kept. @param {any} archive @param {string} chain @param {string} hash */
export function keptPrefix(archive, chain, hash) {
  try {
    const body = archive.readLoopPrefix(chain, hash);
    if (body && digest(body) === hash) return body;
  } catch {}
  return undefined;
}

/**
 * Whether a chat's next request writes its history again because its held prefix moves to `SYSTEM_LAYOUT`: what the
 * card before the person's message weighs (sessions/service.js), as `warmPrefix` does.
 * @param {any} archive @param {string} chain @param {any} pin
 */
export function relaidOf(archive, chain, pin) {
  return !!pin && (pin.layout ?? 1) < SYSTEM_LAYOUT && relaidBy(pin, keptPrefix(archive, chain, pin.hash));
}

const toolNames = list => new Map(list.map(t => [t.name, JSON.stringify(t)]));
const say = names => names.slice(0, 12).join(", ") + (names.length > 12 ? " and " + (names.length - 12) + " more" : "");

function difference(held, current, { overlay, launches, persona }, bindings) {
  const P = wordsFor(persona);
  const before = toolNames([...held.tools, ...held.memory]);
  const now = toolNames([...current.tools, ...current.memory]);
  const available = new Set(bindings.back.map(([name]) => name));
  const gone = [...before.keys()].filter(n => Object.hasOwn(bindings.gone, n) || (!now.has(n) && !available.has(n)));
  const retained = [...available].filter(n => !now.has(n));
  const added = [...now.keys()].filter(n => !before.has(n));
  const edited = [...now.keys()].filter(n => before.has(n) && !Object.hasOwn(bindings.gone, n) &&
    (before.get(n) !== now.get(n) || held.names[n]?.tool !== current.names[n]?.tool || held.names[n]?.server !== current.names[n]?.server));
  const parts = [];
  if (retained.length) parts.push("Still callable under the original names: " + say(retained));
  if (gone.length) parts.push("Unavailable now: " + say(gone));
  if (added.length) parts.push("New for the next tool list: " + say(added));
  if (added.some(n => n.startsWith("mcp__")) && before.has("mcp") && now.has("mcp"))
    parts.push("Use mcp to find and call new connector tools in the meantime.");
  if (edited.length) parts.push("Changed: " + say(edited));
  // Who the agent tool launches — the saved agents, Builder's and Reviewer's levels, the machines paired — moves no
  // tool (a18b): its section above stays as sent, and this says it as it stands now.
  if (current.rules.launches !== held.rules.launches && launches) parts.push(launches);
  if (current.rules.overlay !== held.rules.overlay)
    parts.push(overlay ? "Current operator instructions:\n" + overlay : "The operator removed the previous additional instructions.");
  if (current.rules.trailer !== held.rules.trailer)
    parts.push(current.rules.trailer ? P.careTrailer : `The ${persona ? "person" : "developer"} switched off the Filament co-author trailer. Omit it on commits.`);
  if (current.rules.parallel !== held.rules.parallel)
    parts.push(current.rules.parallel === true ? PARALLEL_CONSENT : current.rules.parallel ? ONE_WRITER_WORDS : P.parallelOff);
  if ((current.system !== held.system || current.request !== held.request) && !parts.length) parts.push("The session's instructions or available connections changed.");
  if (!parts.length) parts.push("The order of tools changed");
  return "Filament: the current tools and permissions apply. The descriptions above stay as sent until the next rewrite.\n" + parts.join("\n");
}

/**
 * Keep one reference per chat. Equal candidates need no lookup. Only a changed candidate loads the text
 * the provider saw, and only an accepted send advances the reference or acknowledges the notice.
 * @param {{ archive: any, chain: string, choice?: ReturnType<typeof promptChoice>, root: string, model: string, head: number, prior: any,
 *   system: ReturnType<typeof import("./system.js").loopSystem>, tools: readonly any[], memory: readonly any[], names: import("./subagents.js").SentNames,
 *   connectors: readonly import("../../core/mcp-door.js").DoorTool[], destination: unknown, remoteAccess?: "fenced" | "full", tell: boolean, notice?: { pin: string, hash: string } }} args
 */
export function warmPrefix({ archive, chain, choice: snapshot = promptChoice(archive.chainSettings(chain)), root, model, head, prior, system, tools, memory, names, connectors, destination, remoteAccess, tell, notice }) {
  const { values: effective, ...choice } = snapshot;
  const values = effective && { ...effective, "model.window": digest(system.window || null) };
  const build = buildPrint();
  const context = digest([root, model, destination]);
  const persona = personaPrint(system.persona);
  const rules = { overlay: digest(system.overlay), parallel: system.parallel, trailer: system.trailer, launches: digest(system.launches || ""), ...persona };
  const current = { request: system.request, system: system.standing, tools, memory, names, rules };
  const hash = digest(current);
  // The layout the chat's prefix went out in, which a request goes on in until an event lays it out anew; layout 1's
  // memory part is written again (`relaidBy`), and without one its bytes are layout 2's.
  const was = prior ? Math.max(2, Number(prior.layout) || 1) : SYSTEM_LAYOUT;
  const sent = sentBytes(current);
  const sameChoice = isDeepStrictEqual(prior?.choice, choice);
  /** @type {any} */
  let held;
  let read = false;
  // The text the provider saw, read only where the turn would send something else.
  const heldBody = () => {
    if (!read) held = keptPrefix(archive, chain, prior.hash);
    read = true;
    return held;
  };
  // One kept on another machine came with its context blank (core/chat-rows.js `stripped`): it names that machine's system,
  // shell and folder, so it is written anew here whatever else stands.
  let event = !prior ? "" : prior.context === null ? "machine"
    : prior.head !== head ? "compaction"
    : prior.build !== build || relaidBy(prior, prior.hash === hash ? current : heldBody()) ? "update"
    : prior.remoteAccess !== remoteAccess ? "remote access"
    : prior.context !== context ? "destination"
    : prior.persona !== persona.persona ? "agent"
    : prior.sent !== sent ? promptEdit(prior, choice) : "";
  const told = notice && notice.pin === prior?.hash && notice.hash !== notice.pin ? notice.hash : null;
  let selected = current;
  let bindings;
  let note = "";
  if (prior && !event && prior.hash !== hash) {
    heldBody();
    if (held && typeof held.request === "string" && typeof held.system === "string" && Array.isArray(held.tools) && Array.isArray(held.memory) && held.names && held.rules) {
      if (!sameChoice && prior.sent !== sent && promptEdit(prior, choice, () => ({ held: held.tools, current: current.tools }))) {
        event = "settings";
      } else {
        selected = held;
        bindings = namesBack({ sent: Object.keys(held.names), names: held.names, tools: connectors, door: held.tools.some(t => t.name === "mcp") });
        if (tell && told !== hash) note = difference(held, current, system, bindings);
      }
    } else {
      event = "prefix missing";
      if (tell) note = "Filament could not restore the previous tool list and instructions. This request uses their current versions.";
    }
  } else if (told && !event && tell) note = "Filament: the tools and instructions match the descriptions above again.";
  const noChange = (event === "update" || event === "machine") && prior.sent === sent;
  const rewrites = !!event && !noChange;
  const layout = !prior || rewrites ? SYSTEM_LAYOUT : was;
  // Where the request lays the head of the conversation out anew: its first message moves with the rewrite (turn.js).
  const headOf = (/** @type {any} */ p, /** @type {number} */ l) => (p ? laidOut(p.request, p.system, l).head : "");
  const headMoved = !!prior && rewrites && headOf(prior.hash === hash ? current : heldBody(), was) !== headOf(selected, layout);
  return {
    ...selected, bindings, note, notice: note && !event ? { pin: prior.hash, hash } : undefined, event: noChange ? "" : event, held: selected !== current, layout, headMoved,
    keep(request = selected.request) {
      // A prefix held from a layout before goes out in this one with the same bytes (none of memory's part, or `relaidBy`
      // made it an update): kept as this layout's, once.
      const laid = prior?.layout === layout;
      if (selected !== current && sameChoice && !prior.written && laid) return true;
      if (selected === current && prior && !prior.unavailable && !event && prior.hash === hash &&
          sameChoice && !prior.written && request === current.request && laid) return true;
      const actual = request === current.request ? current : { ...current, request };
      let saved = selected !== current
        ? { ...prior, choice, layout }
        : { choice, values, build, context, head, remoteAccess, ...persona, hash: actual === current ? hash : digest(actual), sent: sentBytes(actual, layout), layout };
      const changed = selected === current && (saved.hash !== prior?.hash || prior?.unavailable);
      try {
        return archive.transaction(() => {
          if (changed && !archive.keepLoopPrefix(chain, saved.hash, actual)) saved = { ...saved, unavailable: true };
          // A settings edit can arrive while the request waits for its first answer.
          const live = archive.metaOf?.(chain, ["loopPrefix"])?.loopPrefix?.written;
          if (live && !isDeepStrictEqual(live.choice, choice)) saved.written = live;
          else delete saved.written;
          archive.mergeMeta(chain, { loopPrefix: saved });
          return !saved.unavailable;
        });
      } catch {
        if (changed) {
          try { archive.mergeMeta(chain, { loopPrefix: { ...saved, unavailable: true } }); } catch {}
        }
        return false;
      }
    },
  };
}
