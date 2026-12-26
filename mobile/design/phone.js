import * as V from "./views.js";
const { ic, CHATS, FAM } = V;
const W = 412;

/** One moving number on a spring: it starts from where the finger left it, at the finger's speed. */
class Spring {
  constructor(v, draw, still) { this.v = v; this.to_ = v; this.vel = 0; this.draw = draw; this.still = still; this.raf = 0; }
  set(v) { cancelAnimationFrame(this.raf); this.raf = 0; this.v = v; this.to_ = v; this.vel = 0; this.draw(v); }
  to(v, vel = 0, done) {
    this.to_ = v; this.vel = vel; this.done = done;
    if (this.still()) { this.set(v); return done?.(); }
    if (this.raf) return;
    let last = performance.now();
    const step = (now) => {
      let dt = Math.min(0.25, (now - last) / 1000); last = now;
      for (; dt > 0; dt -= 0.004) { const h = Math.min(dt, 0.004); this.vel += (-440 * (this.v - this.to_) - 41 * this.vel) * h; this.v += this.vel * h; }
      if (Math.abs(this.v - this.to_) < 0.0007 && Math.abs(this.vel) < 0.012) { this.raf = 0; this.v = this.to_; this.draw(this.v); const d = this.done; this.done = null; return d?.(); }
      this.draw(this.v); this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
}

const fresh = () => ({
  chat: "touch", tabs: ["builder", "reviewer", "changes", "terminal"], pane: "builder", mode: "edit", model: "Claude Opus 5.6", maker: "anthropic", effort: "High", src: "cc", ask: "wait", pick: 0,
  needs: new Set(["touch", "night"]), run: new Set(["touch", "mob", "and", "ios", "sync", "bake"]), unread: new Set(["store", "props", "press"]), err: new Set(["crab"]),
  open: new Set(["launch"]), projOpen: new Set(["filament", "orbit-drift"]), pins: new Set(["arena"]), gone: new Set(), only: "", nowOpen: true, flt: { g: "p", o: "u", now: "1" },
  f1: true, files: new Set([1]), extra: {}, draft: "", np: "orbit-drift", nm: "pc", fast: false, big: false, work: "",
});
const clock = (n) => (n >= 60 ? `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, "0")}s` : `${n}s`);
const SIG = '<svg viewBox="0 0 18 13" fill="currentColor"><rect y="8" width="3.4" height="5" rx="1"/><rect x="4.8" y="5.4" width="3.4" height="7.6" rx="1"/><rect x="9.6" y="2.7" width="3.4" height="10.3" rx="1"/><rect x="14.4" width="3.4" height="13" rx="1"/></svg><svg viewBox="0 0 18 13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M1.4 4.6a11 11 0 0 1 15.2 0M4.2 7.6a7 7 0 0 1 9.6 0"/><circle cx="9" cy="11" r="1" fill="currentColor" stroke="none"/></svg><svg viewBox="0 0 27 13"><rect x=".6" y=".6" width="22.8" height="11.8" rx="3.6" fill="none" stroke="currentColor" opacity=".45"/><rect x="2.2" y="2.2" width="15" height="8.6" rx="2.2" fill="currentColor"/><path d="M25 4.4v4.2c.8-.3 1.4-1.1 1.4-2.1s-.6-1.8-1.4-2.1z" fill="currentColor" opacity=".5"/></svg>';

export class Phone {
  constructor(host, { still = false, bare = false, onWhere = () => {} } = {}) {
    this.stillOn = still; this.bare = bare; this.onWhere = onWhere; this.k = 1; this.s = fresh(); this.subs = []; this.t0 = Date.now(); this.timers = [];
    const el = (this.el = document.createElement("div"));
    el.className = `ph${still ? " still" : ""}${bare ? " bare" : ""}`;
    el.innerHTML = `<div class="sbar"><span>21:09</span><i class="cam"></i><span class="sig">${SIG}</span></div><i class="homeline"></i>
      <div class="pg low" data-s="0" style="z-index:1"><div class="top"></div><div class="scr"></div></div>
      <div class="pg low over" data-s="1" style="z-index:2"><div class="top"></div><div class="scr"></div></div>
      <div class="dock" style="z-index:3"></div>
      <div class="pg chat over" data-s="2" style="z-index:4"><div class="top"></div><div class="tr"></div><div class="asks"></div><div class="cw"><div class="cmp"><textarea rows="1"></textarea><div class="cbar"></div></div><div class="strip"></div></div></div>
      <div class="pg over" data-s="3" style="z-index:5"><div class="top"></div><div class="scr pane"></div><div class="pfix"></div></div>
      <div class="deep"></div><div class="kb"></div><div class="over1"></div><div class="toast"></div><div class="bnr"></div>`;
    host.append(el);
    this.$ = (q) => el.querySelector(q);
    this.slots = [0, 1, 2, 3].map((i) => this.$(`[data-s="${i}"]`));
    this.dock = this.$(".dock"); this.kbEl = this.$(".kb"); this.ta = this.$("textarea");
    this.still = () => this.stillOn || this.instant || document.documentElement.dataset.motion === "off" || document.documentElement.dataset.motion === "reduced";
    this.pager = new Spring(1, (p) => this.place(p), this.still);
    this.drawKb(); this.paintAll(); this.place(1);
    if (!still) { this.listen(); this.tick = setInterval(() => this.count(), 1000); }
  }
  get w() { return this.el.offsetWidth || W; }

  // ---- drawing -------------------------------------------------------------------------------------------------
  place(p) {
    this.slots.forEach((el, i) => {
      const d = i - p;
      const hide = d >= 1 || d <= -1;
      el.style.visibility = hide ? "hidden" : "visible";
      el.style.transform = `translate3d(${d > 0 ? d * 100 : d * 26}%,0,0)`;
      el.style.setProperty("--shade", d < 0 ? Math.min(0.42, -d * 0.42) : 0);
    });
    const q = Math.max(0, p - 1);
    this.dock.style.transform = `translate3d(${-q * 26}%,0,0)`; this.dock.style.visibility = p >= 2 ? "hidden" : "visible"; this.dock.style.opacity = 1 - q * 0.9;
    const th = this.dock.querySelector(".thumb"); if (th) th.style.transform = `translateX(${Math.max(0, Math.min(1, p)) * 108}px)`;
    const near = Math.round(p); if (near !== this.near) { this.near = near; this.dock.querySelectorAll(".dk button").forEach((b, i) => b.classList.toggle("on", i === Math.min(1, near))); this.said(); }
  }
  topBar() {
    const s = this.s; const M = V.MACH;
    return `<button class="cap tap" data-do="sheet:machines">${s.only ? ic(M[s.only].icon, `c-${M[s.only].c}`) : `<span style="display:inline-flex;gap:5px">${Object.values(M).map((m) => `<span class="ic c-${m.c}" style="width:16px;height:16px">${ic(m.icon).replace(/^<span[^>]*>|<\/span>$/g, "")}</span>`).join("")}</span>`}<span class="ell">${s.only ? M[s.only].name : "All machines"}</span>${ic("chevronDown", "chev")}</button><span class="grow"></span><button class="rnd tap" data-do="settings" aria-label="Settings">${ic("settings")}</button>`;
  }
  paint(...what) {
    const s = this.s; const all = !what.length; const is = (k) => all || what.includes(k);
    const put = (host, html) => { const y = host.scrollTop; host.innerHTML = html; host.scrollTop = y; };
    if (is("home")) {
      for (const i of [0, 1]) this.slots[i].querySelector(".top").innerHTML = this.topBar();
      put(this.slots[0].querySelector(".scr"), V.inbox(s)); put(this.slots[1].querySelector(".scr"), V.bar(s));
      const n = (s.needs.has("touch") ? 1 : 0) + (s.needs.has("night") ? 1 : 0) + (s.err.has("crab") ? 1 : 0);
      this.dock.innerHTML = `<div class="dk"><i class="thumb"></i><button data-do="tabto:0">${ic("inbox")}Inbox${n ? `<b>${n}</b>` : ""}</button><button data-do="tabto:1">${ic("messagesSquare")}Chats</button></div><button class="rnd tap" data-do="sheet:search" aria-label="Search">${ic("search")}</button><button class="rnd new tap" data-do="new" aria-label="New chat">${ic("messageCirclePlus")}</button>`;
      this.near = -1;
    }
    const chat = this.slots[2];
    if (is("chat")) {
      const tr = chat.querySelector(".tr"); const end = tr.scrollHeight - tr.scrollTop - tr.clientHeight < 80;
      chat.querySelector(".top").innerHTML = V.chatHead(s);
      if (s.chat === "new") { tr.style.display = "none"; if (!chat.querySelector(".hello")) tr.insertAdjacentHTML("beforebegin", V.hello(s)); else chat.querySelector(".hello").outerHTML = V.hello(s); }
      else { chat.querySelector(".hello")?.remove(); tr.style.display = ""; put(tr, V.transcript(s) + (s.work === s.chat ? '<div class="live"><span class="dotspin c-blue"></span><span class="shim">Working</span></div>' : "")); if (end || this.toEnd) tr.scrollTop = 1e6; }
      chat.querySelector(".asks").innerHTML = s.chat === "touch" && s.ask === "wait" ? V.askTouch("chat") : s.chat === "night" && s.needs.has("night") ? V.askNight(s, "chat") : "";
      this.ta.placeholder = s.chat === "new" ? "Ask Filament anything, @ to ask an agent or add context, / for commands, $ for skills" : s.run.has(s.chat) || s.work === s.chat ? "Write to it while it works" : "Ask for follow-up changes";
      if (this.ta.value !== s.draft) this.ta.value = s.draft;
      this.grow();
    }
    if (is("chat") || is("cbar")) { chat.querySelector(".cbar").innerHTML = V.cbar(s); chat.querySelector(".strip").innerHTML = V.strip(s); }
    if (is("pane")) {
      const p = this.slots[3]; const hs = p.querySelector(".hs"); const x = hs?.scrollLeft || 0;
      p.querySelector(".top").innerHTML = V.ptabs(s); const h2 = p.querySelector(".hs"); h2.scrollLeft = x;
      const on = h2.querySelector(".on"); if (on) { const l = on.offsetLeft - h2.offsetLeft; if (l < h2.scrollLeft || l + on.offsetWidth > h2.scrollLeft + h2.clientWidth) h2.scrollLeft = l - 12; }
      const body = p.querySelector(".scr"); put(body, V.pane(s)); const fix = body.querySelector(".pbar"); const f = p.querySelector(".pfix"); f.innerHTML = ""; if (fix) f.append(fix);
    }
    if (is("home")) this.place(this.pager.v);
  }
  paintAll() { this.paint(); this.toEnd = true; const tr = this.$(".tr"); tr.scrollTop = 1e6; this.toEnd = false; }
  grow() { this.ta.style.height = "auto"; this.ta.style.height = `${Math.min(130, Math.max(26, this.ta.scrollHeight))}px`; }
  count() { const d = Math.floor((Date.now() - this.t0) / 1000); this.el.querySelectorAll("[data-since]").forEach((e) => (e.textContent = clock(Number(e.dataset.since) + d))); }
  drawKb() {
    const r = (ks) => `<div class="rw">${ks.map((k) => (k === "del" ? `<button class="w tap" data-k="del">⌫</button>` : k === "sh" ? `<button class="w tap" data-k="">⇧</button>` : `<button class="tap" data-k="${k}">${k}</button>`)).join("")}</div>`;
    this.kbEl.innerHTML = r([..."1234567890"]) + r([..."qwertyuiop"]) + r([..."asdfghjkl"]) + r(["sh", ..."zxcvbnm", "del"]) + `<div class="rw"><button class="w tap" data-k="@">@</button><button class="w tap" data-k="/">/</button><button class="sp tap" data-k=" ">English</button><button class="tap" data-k=".">.</button><button class="go tap" data-do="send">Send</button></div>`;
    this.kbEl.querySelectorAll(".rw").forEach((x, i) => { if (!i) x.style.cssText = "font-size:18px"; x.querySelectorAll("button").forEach((b) => (b.style.height = "42px")); });
  }
  kb(up) {
    if (this.bare) return;
    this.kbUp = up; this.kbEl.classList.toggle("up", up);
    const cw = this.$(".cw"); cw.style.paddingBottom = up ? "306px" : ""; this.$(".cmp").classList.toggle("foc", up);
    const st = this.$(".strip"); st.style.height = up ? "0px" : ""; st.style.opacity = up ? 0 : "";
    const tr = this.$(".tr"); const go = () => (tr.scrollTop = 1e6); go(); if (!this.stillOn) setTimeout(go, 310);
  }

  // ---- fingers -------------------------------------------------------------------------------------------------
  listen() {
    const root = this.el; let g = null;
    const up = () => root.querySelectorAll(".is-down").forEach((e) => e.classList.remove("is-down"));
    const scrollable = (t, dx) => { for (let e = t; e && e !== root; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return dx > 0 ? e.scrollLeft > 0 : e.scrollLeft < e.scrollWidth - e.clientWidth - 1 ? e : null; return null; };
    const vert = (t) => { for (let e = t; e && e !== root; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null; };
    root.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      cancelAnimationFrame(this.fling);
      const t = e.target; if (t.closest("[data-k]") || t.closest(".kb")) e.preventDefault();
      g = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, t, touch: e.pointerType !== "mouse", mode: "" };
      this.block = false;
      if (!t.closest("textarea,input")) t.closest(".tap,.fold,.snd,.stp,.md,.opt")?.classList.add("is-down");
      const h = t.closest("[data-hold]");
      if (h && !t.closest(".fold")) g.hold = setTimeout(() => { this.block = true; up(); navigator.vibrate?.(8); g = null; this.held(h); }, 380);
    });
    addEventListener("pointermove", (e) => {
      if (!g) return;
      const k = this.k; const dx = (e.clientX - g.x) / k, dy = (e.clientY - g.y) / k; const now = performance.now(); const dt = Math.max(1, now - g.lt);
      if (!g.mode && Math.hypot(dx, dy) > 7) {
        clearTimeout(g.hold); up(); this.block = true;
        if (g.t.closest("textarea,input")) { g = null; return; }
        const flat = Math.abs(dx) > Math.abs(dy) * 1.15; const sh = this.sheetEl;
        if (flat) { g.hs = scrollable(g.t, dx); g.mode = g.hs ? "hs" : this.menuEl || sh || this.lockOn ? "none" : "page"; g.x0 = g.hs && g.hs !== true ? g.hs.scrollLeft : 0; }
        else { g.sc = vert(g.t); const top = !g.sc || g.sc.scrollTop <= 0; g.mode = this.lockOn && dy < 0 ? "lock" : sh && sh.contains(g.t) && dy > 0 && (top || g.t.closest(".grab,.sh")) ? "sheet" : "v"; g.y0 = g.sc?.scrollTop || 0; }
        if (g.mode === "page") { g.p0 = this.subs.length ? this.subs.at(-1).sp.v : this.pager.v; if (!this.subs.length) cancelAnimationFrame(this.pager.raf), (this.pager.raf = 0); }
      }
      if (g.mode) {
        g.vx = g.vx * 0.6 + ((e.clientX - g.lx) / k / dt) * 0.4; g.vy = g.vy * 0.6 + ((e.clientY - g.ly) / k / dt) * 0.4;
        if (g.mode === "page") {
          if (this.subs.length) this.subs.at(-1).sp.set(Math.max(0, Math.min(1, g.p0 - dx / this.w)));
          else { let p = g.p0 - dx / this.w; const b = Math.round(g.p0); const lo = Math.max(0, b - 1), hi = Math.min(this.s.chat === "new" ? 2 : 3, b + 1); if (p < lo) p = lo - (lo - p) * 0.18; if (p > hi) p = hi + (p - hi) * 0.18; const v = this.pager; v.v = p; v.draw(p); }
        }
        if (g.mode === "sheet") this.sheetSp.set(Math.min(1, 1 - dy / this.sheetEl.offsetHeight));
        if (g.mode === "v" && !g.touch && g.sc) g.sc.scrollTop = g.y0 - dy;
        if (g.mode === "hs" && !g.touch && g.hs?.scrollLeft !== undefined) g.hs.scrollLeft = g.x0 - dx;
      }
      g.lx = e.clientX; g.ly = e.clientY; g.lt = now;
    });
    const end = () => {
      if (!g) return; clearTimeout(g.hold); setTimeout(up, 60); const m = g; g = null;
      if (m.mode === "page") {
        const v = m.vx;
        if (this.subs.length) { const top = this.subs.at(-1); if (v > 0.35 || (top.sp.v < 0.5 && v > -0.2)) this.popSub((-v / this.w) * 1000); else top.sp.to(1, (-v / this.w) * 1000); return; }
        const b = Math.round(m.p0); const p = this.pager.v; const max = this.s.chat === "new" ? 2 : 3;
        const to = Math.max(0, Math.min(max, Math.abs(v) > 0.3 ? (v > 0 ? Math.floor(Math.min(p, b)) : Math.ceil(Math.max(p, b))) : Math.round(p)));
        this.slide(to, (-v / this.w) * 1000);
      }
      if (m.mode === "sheet") { if (m.vy > 0.45 || this.sheetSp.v < 0.6) this.closeSheet((-m.vy / this.sheetEl.offsetHeight) * 1000); else this.sheetSp.to(1); }
      if (m.mode === "lock") this.unlock();
      if (m.mode === "v" && !m.touch && m.sc) { let v = m.vy * 16; const f = () => { v *= 0.95; m.sc.scrollTop -= v; if (Math.abs(v) > 0.3) this.fling = requestAnimationFrame(f); }; if (Math.abs(v) > 1 && !this.still()) f(); }
    };
    addEventListener("pointerup", end); addEventListener("pointercancel", end);
    root.addEventListener("contextmenu", (e) => { const h = e.target.closest("[data-hold]"); e.preventDefault(); if (h && !this.menuEl) this.held(h); });
    root.addEventListener("click", (e) => {
      if (this.block) { this.block = false; return; }
      const key = e.target.closest("[data-k]");
      if (key) { const c = key.dataset.k; const ta = this.ta; if (c === "del") ta.value = ta.value.slice(0, -1); else ta.value += c; this.typed(); return; }
      const d = e.target.closest("[data-do]"); if (!d || d.hasAttribute("disabled")) return;
      const [name, ...rest] = d.dataset.do.split(":"); this.act(name, rest.join(":"), d);
    });
    this.ta.addEventListener("input", () => this.typed());
    this.ta.addEventListener("focus", () => this.kb(true));
    this.ta.addEventListener("blur", () => { setTimeout(() => { if (document.activeElement !== this.ta) this.kb(false); }, 60); });
    this.ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); this.act("send"); } });
    root.addEventListener("input", (e) => { if (e.target.matches("[data-search]")) { this.s.q = e.target.value; const q = this.s.q.toLowerCase(); this.$("[data-hits]").innerHTML = V.hits(this.s, Object.keys(CHATS).filter((id) => CHATS[id].t.toLowerCase().includes(q))); } });
  }
  typed() { const was = !!this.s.draft.trim(); this.s.draft = this.ta.value; this.grow(); if (was !== !!this.s.draft.trim()) this.paint("cbar"); }
  held(h) {
    const id = h.dataset.hold;
    if (id === "send") return this.s.run.has(this.s.chat) ? this.sheet("send") : this.act("send");
    if (id.startsWith("p:")) return this.menu(h, V.projMenu(id.slice(2)), true);
    this.menu(h, V.chatMenu(this.s, id), true);
  }

  // ---- moving ---------------------------------------------------------------------------------------------------
  slide(to, vel = 0) { if (to !== 2 && document.activeElement === this.ta) this.ta.blur(); this.pager.to(to, vel, () => this.said()); this.said(); }
  said() { this.onWhere(this.where()); }
  where() { return this.lockOn ? "lock" : this.menuEl ? this.menuKind || "menu" : this.sheetKind || (this.subs.length ? "settings" : ["inbox", "bar", this.s.chat === "new" ? "new" : this.kbUp ? "typing" : "chat", this.s.pane][Math.round(this.pager.to_)]); }
  openChat(id) { this.s.chat = id; this.s.unread.delete(id); if (id !== "touch" && this.s.tabs.length > 4) this.s.tabs.length = 4; this.toEnd = true; this.paint("chat", "home"); this.toEnd = false; this.closeSheet(); this.slide(2); }
  openPane(id) { const s = this.s; if (!s.tabs.includes(id)) s.tabs.push(id); s.pane = id; this.paint("pane", "chat"); this.$(".pane").scrollTop = 0; this.closeSheet(); this.slide(3); }
  pushSub(html) {
    const el = document.createElement("div"); el.className = "pg low over"; el.style.zIndex = 10 + this.subs.length;
    el.innerHTML = `<div class="top"><button class="rnd tap" data-do="popsub" aria-label="Back">${ic("chevronLeft")}</button></div><div class="scr" style="padding-left:14px;padding-right:14px;padding-bottom:40px">${html}</div>`;
    this.$(".deep").append(el); const sp = new Spring(0, (v) => { el.style.transform = `translate3d(${(1 - v) * 100}%,0,0)`; this.slots[1].style.transform = `translate3d(${-26 * v}%,0,0)`; this.dock.style.opacity = 1 - v; }, this.still);
    sp.set(0); this.subs.push({ el, sp }); sp.to(1); this.said();
  }
  popSub(vel = 0) { const t = this.subs.at(-1); if (!t) return; t.sp.to(0, vel, () => { t.el.remove(); this.subs = this.subs.filter((x) => x !== t); this.place(this.pager.v); this.said(); }); }
  sheet(kind) {
    const def = V.SHEETS[kind](this.s); const over = this.$(".over1");
    if (this.sheetEl) { this.sheetEl.remove(); this.scrim.remove(); }
    this.closeMenu(); if (document.activeElement === this.ta) this.ta.blur();
    const scrim = (this.scrim = document.createElement("div")); scrim.className = "scrim"; scrim.dataset.do = "close";
    const el = (this.sheetEl = document.createElement("div")); el.className = `sheet${def.tall ? " tall" : ""}`; this.fillSheet(el, def);
    over.append(scrim, el); const h = el.offsetHeight + 16;
    this.sheetSp = new Spring(0, (v) => { el.style.transform = `translate3d(0,${(1 - v) * h}px,0)`; scrim.style.opacity = Math.max(0, Math.min(1, v)); }, this.still);
    this.sheetSp.set(0); this.sheetSp.to(1); this.sheetKind = `sheet:${kind}`; this.said();
    if (kind === "search" && !this.stillOn) el.querySelector("input").focus({ preventScroll: true });
  }
  fillSheet(el, def) { el.innerHTML = `<div class="grab"></div>${def.h ? `<div class="sh">${def.lead || ""}<div><h2>${def.h}</h2>${def.sub ? `<div class="s">${def.sub}</div>` : ""}</div>${def.end || ""}</div>` : ""}${def.raw || `<div class="sbody">${def.b}</div>`}`; }
  redraw() { if (!this.sheetEl) return; const k = this.sheetKind.split(":")[1]; const ys = [...this.sheetEl.querySelectorAll(".sbody,.src,.ms")].map((e) => e.scrollTop); this.fillSheet(this.sheetEl, V.SHEETS[k](this.s)); this.sheetEl.querySelectorAll(".sbody,.src,.ms").forEach((e, i) => (e.scrollTop = ys[i] || 0)); }
  closeSheet(vel = 0) { const el = this.sheetEl; if (!el) return; const sc = this.scrim; this.sheetEl = null; this.sheetKind = ""; sc.style.pointerEvents = "none"; this.sheetSp.to(0, vel, () => { el.remove(); sc.remove(); }); this.said(); }
  rect(el) { const r = el.getBoundingClientRect(), b = this.el.getBoundingClientRect(), k = this.k; return { x: (r.left - b.left) / k, y: (r.top - b.top) / k, w: r.width / k, h: r.height / k }; }
  menu(anchor, html, lift = false, kind = "menu") {
    this.closeMenu(true); const over = this.$(".over1"); const H = this.el.offsetHeight; const r = this.rect(anchor);
    const el = (this.menuEl = document.createElement("div")); el.className = `mw${lift ? "" : " pop"}`; el.innerHTML = `<div class="bl" data-do="closemenu"></div><div class="mn">${html}</div>`; over.append(el);
    const mn = el.querySelector(".mn"); const top = 48, bot = H - 26; let mh = Math.min(560, mn.offsetHeight);
    if (lift) {
      const c = anchor.cloneNode(true); const box = document.createElement("div"); box.className = "lift"; c.classList.remove("is-down", "th"); box.append(c); const lh = r.h + 6; mh = Math.min(mh, bot - top - lh - 10);
      box.style.cssText = `left:${Math.max(8, r.x)}px;width:${Math.min(r.w, this.w - 16)}px;top:${r.y - 3}px;`; el.append(box);
      const y = Math.max(top, Math.min(r.y - 3, bot - mh - 10 - lh)); mn.style.cssText = `left:${Math.max(12, Math.min(r.x + 8, this.w - 330))}px;top:${y + lh + 10}px;max-height:${mh}px;transform-origin:24px 0`;
      requestAnimationFrame(() => (box.style.transform = `translateY(${y - (r.y - 3)}px)`)); if (this.stillOn) box.style.transform = `translateY(${y - (r.y - 3)}px)`;
    } else {
      const below = r.y + r.h + 8; const fits = below + mh < bot; const x = Math.max(12, Math.min(r.x + r.w - 318, this.w - 330));
      mn.style.cssText = `left:${x}px;top:${fits ? below : Math.max(top, r.y - 8 - mh)}px;max-height:${fits ? mh : Math.min(mh, r.y - 8 - top)}px;transform-origin:${Math.max(20, Math.min(298, r.x + r.w / 2 - x))}px ${fits ? 0 : "100%"}`;
    }
    this.menuKind = kind; if (this.stillOn) el.classList.add("in"); else requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in"))); this.said();
  }
  closeMenu(now) { const el = this.menuEl; if (!el) return; this.menuEl = null; this.menuKind = ""; const b = el.querySelector(".lift"); if (b) b.style.transform = ""; el.classList.add("out"); el.classList.remove("in"); el.style.pointerEvents = "none"; if (now || this.still()) el.remove(); else setTimeout(() => el.remove(), 260); this.said(); }
  toast(t, undo) { const el = this.$(".toast"); clearTimeout(this.tt); el.innerHTML = `<span>${t}</span>${undo ? '<button data-do="undo">Undo</button>' : ""}`; this.undo = undo; el.classList.add("in"); this.tt = setTimeout(() => el.classList.remove("in"), 2600); }
  banner(id, t, w) { const el = this.$(".bnr"); el.dataset.do = `open:${id}`; el.innerHTML = `${V.tile(CHATS[id].m, "l")}<div class="grow"><div class="t ell">${t}</div><div class="s ell">${w}</div></div>`; el.classList.add("in"); clearTimeout(this.bt); this.bt = setTimeout(() => el.classList.remove("in"), 4200); }
  lock() {
    this.lockOn = true; const el = document.createElement("div"); el.className = "lock"; el.innerHTML = `<div class="clk">21:09</div><div class="day">Sunday, 27 December</div>
      <div class="nt" data-do="open:touch"><div class="h"><img src="filament-icon.png" alt="">Filament · Main PC<span class="grow"></span>now</div><div class="t">Touch controls on phones</div><div class="s">Asks to run a command</div><div class="cmd">npx playwright test touch.spec.js</div><div class="acts"><button class="btn f" data-do="lockdeny">Deny</button><button class="btn f pri" data-do="lockallow">Allow once</button></div></div>
      <div class="nt" data-do="open:mob"><div class="h"><img src="filament-icon.png" alt="">Filament · live<span class="grow"></span>18 min</div><div class="t">Filament mobile apps</div><div class="s">3 threads at work, 1 waits for you</div><div class="marks" style="margin-top:10px"><i class="d"></i><i class="d"></i><i class="d"></i><i class="w"></i><i class="w"></i><i></i><i></i><i></i></div></div>
      <div class="nt" data-do="open:store"><div class="h"><img src="filament-icon.png" alt="">Filament · MacBook Pro<span class="grow"></span>12 min</div><div class="t">Store page and screenshots</div><div class="s">Finished. Eight screenshots and the words are ready.</div></div>`;
    this.el.append(el); this.lockEl = el; this.said();
  }
  unlock() { const el = this.lockEl; if (!el) return; this.lockOn = false; this.lockEl = null; el.classList.add("up"); if (this.still()) el.remove(); else setTimeout(() => el.remove(), 520); this.said(); }
  later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

  // ---- what a press does -----------------------------------------------------------------------------------------
  act(name, arg, el) {
    const s = this.s; const A = {
      noop() {}, close: () => this.closeSheet(), closemenu: () => this.closeMenu(), back: () => this.slide(Math.round(this.pager.to_) - 1), popsub: () => this.popSub(),
      tabto: () => this.slide(+arg), panes: () => this.slide(3), settings: () => this.pushSub(V.settings(s)), sheet: () => this.sheet(arg),
      toast: () => { this.closeMenu(); this.toast(arg); }, closetoast: () => { this.closeSheet(); this.toast(arg); }, nd: () => { this.closeMenu(); this.toast(`${arg.replace(/…$/, "")}: not drawn in this mock`); },
      open: () => { if (this.lockOn) this.unlock(); this.$(".bnr").classList.remove("in"); this.openChat(arg); }, new: () => { s.chat = "new"; s.draft = ""; this.paint("chat"); this.slide(2); if (!this.stillOn) this.later(() => this.ta.focus({ preventScroll: true }), 260); }, newin: () => { this.closeMenu(); s.np = arg; this.act("new"); },
      fold: () => { s.open.has(arg) ? s.open.delete(arg) : s.open.add(arg); this.paint("home"); }, proj: () => { s.projOpen.has(arg) ? s.projOpen.delete(arg) : s.projOpen.add(arg); this.paint("home"); }, now: () => { s.nowOpen = !s.nowOpen; this.paint("home"); },
      clear: () => { const was = new Set(s.unread); s.unread.clear(); this.paint("home"); this.toast("Done is clear", () => { s.unread = was; this.paint("home"); }); },
      undo: () => { this.undo?.(); this.$(".toast").classList.remove("in"); },
      filter: () => this.menu(el, V.filterMenu(s), false, "filter"), flt: () => { const [k, v] = arg.split("|"); s.flt[k] = v; const m = this.menuEl?.querySelector(".mn"); if (m) m.innerHTML = V.filterMenu(s); }, collapse: () => { s.projOpen.clear(); s.open.clear(); this.closeMenu(); this.paint("home"); },
      chatmenu: () => this.menu(el, V.chatMenu(s, s.chat, true), false, "chatmenu"), always: () => this.menu(el, V.alwaysMenu(), false, "always"),
      pin: () => { s.pins.has(arg) ? s.pins.delete(arg) : s.pins.add(arg); this.closeMenu(); this.paint("home"); this.toast(s.pins.has(arg) ? "Pinned" : "Unpinned"); },
      arch: () => { this.closeMenu(); s.gone.add(arg); this.paint("home"); this.toast("Archived", () => { s.gone.delete(arg); this.paint("home"); }); }, unread: () => { s.unread.add(arg); this.closeMenu(); this.paint("home"); },
      only: () => { s.only = arg; this.paint("home"); this.closeSheet(); }, mode: () => { s.mode = arg; this.paint("cbar"); this.redraw(); this.later(() => this.closeSheet(), 180); }, src: () => { s.src = arg; this.redraw(); },
      model: () => { [s.maker, s.model] = arg.split("|"); this.paint("cbar"); this.redraw(); this.later(() => this.closeSheet(), 200); }, effort: () => { s.effort = arg; this.paint("cbar"); this.redraw(); }, fast: () => { s.fast = !s.fast; this.redraw(); }, win: () => { s.big = arg === "1"; this.redraw(); },
      np: () => { s.np = arg; this.paint("chat"); this.closeSheet(); }, nm: () => { s.nm = arg; this.paint("chat"); this.closeSheet(); }, sw: () => el.querySelector(".sw").classList.toggle("on"),
      pane: () => this.openPane(arg), tab: () => { s.pane = arg; this.paint("pane"); this.$(".pane").scrollTop = 0; this.said(); }, file: () => { const i = +arg; s.files.has(i) ? s.files.delete(i) : s.files.add(i); this.paint("pane"); }, f1: () => { s.f1 = !s.f1; this.paint("chat"); },
      pick: () => { s.pick = +arg; this.paint("home", "chat"); }, answer: () => this.gone("night", () => { s.needs.delete("night"); s.run.add("night"); this.paint(); this.toast("Answered"); }),
      retry: () => this.gone("crab", () => { s.err.delete("crab"); s.run.add("crab"); this.paint(); this.toast("Trying again"); }),
      allow: () => { this.closeMenu(); this.allow(); }, deny: () => this.gone("touch", () => { s.ask = "no"; s.needs.delete("touch"); s.run.delete("touch"); this.toEnd = true; this.paint(); this.toEnd = false; }), denysay: () => { this.closeMenu(); this.act("deny"); this.later(() => this.ta.focus({ preventScroll: true }), 300); },
      lockallow: () => { el.closest(".nt").remove(); this.allow(); }, lockdeny: () => { el.closest(".nt").remove(); s.ask = "no"; s.needs.delete("touch"); s.run.delete("touch"); this.paint(); },
      stop: () => { s.run.delete(s.chat); s.work = ""; s.needs.delete(s.chat); if (s.chat === "touch" && s.ask !== "done") s.ask = "no"; this.paint(); this.toast("Stopped. What finished stays"); }, stopclose: () => { this.closeSheet(); A.stop(); }, closesend: () => { this.closeSheet(); this.act("send"); },
      send: () => this.send(),
    };
    A[name]?.();
  }
  gone(which, then) { const c = this.el.querySelectorAll(`[data-ask="${which}"]`); if (this.still() || !c.length) return then(); c.forEach((e) => { e.style.transition = "opacity .2s, transform .26s cubic-bezier(.25,1,.5,1)"; e.style.opacity = 0; e.style.transform = "scale(.95) translateY(8px)"; }); setTimeout(then, 200); }
  allow() {
    const s = this.s; navigator.vibrate?.(6);
    this.gone("touch", () => {
      s.ask = "run"; s.needs.delete("touch"); this.toEnd = true; this.paint(); this.toEnd = false;
      this.later(() => { s.ask = "done"; s.run.delete("touch"); const seen = s.chat === "touch" && Math.round(this.pager.to_) === 2 && !this.lockOn; if (!seen) { s.unread.add("touch"); this.banner("touch", "Touch controls on phones", "Finished. All 14 touch tests pass."); } this.toEnd = true; this.paint(); this.toEnd = false; if (seen) this.stream(); }, 3400);
    });
  }
  stream() {
    const p = [...this.el.querySelectorAll("[data-stream]")].at(-1); if (!p || this.still()) return; const words = [];
    const walk = (n) => { for (const c of [...n.childNodes]) { if (c.nodeType === 3) { const f = document.createDocumentFragment(); for (const w of c.data.split(/(?<= )/)) { const x = document.createElement("span"); x.textContent = w; x.style.cssText = "opacity:0;transition:opacity .26s"; words.push(x); f.append(x); } c.replaceWith(f); } else walk(c); } };
    walk(p); words.forEach((w, i) => setTimeout(() => (w.style.opacity = 1), i * 34));
  }
  send() {
    const s = this.s; const t = this.ta.value.trim(); if (!t) return; const esc = t.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]);
    this.ta.value = ""; s.draft = "";
    if (s.chat === "new") { const id = `n${Date.now()}`; CHATS[id] = { t: t.length > 34 ? `${t.slice(0, 33)}…` : t, p: s.np, m: s.maker === "filament" ? "anthropic" : s.maker, on: s.nm, age: "now", fresh: true }; s.chat = id; }
    const id = s.chat; const live = s.run.has(id) || s.work === id; (s.extra[id] ||= []).push(`<div class="bub new">${esc}${live ? "<small>It reads this at its next step</small>" : ""}</div>`);
    if (!live) { s.run.add(id); s.work = id; }
    this.toEnd = true; this.paint("chat", "home"); s.extra[id][s.extra[id].length - 1] = s.extra[id].at(-1).replace(" new", ""); this.toEnd = false;
    if (!live) this.later(() => { s.extra[id].push(`<p data-stream>This is a mock, so nothing ran. In the app the answer streams in here, <b>word by word</b>, and the work folds above it.</p>`); s.run.delete(id); s.work = ""; this.toEnd = true; this.paint("chat", "home"); this.toEnd = false; this.stream(); }, 1900);
  }

  // ---- a screen by its name: the jump list's, the board's ------------------------------------------------------------
  go(name) {
    this.timers.forEach(clearTimeout); this.timers = []; this.closeMenu(true); if (this.lockOn) this.unlock(); if (this.kbUp && name !== "typing") { this.ta.blur(); this.kb(false); }
    const s = this.s; while (this.subs.length) { this.subs.pop().el.remove(); } this.place(this.pager.v);
    const [k, a] = name.split(":"); if (k !== "sheet") this.closeSheet();
    const live = () => { if (s.ask !== "wait") { this.s.ask = "wait"; s.needs.add("touch"); s.run.add("touch"); s.unread.delete("touch"); } if (s.chat !== "touch") s.chat = "touch"; this.paintAll(); };
    if (name === "inbox") return this.slide(0); if (name === "bar") return this.slide(1);
    if (name === "chat") { live(); return this.slide(2); }
    if (name === "typing") { live(); s.draft = "Let the fire button move too, for left-handed"; this.paint("chat"); this.slide(2); if (this.stillOn) this.kb(true); else this.later(() => { this.ta.focus({ preventScroll: true }); this.ta.setSelectionRange(99, 99); }, 320); return; }
    if (name === "done") { s.chat = "store"; this.toEnd = true; this.paint("chat"); this.toEnd = false; return this.slide(2); }
    if (name === "new") { s.chat = "new"; s.draft = ""; this.paint("chat"); return this.slide(2); }
    if (name === "menu") { this.slide(1); this.$('[data-s="1"] .scr').scrollTop = 0; return this.later1(() => this.menu(this.$('[data-s="1"] [data-hold="arena"]') || this.$('[data-s="1"] [data-hold="bake"]'), V.chatMenu(s, "arena"), true)); }
    if (name === "filter") { this.slide(1); return this.later1(() => { const b = this.$('[data-s="1"] [data-do="filter"]'); const sc = b.closest(".scr"); sc.scrollTop += this.rect(b).y - 190; this.menu(b, V.filterMenu(s), false, "filter"); }); }
    if (name === "settings") { this.slide(1); return this.pushSub(V.settings(s)); }
    if (name === "lock") { live(); return this.lock(); }
    if (k === "sheet") { if (["machines", "search", "limits"].includes(a)) this.slide(1); else if (a === "panes") this.slide(3); else { live(); this.slide(2); } return this.sheet(a); }
    if (V.PANES[name]) { if (s.chat !== "touch") live(); if (!s.tabs.includes(name)) s.tabs.push(name); s.pane = name; this.paint("pane", "chat"); this.$(".pane").scrollTop = 0; return this.slide(3); }
  }
  later1(fn) { if (this.still()) fn(); else this.later(fn, 340); }
  look(theme, dev) { this.el.dataset.t = theme; this.el.dataset.dev = dev; }
  stop() { clearInterval(this.tick); this.timers.forEach(clearTimeout); this.el.remove(); }
}
