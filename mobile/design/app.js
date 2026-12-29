import { Phone } from "./phone.js";
const $ = (q) => document.querySelector(q);

/** Each screen: its name, what it is, what to try. */
const S = {
  bar: ["Chats", "Your left bar, whole: Now, Pinned, Spaces, Projects and Library, in the desktop's order. Provider marks, turning rings, project colors, tree lines and branch lines are the same ones.", "Hold a row for its right-click menu. Swipe right for the Inbox, left for the chat you had open."],
  menu: ["Hold a row", "The desktop's right-click menu. The four you use most sit on top as buttons.", "Pin or Archive one: the list answers."],
  filter: ["Filter and sort", "The same menu as the desktop's filter button.", ""],
  inbox: ["Inbox", "What needs you, answered right here, then what finished since you looked. Your notifications open here.", "Press Allow once and keep looking: a banner says when it finished."],
  chat: ["Chat", "The desktop's chat: the work folded over the answer, agents in it, the ask standing on the composer.", "Press Allow once. Swipe left for the panes, right for your chats."],
  typing: ["Typing", "The composer rides the keyboard. Its strip steps aside so the chat keeps the room.", "Type and send."],
  done: ["A finished chat", "What it made shows as pictures and cards, with the turn's time, model and cost under it.", ""],
  new: ["New chat", "The desktop's greeting, with one more choice: which machine it runs on.", "Write a first message and send it."],
  builder: ["A running agent", "An agent pressed in the chat opens here, as it opens on the right on the desktop. You can steer it or stop it.", "Swipe right, or press back, to return to the chat where you left it."],
  reviewer: ["A finished agent", "Its task, its answer, and a box to ask it more.", ""],
  agents: ["Agents", "Every agent of this chat, at work and finished.", ""],
  changes: ["Changes", "Files with their counts. A press opens a diff in place.", "Press a file."],
  terminal: ["Terminal", "A real terminal on the machine, with the keys a phone keyboard lacks.", ""],
  browser: ["Browser", "The page the agent works on, live. Take over makes it yours.", ""],
  plan: ["Plan", "The task graph drawn down the screen: what is done, at work, and what waits for you.", ""],
  files: ["Files", "The project's tree, changed files marked.", ""],
  "sheet:status": ["What runs now", "Agents, commands and the plan of this chat, each with its way in.", ""],
  "sheet:model": ["Model picker", "The desktop's two columns: whose models on the left, the models on the right.", "Pick another: the composer changes."],
  "sheet:effort": ["Effort", "Reasoning, Fast and the context window.", ""],
  "sheet:mode": ["Permissions", "The four modes in the desktop's words, and the rules it remembers.", ""],
  "sheet:context": ["Context", "What fills the window, and Compact.", ""],
  "sheet:sofar": ["Cost, cache, speed", "The composer strip's figures, opened.", ""],
  "sheet:plus": ["Add", "The camera, photos and voice a desktop lacks, then @, / and $.", ""],
  "sheet:send": ["Hold Send", "Steer, queue, or stop and send, while it works.", ""],
  "sheet:machines": ["Machines", "All of them as one list, or one alone.", "Press MacBook Pro, then look at the list."],
  "sheet:pair": ["Pair a machine", "The camera, in the sheet. The code on the computer holds its address, a word that works once and what proves the computer.", "Press the code to scan it."],
  "sheet:pairwho": ["Who answers", "The phone asked the computer who it is, and compared its certificate with the code's. Nothing is paired before you press.", ""],
  "sheet:pairtype": ["Typed instead", "For a computer the camera cannot see.", ""],
  "sheet:paircheck": ["Compare it yourself", "A typed address names no certificate, so the phone shows the one it met.", ""],
  "sheet:paired": ["Paired", "What this phone may do there, and where it reaches the computer. On your tailnet it works from anywhere.", ""],
  "sheet:machine": ["One machine", "Where it is reached now, and the way to let it go.", ""],
  "sheet:panes": ["All panes", "Everything the desktop can open on the right.", ""],
  "sheet:limits": ["Accounts & limits", "What is left of each plan, and which chat spends it.", ""],
  "sheet:search": ["Search", "Every chat on every machine, as you type.", ""],
  settings: ["Settings", "This phone's own first, then each machine's.", ""],
  lock: ["Locked phone", "Answer without opening the app. A lead at work shows its progress.", "Press Allow once, or swipe up."],
};
const GROUPS = [
  ["The four places", ["inbox", "bar", "chat", "builder"]],
  ["Chat", ["typing", "done", "new", "sheet:status"]],
  ["The composer opens", ["sheet:model", "sheet:effort", "sheet:mode", "sheet:context", "sheet:sofar", "sheet:plus", "sheet:send"]],
  ["Panes", ["agents", "changes", "terminal", "browser", "plan", "files", "sheet:panes"]],
  ["Around them", ["menu", "filter", "sheet:machines", "sheet:limits", "settings", "lock"]],
  ["Pairing", ["sheet:pair", "sheet:pairwho", "sheet:pairtype", "sheet:paircheck", "sheet:paired", "sheet:machine"]],
];
const kept = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const root = document.documentElement;
let theme = kept("fm.theme", "");
let dev = kept("fm.dev", "android");
let view = "try";
const themeNow = () => theme || (root.dataset.theme === "light" ? "light" : "dark");
const small = matchMedia("(max-width: 520px)");
let live;

const say = (w) => {
  const it = S[w] || ["", "", ""];
  $("#cap").innerHTML = `<h2>${it[0]}</h2><p>${it[1]}</p>${it[2] ? `<p class="try">${it[2]}</p>` : ""}`;
  document.querySelectorAll("#jump [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === w));
  const sel = $("#pick"); if (sel && S[w]) sel.value = w;
};
function fit() {
  if (!live || live.bare) return;
  const box = $("#stage").getBoundingClientRect(); const k = Math.min(1, (box.height - 28) / 916, (box.width - 20) / 436);
  live.k = k; $("#frame").style.transform = `scale(${k})`; $("#hold").style.cssText = `width:${436 * k}px;height:${916 * k}px`;
}
function boot() {
  live?.stop(); const bare = small.matches; document.body.classList.toggle("bare", bare);
  live = new Phone($("#frame"), { bare, onWhere: say }); live.look(themeNow(), dev); $("#frame").dataset.dev = dev; fit(); say(live.where());
}
function board() {
  const host = $("#board"); host.innerHTML = "";
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; io.unobserve(e.target); const p = new Phone(e.target.querySelector(".mini"), { still: true }); p.k = p.el.getBoundingClientRect().width / 412; p.look(themeNow(), dev); p.go(e.target.dataset.go); }), { root: null, rootMargin: "500px" });
  for (const [t, ids] of GROUPS) {
    const sec = document.createElement("section"); sec.innerHTML = `<h3>${t}</h3><div class="wall"></div>`; host.append(sec);
    for (const id of ids) { const c = document.createElement("button"); c.className = "cell"; c.dataset.go = id; c.innerHTML = `<span class="mini"></span><b>${S[id][0]}</b><span class="d">${S[id][1]}</span>`; sec.querySelector(".wall").append(c); io.observe(c); }
  }
}
function show(v) { view = v; document.body.dataset.view = v; document.querySelectorAll("[data-view]").forEach((b) => b.tagName === "BUTTON" && b.classList.toggle("on", b.dataset.view === v)); if (v === "all") board(); else { $("#board").innerHTML = ""; fit(); } }
function relook() { live.look(themeNow(), dev); $("#frame").dataset.dev = dev; document.querySelectorAll("[data-look]").forEach((b) => b.classList.toggle("on", b.dataset.look === themeNow() || b.dataset.look === dev)); if (view === "all") board(); fit(); }

$("#jump").innerHTML = GROUPS.map(([t, ids]) => `<h3>${t}</h3>${ids.map((id) => `<button data-go="${id}">${S[id][0]}</button>`).join("")}`).join("");
$("#pick").innerHTML = GROUPS.map(([t, ids]) => `<optgroup label="${t}">${ids.map((id) => `<option value="${id}">${S[id][0]}</option>`).join("")}</optgroup>`).join("");
$("#pick").onchange = (e) => live.go(e.target.value);
document.addEventListener("click", (e) => {
  const go = e.target.closest("#jump [data-go], #board [data-go]"); if (go) { if (view === "all") show("try"); live.go(go.dataset.go); return; }
  const v = e.target.closest("button[data-view]"); if (v) return show(v.dataset.view);
  const l = e.target.closest("[data-look]"); if (l) { const x = l.dataset.look; if (x === "dark" || x === "light") { theme = x; keep("fm.theme", x); } else { dev = x; keep("fm.dev", x); } relook(); return; }
  if (e.target.closest("#again")) return boot();
  if (e.target.closest("#note")) { const w = S[live.where()]?.[0] || "phone"; if (window.filament?.ask) window.filament.ask(`Phone mock, ${w}: `); }
});
addEventListener("resize", fit); small.addEventListener("change", boot);
new MutationObserver(() => { if (!theme) relook(); }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
boot(); show("try"); relook();
window.fm = { get live() { return live; }, show, S };
