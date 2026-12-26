// @ts-check
// What is the same on all of a person's own machines (same-sync.js), a source for each kind: the settings of
// core/same-settings.js, the saved agents, and the skills made in Filament or cloned from a git address. A skill read
// where another app keeps it is that machine's, as its folder is.
import { closeSync, fstatSync, lstatSync, openSync, readSync, readdirSync, statSync, writeSync } from "node:fs";
import { chmod, copyFile, mkdir, open, readdir, stat } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { CONFIG_SCHEMA } from "../core/schema.js";
import { SAME_FIELDS, SAME_KNOBS, SKILLS_KNOB, sameField } from "../core/same-settings.js";
import { DEVICE } from "../adapters/tools/read-only-commands.js";
import { tryRemoveTree } from "../files/remove-tree.js";
import { ownDefaults } from "../services/session-settings.js";
import { hashOf } from "../services/same-ledger.js";
import { changeFields } from "./config-fields.js";
import { Held } from "./same-sync.js";

/** @typedef {import("./same-sync.js").Source} Source */

const whyOf = (/** @type {any} */ e) => String(e?.message || e).slice(0, 300);
/** What each of these is here now, as a hash: "" for one not there. @param {Map<string, any>} here @param {{ key: string }[]} list */
const standing = (here, list) => new Map(list.map(({ key }) => [key, here.has(key) ? hashOf(here.get(key)) : ""]));

/** Every field of the configuration that is the same everywhere, with its default. @type {ReadonlyMap<string, any>} */
export const FIELD_DEFAULTS = (() => {
  const out = new Map();
  /** @param {any} node @param {string} path */
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.type === "string" && "description" in node) {
      if (sameField(path)) out.set(path, node.default);
      return;
    }
    for (const [k, v] of Object.entries(node)) if (k !== "_doc") walk(v, path ? `${path}.${k}` : k);
  };
  for (const section of new Set(SAME_FIELDS.map((p) => p.split(".")[0]))) walk(CONFIG_SCHEMA[section], section);
  return out;
})();

/** A setting's value in a few words. @param {any} v */
export const valueWords = (v) => {
  if (v === undefined || v === null) return "";
  if (typeof v === "boolean") return v ? "on" : "off";
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : JSON.stringify(v);
  return s === "" ? "empty" : s.length > 80 ? `${s.slice(0, 79)}…` : s;
};

/**
 * The settings: a field of the configuration (`set:`) or one every new chat takes (`chat:`), only where the person set
 * it otherwise than Filament has it; and each skill that is on in every chat, or switched off (`on:`).
 * @param {{ config: any, defaults: { patchDefaults: (change: { patch?: any, unset?: string[] }) => any }, refuse?: (was: any, next: any) => string | null }} o
 *   `refuse`: why a change may not be made unasked, in words; none of these is one
 * @returns {Source}
 */
export function settingsSource({ config, defaults, refuse = () => null }) {
  /** @returns {{ name: string, enabled?: boolean }[]} */
  const skillsOn = () => {
    const list = ownDefaults(config.get())[SKILLS_KNOB];
    return Array.isArray(list) ? list.filter((e) => typeof e?.name === "string") : [];
  };
  const read = () => {
    const cfg = config.get();
    /** @type {Map<string, any>} */
    const out = new Map();
    for (const [path, def] of FIELD_DEFAULTS) {
      const v = path.split(".").reduce((o, k) => o?.[k], cfg);
      if (v !== undefined && hashOf(v) !== hashOf(def)) out.set(`set:${path}`, structuredClone(v));
    }
    const own = ownDefaults(cfg);
    for (const path of SAME_KNOBS) if (own[path] !== undefined) out.set(`chat:${path}`, structuredClone(own[path]));
    for (const e of skillsOn()) out.set(`on:${e.name.toLowerCase()}`, { name: e.name, on: e.enabled !== false });
    return out;
  };
  /** @param {{ key: string, value: any }[]} list */
  const write = (list) => {
    /** @type {Record<string, any>} */
    const set = {}, patch = {};
    /** @type {string[]} */
    const unset = [], back = [];
    let on = skillsOn(), skills = false;
    for (const { key, value } of list) {
      const path = key.slice(key.indexOf(":") + 1);
      if (key.startsWith("on:")) {
        skills = true;
        const e = { name: String(value?.name ?? path).slice(0, 64), ...(value?.on === false ? { enabled: false } : {}) };
        const at = on.findIndex((x) => x.name.toLowerCase() === path);
        on = value === undefined ? on.filter((_, i) => i !== at) : at < 0 ? [...on, e] : on.map((x, i) => (i === at ? e : x));
      } else if (key.startsWith("set:")) value === undefined ? unset.push(path) : (set[path] = value);
      else value === undefined ? back.push(path) : (patch[path] = value);
    }
    if (skills) on.length ? (patch[SKILLS_KNOB] = on) : back.push(SKILLS_KNOB);
    if (Object.keys(set).length || unset.length) changeFields(config, { set, unset }, null, { refuse });
    if (Object.keys(patch).length || back.length) defaults.patchDefaults({ patch, unset: back });
  };
  return {
    name: "settings",
    parts: [...[...FIELD_DEFAULTS.keys()].map((p) => `set:${p}`), ...SAME_KNOBS.map((p) => `chat:${p}`), "on:"],
    part: (key) => (key.startsWith("on:") ? "on:" : key),
    of: (key) => (key.startsWith("set:") ? FIELD_DEFAULTS.has(key.slice(4)) : key.startsWith("chat:") ? SAME_KNOBS.includes(key.slice(5)) : key.startsWith("on:") && key.length <= 80),
    read,
    emptied: () => "all",
    async take(list) {
      /** @type {Map<string, string>} */
      const not = new Map();
      try {
        write(list);
      } catch {
        // One an older or newer Filament does not take leaves the others to be taken.
        for (const x of list)
          try {
            write([x]);
          } catch (e) {
            not.set(x.key, whyOf(e));
          }
      }
      return { not, as: standing(read(), list) };
    },
    compare: (key, here, there) => ({
      kind: key.startsWith("on:") ? "skill on" : "setting",
      name: key.slice(key.indexOf(":") + 1),
      here: key.startsWith("on:") ? valueWords(here?.on) : valueWords(here),
      there: key.startsWith("on:") ? valueWords(there?.on) : valueWords(there),
    }),
  };
}

/** An agent's fields, as what two of one tag differ in. @type {Readonly<Record<string, string>>} */
const CARD_WORDS = Object.freeze({ name: "its name", goodFor: "what it is good for", thinks: "how it works", may: "what it may do", models: "its models", efforts: "its efforts", sees: "what it sees", toolsOff: "its tools", servers: "its connectors", skills: "its skills", cache: "its cache", ownPrompt: "whether its words replace Filament's", idleCompact: "its compaction at rest", meta: "its kind", workers: "its workers" });

/**
 * The saved agents, whole (`agent:`), and what is set on those Filament ships (`shipped:`). What one may do unasked stays
 * each machine's own: the commands it runs, the workers an orchestrator may launch, and whether they write side by side.
 * @param {{ shared: () => Record<string, any>, takeShared: (list: { key: string, value: any }[]) => Map<string, string> }} cards
 * @param {() => void} [told]  the agents are others now
 * @returns {Source}
 */
export function agentsSource(cards, told = () => {}) {
  const read = () => new Map(Object.entries(cards.shared()));
  return {
    name: "agents",
    parts: ["agent", "shipped"],
    part: (key) => key.slice(0, key.indexOf(":")),
    of: (key) => /^(agent|shipped):[a-z][a-z0-9-]{1,23}$/.test(key),
    read,
    // What is set on one of Filament's own is a text of theirs: put back where it stood differently, it is put back there alone.
    emptied: (key) => (key.startsWith("shipped:") ? "here" : ""),
    async take(list) {
      const not = cards.takeShared(list);
      if (not.size < list.length) told();
      return { not, as: standing(read(), list) };
    },
    compare(key, here, there) {
      const words = Object.keys(CARD_WORDS).filter((k) => hashOf(here?.[k]) !== hashOf(there?.[k])).map((k) => CARD_WORDS[k]);
      return { kind: "agent", name: `@${key.slice(key.indexOf(":") + 1)}`, here: "", there: here && there && words.length ? `differs in ${words.slice(0, 3).join(", ")}${words.length > 3 ? "…" : ""}` : "" };
    },
  };
}

/** A clone's address, where it holds no sign-in of its own; null for any other skill. @param {any} r  its record */
const addressOf = (r) => {
  if (r.kind !== "git" || typeof r.url !== "string") return null;
  if (/^https?:/.test(r.url)) {
    const u = URL.canParse(r.url) ? new URL(r.url) : null;
    if (!u || u.username || u.password) return null;
  }
  return { url: r.url, ref: String(r.ref || "") };
};
const repoKey = (/** @type {{ url: string, ref: string }} */ a) => `repo:${a.url}#${a.ref}`;
/** What a skill is known by among the person's machines, null for one that is this machine's own. @param {any} r  its record */
export const skillKey = (r) => {
  const at = addressOf(r);
  return at ? repoKey(at) : r.kind === "made" ? `skill:${r.name.toLowerCase()}` : null;
};

/** How much of a skill goes at once, and how much one may hold: more stays where it is. */
const PART_BYTES = 768 * 1024;
const SKILL_FILES = 3000;
const SKILL_BYTES = 300 * 1024 * 1024;
/** What a tool or a system leaves in a folder: no part of a skill. */
const LEFTOVERS = new Set([".git", "node_modules", "__pycache__", ".ds_store", "thumbs.db", "desktop.ini"]);
/** Whether a file or folder of a skill stays on its machine. @param {string} name @param {string} path  under the skill's folder */
const stays = (name, path) => LEFTOVERS.has(name.toLowerCase()) || OWN_FILES.test(path);
/** What Filament keeps in a skill's folder of this machine's own: its library's index, made anew from the library's files; the chat that crafts it; the memories its lines came from. */
const OWN_FILES = /^\.library\/(?:index\.sqlite.*|crafter\.json|from-memory\.json)$/i;
/** Whether a path another machine names may be written here, under a skill's folder. @param {unknown} path */
const pathOk = (path) =>
  typeof path === "string" && path.length <= 400 && !OWN_FILES.test(path) && !/\.tmp$/i.test(path) && path.split("/").every((p) => p.length > 0 && p.length <= 200 && p !== "." && p !== ".." && !LEFTOVERS.has(p.toLowerCase()) && !/[<>:"|?*\\\u0000-\u001f]|[. ]$/.test(p) && !DEVICE.test(p.split(".")[0]));

/** A file's hash, read a part at a time. @param {string} path */
async function hashFile(path) {
  const h = createHash("sha256"), buf = Buffer.alloc(1 << 20);
  const f = await open(path, "r");
  try {
    for (let n; (n = (await f.read(buf, 0, buf.length, null)).bytesRead) > 0; ) h.update(buf.subarray(0, n));
  } finally {
    await f.close();
  }
  return h.digest("hex");
}

/**
 * The skills: each made in Filament with its files (`skill:`), and each git address skills were cloned from (`repo:`),
 * which the other machine clones itself.
 * @param {{ store: () => any, dir: string, kept: (name: string, to?: any, atOnce?: boolean) => any, log?: (level: string, msg: string) => void }} o
 *   `store`: the skills (skill-store.js); `dir`: where what is on its way waits, in Filament's skills folder; `kept`: the files' hashes, kept between looks
 * @returns {Source}
 */
export function skillsSource({ store, dir, kept, log = () => {} }) {
  /** Those that cannot go now, each said once as it is so. @type {Map<string, string>} */
  const said = new Map();
  /** When each was last changed, by its files. @type {Map<string, number>} */
  const changedAt = new Map();
  let swept = false;
  /** @typedef {Record<string, [number, number, string]>} Seen  each file as it was last looked at: its size, its time and its hash */
  /** A made skill's files by their paths, null for one too big: `[size, hash]`, a hash made anew where the file is another. @param {string} root @param {Seen} was */
  const filesOf = async (root, was) => {
    /** @type {Record<string, [number, string]>} */
    const files = {};
    /** @type {Seen} */
    const seen = {};
    /** @type {[string, import("node:fs").Stats][]} */
    const its = [];
    let bytes = 0, hashed = false;
    /** @param {string} at @returns {Promise<boolean>} */
    const walk = async (at) => {
      for (const e of await readdir(join(root, at), { withFileTypes: true })) {
        const path = at ? `${at}/${e.name}` : e.name;
        if (stays(e.name, path) || /\.tmp$/i.test(e.name)) continue;
        if (e.isDirectory()) {
          if (!(await walk(path))) return false;
        } else if (e.isFile()) {
          const st = await stat(join(root, path));
          bytes += st.size;
          its.push([path, st]);
          if (its.length > SKILL_FILES || bytes > SKILL_BYTES) return false;
        }
      }
      return true;
    };
    // One too big is told by its sizes: none of it is read.
    if (!(await walk(""))) return null;
    for (const [path, st] of its) {
      const had = was[path], same = had && had[0] === st.size && had[1] === st.mtimeMs;
      const sha = same ? had[2] : await hashFile(join(root, path));
      hashed ||= !same;
      files[path] = [st.size, sha];
      seen[path] = [st.size, st.mtimeMs, sha];
    }
    return { files, seen, hashed };
  };
  /** What of a skill's folder stays on this machine as another's files are laid down: a tool's leftovers, Filament's own beside its library, a link. @param {import("node:fs").Dirent} e @param {string} path */
  const own = (e, path) => (stays(e.name, path) ? !/^\.library\/index\./i.test(path) : e.isSymbolicLink());
  /** Whether a skill's folder is as it was last looked at. @param {string} root @param {Seen} seen */
  const asSeen = (root, seen) => {
    let n = 0;
    /** @param {string} at @returns {boolean} */
    const walk = (at) =>
      readdirSync(join(root, at), { withFileTypes: true }).every((e) => {
        const path = at ? `${at}/${e.name}` : e.name;
        if (stays(e.name, path) || /\.tmp$/i.test(e.name)) return true;
        if (e.isDirectory()) return walk(path);
        if (!e.isFile()) return true;
        const st = statSync(join(root, path));
        n++;
        return seen[path]?.[0] === st.size && seen[path][1] === st.mtimeMs;
      });
    return walk("") && n === Object.keys(seen).length;
  };
  /** The skills made here: their names and folders. @returns {{ name: string, path: string }[]} */
  const made = () => store().records().filter((/** @type {any} */ r) => r.kind === "made");

  /** @param {Set<string>} [keys] */
  const read = async (keys) => {
    if (!swept) store().sweep(own);
    swept = true;
    /** @type {Map<string, any>} */
    const out = new Map();
    let hashed = false;
    for (const r of made()) {
      const key = `skill:${r.name.toLowerCase()}`;
      if (keys && !keys.has(key)) continue;
      const was = kept("skills")?.[r.name];
      /** @type {Awaited<ReturnType<typeof filesOf>> | undefined} */
      let got;
      let why = "";
      try {
        got = await filesOf(store().madeFolder(r.name), was ?? {});
        if (!got) why = `the skill ${r.name} here is too big to go to your other machines`;
      } catch (/** @type {any} */ e) {
        // Its folder is gone, or changes as it is read: it is not there, or is looked at again.
        if (e?.code !== "ENOENT") why = `the skill ${r.name} here could not be read (${whyOf(e)})`;
        else if (!lstatSync(r.path, { throwIfNoEntry: false })) got = { files: {}, seen: {}, hashed: false };
        else why = `the skill ${r.name} here changed as it was read`;
      }
      if (why && said.get(r.name) !== why) log("info", why);
      why ? said.set(r.name, why) : said.delete(r.name);
      if (!got) {
        out.set(key, new Held(why));
        continue;
      }
      hashed ||= got.hashed;
      kept("skills", { ...kept("skills"), [r.name]: got.seen });
      changedAt.set(key, Math.max(0, ...Object.values(got.seen).map((f) => f[1])));
      if (got.files["SKILL.md"]) out.set(key, { name: r.name, files: got.files });
      // Its files are the person's, whatever it lacks: nothing is laid in their place.
      else if (Object.keys(got.files).length) out.set(key, new Held(`the skill ${r.name} here has no SKILL.md`));
    }
    for (const r of store().records()) {
      const at = addressOf(r), key = at && repoKey(at);
      if (key && (!keys || keys.has(key))) out.set(key, at);
    }
    // Kept at once: a skill's files are hashed once, not at every start.
    if (hashed || !keys) {
      const names = new Set(made().map((r) => r.name)), all = Object.entries(kept("skills") ?? {});
      const now = all.filter(([name]) => names.has(name));
      if (hashed || now.length < all.length) kept("skills", Object.fromEntries(now), true);
    }
    return out;
  };

  /**
   * A made skill as another machine has it, its files brought and laid in place at once: its hash here, "" where the one
   * here was changed as they came. @param {any} value @param {(q: Record<string, unknown>) => Promise<any>} ask @param {string} key
   */
  const bring = async (value, ask, key) => {
    /** @type {[string, any][]} */
    const files = Object.entries(value?.files && typeof value.files === "object" ? value.files : {});
    if (typeof value?.name !== "string" || `skill:${value.name.toLowerCase()}` !== key || !files.some(([p]) => p === "SKILL.md")) throw new Error("it is no skill this Filament knows");
    const odd = files.find(([p]) => !pathOk(p));
    if (odd) throw new Error(`it holds a file that cannot be kept here under its name: ${odd[0].slice(0, 80)}`);
    if (files.length > SKILL_FILES || files.reduce((n, [, f]) => n + (Number(f?.[0]) || 0), 0) > SKILL_BYTES) throw new Error("it is too big");
    store().mayAdopt(value.name);
    const mineNow = () => made().find((r) => r.name.toLowerCase() === value.name.toLowerCase());
    const mine = mineNow();
    /** @type {Seen} */
    const seen = (mine && kept("skills")?.[mine.name]) ?? {};
    const stage = join(dir, `coming-${randomBytes(4).toString("hex")}`);
    try {
      for (const [path, f] of files) {
        const [size, sha] = f;
        const to = join(stage, ...path.split("/"));
        await mkdir(dirname(to), { recursive: true });
        if (mine && seen[path]?.[2] === sha) {
          await copyFile(join(mine.path, ...path.split("/")), to);
          continue;
        }
        const h = createHash("sha256"), fd = openSync(to, "wx");
        let script = false;
        try {
          for (let at = 0; at < size || at === 0; ) {
            const part = Buffer.from(String((await ask({ file: { key, path, sha, from: at } })).data ?? ""), "base64");
            if (!part.length && at < size) throw new Error("it changed there as it came: it is asked for again");
            if (at === 0) script = part.subarray(0, 2).toString("latin1") === "#!";
            h.update(part);
            writeSync(fd, part);
            at += part.length;
            if (!size || at >= size) break;
          }
          if (fstatSync(fd).size !== size) throw new Error("it changed there as it came: it is asked for again");
        } finally {
          closeSync(fd);
        }
        if (h.digest("hex") !== sha) throw new Error("it changed there as it came: it is asked for again");
        if (script && process.platform !== "win32") await chmod(to, 0o755);
      }
      const now = mineNow();
      const there = mine && now && lstatSync(mine.path, { throwIfNoEntry: false });
      if (there ? !asSeen(mine.path, seen) : !!now !== !!mine) return "";
      await store().adopt(value.name, stage, own);
      return hashOf({ name: mine?.name ?? value.name, files: Object.fromEntries(files.map(([path, [size, sha]]) => [path, [size, sha]])) });
    } finally {
      await tryRemoveTree(stage, dir);
    }
  };

  return {
    name: "skills",
    parts: ["skill", "repo"],
    part: (key) => key.slice(0, key.indexOf(":")),
    slow: true,
    of: (key) => /^skill:[a-z0-9][a-z0-9._-]{0,63}$/.test(key) || (key.startsWith("repo:") && key.length <= 600),
    read,
    emptied: () => "",
    at: (key) => (key.startsWith("skill:") ? changedAt.get(key) : undefined),
    async take(list, ask) {
      /** @type {Map<string, string>} */
      const not = new Map(), as = new Map();
      /** @type {Set<string>} */
      const again = new Set();
      for (const { key, value } of list)
        try {
          if (key.startsWith("skill:")) {
            if (value === undefined) for (const r of made().filter((x) => `skill:${x.name.toLowerCase()}` === key)) store().remove(r.name);
            else {
              const is = await bring(value, ask, key);
              is ? as.set(key, is) : again.add(key);
            }
            continue;
          }
          const its = () => store().records().filter((/** @type {any} */ r) => skillKey(r) === key);
          if (value === undefined) for (const r of its()) store().remove(r.name);
          else if (repoKey(value) !== key) throw new Error("it is no address this Filament knows");
          else if (!its().length) {
            const got = await store().addGit(value);
            if (!got.added.length) throw new Error(got.skipped[0] ? `${got.skipped[0].name}: ${got.skipped[0].why}` : "it holds no skill");
          }
          const at = its()[0];
          as.set(key, at ? hashOf(addressOf(at)) : "");
        } catch (e) {
          not.set(key, whyOf(e));
        }
      return { not, as, again };
    },
    /** A part of a made skill's file, where it is still the one that was named. @param {any} q */
    answer(q) {
      const f = q?.file;
      if (typeof f?.key !== "string" || typeof f.path !== "string") return null;
      const r = made().find((x) => `skill:${x.name.toLowerCase()}` === f.key);
      const known = r && (kept("skills") ?? {})[r.name]?.[f.path];
      if (!r || !known || known[2] !== f.sha || !pathOk(f.path)) return { data: "" };
      const path = join(store().madeFolder(r.name), ...f.path.split("/"));
      if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return { data: "" };
      const from = Number.isSafeInteger(f.from) && f.from >= 0 ? f.from : 0;
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(Math.min(PART_BYTES, Math.max(0, known[0] - from)));
        return { data: buf.subarray(0, readSync(fd, buf, 0, buf.length, from)).toString("base64") };
      } finally {
        closeSync(fd);
      }
    },
    compare(key, here, there) {
      const name = key.startsWith("skill:") ? String(here?.name ?? there?.name ?? key.slice(6)) : key.slice(5).replace(/#$/, "");
      const paths = [...new Set([...Object.keys(here?.files ?? {}), ...Object.keys(there?.files ?? {})])].filter((p) => here?.files?.[p]?.[1] !== there?.files?.[p]?.[1]);
      return { kind: "skill", name, here: "", there: here && there && paths.length ? `${paths.length === 1 ? "1 file differs" : `${paths.length} files differ`}: ${paths.slice(0, 3).join(", ")}${paths.length > 3 ? "…" : ""}` : "" };
    },
  };
}
