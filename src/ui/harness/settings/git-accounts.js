// @ts-check
// Settings › Git accounts: the person's accounts at GitHub and GitLab, which git, gh and pull requests use in every chat,
// agent and terminal (app/git-logins.js). Each account with what it is used for and a ⋯ for the rest; the open chat's
// project with the account its repository uses; and the person's other machines, which may ask for these logins. No
// login is ever shown: the page has none to show. Built with an injected `h`, `api` and menu, so it runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { onBus } from "../lib/bus.js";
import { ICONS } from "../lib/icons.js";
import { pill, segments } from "../lib/parts.js";
import { copyText } from "../lib/clipboard.js";
import { keepingPlace } from "../lib/keep-focus.js";
import { confirmDialog, dialog, menu } from "../lib/ui.js";
import { agoWords } from "./machine-words.js";
import { card, note, row, sec, switched } from "./machine-parts.js";

/** Settings search's words for this page (search.js), checked against its code by a test. */
export const SEARCH_ROWS = Object.freeze([
  { label: "Add an account…", words: "git github gitlab token sign in login gh push pull clone credential", start: "add" },
  { label: "Lend them these accounts", words: "git other machines login share remote" },
]);

/** @typedef {{ id: string, kind: "github" | "gitlab", host: string, login: string, name: string, email: string, owners: string[], label?: string, first?: boolean, ended?: { at: number, why: string } | null, lent?: { id: string, name: string } | null, lacks?: string }} Account */
/** @typedef {{ mark: string, name: string, lent: boolean, used: { at: number, repo: string, account: string } | null }} Lent */
/** @typedef {{ accounts: Account[], signIn: boolean, signing: { id: string, host: string, code: string, url: string, until: number, state: string, words: string } | null, project: { key: string, host: string, path: string, ssh: boolean, https: boolean, account: string | null, why: string, picked: string | null } | null, lend: boolean, machines: Lent[] }} GitState */

const KIND = Object.freeze({ github: "GitHub", gitlab: "GitLab" });
/** Where a token is made, with what Filament asks of one picked already. @param {string} kind @param {string} host */
export const tokenPage = (kind, host) =>
  kind === "github"
    ? `https://${host}/settings/tokens/new?scopes=repo,read:org,workflow,gist&description=Filament`
    : `https://${host}/-/user_settings/personal_access_tokens?name=Filament&scopes=api,write_repository`;
/** How many owners an account's line names. */
const OWNERS_NAMED = 3;

/** The accounts in the page's groups: GitHub's, GitLab's, each a host's first one first. @param {Account[]} accounts @returns {[string, Account[]][]} */
export const groupsOf = (accounts) =>
  /** @type {const} */ (["github", "gitlab"]).flatMap((kind) => {
    const its = accounts.filter((a) => a.kind === kind).sort((a, b) => a.host.localeCompare(b.host) || Number(b.first === true) - Number(a.first === true));
    return its.length ? [/** @type {[string, Account[]]} */ ([KIND[kind], its])] : [];
  });

/** One of the system's colours, the same for an account everywhere. @param {string} id */
const hueOf = (id) => {
  const hues = ["indigo", "teal", "orange", "blue", "pink", "green", "purple"];
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return `var(--color-sys-${hues[n % hues.length]})`;
};

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, getProject?: () => { name: string, cwd: string } | null, start?: string | null, head?: HTMLElement | null }} [cb]
 *   `getProject`: the open chat's project; `head`: where the page's own press stands, beside its title
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, menu?: typeof menu, dialog?: typeof dialog, confirm?: typeof confirmDialog, bus?: typeof onBus, copy?: typeof copyText, now?: () => number }} [io]
 */
export function renderGitAccounts(body, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openMenu = io.menu || menu;
  const openDialog = io.dialog || dialog;
  const ask = io.confirm || confirmDialog;
  const now = io.now || (() => Date.now());
  const copy = io.copy || copyText;
  const toast = cb.onToast || (() => {});
  const said = (/** @type {any} */ e) => String(e?.body?.error || e?.message || e);
  const project = cb.getProject?.() ?? null;
  const cwd = project?.cwd || "";
  const page = m("div", { class: "nset mch gita" });
  body.replaceChildren(page);
  cb.head?.replaceChildren(pill(m, "+ Add an account…", () => adding()));

  /** @type {GitState | null} */
  let st = null;
  /** What an open dialog draws anew as the state moves. @type {(() => void) | null} */
  let redraw = null;
  let reads = 0;

  async function read() {
    const mine = ++reads;
    try {
      const got = await call(`/git-accounts${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`);
      if (mine === reads) took(got);
    } catch (/** @type {any} */ e) {
      if (mine === reads) page.replaceChildren(m("p", { class: "set-error" }, `Your git accounts could not be read: ${said(e)}`));
    }
  }
  /** @param {GitState} got */
  function took(got) {
    st = got;
    paint();
    redraw?.();
  }
  /**
   * One change, the page drawn from its answer; refused, in words, and null. `words`: what the toast says of it.
   * @param {string} method @param {string} path @param {any} [sent] @param {string | ((got: GitState) => string)} [words] @returns {Promise<GitState | null>}
   */
  async function change(method, path, sent = {}, words = "") {
    const mine = ++reads;
    try {
      const got = await call(path, { method, ...(method === "DELETE" ? {} : { body: { ...sent, cwd } }) });
      if (method === "DELETE") await read();
      else if (mine === reads) took(got);
      const what = typeof words === "string" ? words : words(got);
      if (what) toast(what);
      return got;
    } catch (/** @type {any} */ e) {
      toast(said(e), "err");
      paint();
      return null;
    }
  }
  /** @param {Account} a */
  const at = (a) => `/git-accounts/${encodeURIComponent(a.id)}`;

  function paint() {
    if (!st) return;
    const s = st;
    const groups = groupsOf(s.accounts);
    keepingPlace(page, () => page.replaceChildren(
      ...(groups.length ? groups.flatMap(([title, its]) => [sec(m, title), card(m, its.map(accountRow))]) : [none()]),
      ...projectPart(s),
      ...machinesPart(s)));
  }

  const none = () => card(m, note(m, "None yet. Add one and git, gh and pull requests use it in every chat, agent and terminal here; until then they use the logins this computer has.", pill(m, "Add an account…", () => adding())));

  /** @param {Account} a */
  function accountRow(a) {
    const alone = st?.accounts.filter((x) => x.host === a.host).length === 1;
    const word = a.label || (a.first && !alone ? "Default" : a.host);
    return row(m, {
      cls: "gita-a",
      wide: [m("div", { class: "gita-who" },
        m("span", { class: "gita-ava", "aria-hidden": "true", style: `--ava:${hueOf(a.id)}` }, a.login.slice(0, 1).toUpperCase()),
        m("div", { class: "pt-grow" },
          m("span", { class: "mch-l gita-l" }, a.login, word ? m("span", { class: "gita-w" }, ` · ${word}`) : null),
          ...linesOf(a)))],
      end: [
        a.ended && !a.lent ? pill(m, "Sign in again…", () => adding(a)) : null,
        a.lent ? null : m("button", { class: "pt-x", type: "button", title: `${a.login}'s settings`, "aria-label": `${a.login} at ${a.host}: more`, "aria-haspopup": "menu", html: ICONS.ellipsis, onclick: (/** @type {Event} */ e) => more(a, /** @type {HTMLElement} */ (e.currentTarget)) }),
      ].filter(Boolean),
    });
  }
  /** What an account is used for, and what is wrong with it. @param {Account} a */
  function linesOf(a) {
    const line = (/** @type {any[]} */ kids, /** @type {string} */ title = "", warn = false) => m("span", { class: `pt-d${warn ? " is-warn" : ""}`, ...(title ? { title } : {}) }, ...kids);
    const owners = a.owners.length ? a.owners : [a.login];
    const use = a.first && !(a.kind === "gitlab" || a.label)
      ? line([`Commits as ${a.name}${a.email ? ` <${a.email}>` : ""}`], "The name git commits under in a folder where it has none of its own")
      : a.first
        ? line([`Used for repositories on ${a.host}`])
        : line(["Used for repositories of ", ...named(owners)], owners.join(", "));
    return [
      a.ended ? line([`${KIND[a.kind]} takes this login no more: ${a.ended.why}`], "", true) : use,
      a.lent ? line([`Lent by ${a.lent.name}`]) : null,
      a.lacks && !a.ended ? line([a.lacks], "", true) : null,
    ].filter(Boolean);
  }
  /** Names in a sentence, each in bold, the rest counted. @param {string[]} all @returns {any[]} */
  function named(all) {
    const shown = all.length > OWNERS_NAMED + 1 ? all.slice(0, OWNERS_NAMED) : all;
    const parts = shown.map((x) => m("b", {}, x));
    if (shown.length < all.length) parts.push(m("span", {}, `${all.length - shown.length} more`));
    return parts.flatMap((p, i) => (i ? [i === parts.length - 1 ? " and " : ", ", p] : [p]));
  }

  /** @param {Account} a @param {HTMLElement} anchor */
  function more(a, anchor) {
    openMenu([
      ...(a.first ? [] : [{ label: "Make default", note: a.host, writes: true, onClick: () => void change("POST", `${at(a)}/default`) }]),
      { label: a.label ? "Change its label…" : "Label…", writes: true, onClick: () => labelling(a) },
      { label: "Check its login", writes: true, onClick: () => void change("POST", `${at(a)}/check`, {}, (got) => (got.accounts.find((x) => x.id === a.id)?.ended ? `${a.host} takes ${a.login}'s login no more` : `${a.login} is signed in at ${a.host}`)) },
      { label: "Sign in again…", writes: true, onClick: () => adding(a) },
      { type: "separator" },
      { label: "Remove…", variant: "destructive", writes: true, onClick: () => void removing(a) },
    ], { anchor, align: "end" });
  }
  /** @param {Account} a */
  async function removing(a) {
    if (!(await ask({ title: `Remove ${a.login} at ${a.host}?`, description: `Filament forgets its login, here and on the machines it was lent to. The account itself stays, and so does a token you made: end it on ${a.host} if you want it gone.`, confirmLabel: "Remove", destructive: true }))) return;
    await change("DELETE", at(a), {}, `${a.login} removed`);
  }
  /** @param {Account} a */
  function labelling(a) {
    const field = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input", type: "text", maxlength: "40", placeholder: "Work", "aria-label": `A label for ${a.login}`, value: a.label || "" }));
    const keep = async () => {
      if (await change("PATCH", at(a), { label: field.value })) d.close(true);
    };
    field.addEventListener?.("keydown", (e) => { if (e.key === "Enter") void keep(); });
    const d = openDialog({ title: `A label for ${a.login}`, body: m("div", {}, field), actions: [{ label: "Cancel", variant: "outline", onClick: () => d.close(true) }, { label: "Save", onClick: () => void keep() }] });
    field.focus?.();
  }

  /** The open chat's project: the account its repository uses. @param {GitState} s */
  function projectPart(s) {
    const p = s.project;
    if (!p || !project) return [];
    const its = s.accounts.filter((a) => a.host === p.host);
    const used = its.find((a) => a.id === p.account);
    const picked = its.find((a) => a.id === p.picked);
    const overSsh = p.ssh && !p.https;
    const title = m("h3", { class: "mch-sec gita-proj" }, "This project", m("span", { class: "gita-repo" }, `${project.name} · ${p.host}/${p.path}`));
    if (!its.length) return [title, card(m, note(m, `You have no account at ${p.host} yet.`, pill(m, "Add an account…", () => adding(null, p.host))))];
    const words = p.why ? `None: ${p.why}.` : overSsh ? "gh and pull requests use it. Push and pull go by SSH, with the key this computer has." : picked ? "Picked for this project alone." : its.length > 1 ? "Chosen by the repository's owner. Pick another for this project alone." : "The one you have there.";
    return [title, card(m,
      row(m, {
        label: "Account",
        sub: words,
        end: m("select", { class: "set-select", "aria-label": "Account", onchange: (/** @type {Event} */ e) => void change("PUT", "/git-accounts/pick", { key: p.key, id: /** @type {HTMLSelectElement} */ (e.currentTarget).value }) },
          m("option", { value: "", ...(p.picked ? {} : { selected: "" }) }, used && !picked ? used.login : "By the owner"),
          p.picked && !picked ? m("option", { value: p.picked, selected: "" }, p.picked.slice(p.picked.indexOf("/") + 1)) : null,
          ...its.filter((a) => picked || a !== used).map((a) => m("option", { value: a.id, ...(a === picked ? { selected: "" } : {}) }, a.login))),
      }),
      p.ssh ? switched(m, { label: "Go over https with this account", name: "Go over https with this account", sub: "Its address says SSH. On, what Filament starts pushes and pulls with the account instead; the address stays as it is.", on: p.https, onChange: (on) => void change("PUT", "/git-accounts/https", { on }) }) : null)];
  }

  /** The person's other machines, which may ask for these logins. @param {GitState} s */
  function machinesPart(s) {
    if (!s.machines.length || s.accounts.every((a) => a.lent)) return [];
    return [sec(m, "On your other machines"), card(m,
      switched(m, { label: "Lend them these accounts", name: "Lend them these accounts", sub: "Git there asks one of your computers that is awake, each time it needs a login. gh there is given one while Filament runs.", on: s.lend, onChange: (on) => void change("PUT", "/git-accounts/lend", { on }) }),
      s.lend ? s.machines.map((x) => row(m, {
        label: !x.lent ? `${x.name} is lent none` : x.used ? `Used on ${x.name} ${agoWords(now() - x.used.at)}` : `Not used on ${x.name} yet`,
        sub: x.lent && x.used ? [x.used.repo || "for gh", s.accounts.find((a) => a.id === x.used?.account)?.login].filter(Boolean).join(" · ") : null,
        end: m("button", { class: "ghost sm", type: "button", onclick: () => void change("PUT", "/git-accounts/lend", { machine: x.mark, may: !x.lent }) }, x.lent ? `Stop lending to ${x.name}` : `Lend to ${x.name}`),
      })) : null)];
  }

  /**
   * Add an account: a login this computer has already, GitHub's own page where Filament is registered there, or a token.
   * @param {Account | null} [again]  one to be signed in again @param {string} [host]  the host asked for
   */
  function adding(again = null, host = again?.host || "github.com") {
    const known = { "github.com": "github", "gitlab.com": "gitlab" };
    let at = host in known ? host : "other";
    /** What another host runs. @type {Account["kind"]} */
    let kind = again?.kind ?? "gitlab";
    let busy = false;
    let why = "";
    /** The logins this computer has. @type {{ how: string, host: string, login: string }[] | null} */
    let found = again ? [] : null;
    /** The sign-in on GitHub's page this dialog began: another window's is its own. */
    let begun = "";
    const mine = () => (begun && st?.signing?.id === begun ? st.signing : null);
    const leave = () => void call(`/git-accounts/sign-in?id=${encodeURIComponent(begun)}`, { method: "DELETE" }).then(read, () => {});
    /** Where a token is made at the host as it is typed now. */
    const make = m("span", {});
    const other = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input", type: "text", spellcheck: "false", autocomplete: "off", placeholder: "gitlab.example.com", "aria-label": "The host", value: at === "other" ? host : "" }));
    const token = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input", type: "password", spellcheck: "false", autocomplete: "off", placeholder: "Paste a token", "aria-label": "A token" }));
    const inner = m("div", { class: "mch gita-add" });
    const hostNow = () => (at === "other" ? String(other.value || "").trim() : at);
    const kindNow = () => /** @type {any} */ (known)[at] ?? kind;
    token.addEventListener?.("keydown", (e) => { if (e.key === "Enter") void add(); });

    /** @param {() => Promise<any>} act */
    async function trying(act) {
      if (busy) return;
      busy = true;
      why = "";
      draw();
      try {
        const got = await act();
        took(got);
        if (got.added) {
          toast(`${got.added.login} at ${got.added.host} ${again ? "is signed in again" : "added"}`);
          return d.close(true);
        }
      } catch (/** @type {any} */ e) {
        why = said(e);
      }
      busy = false;
      draw();
    }
    const add = () => trying(async () => {
      const got = await call("/git-accounts", { method: "POST", body: { host: hostNow(), kind: kindNow(), token: token.value, ...(again ? { as: again.id } : {}), cwd } });
      token.value = "";
      return got;
    });

    const signIn = () => trying(async () => {
      const got = await call("/git-accounts/sign-in", { method: "POST", body: { ...(again ? { as: again.id } : {}), cwd } });
      begun = got.signing?.id ?? "";
      return got;
    });

    const linked = () => make.replaceChildren(...(hostNow() ? [m("a", { href: tokenPage(kindNow(), hostNow()), target: "_blank", rel: "noopener noreferrer" }, `Make one at ${hostNow()}`)] : []));
    function draw() {
      const signing = mine();
      if (signing?.state === "done") {
        toast(signing.words);
        return d.close(true);
      }
      linked();
      keepingPlace(inner, () => inner.replaceChildren(...[
        ...(found === null || found.length ? [sec(m, "This computer has"), card(m, found === null ? note(m, "Looking…") : found.map((f) => row(m, {
          label: f.login || f.host, sub: `${f.host} · ${f.how === "gh" ? "gh's login" : "git's own login"}`,
          end: pill(m, "Add", () => void trying(() => call("/git-accounts/take", { method: "POST", body: { ...f, cwd } })), { disabled: busy, label: `Add ${f.login} at ${f.host}` }),
        })))] : []),
        ...(st?.signIn && kindNow() === "github" && at === "github.com" ? [sec(m, "GitHub's own page"), card(m, signing?.state === "waiting"
          ? [row(m, { label: m("code", { class: "gita-code" }, signing.code), sub: "Type this code on GitHub's page. It stands for 15 minutes.", end: [pill(m, "Copy", () => void copy(signing.code, { what: "the code", next: "type it on GitHub's page" })), m("a", { class: "pt-btn", href: signing.url, target: "_blank", rel: "noopener noreferrer" }, "Open GitHub")] })]
          : note(m, signing?.state === "failed" ? signing.words : "Sign in there with a short code; the login is made anew by itself.", pill(m, "Sign in with GitHub", () => void signIn(), { disabled: busy }), signing?.state === "failed" ? "is-warn" : ""))] : []),
        sec(m, again ? `A new token for ${again.login}` : "With a token"),
        again ? null : segments(m, { label: "Where", value: at, options: [{ id: "github.com", label: "GitHub" }, { id: "gitlab.com", label: "GitLab" }, { id: "other", label: "Another host" }], onChange: (v) => { at = v; draw(); } }),
        at === "other" && !again ? m("div", { class: "gita-other" }, other, segments(m, { label: "What it runs", value: kind, options: [{ id: "gitlab", label: "GitLab" }, { id: "github", label: "GitHub Enterprise" }], onChange: (v) => { kind = /** @type {Account["kind"]} */ (v); draw(); } })) : null,
        m("div", { class: "gita-token" }, token, pill(m, busy ? "Checking…" : again ? "Sign in" : "Add", () => void add(), { disabled: busy })),
        why ? m("p", { class: "set-error", role: "alert" }, why) : null,
        m("p", { class: "pt-d" }, "Filament asks the host whose it is, keeps it sealed on this computer and hides it in what a model reads. ", make),
      ].filter(Boolean)));
    }
    // The link alone: the whole drawn anew as the field is left would take the press that left it.
    other.addEventListener?.("input", linked);
    const d = openDialog({ title: again ? `Sign in again as ${again.login}` : "Add a git account", cls: "gita-dialog", body: inner, onClose: () => { if (redraw === draw) redraw = null; if (mine()) leave(); } });
    redraw = draw;
    draw();
    token.focus?.();
    if (found === null)
      call("/git-accounts/found").then((r) => { found = Array.isArray(r?.found) ? r.found : []; draw(); }, () => { found = []; draw(); });
  }

  const off = (io.bus || onBus)((msg) => {
    if (body.isConnected === false) return off();
    if (msg?.type === "git-accounts") void read();
  });
  void read().then(() => { if (cb.start === "add") adding(); });
}
