// @ts-check
// Your MCP servers across the settings layers (HarnessV4_Settings_Plan HS-1). The knob `plugins.mcp` lives on three
// layers — your defaults for all chats, a project's, a chat's own — and its lists add up by name (HS-D7): a narrower
// layer's server joins the ones beneath it, replaces one of the same name, or switches one on or off with a switch
// entry `{ name, enabled }`. A narrower layer also picks the account a remote server signs in with, with a pick
// entry `{ name, account }` (HarnessV4_Space_Plan S4b, SG-D14), how its tools reach Filament's own agent, `{ name,
// load }` (E49: in full with every request, or on demand), and what of it the place uses, `{ name, note }` (the owner's
// word of 10-26: Slack's channels for this project), said to every agent beside its tools. The servers a chat runs
// are the merged list's that are on.
// A server's credentials — an env value or a header whose NAME looks like one, or whose value has a key's shape, an
// argument or an address that holds one (secrets.js `serverSlots`, the rule config.json's servers are read by) —
// never travel back to a page or into a log (HS-D8): every answer shows them as the placeholder, a write that sends
// the placeholder back keeps the stored value, and at rest they are sealed (config.json, the archive's layers). A
// language server's (`lsp.servers`) are kept the same way: what its options and settings hold under a credential's
// name, at any depth (secrets.js `lspSecretSlots`).
import { isDeepStrictEqual } from "node:util";
import { flagOf, holdsCredential, isSealed, keptAt, keptSlots, lspSecretSlots, open, seal, serverSlots, shownCredential } from "./config/secrets.js";
import { accountOf } from "../core/oauth.js";

export const MCP_KNOB = "plugins.mcp";
/** Whether a coding agent brings what its own account holds: its claude.ai or ChatGPT connectors, skills and plugins. */
export const ACCOUNTS_KNOB = "plugins.accounts";
/** That setting's name among the connectors, whose lists switch it like one of theirs. */
export const ACCOUNTS = "agent-accounts";
/** The setting whose language servers add up by name across the layers (the owner's LSP of 11-04). */
export const LSP_KNOB = "lsp.servers";
/** What a page sees in place of a credential, and sends back to keep it: the config's own placeholder. */
export const SECRET_MARK = "__SECRET__";

/**
 * Where a server's entry is kept: your defaults, the Space of your own that shows the project (between your defaults
 * and the project's: its connectors reach the projects it shows, the owner's word of 10-26), a project's, a chat's —
 * or, broadest of all, a plugin on there (the Connectors list's, E50), whose servers the others may switch, pick an
 * account for and load, never edit. `builtin`: Filament's own default for `ACCOUNTS`.
 * @typedef {"builtin" | "plugin" | "pack" | "global" | "space" | "project" | "session"} Layer
 */
/**
 * One server as the merged list holds it: its spec (the entry without its switch, the account, the load and the note
 * picked for it in), the layer the spec comes from, whether it is on and which layer said so last, which layer picked
 * its account last (S4b), its load (E49) and its note, the layer whose server of this name it replaces, and — for a
 * switch whose server no broader layer has — `orphan`.
 * @typedef {{ name: string, spec: Record<string, any> | null, from: Layer, on: boolean, switchedAt: Layer | null, pickedAt: Layer | null,
 *   loadAt: Layer | null, noteAt: Layer | null, replaces: Layer | null, orphan: boolean }} MergedServer
 */

/** @param {unknown} e @returns {e is Record<string, any>} */
const isObject = (e) => !!e && typeof e === "object" && !Array.isArray(e);

/**
 * A switch entry: `{ name, enabled }` and nothing else. It turns a server of a broader layer on or off in its own.
 * @param {unknown} e
 */
export const isSwitch = (e) => isObject(e) && typeof e.name === "string" && typeof e.enabled === "boolean" && Object.keys(e).every((k) => k === "name" || k === "enabled");

/** What a pick may name besides the server: the account, the load, the note. */
const PICKS = Object.freeze(["account", "load", "note"]);

/**
 * A pick entry (HarnessV4_Space_Plan S4b): `{ name, account }`, `{ name, load }`, `{ name, note }` or more of them — a
 * switch's `enabled` beside them or not — and nothing else. It picks the account a broader layer's server of that name
 * signs in with here, how its tools reach Filament's own agent here (E49), and what of it this place uses.
 * @param {unknown} e
 */
export const isPick = (e) =>
  isObject(e) &&
  typeof e.name === "string" &&
  PICKS.some((k) => typeof e[k] === "string") &&
  PICKS.every((k) => e[k] === undefined || typeof e[k] === "string") &&
  (e.enabled === undefined || typeof e.enabled === "boolean") &&
  Object.keys(e).every((k) => k === "name" || k === "enabled" || PICKS.includes(k));

/**
 * Whether an entry may start a program, or reach an address, that the place did not before (r-doors, 11-12) — one of a
 * layer's list, or a server's row as it is written (app/sessions/mcp-servers.js `put`, the name in its path): a server,
 * by its command or its url, kept off or not — a narrower layer's switch turns it on, and a credential kept under its
 * name goes where its new url says —, or a switch on. A switch off and a pick alone — the account, the load, the note
 * — start nothing; anything else is read as one that may.
 * @param {unknown} e
 */
export const startsServer = (e) => !isObject(e) || "command" in e || "url" in e || (e.enabled !== false && !(e.enabled === undefined && PICKS.some((k) => k in e)));

/** The most a note says: a line or two, as every agent reads it beside the server's tools. */
export const NOTE_MAX = 300;
/** The most tools a server's `toolsOff` names: those of its tools no agent is given. */
export const TOOLS_OFF_MAX = 256;

/** What of a server a place uses, in its words, or "" (the owner's word of 10-26). @param {Record<string, any> | null | undefined} spec */
export const noteOf = (spec) => (typeof spec?.note === "string" ? spec.note.replace(/\s+/g, " ").trim() : "");

/**
 * A merged spec with the note a narrower layer picked for it; an empty one takes the note beneath away.
 * @param {Record<string, any>} spec @param {unknown} note
 */
export function withNote(spec, note) {
  const { note: _was, ...rest } = spec;
  const n = noteOf({ note });
  return n ? { ...rest, note: n } : rest;
}

/**
 * How a server's tools reach Filament's own agent (E49, the owner's word of 10-26): `core`, every tool in full with
 * every request; `on-demand`, each tool by its name alone, its description loaded when the agent needs it — the
 * default, so a server costs its names until it is used. A coding agent loads its servers its own way.
 */
export const LOADS = Object.freeze(/** @type {const} */ (["core", "on-demand"]));
/** @typedef {typeof LOADS[number]} Load */
/** A spec's load: core where it says so, else on demand. @param {Record<string, any> | null | undefined} spec @returns {Load} */
export const loadOf = (spec) => (spec?.load === "core" ? "core" : "on-demand");

/**
 * A merged spec with the load a narrower layer picked for it: said whole, since the one beneath may say the other.
 * @param {Record<string, any>} spec @param {unknown} load
 */
export function withLoad(spec, load) {
  const { load: _was, ...rest } = spec;
  return LOADS.includes(/** @type {any} */ (load)) ? { ...rest, load } : rest;
}

/**
 * A spec with the account it signs in with: none for main, which is what a server with no `account` uses, and none
 * for a server run on this computer, which signs in its own way (a pick written by hand on one is no account).
 * @param {Record<string, any>} spec @param {unknown} account
 */
export function withAccount(spec, account) {
  const { account: _was, ...rest } = spec;
  const a = accountOf(account);
  return a && typeof rest.url === "string" ? { ...rest, account: a } : rest;
}

/** The spec a server is started from: the entry without its switch. @param {Record<string, any>} e */
export function specOf(e) {
  const { enabled: _on, ...spec } = e;
  return spec;
}

/**
 * The credential slots of one entry (secrets.js `serverSlots`) that hold one now. @param {Record<string, any>} e
 */
const heldSlots = (e) => serverSlots(e).filter(([held, k]) => holdsCredential(held[k]));

/**
 * The cloned container in `out` corresponding to `held` in `e` (`serverSlots`), so a single scan suffices without
 * re-running regexes on the clone. @param {Record<string, any>} e @param {Record<string, any>} out @param {any} held
 */
function slotTarget(e, out, held) {
  if (held === e) return out;
  if (held === e.env) return out.env;
  if (held === e.headers) return out.headers;
  if (held === e.args) return out.args;
  if (Array.isArray(e.env)) {
    const i = e.env.indexOf(held);
    if (i >= 0) return out.env[i];
  }
  if (Array.isArray(e.headers)) {
    const i = e.headers.indexOf(held);
    if (i >= 0) return out.headers[i];
  }
  return null;
}

/** Write `value` into `root` along an `lspSecretSlots` path `way`. @param {any} root @param {(string | number)[]} way @param {string} value */
function setAtWay(root, way, value) {
  let at = root;
  for (let i = 0; i < way.length - 1; i++) at = at[way[i]];
  at[way[way.length - 1]] = value;
}

/**
 * The sealed (`enc:v1:`) credential slots of one MCP server entry (`env`, `headers`, `args`, `url`), checked directly
 * without running regexes: exact match for what `cryptList(..., "open")` touches.
 * @param {Record<string, any>} e @returns {[any, string | number][]}
 */
function sealedServerSlots(e) {
  /** @type {[any, string | number][]} */
  const out = [];
  for (const field of /** @type {const} */ (["env", "headers"])) {
    const held = e[field];
    if (Array.isArray(held)) {
      for (const item of held) {
        if (Array.isArray(item) && item.length === 2 && typeof item[0] === "string") {
          if (isSealed(item[1])) out.push([item, 1]);
        } else if (item && typeof item === "object" && typeof item.name === "string" && isSealed(item.value)) out.push([item, "value"]);
      }
    } else if (held && typeof held === "object") {
      for (const k of Object.keys(held)) if (isSealed(held[k])) out.push([held, k]);
    }
  }
  if (Array.isArray(e.args)) {
    for (let i = 0; i < e.args.length; i++) if (isSealed(e.args[i])) out.push([e.args, i]);
  }
  if (isSealed(e.url)) out.push([e, "url"]);
  return out;
}

/** One entry with its credentials as shown (secrets.js `shownCredential`): the placeholder, in a text where it was. @param {unknown} e */
export function maskEntry(e) {
  if (!isObject(e)) return e;
  const slots = heldSlots(e);
  if (!slots.length) return e;
  const out = structuredClone(e);
  for (const [held, k, , within] of slots) {
    const dst = slotTarget(e, out, held);
    if (dst) dst[k] = shownCredential(held[k], within);
  }
  return out;
}

/** A list with every entry's credentials as the placeholder; anything else as it is. @param {unknown} list */
export const maskList = (list) => (Array.isArray(list) ? list.map(maskEntry) : list);

/**
 * A list masked entry by entry with `mask` (`maskEntry`, an MCP server's), or the list itself where no entry holds a
 * credential. @param {unknown} list @param {(e: unknown) => unknown} [mask]
 */
const listMasked = (list, mask = maskEntry) => {
  if (!Array.isArray(list)) return list;
  const out = list.map(mask);
  return out.every((e, i) => e === list[i]) ? list : out;
};

/**
 * A copy of a language server's entry whose options and settings are copies to any depth: its credentials can be
 * changed without touching it.
 * @param {Record<string, any>} e @returns {Record<string, any>}
 */
const lspCopyOf = (e) => ({
  ...e,
  ...(Object.hasOwn(e, "initializationOptions") ? { initializationOptions: structuredClone(e.initializationOptions) } : {}),
  ...(Object.hasOwn(e, "settings") ? { settings: structuredClone(e.settings) } : {}),
});

/** One language server's entry with its credentials (`lspSecretSlots`) as the placeholder. @param {unknown} e */
export function maskLspEntry(e) {
  if (!isObject(e)) return e;
  const slots = lspSecretSlots(e).filter(([held, k]) => !!held[k]);
  if (!slots.length) return e;
  const out = lspCopyOf(e);
  for (const [, , way] of slots) setAtWay(out, way, SECRET_MARK);
  return out;
}

/** Each setting whose entries can hold a credential, with how one entry is masked. */
const ENTRY_MASKS = new Map([[MCP_KNOB, maskEntry], [LSP_KNOB, maskLspEntry]]);
/** The same, by the section a nested document keeps each under: its key there, how one entry is masked. */
const NESTED_MASKS = new Map([...ENTRY_MASKS].map(([knob, mask]) => [knob.split(".")[0], { key: knob.split(".")[1], mask }]));

/**
 * Whether a setting's entries can hold a credential — your MCP servers', your language servers' (`maskKnob` masks
 * them): what is typed for one is never said back as typed. @param {string} path
 */
export const holdsCredentials = (path) => ENTRY_MASKS.has(path);

/**
 * A setting's value with its entries' credentials as the placeholder — your MCP servers', your language servers' —, or
 * the value itself where it holds none or is another setting's: what a log line of a change, or a card in the
 * transcript, carries of it.
 * @param {string} path @param {unknown} v
 */
export function maskKnob(path, v) {
  const mask = ENTRY_MASKS.get(path);
  return mask ? listMasked(v, mask) : v;
}

/**
 * An answer with every value of the knobs masked, wherever it sits: a flat document's `"plugins.mcp"` and
 * `"lsp.servers"`, a nested one's `plugins.mcp` and `lsp.servers`, and a change row's `from` and `to` (`{ path:
 * "plugins.mcp", … }`). Everything else is as it is: an object or a list is copied only where something inside it is
 * masked, so an answer with no credential in it (a transcript, most of all) is written as it came, never copied whole
 * first. The one walk every page answer of a session's, a project's or your defaults' settings goes through.
 * @param {any} x
 * @returns {any}
 */
export function maskAnswer(x) {
  if (!x || typeof x !== "object") return x;
  if (Array.isArray(x)) {
    /** @type {any[] | null} */
    let out = null;
    for (let i = 0; i < x.length; i++) {
      const v = maskAnswer(x[i]);
      if (!out && v !== x[i]) out = x.slice(0, i);
      if (out) out.push(v);
    }
    return out || x;
  }
  // Only a plain object is walked: a Date, a Buffer or anything with its own toJSON is written as it is.
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return x;
  /** @type {Record<string, any> | null} */
  let out = null;
  const change = ENTRY_MASKS.get(x.path);
  const keys = Object.keys(x);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = x[k];
    /** @type {any} */
    let m;
    const own = ENTRY_MASKS.get(k);
    if (own) m = listMasked(v, own);
    else if (change && (k === "from" || k === "to" || k === "value")) m = listMasked(v, change);
    else {
      const nested = NESTED_MASKS.get(k);
      if (nested && isObject(v) && Array.isArray(v[nested.key])) {
        const inner = maskAnswer(v), list = listMasked(v[nested.key], nested.mask);
        m = inner === v && list === v[nested.key] ? v : { ...inner, [nested.key]: list };
      } else m = typeof v === "object" && v !== null ? maskAnswer(v) : v;
    }
    if (!out && m !== v) {
      out = {};
      for (let j = 0; j < i; j++) out[keys[j]] = x[keys[j]];
    }
    if (out) out[k] = m;
  }
  return out || x;
}

/** A placeholder's place in a server's entry (`serverSlots` with no `at`) in words. @param {string} where */
const placeWords = (where) => {
  const [, field, rest] = /^(env|headers|args|url)(?:\.(.*))?$/.exec(where) || [];
  if (field === "env") return `the environment's ${rest}`;
  if (field === "headers") return `the header ${rest}`;
  if (field === "args") return `its argument ${Number(rest) + 1}`;
  return field === "url" ? "its address" : where;
};

/**
 * A list a writer was handed, with each placeholder put back to the value it stands for (secrets.js `keptAt`): the
 * stored entry of the same name in `sources`, the nearest first (the layer being written, then the broader ones a
 * narrower copy came from) — a text with the placeholder where its credential was (an address, an argument) the text
 * kept, an argument its list moved the one it is as shown. A placeholder nothing stands behind is refused in words: its
 * value has to be typed.
 * @param {unknown} next @param {unknown[]} sources  lists, nearest first
 * @returns {{ list: any, errors: string[] }}
 */
export function restoreList(next, sources) {
  if (!Array.isArray(next)) return { list: next, errors: [] };
  /** @type {string[]} */
  const errors = [];
  /** @param {unknown} v */
  const marked = (v) => typeof v === "string" && v.includes(SECRET_MARK);
  const list = next.map((e) => {
    if (!isObject(e) || !serverSlots(e).some(([held, k]) => marked(held[k]))) return e;
    const out = structuredClone(e);
    const kept = sources.map((l) => keptSlots(serverSlots(Array.isArray(l) ? l.find((s) => isObject(s) && s.name === e.name) : null)));
    for (const [held, k, where, within] of serverSlots(out)) {
      const sent = held[k];
      if (!marked(sent)) continue;
      const flag = flagOf(held, k, within);
      const v = kept.map((slots) => keptAt(slots, where, sent, flag)).find((x) => x !== null);
      if (v === undefined) errors.push(`"${MCP_KNOB}" server ${e.name}: the value of ${placeWords(where)} is hidden and none is kept to stand for it — type its value`);
      else held[k] = v;
    }
    return out;
  });
  return { list, errors };
}

/**
 * What `v` holds at `way`, a step a key, through its own keys alone; undefined where it holds nothing there.
 * @param {unknown} v @param {(string | number)[]} way
 */
const valueAt = (v, way) => way.reduce((/** @type {any} */ at, step) => (at && typeof at === "object" && Object.hasOwn(at, step) ? at[step] : undefined), v);

/**
 * A language servers' list a writer was handed, with each placeholder among a server's credentials (`lspSecretSlots`)
 * put back as `restoreList` puts an MCP server's back: to the value at the same place in the stored entry of the same
 * name in `sources`, the nearest first. A placeholder nothing stands behind is refused in words: its value has to be
 * typed.
 * @param {unknown} next @param {unknown[]} sources  lists, nearest first
 * @returns {{ list: any, errors: string[] }}
 */
export function restoreLspList(next, sources) {
  if (!Array.isArray(next)) return { list: next, errors: [] };
  /** @type {string[]} */
  const errors = [];
  const list = next.map((e) => {
    if (!isObject(e) || !lspSecretSlots(e).some(([held, k]) => held[k] === SECRET_MARK)) return e;
    const out = lspCopyOf(e);
    for (const [held, k, way] of lspSecretSlots(out)) {
      if (held[k] !== SECRET_MARK) continue;
      const kept = sources
        .map((l) => (Array.isArray(l) ? valueAt(l.find((s) => isObject(s) && s.name === e.name), way) : undefined))
        .find((s) => typeof s === "string" && s && s !== SECRET_MARK);
      if (kept === undefined) {
        errors.push(`"${LSP_KNOB}" server ${e.name}: the value of ${way.join(".")} is hidden and none is kept to stand for it — type its value`);
        continue;
      }
      held[k] = kept;
    }
    return out;
  });
  return { list, errors };
}

/**
 * A list with its credentials sealed (`seal`) or opened (`open`) with `key`: what the archive keeps of a layer.
 * A value that cannot be opened becomes "" — the key is not this one — so the server is offered without it.
 * @param {unknown} list @param {Buffer} key @param {"seal" | "open"} way
 */
function cryptList(list, key, way) {
  if (!Array.isArray(list)) return list;
  let changed = false;
  const next = list.map((e) => {
    if (!isObject(e)) return e;
    if (way === "open") {
      const slots = sealedServerSlots(e);
      if (!slots.length) return e;
      changed = true;
      const out = structuredClone(e);
      for (const [held, k] of slots) {
        const dst = slotTarget(e, out, held);
        if (!dst) continue;
        try {
          dst[k] = open(held[k], key);
        } catch {
          dst[k] = "";
        }
      }
      return out;
    }
    const slots = serverSlots(e).filter(([held, k]) => holdsCredential(held[k]));
    if (!slots.length) return e;
    changed = true;
    const out = structuredClone(e);
    for (const [held, k] of slots) {
      const dst = slotTarget(e, out, held);
      if (dst) dst[k] = seal(String(held[k]), key);
    }
    return out;
  });
  return changed ? next : list;
}

/**
 * A language servers' list with their credentials (`lspSecretSlots`) sealed or opened, as `cryptList` does an MCP
 * servers'. A value that cannot be opened becomes "", and a value stored in plain is read as it is.
 * @param {unknown} list @param {Buffer} key @param {"seal" | "open"} way
 */
function cryptLspList(list, key, way) {
  if (!Array.isArray(list)) return list;
  let changed = false;
  const next = list.map((e) => {
    if (!isObject(e)) return e;
    const slots = lspSecretSlots(e).filter(([held, k]) => (way === "open" ? isSealed(held[k]) : !!held[k]));
    if (!slots.length) return e;
    changed = true;
    const out = lspCopyOf(e);
    for (const [held, k, path] of slots) {
      const v = held[k];
      if (way === "seal") setAtWay(out, path, seal(v, key));
      else {
        try {
          setAtWay(out, path, open(v, key));
        } catch {
          setAtWay(out, path, "");
        }
      }
    }
    return out;
  });
  return changed ? next : list;
}

/**
 * A stored settings layer (nested or dotted) with its MCP servers' and its language servers' credentials sealed or
 * opened: the archive's `settings_json` of a chat or a project. Nothing else in the layer is touched.
 * @param {any} layer @param {Buffer | null} key  none: the archive is kept in plain text, and so is this
 * @param {"seal" | "open"} way
 */
export function cryptLayer(layer, key, way) {
  if (!key || !isObject(layer)) return layer;
  return withServerLists(layer, (list, knob) => (knob === MCP_KNOB ? cryptList(list, key, way) : cryptLspList(list, key, way)));
}

/**
 * A layer with its MCP servers' and its language servers' lists as `next` makes them; itself where none changed.
 * @param {any} layer @param {(list: any[], knob: string) => any} next
 */
function withServerLists(layer, next) {
  let out = layer;
  for (const knob of [MCP_KNOB, LSP_KNOB]) {
    const [section, name] = knob.split(".");
    const inner = out[section];
    if (isObject(inner) && Array.isArray(inner[name])) {
      const list = next(inner[name], knob);
      if (list !== inner[name]) out = { ...out, [section]: { ...inner, [name]: list } };
    }
    if (Array.isArray(out[knob])) {
      const list = next(out[knob], knob);
      if (list !== out[knob]) out = { ...out, [knob]: list };
    }
  }
  return out;
}

/**
 * An opened layer without its servers' credentials, for another machine to read: each is "", as one that cannot be
 * opened is, and `servers` names those that lost one, for the person to sign in to there. The layer given is not changed.
 * @param {any} layer @returns {{ layer: any, servers: string[] }}
 */
export function bareLayer(layer) {
  /** @type {Set<string>} */
  const servers = new Set();
  if (!isObject(layer)) return { layer, servers: [] };
  const bare = withServerLists(layer, (list, knob) => {
    const next = list.map((e) => {
      if (!isObject(e)) return e;
      const mcp = knob === MCP_KNOB ? heldSlots(e) : [];
      const lsp = knob === LSP_KNOB ? lspSecretSlots(e).filter(([held, k]) => !!held[k]) : [];
      if (!mcp.length && !lsp.length) return e;
      servers.add(String(e.name));
      const out = mcp.length ? structuredClone(e) : lspCopyOf(e);
      for (const [held, k] of mcp) {
        const dst = slotTarget(e, out, held);
        if (dst) dst[k] = "";
      }
      for (const [, , way] of lsp) setAtWay(out, way, "");
      return out;
    });
    return next.some((e, i) => e !== list[i]) ? next : list;
  });
  return { layer: bare, servers: [...servers] };
}

/**
 * An opened layer that comes back from another machine to the one that has the layer it left with: a server that stands
 * as it left, without its credentials (`bareLayer`), has them again. @param {any} layer @param {any} left
 */
export function signedLayer(layer, left) {
  if (!isObject(layer) || !isObject(left)) return layer;
  const listsOf = (/** @type {any} */ l) => {
    /** @type {Record<string, any[]>} */
    const lists = {};
    withServerLists(l, (list, knob) => (lists[knob] = list));
    return lists;
  };
  const whole = listsOf(left), bare = listsOf(bareLayer(left).layer);
  return withServerLists(layer, (list, knob) => list.map((e) => whole[knob]?.[bare[knob].findIndex((b) => isDeepStrictEqual(b, e))] ?? e));
}

/**
 * The layers' lists merged by name (HS-D7), broadest first. A spec joins the list or replaces the server of its name;
 * a switch turns the server it names on or off; a switch whose server no broader layer has stays as an orphan, so a
 * page can show it and offer to clear it.
 * @param {{ at: Layer, list: unknown }[]} layers  broadest first; a layer that holds no list is left out
 * @returns {MergedServer[]}
 */
export function mergeServers(layers) {
  /** @type {Map<string, MergedServer>} */
  const byName = new Map();
  for (const { at, list } of layers) {
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (!isObject(e) || typeof e.name !== "string") continue;
      const prev = byName.get(e.name);
      if (isSwitch(e) || isPick(e)) {
        const switches = typeof e.enabled === "boolean";
        if (prev) {
          if (switches) {
            prev.on = /** @type {boolean} */ (e.enabled);
            prev.switchedAt = at;
          }
          if (typeof e.account === "string") {
            if (prev.spec) prev.spec = withAccount(prev.spec, e.account);
            prev.pickedAt = at;
          }
          if (typeof e.load === "string") {
            if (prev.spec) prev.spec = withLoad(prev.spec, e.load);
            prev.loadAt = at;
          }
          if (typeof e.note === "string") {
            if (prev.spec) prev.spec = withNote(prev.spec, e.note);
            prev.noteAt = at;
          }
        } else
          byName.set(e.name, { name: e.name, spec: null, from: at, on: switches ? /** @type {boolean} */ (e.enabled) : true, switchedAt: switches ? at : null, pickedAt: typeof e.account === "string" ? at : null, loadAt: typeof e.load === "string" ? at : null, noteAt: typeof e.note === "string" ? at : null, replaces: null, orphan: true });
        continue;
      }
      const spec = specOf(e);
      byName.set(e.name, {
        name: e.name,
        spec: "account" in spec ? withAccount(spec, spec.account) : spec,
        from: at,
        on: e.enabled !== false,
        switchedAt: typeof e.enabled === "boolean" ? at : null,
        pickedAt: null,
        loadAt: null,
        noteAt: null,
        replaces: prev && !prev.orphan ? prev.from : null,
        orphan: false,
      });
    }
  }
  return [...byName.values()];
}

/**
 * Where `ACCOUNTS` stands across the layers' settings, as a row of the merged list. `value`: a layer's own word on it.
 * @param {{ at: Layer, value: unknown }[]} layers  broadest first @returns {MergedServer}
 */
export const accountsRow = (layers) =>
  mergeServers([
    { at: "builtin", list: [{ name: ACCOUNTS, enabled: false, accounts: true }] },
    ...layers.filter((l) => typeof l.value === "boolean").map((l) => ({ at: l.at, list: [{ name: ACCOUNTS, enabled: l.value }] })),
  ])[0];

/** The servers a chat runs: the merged list's specs that are on. @param {MergedServer[]} merged */
export const serversOn = (merged) => merged.filter((s) => s.on && !s.orphan && s.spec).map((s) => /** @type {Record<string, any>} */ (s.spec));
