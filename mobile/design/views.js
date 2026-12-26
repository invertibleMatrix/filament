import { I, M, HUE } from "./icons.js";

// ---- small parts ------------------------------------------------------------------------------------------------
export const ic = (n, c = "") => `<span class="ic ${c}">${I[n] || ""}</span>`;
export const mk = (m, { run = false, b = "", sm = false } = {}) => `<span class="mk${run ? " run" : ""}${sm ? " sm" : ""}"${b ? ` data-b="${b}"` : ""}><span class="mk-g">${M[m]}</span></span>`;
export const tile = (m, c = "") => `<span class="tile ${c}" style="--tile:${HUE[m]}">${M[m]}</span>`;
export const itile = (icon, tone, c = "") => `<span class="tile ${c}" style="--tile:${tone}">${ic(icon)}</span>`;
const TONE = { blue: "#0a84ff", indigo: "#5e5ce6", purple: "#bf5af2", pink: "#ff375f", red: "#ff453a", orange: "#ff9f0a", yellow: "#e0b000", green: "#30b852", teal: "#30a8c0", gray: "#8e8e93" };
export const MACH = {
  pc: { name: "Main PC", icon: "monitor", c: "blue", os: "Windows 11", cpu: 78, mem: 61, disk: 82, on: "Wi-Fi", runs: 3 },
  mac: { name: "MacBook Pro", icon: "laptop", c: "purple", os: "macOS 27", cpu: 22, mem: 58, disk: 41, on: "Wi-Fi", runs: 4 },
  srv: { name: "build-1", icon: "server", c: "teal", os: "Ubuntu 26.04", cpu: 41, mem: 33, disk: 27, on: "Tailscale", runs: 1 },
};
const mach = (m, show = true) => (m && show ? ic(MACH[m].icon, `mach c-${MACH[m].c}`) : "");
export const PROJ = { filament: "indigo", "orbit-drift": "pink", "crab-game": "yellow" };
const chip = (p) => `<span class="chip ell c-${PROJ[p]}">${p}</span>`;
export const ring = (pct) => `<svg class="ring${pct > 80 ? " hot" : ""}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><circle class="v" cx="12" cy="12" r="9.5" pathLength="100" stroke-dasharray="${pct} 100"/></svg>`;
const EFFORTS = ["Auto", "Low", "Med", "High", "Max"];
const effBars = (e) => `<span class="eff">${[5, 8, 11, 14].map((h, i) => `<i style="height:${h}px" class="${EFFORTS.indexOf(e) > i ? "on" : ""}"></i>`).join("")}</span>`;

// ---- the chats --------------------------------------------------------------------------------------------------
export const CHATS = {
  touch: { t: "Touch controls on phones", p: "orbit-drift", m: "anthropic", on: "pc", age: "now" },
  mob: { t: "Filament mobile apps", p: "filament", m: "anthropic", on: "mac", age: "now" },
  and: { t: "Android app", p: "filament", m: "anthropic", on: "mac", age: "1m", lead: "mob" },
  ios: { t: "iOS app", p: "filament", m: "anthropic", on: "mac", age: "2m", lead: "mob" },
  sync: { t: "Shared sync core", p: "filament", m: "openai", on: "pc", age: "3m", lead: "mob", branch: "feat/sync-core", ahead: 2 },
  night: { t: "Nightly builds for both stores", p: "filament", m: "anthropic", on: "srv", age: "4m", lead: "mob" },
  bake: { t: "Bake the arena lighting", p: "orbit-drift", m: "openai", on: "pc", age: "8m" },
  store: { t: "Store page and screenshots", p: "filament", m: "anthropic", on: "mac", age: "12m" },
  crab: { t: "Make the crab boss bigger", p: "crab-game", m: "deepseek", on: "srv", age: "1h" },
  arena: { t: "Arena level", p: "orbit-drift", m: "anthropic", on: "mac", age: "2h" },
  props: { t: "Props and collisions", p: "orbit-drift", m: "anthropic", on: "mac", age: "21m", lead: "arena" },
  launch: { t: "Mobile launch plan", p: "filament", m: "anthropic", on: "pc", age: "2h" },
  press: { t: "Press kit", p: "filament", m: "google", on: "pc", age: "3h", lead: "launch" },
  price: { t: "Pricing page copy", p: "filament", m: "anthropic", on: "pc", age: "3h", lead: "launch", branch: "site/pricing", ahead: 2 },
  cache: { t: "Cache drops entries I still use", p: "filament", m: "openai", on: "pc", age: "5h" },
  rel: { t: "Release 0.9.99", p: "filament", m: "xai", on: "pc", age: "1d" },
  warden: { t: "Warden boss balance", p: "orbit-drift", m: "deepseek", on: "pc", age: "6h", branch: "balance/warden", ahead: 4 },
  ship: { t: "Ship upgrade screen", p: "orbit-drift", m: "google", on: "mac", age: "1d" },
  tide: { t: "Tide puzzle rooms", p: "crab-game", m: "anthropic", on: "pc", age: "3d" },
};
export const FAM = { arena: ["props"], launch: ["press", "price"], mob: ["night", "and", "ios", "sync"] };
const DONE = { arena: 2, launch: 3 };

const age = (c) => `<span class="age">${c.age}</span>`;
/** A chat's row, as the left bar draws it. */
export function row(s, id, { thread = false, first = false, last = false } = {}) {
  const c = CHATS[id];
  const unr = s.unread.has(id);
  const kids = FAM[id];
  const open = s.open.has(id);
  const two = !!c.branch;
  const mark = mk(c.m, { run: s.run.has(id), b: s.needs.has(id) ? "needs" : s.err.has(id) ? "err" : unr ? "unr" : "" });
  const lead = `<span class="ti ell">${c.t}</span>`;
  const main = two
    ? `<span class="col">${lead}<span class="wh">${ic("gitBranch")}<span class="ell">${c.branch}</span><span class="ahead">↑${c.ahead}</span></span></span>`
    : lead;
  const stack = kids && !open ? `<span class="stack">${kids.slice(0, 3).map((k) => mk(CHATS[k].m, { sm: true, run: s.run.has(k), b: s.unread.has(k) ? "unr" : "" })).join("")}<b>${kids.length}</b></span>` : "";
  const fold = kids ? `<button class="fold${open ? " open" : ""}" data-do="fold:${id}" aria-label="Threads">${ic("chevronRight")}</button>` : "";
  return `<div class="r tap${two ? " two" : ""}${unr ? " unr" : ""}${s.chat === id ? " cur" : ""}${thread ? " th" : ""}${first ? " first" : ""}${last ? " last" : ""}" data-do="open:${id}" data-hold="${id}">${mark}${main}${stack}${mach(c.on, !s.only)}${kids ? fold : age(c)}</div>`;
}
/** A lead with its threads under it, on its lines. */
function family(s, id) {
  const kids = (FAM[id] || []).filter((k) => !s.gone.has(k));
  if (!kids.length || !s.open.has(id)) return row(s, id);
  const fin = DONE[id];
  return row(s, id) + kids.map((k, i) => row(s, k, { thread: true, first: !i, last: !fin && i === kids.length - 1 })).join("")
    + (fin ? `<div class="r th fin last tap" data-do="nd:Its finished threads">${ic("check")}<span class="ti">${fin} finished</span>${ic("chevronRight", "age")}</div>` : "");
}
const nrow = (s, id, fact, tone, extra = "") => {
  const c = CHATS[id];
  return `<div class="n tap" data-do="open:${id}" data-hold="${id}">${tile(c.m)}<div class="col"><div class="l1"><span class="ell"${s.unread.has(id) ? ' style="font-weight:650"' : ""}>${c.t}</span>${mach(c.on, !s.only)}<span class="age num">${c.age}</span></div><div class="l2">${chip(c.p)}<span class="fact ell ${tone}">${fact}</span>${extra}</div></div></div>`;
};
const under = (s, id, fact, tone, pos) => `<div class="u tap ${pos}" data-do="open:${id}" data-hold="${id}">${mk(CHATS[id].m, { sm: true, run: s.run.has(id), b: s.needs.has(id) ? "needs" : "" })}<span class="ell">${CHATS[id].t}</span><span class="fact ell ${tone}">${fact}</span></div>`;

export function bar(s) {
  const here = (id) => (!s.only || CHATS[id].on === s.only) && !s.gone.has(id);
  const needs = [
    s.needs.has("touch") && here("touch") ? nrow(s, "touch", "Asks to run a command", "asks") : "",
    s.needs.has("night") && here("mob") ? nrow(s, "mob", "3 threads at work", "") + under(s, "night", "asks which channel", "asks", "first") + under(s, "and", "step 31", "", "") + under(s, "ios", "step 18", "", "") + under(s, "sync", "testing", "", "last") : "",
    s.err.has("crab") && here("crab") ? nrow(s, "crab", "The last run failed", "bad") : "",
  ].filter(Boolean);
  const works = [
    !s.needs.has("touch") && s.run.has("touch") && here("touch") ? nrow(s, "touch", "running the touch tests", "") : "",
    !s.needs.has("night") && here("mob") ? nrow(s, "mob", "4 threads at work", "") + under(s, "night", "building", "", "first") + under(s, "and", "step 31", "", "") + under(s, "ios", "step 18", "", "") + under(s, "sync", "testing", "", "last") : "",
    here("bake") ? nrow(s, "bake", "baking probes · step 12", "") : "",
  ].filter(Boolean);
  const done = [
    s.unread.has("touch") && !s.run.has("touch") && here("touch") ? nrow(s, "touch", "Finished since you looked", "") : "",
    s.unread.has("store") && here("store") ? nrow(s, "store", "Finished since you looked", "") : "",
  ].filter(Boolean);
  const proj = (name, n, ids) => {
    const open = s.projOpen.has(name);
    const shown = ids.filter((id) => here(id) && !s.pins.has(id));
    return `<div class="r pj tap" data-do="proj:${name}" data-hold="p:${name}">${ic(open ? "folderOpen" : "folder", `f c-${PROJ[name]}`)}<span class="ti ell">${name}</span><span class="age">${n}</span></div>${open ? shown.map((id) => family(s, id)).join("") : ""}`;
  };
  const pins = [...s.pins].filter(here);
  const cnt = needs.length;
  return `<div class="sec"${s.nowOpen ? "" : ""} data-do="now">Now${cnt ? `<span class="cnt">${cnt}</span>` : ""}<span class="grow"></span><button class="act tap">${ic(s.nowOpen ? "chevronDown" : "chevronRight")}</button></div>
  ${s.nowOpen ? `${needs.length ? `<div class="grp c-orange"><i></i>Needs you</div>${needs.join("")}` : ""}
  ${works.length ? `<div class="grp"><span class="dotspin" style="width:10px;height:10px;border-width:1.6px"></span>Working</div>${works.join("")}` : ""}
  ${done.length ? `<div class="grp"><i class="c-green"></i>Done<button class="tap" data-do="clear">Clear</button></div>${done.join("")}` : ""}` : ""}
  ${pins.length ? `<div class="sec">Pinned</div>${pins.map((id) => family(s, id)).join("")}` : ""}
  <div class="sec">Spaces<span class="grow"></span><button class="act tap" data-do="nd:New Space">${ic("plus")}</button></div>
  <div class="r tap" data-do="nd:The Space page">${ic("squareKanban", "c-indigo")}<span class="ti">Launch week</span></div>
  <div class="sec">Projects<span class="grow"></span><button class="act tap" data-do="nd:Add project">${ic("plus")}</button><button class="act tap" data-do="filter">${ic("listFilter")}</button></div>
  ${proj("filament", 14, ["launch", "cache", "rel"])}${proj("orbit-drift", 9, ["warden", "ship"])}${proj("crab-game", 2, ["tide"])}
  <div class="sec">Library</div><div class="lib">
  ${[["atSign", "Agents", 6], ["wandSparkles", "Skills", 19], ["brain", "Memory", 214], ["puzzle", "Plugins & Connectors", 3], ["shapes", "Artifacts", 47]].map(([i, t, n]) => `<div class="r tap" data-do="nd:${t}">${ic(i)}<span class="ti">${t}</span><span class="age">${n}</span></div>`).join("")}
  <div class="r tap" data-do="sheet:limits">${ic("gauge")}<span class="ti">Accounts & limits</span><span class="gau"><i style="height:5px"></i><i style="height:9px"></i><i class="hot" style="height:13px"></i></span><span class="age" style="margin-left:0">3</span></div></div>`;
}

// ---- asks -------------------------------------------------------------------------------------------------------
export const askTouch = (where) => `<div class="ask" data-ask="touch"${where === "inbox" ? ' data-do="open:touch"' : ""}><div class="hd">${where === "inbox" ? tile("anthropic", "m") : itile("lock", "#ff9f0a", "m")}<div class="grow"><div class="t ell">${where === "inbox" ? "Touch controls on phones" : "Run a command?"}</div><div class="s ell">${where === "inbox" ? "orbit-drift · asks to run a command" : "Edit automatically asks before commands that write"}</div></div>${where === "inbox" ? `<span class="age num" style="font-size:12.5px;color:var(--l3)">1m</span>` : ""}</div>
  <div class="cmd"><span>$</span> npx playwright test touch.spec.js</div>
  <div class="why">${ic("monitor", "c-blue")}<span class="ell">Main PC · H:\\games\\orbit-drift</span></div>
  <div class="acts"><button class="btn tap" data-do="deny">Deny</button><button class="btn pri f tap" data-do="allow">Allow once</button><button class="btn sq tap" data-do="always" aria-label="More ways">${ic("ellipsis")}</button></div></div>`;
export const askNight = (s, where) => `<div class="ask blue" data-ask="night"><div class="hd">${where === "inbox" ? tile("anthropic", "m") : itile("messageCircleQuestion", "#0a84ff", "m")}<div class="grow"><div class="t ell">${where === "inbox" ? "Nightly builds for both stores" : "Which channel should the nightly go to?"}</div><div class="s ell">${where === "inbox" ? "Thread of Filament mobile apps" : "Its build waits for this"}</div></div>${where === "inbox" ? `<span class="age num" style="font-size:12.5px;color:var(--l3)">4m</span>` : ""}</div>
  ${where === "inbox" ? '<div class="say">Which channel should the nightly go to?</div>' : ""}<div style="margin-top:8px">${[["Internal testers", "Up to 100 people you name. No store review.", 1], ["Closed track", "Store review once, then a link for anyone you invite.", 0]].map(([t, d, r], i) => `<div class="opt tap${s.pick === i ? " on" : ""}" data-do="pick:${i}"><i></i><div><b>${t}</b>${r ? "<em>Recommended</em>" : ""}<span>${d}</span></div></div>`).join("")}</div>
  <div class="acts"><button class="btn tap" data-do="open:night">Answer in words</button><button class="btn pri f tap" data-do="answer">Answer</button></div></div>`;

export function inbox(s) {
  const n = (s.needs.has("touch") ? 1 : 0) + (s.needs.has("night") ? 1 : 0) + (s.err.has("crab") ? 1 : 0);
  const fins = ["touch", "store", "props", "press"].filter((k) => s.unread.has(k));
  const WORDS = {
    touch: ["The stick now lands under the thumb, and fire has its own half of the screen. 14 touch tests pass.", "+212 −48", ""],
    store: ["Eight screenshots, two feature graphics and the copy are ready. I kept every line under the store's limit.", "", "Made 10"],
    props: ["Crates no longer catch the ship's wing. I split the rock colliders into convex pieces.", "+96 −31", ""],
    press: ["The press kit is one page, with a zip of logos and six captions.", "", "Made 2"],
  };
  return `<div class="big">Inbox</div>
  <div class="lede">${n ? `<b class="c-orange">${n} ${n === 1 ? "chat needs" : "chats need"} you</b>. ` : "Nothing needs you. "}${fins.length ? `<b>${fins.length} finished</b> since you looked, and ` : ""}<b>${s.run.size} are working</b> on three machines.</div>
  ${s.needs.has("touch") ? askTouch("inbox") : ""}${s.needs.has("night") ? askNight(s, "inbox") : ""}
  ${s.err.has("crab") ? `<div class="ask red" data-ask="crab"><div class="hd">${tile("deepseek", "m")}<div class="grow"><div class="t ell">Make the crab boss bigger</div><div class="s ell">crab-game · the last run failed</div></div><span class="age num" style="font-size:12.5px;color:var(--l3)">1h</span></div><div class="say">DeepSeek stopped answering after 40 s. Its work up to then is kept.</div><div class="acts"><button class="btn tap" data-do="open:crab">Open</button><button class="btn f tap" data-do="retry">${ic("rotateCcw")}Retry</button></div></div>` : ""}
  ${fins.length ? `<div class="sec" style="margin-top:20px">Done<span class="grow"></span><button class="tap" data-do="clear" style="text-transform:none;letter-spacing:0;font-size:13.5px;font-weight:550;padding:8px 10px;border-radius:10px;color:var(--l2)">Clear</button></div>${fins.map((k) => { const c = CHATS[k]; const w = WORDS[k]; return `<div class="dn tap" data-do="open:${k}" data-hold="${k}">${tile(c.m, "m")}<div class="grow"><div style="display:flex;gap:8px;align-items:center"><span class="ti ell">${c.t}</span><span class="grow"></span>${mach(c.on)}<span class="num" style="font-size:12.5px;color:var(--l3)">${c.age}</span></div><p>${w[0]}</p><div class="mt">${chip(c.p)}${w[1] ? `<span class="num"><span class="add">${w[1].split(" ")[0]}</span> <span class="del">${w[1].split(" ")[1]}</span></span>` : ""}${w[2] ? `<span style="display:inline-flex;gap:5px;align-items:center">${ic("sparkles", "c-purple")}${w[2]}</span>` : ""}</div></div></div>`; }).join("")}` : ""}`;
}

// ---- the chat ---------------------------------------------------------------------------------------------------
export const tool = (tone, icon, kind, p = "", s2 = "", end = "", act = "") => `<div class="tl tap"${act ? ` data-do="${act}"` : ' data-do="nd:This call, opened"'}><span class="tc" style="--tc:var(--${tone})">${ic(icon)}</span><b>${kind}</b>${p ? `<span class="p ell">${p}</span>` : ""}${s2 ? `<span class="s ell">${s2}</span>` : ""}${end}</div>`;
const agentRow = (role, name, facts, id, run) => `<div class="tl tap" data-do="pane:${id}"><span class="tc" style="--tc:var(--purple)">${run ? '<span class="dotspin"></span>' : ic("bot")}</span><b${run ? ' class="shim"' : ""}>${role}</b><span class="p ell">${name}</span><span class="s ell">${facts}</span>${ic("panelRight", "pr")}</div>`;
const foot = (t, model, cost, took, made = "") => `<div class="foot"><button class="tap" data-do="toast:Copied">${ic("copy")}</button><button class="tap" data-do="nd:Fork from here">${ic("trending")}</button><button class="tap" data-do="nd:Retry">${ic("rotateCcw")}</button><span class="num">${made ? "" : `${t} · `}${model.replace("Claude ", "")} · ${cost} · ${took}</span>${made ? `<button class="made tap" data-do="nd:What it made">${ic("sparkles")}${made}</button>` : ""}</div>`;
const SHOT = (a, b, t) => `<svg viewBox="0 0 118 210" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g${t}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="118" height="210" fill="url(#g${t})"/><circle cx="59" cy="126" r="40" fill="#fff" opacity=".08"/><path d="m59 92 15 40-15-9-15 9z" fill="#fff" opacity=".92"/><rect x="16" y="22" width="60" height="8" rx="4" fill="#fff" opacity=".9"/><rect x="16" y="36" width="40" height="6" rx="3" fill="#fff" opacity=".45"/></svg>`;

const TOUCH = (s) => `<div class="bub">The belt level is unplayable on a phone. Add touch controls, and have someone check it on a small screen while you work.</div>
  <button class="fold1 tap${s.f1 ? " open" : ""}" data-do="f1">${ic("chevronRight")}Worked for 3m 12s <span>· 14 tool calls</span></button>
  ${s.f1 ? `<div class="rail"><p>Input is read in one place, so touch can feed the same axes.</p>${tool("blue", "search", "Explore", "4 files", "“getAxis” · src/input")}${agentRow("Builder", "Stick and fire button", "31 tool uses", "builder", true)}${agentRow("Reviewer", "Check it at 360 px", "9 tool uses · 1m 40s", "reviewer", false)}${tool("orange", "pencil", "Edit", "input.js", "+84 −12", "", "pane:changes")}${tool("green", "terminal", "Run the unit tests", "", "npm test · 8.2s", '<span class="ok">✓ 61</span>', "pane:terminal")}</div>` : ""}
  <p>Touch works in the belt level now. It feeds the same axes as the keyboard, so <b>nothing else had to change</b>.</p>
  <ul><li><b>Left half:</b> a stick that moves the ship</li><li><b>Right half:</b> hold to fire, double tap to dash</li></ul>
  <div class="codeb"><div class="h">JS<button class="tap" data-do="toast:Copied">${ic("copy")}</button></div><pre><span class="k">const</span> stick = <span class="fn">createStick</span>(canvas, {
  zone: <span class="st">"left"</span>,
  dead: <span class="nu">0.12</span>, <span class="cm">// thumbs rest</span>
});</pre></div>
  ${foot("21:04", "Claude Opus 5.6", "$1.30", "3m")}
  <div class="bub">Make the stick float: it should appear where the thumb lands.</div>`;
const LIVE = (s) => (s.ask === "wait" ? `<div class="live"><span class="dotspin c-orange"></span><span>Waits for you</span><span class="num" data-since="42">42s</span></div><div class="rail">${tool("orange", "pencil", "Edit", "stick.js", "+31 −9", "", "pane:changes")}${tool("purple", "brain", "Thought", "", "a few seconds")}</div>`
  : s.ask === "run" ? `<div class="live"><span class="dotspin c-blue"></span><span class="shim">Working</span><span class="num" data-since="47">47s</span></div><div class="rail">${tool("orange", "pencil", "Edit", "stick.js", "+31 −9", "", "pane:changes")}${tool("purple", "brain", "Thought", "", "a few seconds")}${tool("green", "terminal", '<span class="shim">Run the touch tests</span>', "", "playwright", "", "pane:terminal")}</div>`
  : s.ask === "no" ? `<div class="rail">${tool("orange", "pencil", "Edit", "stick.js", "+31 −9", "", "pane:changes")}${tool("green", "terminal", "Run the touch tests", "", "", '<span class="bad">Denied</span>')}</div><p>I left the tests alone. The stick floats now, but I have not seen it pass on a small screen.</p>${foot("21:09", "Claude Opus 5.6", "$0.41", "1m")}`
  : `<button class="fold1 tap" data-do="nd:The work, opened">${ic("chevronRight")}Worked for 1m 4s <span>· 4 tool calls</span></button><p data-stream>The stick now appears where your thumb lands and fades when you lift it. <b>All 14 touch tests pass</b>, the 360 px one included.</p>${foot("21:09", "Claude Opus 5.6", "$0.52", "1m")}`);

export function transcript(s) {
  const id = s.chat;
  const c = CHATS[id];
  const more = (s.extra[id] || []).join("");
  if (id === "touch") return TOUCH(s) + LIVE(s) + more;
  if (id === "night") return `<div class="bub">Build both apps every night and put them where I can install them in the morning.</div><div class="rail">${tool("green", "terminal", "Build the Android bundle", "", "gradle · 4m 10s", '<span class="ok">✓</span>')}${tool("green", "terminal", "Build the iOS archive", "", "xcodebuild · 6m 2s", '<span class="ok">✓</span>')}</div><p>Both builds pass at 03:00. One thing is yours to decide before I send the first one out.</p>${s.needs.has("night") ? "" : `<div class="bub">Internal testers</div><div class="live"><span class="dotspin c-blue"></span><span class="shim">Working</span></div>`}${more}`;
  if (id === "crab") return `<div class="bub">Make the crab boss twice as big, and keep the fight fair.</div><div class="rail">${tool("blue", "search", "Read", "boss.js", "212 lines")}${tool("orange", "pencil", "Edit", "boss.js", "+18 −6")}</div>${s.err.has("crab") ? `<div class="ask red" style="margin:4px 0 0;box-shadow:none"><div class="hd">${itile("warning", "#ff453a", "m")}<div class="grow"><div class="t">The run failed</div><div class="s">DeepSeek stopped answering after 40 s</div></div></div><div class="acts"><button class="btn f tap" data-do="retry">${ic("rotateCcw")}Retry</button><button class="btn tap" data-do="sheet:model">Another model</button></div></div>` : `<div class="live"><span class="dotspin c-blue"></span><span class="shim">Working</span></div>`}${more}`;
  if (id === "store") return `<div class="bub">Make the store page: screenshots, feature graphic and the words.</div><button class="fold1 tap" data-do="nd:The work, opened">${ic("chevronRight")}Worked for 14m <span>· 52 tool calls</span></button><p>The page is ready to paste in. I shot the <b>left bar, a running chat and the Inbox</b>, since those say what the app is in three pictures.</p><div class="shots hs">${SHOT("#3b63c9", "#1a2247", 1)}${SHOT("#a14fc4", "#30184a", 2)}${SHOT("#1f9d8b", "#0e2f3b", 3)}${SHOT("#d9784f", "#4a1f2a", 4)}</div><div class="art">${itile("appWindow", "#0a84ff", "l")}<div class="grow"><div class="t">Store page</div><div class="s">Page · v2 · words and pictures</div></div><button class="btn sm tap" data-do="nd:The artifact">Open</button></div>${foot("20:57", "Claude Opus 5.6", "$2.18", "14m", "Made 10")}${more}`;
  const facts = { and: "31 steps in: the pager and the dock are done, sheets are next.", ios: "18 steps in: the same pager, on UIKit's own scroll physics.", sync: "Reads and streams share one socket a machine. I am testing reconnects now.", mob: "All four threads are at work. Android leads; iOS follows a screen behind. I will write when the first build is worth your time.", bake: "Probes are baking: 212 of 640. The arena should be lit in about nine minutes." };
  return `<div class="bub">${id === "mob" ? "Start the Android and iOS apps side by side. Android leads." : `${c.t}, please.`}</div><button class="fold1 tap" data-do="nd:The work, opened">${ic("chevronRight")}Worked for 6m <span>· 23 tool calls</span></button><p>${facts[id] || "Done, and checked. The change is small and its tests pass."}</p>${id === "mob" ? `<div class="well" style="margin-bottom:12px">${FAM.mob.map((k) => `<div class="wr tap" data-do="open:${k}">${mk(CHATS[k].m, { run: true, b: s.needs.has(k) ? "needs" : "" })}<div class="grow"><div class="t ell">${CHATS[k].t}</div><div class="s ell">${s.needs.has(k) ? '<span style="color:var(--needs)">asks which channel</span>' : `at work on ${MACH[CHATS[k].on].name}`}</div></div>${mach(CHATS[k].on)}${ic("chevronRight", "go")}</div>`).join("")}</div>` : ""}${s.run.has(id) ? '<div class="live"><span class="dotspin c-blue"></span><span class="shim">Working</span></div>' : foot("16:20", MODEL_OF[c.m], "$0.64", "6m")}${more}`;
}
const MODEL_OF = { anthropic: "Claude Opus 5.6", openai: "GPT-6.3 Astra", google: "Gemini 3.5 Pro", xai: "Grok 4.6", deepseek: "DeepSeek V4", zhipu: "GLM-5.3" };
export const MODES = [
  { id: "read", t: "Read-only", icon: "eye", c: "blue", d: "Reads, searches and runs commands that only read. Edits and other commands are refused." },
  { id: "edit", t: "Edit automatically", icon: "shieldCheck", c: "green", d: "Edits files in its folder and runs commands that only read on its own. Asks before other commands." },
  { id: "ask", t: "Ask before changes", icon: "hand", c: "indigo", d: "Asks before every edit and every command, except commands that only read." },
  { id: "full", t: "Full access", icon: "shieldAlert", c: "red", d: "Edits and runs commands without asking." },
];
export const SOURCES = [
  { id: "orch", t: "Orchestrators", icon: "crown", n: 2, ms: [["filament", "Filament Lead", "Plans, then hands pieces out"], ["filament", "Roo", "Games, from idea to playable"]] },
  { id: "cust", t: "Custom", icon: "bot", n: 4, ms: [["anthropic", "Product", "Weighs a design as its user"], ["openai", "Deep Online Research", "Reads the web and reports"]] },
  { id: "cc", t: "Claude Code", m: "anthropic", sub: "week 42%", ms: [["anthropic", "Claude Opus 5.6", "200K–1M context · 5 levels"], ["anthropic", "Claude Fable 5.2", "1M context · 5 levels"], ["anthropic", "Claude Sonnet 5.6", "200K–1M context · 4 levels"], ["anthropic", "Claude Haiku 5.5", "200K context"]] },
  { id: "cx", t: "Codex", m: "openai", sub: "week 88%", ms: [["openai", "GPT-6.3 Astra", "Coding agent · 4 levels"], ["openai", "GPT-6 Terra", "Coding agent · 2 levels"]] },
  { id: "gk", t: "Grok Build", m: "xai", sub: "ready", ms: [["xai", "Grok 4.6", "Coding agent · 3 levels"]] },
  { id: "or", t: "OpenRouter", icon: "waypoints", sub: "$18.20 left", ms: [["deepseek", "DeepSeek V4", "128K context · $0.27 in"], ["zhipu", "GLM-5.3", "200K context · $0.60 in"], ["moonshot", "Kimi K3", "256K context · $0.55 in"], ["qwen", "Qwen 4 Max", "1M context · $0.80 in"]] },
];
const short = (n) => n.replace(/^Claude |^GPT-/, (x) => (x === "GPT-" ? "GPT-" : "")).replace("Deep Online ", "");
export function cbar(s) {
  const mode = MODES.find((m) => m.id === s.mode);
  const live = s.chat !== "new" && s.run.has(s.chat);
  const lit = !!(s.draft || "").trim();
  return `<button class="pill o tap" data-do="sheet:plus" aria-label="Add">${ic("plus")}</button><button class="pill o tap${s.mode === "full" ? " full" : ""}" data-do="sheet:mode" aria-label="${mode.t}">${ic(mode.icon, `c-${mode.c}`)}</button><span class="sp"></span>
  <button class="pill bare1 tap num" data-do="sheet:context" aria-label="Context">${ring(s.chat === "new" ? 2 : 31)}${s.chat === "new" ? "" : "31%"}</button><button class="pill mdl tap" data-do="sheet:model">${s.maker === "filament" ? itile("crown", TONE.purple, "s") : tile(s.maker, "s")}<span class="ell">${short(s.model)}</span></button><button class="pill tap${s.effort === "Auto" ? "" : ""}" data-do="sheet:effort" style="padding:0 11px" aria-label="Effort ${s.effort}">${effBars(s.effort)}</button>
  ${live && !lit ? `<button class="stp" data-do="stop" aria-label="Stop">${ic("square")}</button>` : `<button class="snd${lit ? " lit" : ""}" data-do="send" data-hold="send" aria-label="Send">${ic("arrowUp")}</button>`}`;
}
export function strip(s) {
  if (s.chat === "new") return `<button class="tap" data-do="sheet:place">${ic("gitFork")}In the project's folder</button><span class="sp"></span>`;
  const live = s.run.has(s.chat);
  const n = s.chat === "touch" ? (s.ask === "wait" ? 2 : 3) : 1;
  return `${live ? `<button class="on1 tap" data-do="sheet:status"><span class="dotspin"></span>${n} running</button>` : `<button class="tap" data-do="sheet:status" aria-label="Status">${ic("activity")}</button>`}<button class="br tap" data-do="pane:changes">${ic("gitBranch")}main<span class="add num">+212</span></button><span class="sp"></span><button class="tap num" data-do="sheet:sofar">${ic("zap", "c-green")}96.7%</button><button class="tap num" data-do="sheet:sofar">$4.24</button>`;
}
export function chatHead(s) {
  const c = s.chat === "new" ? null : CHATS[s.chat];
  return `<button class="rnd tap" data-do="back" aria-label="Back">${ic("chevronLeft")}</button>${c ? `<button class="cap tap grow" data-do="chatmenu">${mk(c.m, { run: s.run.has(s.chat), b: s.needs.has(s.chat) ? "needs" : s.err.has(s.chat) ? "err" : "" })}<span class="ell grow">${c.t}</span>${ic("chevronDown", "chev")}</button>` : `<button class="cap tap" data-do="nd:The chat's menu"><span>New chat</span></button><span class="grow"></span>`}<button class="rnd tap" data-do="panes" aria-label="Panes">${ic("panelRight")}${s.chat === "touch" ? `<span class="cnt">${s.tabs.length}</span>` : ""}</button>`;
}
export const hello = (s) => `<div class="hello"><h1>Evening, nice work today</h1><div class="ln">Start a new chat in <button class="pill tap" data-do="sheet:project">${ic("folder", `c-${PROJ[s.np]}`)}${s.np}${ic("chevronDown", "chev")}</button></div><div class="ln" style="margin-top:9px">on <button class="pill tap" data-do="sheet:where">${ic(MACH[s.nm].icon, `c-${MACH[s.nm].c}`)}${MACH[s.nm].name}${ic("chevronDown", "chev")}</button></div></div>`;

// ---- the panes --------------------------------------------------------------------------------------------------
export const PANES = {
  agents: { t: "Agents", icon: "users", c: TONE.indigo }, builder: { t: "Stick and fire button", icon: "hammer", c: TONE.indigo, bot: 1 }, reviewer: { t: "Check it at 360 px", icon: "eye", c: TONE.indigo, bot: 1 },
  changes: { t: "Changes", icon: "fileDiff", c: TONE.orange }, terminal: { t: "Terminal", icon: "squareTerminal", c: TONE.green }, browser: { t: "Browser", icon: "globe", c: "#32ade6" }, plan: { t: "Plan", icon: "listTodo", c: TONE.blue }, files: { t: "Files", icon: "folder", c: TONE.blue }, outputs: { t: "Outputs", icon: "package", c: TONE.teal }, threads: { t: "Threads", icon: "messagesSquare", c: TONE.indigo }, window: { t: "In the window", icon: "waypoints", c: TONE.pink }, overview: { t: "Overview", icon: "layoutDashboard", c: TONE.gray },
};
const paneTile = (id, c = "s") => itile(PANES[id].bot ? "bot" : PANES[id].icon, PANES[id].c, c);
export const ptabs = (s) => `<button class="rnd tap" data-do="back" aria-label="Back to the chat">${ic("chevronLeft")}</button><div class="ptabs hs">${s.tabs.map((id) => `<button class="ptab tap${s.pane === id ? " on" : ""}" data-do="tab:${id}">${paneTile(id)}<span class="ell">${PANES[id].t}</span></button>`).join("")}</div><button class="rnd tap" data-do="sheet:panes" aria-label="All panes">${ic("layoutGrid")}</button>`;
const agentHead = (role, name, sub, c, st) => `<div class="agh">${itile(role === "Builder" ? "wrench" : "eye", TONE.indigo, "l")}<div class="grow"><div class="t ell">${name}</div><div class="s ell">${sub}</div></div><span class="stt" style="--c:var(--${c})">${c === "blue" ? '<span class="dotspin"></span>' : "<i></i>"}${st}</span></div>`;
const sendTo = (w) => `<div class="pbar"><div class="sendto"><span class="ell grow">${w}</span><button class="snd lit tap" data-do="toast:Sent to the agent">${ic("arrowUp")}</button></div></div>`;
const diff = (rows) => `<div class="dlt">${rows.map(([n, k, t]) => `<div class="${k}" data-n="${n}">${t}</div>`).join("")}</div>`;
const FILES = [
  ["stick.js", "src/input", "A", 96, 0, [[1, "a", '<span class="k">export function</span> <span class="fn">createStick</span>(el, o) {'], [2, "a", '  <span class="k">const</span> at = { x: <span class="nu">0</span>, y: <span class="nu">0</span> };'], [3, "a", "  el.<span class=\"fn\">addEventListener</span>(<span class=\"st\">\"pointerdown\"</span>, (e) => {"], [4, "a", "    at.x = e.clientX; <span class=\"cm\">// where the thumb lands</span>"], [5, "a", "    at.y = e.clientY;"], [6, "a", "  });"]]],
  ["input.js", "src/input", "M", 84, 12, [[40, "", '<span class="k">export function</span> <span class="fn">readAxes</span>() {'], [41, "d", '  <span class="k">return</span> <span class="fn">fromKeys</span>(keys);'], [41, "a", '  <span class="k">const</span> k = <span class="fn">fromKeys</span>(keys);'], [42, "a", '  <span class="k">return</span> stick.held ? stick.axes : k;'], [43, "", "}"]]],
  ["hud.css", "src/ui", "M", 22, 36, [[12, "d", ".hud { bottom: 8px; }"], [12, "a", ".hud { bottom: env(safe-area-inset-bottom); }"]]],
  ["touch.spec.js", "test", "A", 10, 0, [[1, "a", '<span class="fn">test</span>(<span class="st">"floats to the thumb"</span>, …)']]],
];
const GAME = `<svg viewBox="0 0 384 520" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="sky" cx=".5" cy=".25" r=".9"><stop stop-color="#3a2a6b"/><stop offset=".6" stop-color="#171331"/><stop offset="1" stop-color="#0a0918"/></radialGradient><linearGradient id="rk" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#8d7fa8"/><stop offset="1" stop-color="#3b3352"/></linearGradient></defs><rect width="384" height="520" fill="url(#sky)"/>${[[40, 60], [120, 30], [300, 80], [350, 200], [70, 210], [210, 120], [260, 40], [330, 330], [30, 350]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.4" fill="#fff" opacity=".7"/>`).join("")}<path d="m78 118 34-14 28 18-6 32-36 8-24-20z" fill="url(#rk)"/><path d="m262 168 40-18 30 24-10 38-40 6-26-24z" fill="url(#rk)"/><path d="m176 60 22-8 14 14-6 20-22 2z" fill="url(#rk)"/><path d="m192 262 22 58-22-13-22 13z" fill="#e9ecff"/><path d="m184 318 8 26 8-26z" fill="#ff9f0a"/><path d="M192 250v-60" stroke="#64d2ff" stroke-width="3" stroke-linecap="round" stroke-dasharray="10 9"/><text x="18" y="34" fill="#fff" font-family="Inter" font-weight="700" font-size="17">BELT 3</text><rect x="268" y="20" width="98" height="9" rx="4.5" fill="#fff" opacity=".18"/><rect x="268" y="20" width="66" height="9" rx="4.5" fill="#30d158"/><circle cx="86" cy="398" r="46" fill="#fff" opacity=".1" stroke="#fff" stroke-opacity=".4"/><circle cx="102" cy="384" r="20" fill="#fff" opacity=".55"/><circle cx="306" cy="398" r="34" fill="#ff375f" opacity=".5" stroke="#fff" stroke-opacity=".5"/></svg>`;
export function pane(s) {
  const id = s.pane;
  if (id === "builder") return `${agentHead("Builder", "Stick and fire button", "Claude Sonnet 5.6 · its own copy", "blue", "2m 06s")}<div class="tlab">Task</div><div class="task">Build a floating thumb stick on the left half and hold-to-fire on the right. Feed readAxes(), and leave the keyboard as it is.</div><div style="font-size:16px"><p style="margin:0 0 6px">The stick is in. I am making fire repeat while it is held.</p>${tool("blue", "search", "Read", "input.js", "118 lines")}${tool("orange", "pencil", "Edit", "stick.js", "+96", "", "pane:changes")}${tool("green", "terminal", "Run the unit tests", "", "8.2s", '<span class="ok">✓ 61</span>')}${tool("orange", "pencil", '<span class="shim">Edit</span>', "fire.js", "")}</div><div class="acts"><button class="btn sm tap" data-do="toast:Stopped. What it finished is kept as its report">${ic("square")}Stop</button><button class="btn sm tap" data-do="pane:changes">${ic("fileDiff")}Its changes <span class="add num">+118</span></button></div>${sendTo("Steer “Stick and fire button”")}`;
  if (id === "reviewer") return `${agentHead("Reviewer", "Check it at 360 px", "GPT-6.3 Astra · reads only", "green", "Finished")}<div class="tlab">Task</div><div class="task">Open the belt level at 360 × 640 and say what a thumb cannot reach.</div><div class="well" style="padding:13px 15px"><div style="display:flex;align-items:center;gap:8px;font-weight:640;font-size:15px;margin-bottom:6px">Its answer<span style="color:var(--l3);font-weight:450;font-size:13px">went to the main agent</span></div><div style="font-size:15.5px">Two things: <b>the dash button sits under the home line</b>, and the score covers the pause button below 380 px. Everything else is within reach of a right thumb.</div></div><div style="font-size:13px;color:var(--l3);padding:11px 6px" class="num">1m 40s · 6 rounds · 9 tool calls · $0.08</div>${sendTo("Ask “Check it at 360 px” more")}`;
  if (id === "changes") return `<div style="display:flex;align-items:center;gap:9px;padding:0 4px 12px"><span class="pill" style="background:var(--ctl);height:34px;font-size:13.5px">${ic("gitBranch")}main</span><span style="font-size:14px;color:var(--l2)">4 files</span><span class="num" style="font-size:14px"><span class="add">+212</span> <span class="del">−48</span></span></div>${FILES.map((f, i) => `<div class="fl"><div class="hd tap" data-do="file:${i}"><span class="lt" style="color:var(--${f[2] === "A" ? "green" : "orange"})">${f[2]}</span><b style="font-weight:600">${f[0]}</b><span class="dir ell">${f[1]}</span><span class="pm"><span class="add">+${f[3]}</span>${f[4] ? ` <span class="del">−${f[4]}</span>` : ""}</span></div>${s.files.has(i) ? diff(f[5]) : ""}</div>`).join("")}<div class="pbar" style="display:flex;gap:8px"><button class="btn f tap" data-do="nd:Ask about these changes" style="height:50px;border-radius:25px;background:var(--glass);border:1px solid var(--hair);box-shadow:var(--lift);backdrop-filter:blur(24px)">${ic("messageSquare")}Ask for changes</button><button class="btn pri f tap" data-do="nd:The commit sheet" style="height:50px;border-radius:25px;box-shadow:var(--lift)">Commit…</button></div>`;
  if (id === "terminal") return `<div class="term"><span class="dim">H:\\games\\orbit-drift</span> <span class="c-blue">main</span>
<span class="dim">❯</span> npm run dev

  <span class="c-green">VITE</span> v8.2.0  <span class="dim">ready in</span> 412 ms
  <span class="dim">➜</span>  Local:   <span class="c-teal">http://localhost:5173/</span>
  <span class="dim">➜</span>  Network: <span class="c-teal">http://192.168.0.12:5173/</span>

<span class="dim">21:06:12</span> <span class="c-blue">[vite]</span> hmr update <span class="dim">/src/input/stick.js</span>
<span class="dim">21:06:40</span> <span class="c-blue">[vite]</span> hmr update <span class="dim">/src/input/fire.js</span>
<span class="dim">21:07:03</span> <span class="c-blue">[vite]</span> hmr update <span class="dim">/src/ui/hud.css</span>
<span style="background:var(--l1);color:var(--bg)"> </span></div><div class="pbar"><div class="sendto" style="font:500 14px var(--mono);letter-spacing:0"><span class="dim">❯</span><span class="grow">Type a command</span><button class="snd tap" data-do="toast:Nothing to send">${ic("arrowUp")}</button></div><div class="keys hs">${["esc", "tab", "ctrl", "↑", "↓", "|", "~", "/", "-"].map((k) => `<button class="tap" data-do="noop">${k}</button>`).join("")}</div></div>`;
  if (id === "browser") return `<div class="url">${ic("lock")}<span class="ell grow">localhost:5173 <span style="color:var(--l3)">on Main PC</span></span><button class="tap" data-do="toast:Reloaded" style="width:34px;height:34px;display:grid;place-items:center;border-radius:50%;margin-right:-8px">${ic("refreshCw")}</button></div><div class="web">${GAME}<div class="own">${mk("anthropic", { run: true, sm: true })}<span>Claude is using this page</span><button class="btn sm tap" data-do="toast:Yours. The agent’s calls wait until you give it back">Take over</button></div></div>`;
  if (id === "plan") {
    const T = [["Map how input is read", "done", 0], ["Floating stick", "run", 0, "Builder"], ["Hold to fire, double tap to dash", "run", 1, "Builder"], ["Check it at 360 px", "done", 2, "Reviewer"], ["Touch tests", s.ask === "wait" ? "wait" : s.ask === "run" ? "run" : "done", 0], ["Try it on a real phone", "todo", 0], ["Patch notes", "todo", 0]];
    const X = [18, 36, 54]; const y = (i) => i * 60 + 30;
    const e = [[0, 1], [0, 2], [0, 3], [1, 4], [2, 4], [3, 4], [4, 5], [5, 6]].map(([a, b]) => { const x1 = X[T[a][2]], x2 = X[T[b][2]], y1 = y(a), y2 = y(b); const on = T[a][1] === "done"; return `<path d="${x1 === x2 ? `M${x1} ${y1}V${y2}` : x2 > x1 ? `M${x1} ${y1}C${x1} ${y1 + 26} ${x2} ${y1 + 10} ${x2} ${y1 + 38}V${y2}` : `M${x1} ${y1}V${y2 - 38}C${x1} ${y2 - 10} ${x2} ${y2 - 26} ${x2} ${y2}`}" fill="none" stroke="var(--${on ? "green" : "tree"})" stroke-width="2" opacity="${on ? 0.55 : 1}"/>`; }).join("");
    const col = { done: "var(--green)", run: "var(--blue)", wait: "var(--of)", todo: "var(--l3)" };
    const dots = T.map((t, i) => `<circle cx="${X[t[2]]}" cy="${y(i)}" r="${t[1] === "todo" ? 5 : 6.5}" fill="${t[1] === "todo" ? "var(--bg)" : col[t[1]]}" stroke="${t[1] === "todo" ? "var(--l3)" : "var(--bg)"}" stroke-width="${t[1] === "todo" ? 2 : 3}"/>`).join("");
    const d = T.filter((t) => t[1] === "done").length;
    return `<div style="padding:0 4px 14px"><div style="font-size:21px;font-weight:680;letter-spacing:-.022em">Touch controls that feel native</div><div style="font-size:14px;color:var(--l2);margin-top:3px" class="num">${d} of 7 done · ${T.filter((t) => t[1] === "run").length} at work</div><div class="marks" style="margin-top:11px">${T.map((t) => `<i class="${t[1] === "done" ? "d" : t[1] === "run" ? "w" : ""}"${t[1] === "wait" ? ' style="background:var(--of)"' : ""}></i>`).join("")}</div></div><div class="pl"><svg class="ln" viewBox="0 0 70 420">${e}${dots}</svg>${T.map((t) => `<div class="pt tap${t[1] === "done" ? " dn1" : ""}" data-do="${t[3] ? `pane:${t[3].toLowerCase()}` : "nd:The task, opened"}"><div class="grow"><div class="t ell">${t[0]}</div>${t[1] !== "todo" ? `<div class="s ell"${t[1] === "wait" ? ' style="color:var(--needs)"' : ""}>${t[1] === "wait" ? "Waits for your yes" : t[1] === "run" ? `${t[3] || "Claude"} is on it` : t[3] ? `${t[3]} · 1m 40s` : "Done"}</div>` : ""}</div></div>`).join("")}</div>`;
  }
  if (id === "agents") return `<div class="lab">At work<span>1</span></div><div class="ag tap" data-do="pane:builder"><div class="hd">${mk("anthropic", { run: true })}<div class="grow"><div class="t ell">Stick and fire button</div><div class="s">Builder · Claude Sonnet 5.6</div></div><span class="num" style="font-size:13px;color:var(--l2)" data-since="126">2m 06s</span></div><div class="doing">${ic("pencil", "c-orange")}<span class="ell">Editing fire.js</span></div></div><div class="lab">Finished<span>1</span></div><div class="ag tap" data-do="pane:reviewer"><div class="hd">${mk("openai")}<div class="grow"><div class="t ell">Check it at 360 px</div><div class="s">Reviewer · GPT-6.3 Astra</div></div><span class="num" style="font-size:13px;color:var(--l2)">1m 40s</span></div><div style="margin-top:8px;font-size:14.5px;color:var(--l2)">The dash button sits under the home line, and the score covers pause below 380 px.</div></div><div class="pbar"><button class="btn tap" data-do="nd:Start an agent" style="width:100%;height:50px;border-radius:25px;background:var(--glass);border:1px solid var(--hair);box-shadow:var(--lift);backdrop-filter:blur(24px)">${ic("plus")}Start an agent</button></div>`;
  if (id === "files") return [["folderOpen", "src", 0], ["folderOpen", "input", 1], ["fileCode2", "fire.js", 2, "A"], ["fileCode2", "input.js", 2, "M"], ["fileCode2", "stick.js", 2, "A"], ["folder", "levels", 1], ["folder", "ui", 1, "M"], ["folder", "test", 0, "A"], ["fileText", "index.html", 0], ["fileText", "package.json", 0], ["fileText", "README.md", 0]].map(([i, t, d, g]) => `<div class="r tap" style="margin:0 -6px;padding-left:${10 + d * 22}px" data-do="nd:The file, opened">${ic(i, i.startsWith("folder") ? "c-blue" : "c-gray")}<span class="ti">${t}</span>${g ? `<span class="age" style="font:700 12.5px var(--mono);color:var(--${g === "A" ? "green" : "orange"})">${g}</span>` : ""}</div>`).join("");
  return `<div class="nd">${paneTile(id, "l")}${PANES[id].t} opens here, as beside the chat on the desktop. It isn't drawn in this mock.</div>`;
}

// ---- the sheets -------------------------------------------------------------------------------------------------
const wr = (lead, t, sub, end = "", act = "", top = false) => `<div class="wr tap${top ? " top1" : ""}"${act ? ` data-do="${act}"` : ""}>${lead}<div class="grow"><div class="t">${t}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>${end}</div>`;
const go = ic("chevronRight", "go");
const ck = ic("check", "ck");
export const SHEETS = {
  mode: (s) => ({ h: "What the agent may do", b: `<div class="well">${MODES.map((m) => wr(itile(m.icon, TONE[m.c], "m"), m.t, m.d, s.mode === m.id ? ck : "", `mode:${m.id}`, true)).join("")}</div><div class="lab">Remembered rules</div><div class="well">${wr(ic("terminal", "c-green"), "npm test", "Always allowed in this project", `<button class="btn sm tap" style="margin-left:auto" data-do="toast:Forgotten. It asks again">Forget</button>`)}</div>` }),
  model: (s) => { const src = SOURCES.find((x) => x.id === s.src); return { tall: true, raw: `<div class="fld">${ic("search")}<input placeholder="Models, orchestrators, agents, or fast, 1M…"></div><div class="pick"><div class="src">${SOURCES.map((x) => `<button class="tap${x.id === s.src ? " on" : ""}" data-do="src:${x.id}">${x.m ? tile(x.m, "s") : ic(x.icon, x.id === s.src ? "" : "c-purple")}<span class="ell">${x.t}${x.sub ? `<small>${x.sub}</small>` : ""}</span></button>`).join("")}</div><div class="ms">${src.ms.map(([m, t, d]) => `<div class="md tap${s.model === t ? " on" : ""}" data-do="model:${m}|${t}">${m === "filament" ? itile("crown", TONE.purple, "m") : tile(m, "m")}<div class="grow"><div class="t">${t}</div><div class="s">${d}</div></div>${s.model === t ? ic("check", "ck") : ""}</div>`).join("")}</div></div><div class="pf"><span class="grow ell">If it runs out: Codex, then OpenRouter</span><button class="btn sm tap" data-do="nd:The fallback order">Edit order…</button></div>` }; },
  effort: (s) => ({ lead: s.maker === "filament" ? itile("crown", TONE.purple, "l") : tile(s.maker, "l"), h: s.model, sub: "Claude Code · week 42% used", b: `<div class="lab">Reasoning<b>${s.effort === "Med" ? "Medium" : s.effort}</b></div><div class="lv">${EFFORTS.map((e, i) => `<button class="${e === s.effort ? "on" : EFFORTS.indexOf(s.effort) > i && i ? "below" : ""}${e === "Max" ? " max" : ""}" data-do="effort:${e}">${i ? `<i style="height:${8 + i * 11}px"></i>` : ic("sparkles")}${e}</button>`).join("")}</div><div class="note">${{ Auto: "The model decides how hard to think. Its own default is High.", Low: "Quick answers. Good for small edits and questions.", Med: "Thinks before harder steps.", High: "Thinks through most steps. Good for real work.", Max: "Thinks as long as it needs. Slow, and it spends the plan faster." }[s.effort]}</div><div style="height:14px"></div><div class="well">${wr(itile("zap", TONE.orange, "m"), "Fast", "Same model, answers sooner, spends more", `<span class="sw${s.fast ? " on" : ""}"></span>`, "fast")}</div><div class="lab">Context window</div><div class="sg"><button class="${s.big ? "" : "on"}" data-do="win:0">200K</button><button class="${s.big ? "on" : ""}" data-do="win:1">1M</button></div><div class="note">${s.big ? "Holds five times as much before it compacts." : "The chat compacts as it nears 200K tokens."}</div>` }),
  context: () => ({ h: "Context", b: `<div class="bigring">${ring(31)}<div><div class="f num">63.1K</div><div class="s num">31% of 200K · compacts at 180K</div></div></div><div class="seg1">${[["blue", 34], ["indigo", 22], ["purple", 18], ["teal", 14], ["gray", 12]].map(([c, w]) => `<i style="flex:${w};background:${TONE[c]}"></i>`).join("")}</div>${[["blue", "The conversation", "21.4K"], ["indigo", "Files it read", "13.9K"], ["purple", "Tool results", "11.3K"], ["teal", "Instructions and memory", "8.9K"], ["gray", "Tools", "7.6K"]].map(([c, t, v]) => `<div class="lg"><i style="background:${TONE[c]}"></i>${t}<span>${v}</span></div>`).join("")}<div class="acts" style="margin-top:14px"><button class="btn f tap" data-do="pane:window">See what it holds</button><button class="btn pri f tap" data-do="closetoast:Compacting. The chat goes on when it is done">${ic("foldVertical")}Compact now</button></div>` }),
  status: (s) => ({ h: s.ask === "wait" ? "Waits for you" : "Working", sub: "This turn, 47 s so far", lead: `<span class="dotspin ${s.ask === "wait" ? "c-orange" : "c-blue"}" style="width:24px;height:24px;border-width:3px"></span>`, end: `<button class="btn sm tap" data-do="stopclose">${ic("square")}Stop</button>`, b: `<div class="lab">Agents at work<span>1</span></div><div class="well">${wr(mk("anthropic", { run: true }), "Stick and fire button", "Editing fire.js", `<span class="v num" data-since="126">2m 06s</span>${go}`, "pane:builder")}</div><div class="lab">Commands<span>1</span></div><div class="well">${wr(itile("terminal", TONE.green, "m"), "npm run dev", '<span style="font-family:var(--mono);font-size:12px">hmr update /src/ui/hud.css</span>', `<span class="v num">14m</span>${go}`, "pane:terminal")}</div><div class="lab">Plan<span class="num">2 of 7</span></div><div class="well">${wr(itile("listTodo", TONE.blue, "m"), "Touch tests", `<div class="marks" style="width:220px;margin-top:6px"><i class="d"></i><i class="w"></i><i class="w"></i><i class="d"></i><i style="background:var(--of)"></i><i></i><i></i></div>`, go, "pane:plan")}</div>` }),
  sofar: () => ({ h: "This chat so far", b: `<div class="stat"><div><small>${ic("circleDollar", "c-green")}Spent</small><b class="num">$4.24</b><span>on the plan, at list price</span></div><div><small>${ic("zap", "c-green")}Cache</small><b class="num">96.7%</b><span>warm for 5 min more</span></div><div><small>${ic("gauge", "c-blue")}Speed</small><b class="num">71 tok/s</b><span>first word in 1.8 s</span></div><div><small>${ic("timer", "c-orange")}Time at work</small><b class="num">18 min</b><span>4 turns, 61 tool calls</span></div></div><div class="lab">Plan</div><div class="well">${wr(tile("anthropic", "m"), "Claude Code", "Week 42% · resets Thursday", `<span class="v">${ring(42)}</span>`)}</div><div class="acts" style="margin-top:14px"><button class="btn f tap" data-do="pane:overview">Open the Overview</button></div>` }),
  plus: () => ({ h: "Add to the message", b: `<div class="quad">${[["camera", "Camera", "blue"], ["image", "Photos", "green"], ["paperclip", "Files", "orange"], ["mic", "Speak", "pink"]].map(([i, t, c]) => `<button class="tap" data-do="nd:${t}">${ic(i, `c-${c}`)}${t}</button>`).join("")}</div><div style="height:12px"></div><div class="well">${wr(itile("atSign", TONE.purple, "m"), "Agents, files and chats", "Tag one with @", go, "nd:The @ list")}${wr(itile("squareSlash", TONE.gray, "m"), "Commands", "/plan, /compact, /btw and 24 more", go, "nd:The / list")}${wr(itile("wandSparkles", TONE.indigo, "m"), "Skills", "19 to load with $", go, "nd:The $ list")}</div><div style="height:12px"></div><div class="well">${wr(itile("listTodo", TONE.blue, "m"), "Plan first", "It plans and waits for your yes", '<span class="sw"></span>', "sw")}</div>` }),
  send: () => ({ h: "How to send it", b: `<div class="well">${wr(itile("arrowUp", TONE.blue, "m"), "At its next step", "It reads this while it works", ck, "closesend")}${wr(itile("hourglass", TONE.orange, "m"), "When it's done", "Waits in the queue until this turn ends", "", "closesend")}${wr(itile("square", TONE.red, "m"), "Stop and send", "Ends the turn, then sends this as a new one", "", "closesend")}</div>` }),
  machines: (s) => ({ h: "Machines", end: `<button class="btn sm tap" data-do="nd:Pair a machine">${ic("plus")}Add</button>`, b: `<div class="mc tap" data-do="only:"><div class="hd">${itile("layers", TONE.gray, "l")}<div class="grow"><div class="t">All machines</div><div class="s">One list of every chat</div></div>${s.only ? "" : ic("check", "c-blue")}</div></div>${Object.entries(MACH).map(([id, m]) => `<div class="mc tap" data-do="only:${id}"><div class="hd">${itile(m.icon, TONE[m.c], "l")}<div class="grow"><div class="t">${m.name}</div><div class="s">${m.os} · ${m.on} · ${m.runs} at work</div></div>${s.only === id ? ic("check", "c-blue") : ""}</div><div class="bars num">${[["CPU", m.cpu], ["Memory", m.mem], ["Disk", m.disk]].map(([t, v]) => `<div>${t}<b>${v}%</b><i><i class="${v > 75 ? "hot" : ""}" style="width:${v}%"></i></i></div>`).join("")}</div></div>`).join("")}<div class="note">Tap one to see only its chats. The rest keep running, and still reach your Inbox.</div>` }),
  panes: (s) => ({ h: "Panes", sub: "What the desktop opens on the right", b: `<div class="grid3">${["agents", "changes", "terminal", "browser", "plan", "files", "outputs", "threads", "overview", "window"].map((id) => `<button class="tap" data-do="pane:${id}">${paneTile(id, "l")}${PANES[id].t}${{ agents: "<b>2</b>", changes: "<b>4</b>", terminal: "<b>1</b>" }[id] || ""}</button>`).join("")}</div>` }),
  limits: () => ({ h: "Accounts & limits", b: `<div class="well">${[["anthropic", "Claude Code", "Week 42% · resets Thursday", 42], ["openai", "Codex", "Week 88% · resets tomorrow, 09:00", 88], ["xai", "Grok Build", "No limit to show", 0]].map(([m, t, d, v]) => wr(tile(m, "m"), t, d, v ? `<span class="v">${ring(v)}</span>` : "")).join("")}</div><div class="lab">What spends it now</div><div class="well">${wr(mk("anthropic", { run: true }), "Filament mobile apps", "Claude Code · 4 threads", `<span class="v num">$11.80</span>`, "open:mob")}${wr(mk("anthropic", { run: true }), "Touch controls on phones", "Claude Code", `<span class="v num">$4.24</span>`, "open:touch")}</div>` }),
  project: (s) => ({ h: "Start it in", b: `<div class="well">${Object.keys(PROJ).map((p) => wr(ic("folder", `c-${PROJ[p]}`), p, "", s.np === p ? ck : "", `np:${p}`)).join("")}${wr(ic("messageSquare", "c-gray"), "No project", "A folder of Filament's own", "", "nd:No project")}</div><div style="height:10px"></div><div class="well">${wr(ic("folderPlus", "c-blue"), "Open a folder…", "Browse the machine's disks", go, "nd:Browse folders")}</div>` }),
  where: (s) => ({ h: "Run it on", b: `<div class="well">${Object.entries(MACH).map(([id, m]) => wr(itile(m.icon, TONE[m.c], "m"), m.name, `CPU ${m.cpu}% · ${m.runs} at work`, s.nm === id ? ck : "", `nm:${id}`)).join("")}</div>` }),
  place: () => ({ h: "Where it works", b: `<div class="well">${wr(itile("folder", TONE.indigo, "m"), "In the project's folder", "On main, beside your own edits", ck, "close")}${wr(itile("gitFork", TONE.orange, "m"), "In a worktree of its own", "A new branch. Bring its work back when it is done", "", "close")}</div>` }),
  search: (s) => { const q = (s.q || "").toLowerCase(); const hit = Object.keys(CHATS).filter((id) => CHATS[id].t.toLowerCase().includes(q)); return { tall: true, raw: `<div class="fld">${ic("search")}<input data-search placeholder="Search every chat" value="${s.q || ""}"></div><div class="sbody" style="padding:0 0 18px" data-hits>${hits(s, hit)}</div>` }; },
};
export const hits = (s, ids) => (ids.length ? ids.slice(0, 14).map((id) => row({ ...s, open: new Set(), chat: null }, id)).join("") : `<div class="nd" style="padding-top:90px">No chat has those words in its name.</div>`);

// ---- menus ------------------------------------------------------------------------------------------------------
export const mi = (icon, t, d = "", act = "", c = "") => `<div class="mi tap ${c}" data-do="${act || `nd:${t}`}">${ic(icon)}<div class="grow">${t}${d ? `<small>${d}</small>` : ""}</div></div>`;
export const sep = '<div class="msep"></div>';
export function chatMenu(s, id, header = false) {
  const c = CHATS[id];
  return `<div class="mq">${[["pin", s.pins.has(id) ? "Unpin" : "Pin", `pin:${id}`], ["pencil", "Rename", "nd:Rename"], ["archive", "Archive", `arch:${id}`], ["circle", "Unread", `unread:${id}`]].map(([i, t, a]) => `<button class="tap" data-do="${a}">${ic(i)}${t}</button>`).join("")}</div>
  ${mi("laptop", "Continue on another machine…", c.lead ? "it goes with its lead" : `it runs on ${MACH[c.on].name} now`)}${c.lead ? mi("unlink", "Detach from its lead") : ""}${sep}
  ${mi("trending", "Fork…", "a second chat from a turn; this one stays")}${mi("plus", "New child thread…", "in its folder; you write its first message")}${mi("folder", "Move to project…")}${mi("gitFork", "Move to a worktree…", "this chat and its own uncommitted files")}${mi("eye", "Watch this chat…")}${sep}
  ${mi("copy", "Copy path", "", "toast:Path copied")}${mi("copy", "Copy session ID", "", "toast:Session ID copied")}${header ? mi("refreshCw", "Reload session", "", "toast:Reloaded") : ""}${sep}${mi("trash2", "Delete chat…", "", "", "bad")}`;
}
export const filterMenu = (s) => { const o = (k, v, t) => `<div class="mi tap" data-do="flt:${k}|${v}">${t}${s.flt[k] === v ? ic("check", "ck") : ""}</div>`; return `<div class="ml">Group by</div>${o("g", "p", "Project")}${o("g", "m", "Machine")}${o("g", "t", "Time")}${sep}<div class="ml">Sort by</div>${o("o", "u", "Updated")}${o("o", "c", "Created")}${sep}<div class="mi tap" data-do="flt:now|${s.flt.now ? "" : "1"}">Now on top<span class="sw${s.flt.now ? " on" : ""}"></span></div>${mi("archive", "Show archived")}${mi("foldVertical", "Collapse all", "", "collapse")}`; };
export const alwaysMenu = () => `${mi("check", "Allow in this chat", "npx playwright, until it ends", "allow")}${mi("folder", "Always allow in this project", "kept with its other rules", "allow")}${mi("clock3", "Allow for 1 hour", "", "allow")}${sep}${mi("messageSquare", "Deny and say why…", "", "denysay")}`;
export const projMenu = (p) => `${mi("squareKanban", "Open its Space")}${mi("messageCirclePlus", `New chat in ${p}`, "", `newin:${p}`)}${mi("gitFork", "Folders and worktrees…")}${mi("copy", "Copy path", "", "toast:Path copied")}${sep}${mi("archive", "Archive project")}${mi("trash2", "Delete project", "", "", "bad")}`;

// ---- settings ---------------------------------------------------------------------------------------------------
export const settings = (s) => `<div class="big" style="padding:0 6px 6px">Settings</div>
  <div class="lab">This phone</div><div class="well">${wr(itile("bell", TONE.red, "m"), "Notifications", "Needs you and Done", `<span class="v">On</span>${go}`, "nd:Notifications")}${wr(itile("lock", TONE.green, "m"), "Lock with fingerprint", "", `<span class="sw on"></span>`, "sw")}${wr(itile("vibrate", TONE.pink, "m"), "Haptics", "", `<span class="sw on"></span>`, "sw")}${wr(itile("palette", TONE.blue, "m"), "Appearance", "", `<span class="v">System</span>${go}`, "nd:Appearance")}</div>
  <div class="lab">Machines</div><div class="well">${Object.values(MACH).map((m) => wr(itile(m.icon, TONE[m.c], "m"), m.name, `Full control · ${m.on}`, go, "sheet:machines")).join("")}</div>
  <div class="lab">Main PC's settings</div><div class="well">${[["waypoints", "Providers", TONE.orange], ["bot", "Coding agents", "#32ade6"], ["shieldCheck", "Permissions", TONE.green], ["fileText", "Instructions", TONE.yellow], ["layers", "Context", TONE.gray], ["brain", "Memory", TONE.pink], ["wifi", "Remote access", TONE.gray]].map(([i, t, c]) => wr(itile(i, c, "m"), t, "", go, `nd:${t}`)).join("")}</div>`;
