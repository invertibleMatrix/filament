// @ts-check
// Settings › Git accounts on the fake DOM: what each account is used for, the open project's pick, what the person's
// other machines are lent, and an account added — a login this computer has, GitHub's page, a token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, textOf, buttonsOf } from "./helpers/fake-dom.js";
import { byClass, every, flip, isOn, press, rowAt, settle, subOf, switchAt, switchOf } from "./helpers/machines-page.js";
import { groupsOf, renderGitAccounts, tokenPage } from "../src/ui/harness/settings/git-accounts.js";

const T0 = 1_800_000_000_000;
const MAK = { id: "github.com/mak", kind: "github", host: "github.com", login: "mak", name: "MAK", email: "7+mak@users.noreply.github.com", owners: [], first: true, ended: null, lacks: "" };
const STUDIO = { ...MAK, id: "github.com/mak-studio", login: "mak-studio", owners: ["studio", "studio-games"], first: false, label: "Work" };
const LAB = { ...MAK, id: "gitlab.com/mak", kind: "gitlab", host: "gitlab.com", email: "mak@example.com" };
const PROJECT = { key: "github.com/studio/crab-game", host: "github.com", path: "studio/crab-game", ssh: false, https: false, account: STUDIO.id, why: "", picked: null };
const LENT = { mark: "mark-mac", name: "Mac", lent: true, used: { at: T0 - 240_000, repo: "studio/crab-game", account: STUDIO.id } };

/**
 * The page over a stand-in for its routes: `state` is what they answer, moved by `on` (its method and path → the state
 * after it). `d`: the dialog that is open.
 * @param {any} state @param {{ on?: Record<string, (body: any) => any>, found?: any[], project?: any, start?: string }} [o]
 */
async function open(state, { on = {}, found = [], project = { name: "crab-game", cwd: "/work/crab-game" }, start } = {}) {
  let st = { accounts: [], signIn: false, signing: null, project: null, lend: true, machines: [], ...state };
  /** @type {any} */
  const p = { moves: /** @type {any[]} */ ([]), reads: /** @type {string[]} */ ([]), toasts: /** @type {any[]} */ ([]), asked: /** @type {any[]} */ ([]), menu: [], d: null, body: fakeH("div", {}), head: fakeH("div", {}) };
  /** @type {(msg: any) => void} */
  let hears = () => {};
  const api = async (/** @type {string} */ path, /** @type {any} */ { method = "GET", body } = {}) => {
    if (method === "GET") {
      p.reads.push(path);
      return structuredClone(path === "/git-accounts/found" ? { found } : st);
    }
    p.moves.push([method, path, body]);
    const did = on[`${method} ${path}`];
    if (!did) throw Object.assign(new Error("refused"), { body: { error: `no route ${method} ${path}` } });
    const { added, ...next } = did(body);
    st = { ...st, ...next };
    return structuredClone({ ...st, ...(added ? { added } : {}) });
  };
  renderGitAccounts(p.body, { onToast: (/** @type {string} */ m, /** @type {any} */ k) => void p.toasts.push(k ? [m, k] : m), getProject: () => project, head: p.head, start }, /** @type {any} */ ({
    h: fakeH, api, now: () => T0, copy: async (/** @type {string} */ x) => void p.toasts.push(`copied ${x}`),
    bus: (/** @type {any} */ fn) => ((hears = fn), () => {}),
    menu: (/** @type {any[]} */ items) => void (p.menu = items),
    confirm: async (/** @type {any} */ q) => (p.asked.push(q.title), true),
    dialog: (/** @type {any} */ o) => ((p.d = { ...o, open: true }), { close: () => { p.d.open = false; o.onClose?.(); } }),
  }));
  await settle();
  return Object.assign(p, {
    /** The state moved elsewhere. @param {any} next */
    moved: async (next) => { st = { ...st, ...next }; hears({ type: "git-accounts" }); await settle(); },
    /** The words of a ⋯ menu's item, pressed. @param {string} login @param {string} label */
    more: async (login, label) => { await press(p.body, `${login}: more`); await p.menu.find((/** @type {any} */ x) => x.label === label).onClick(); await settle(); },
  });
}
/** One line's words as they read, its bold ones among them. @param {any} n */
const line = (n) => textOf(n).replaceAll("|", "");
/** Each account's words, a line each. @param {any} body */
const accounts = (body) => byClass(body, "gita-a").map((r) => [byClass(r, "gita-l")[0], ...byClass(r, "pt-d")].map(line));
/** @param {any} el */
const picker = (el) => every(el, (n) => n.tag === "select")[0];
/** @param {any} el */
const options = (el) => picker(el).kids.map((/** @type {any} */ o) => [o.attrs.value, textOf(o), "selected" in o.attrs]);

test("each account says what it is used for; one its host takes no more, and one lent by another machine, say so", async () => {
  const p = await open({ accounts: [STUDIO, LAB, MAK] });
  assert.deepEqual(groupsOf(/** @type {any} */ ([STUDIO, LAB, MAK])).map(([t, its]) => [t, its.map((a) => a.id)]), [["GitHub", [MAK.id, STUDIO.id]], ["GitLab", [LAB.id]]]);
  assert.deepEqual(accounts(p.body), [
    ["mak · Default", "Commits as MAK <7+mak@users.noreply.github.com>"],
    ["mak-studio · Work", "Used for repositories of studio and studio-games"],
    ["mak · gitlab.com", "Used for repositories on gitlab.com"],
  ]);
  await p.moved({ accounts: [{ ...MAK, ended: { at: T0, why: "it was revoked" } }, { ...STUDIO, owners: ["a", "b", "c", "d", "e"], lent: { id: "mark-pc", name: "PC" }, first: false }] });
  assert.deepEqual(accounts(p.body), [
    ["mak · Default", "GitHub takes this login no more: it was revoked"],
    ["mak-studio · Work", "Used for repositories of a, b, c and 2 more", "Lent by PC"],
  ]);
  // One lent is the other machine's to change: no menu of its own.
  assert.deepEqual(buttonsOf(p.body).map((b) => b.attrs["aria-label"] || textOf(b)), ["Sign in again…", "mak at github.com: more"]);
});

test("with no account the page says what is used until then, and its presses open the same dialog", async () => {
  const p = await open({ machines: [LENT] });
  assert.match(textOf(p.body), /None yet\..*until then they use the logins this computer has/);
  assert.doesNotMatch(textOf(p.body), /On your other machines/, "with none there is nothing to lend");
  await press(p.body, "Add an account…");
  assert.equal(p.d.title, "Add a git account");
  p.d = null;
  await press(p.head, "+ Add an account…");
  assert.equal(p.d.title, "Add a git account");
  assert.equal((await open({}, { start: "add" })).d.title, "Add a git account");
});

test("the project's account is the one its owner says, picked by hand for it alone, and SSH stays unless it is turned over", async () => {
  /** @type {any} */
  let p = await open({ accounts: [MAK, STUDIO, LAB], project: PROJECT }, { on: { "PUT /git-accounts/pick": ({ id }) => ({ project: { ...PROJECT, account: id || STUDIO.id, picked: id || null } }) } });
  assert.deepEqual(p.reads, ["/git-accounts?cwd=%2Fwork%2Fcrab-game"]);
  assert.match(textOf(p.body), /This project\|crab-game · github\.com\/studio\/crab-game/);
  assert.deepEqual(options(p.body), [["", "mak-studio", true], [MAK.id, "mak", false]]);
  assert.equal(subOf(rowAt(p.body, "Account")), "Chosen by the repository's owner. Pick another for this project alone.");
  const s = picker(p.body);
  s.value = MAK.id;
  s.dispatch("change");
  await settle();
  assert.deepEqual(p.moves, [["PUT", "/git-accounts/pick", { key: PROJECT.key, id: MAK.id, cwd: "/work/crab-game" }]]);
  assert.deepEqual(options(p.body), [["", "By the owner", false], [MAK.id, "mak", true], [STUDIO.id, "mak-studio", false]]);
  assert.equal(subOf(rowAt(p.body, "Account")), "Picked for this project alone.");
  assert.equal(switchAt(p.body, "Go over https with this account"), null, "its address says https already");

  p = await open({ accounts: [MAK], project: { ...PROJECT, ssh: true, account: MAK.id } }, { on: { "PUT /git-accounts/https": ({ on }) => ({ project: { ...PROJECT, ssh: true, https: on, account: MAK.id } }) } });
  assert.match(subOf(rowAt(p.body, "Account")), /Push and pull go by SSH/);
  await flip(p.body, "Go over https with this account");
  assert.deepEqual(p.moves, [["PUT", "/git-accounts/https", { on: true, cwd: "/work/crab-game" }]]);
  assert.ok(isOn(switchOf(p.body, "Go over https with this account")));
  assert.equal(subOf(rowAt(p.body, "Account")), "The one you have there.");

  p = await open({ accounts: [LAB], project: { ...PROJECT, account: null } });
  assert.match(textOf(p.body), /You have no account at github\.com yet/);
});

test("the other machines: where a login was last used, one lent to no more, and lending off", async () => {
  const p = await open({ accounts: [STUDIO], machines: [LENT] }, { on: { "PUT /git-accounts/lend": ({ on, may }) => (on === undefined ? { machines: [{ ...LENT, lent: may }] } : { lend: on }) } });
  assert.equal(subOf(rowAt(p.body, "Used on Mac 4 min ago")), "studio/crab-game · mak-studio");
  await press(p.body, "Stop lending to Mac");
  assert.ok(rowAt(p.body, "Mac is lent none"));
  await press(p.body, "Lend to Mac");
  await flip(p.body, "Lend them these accounts");
  assert.deepEqual(p.moves.map((/** @type {any} */ m) => m[2]), [{ machine: "mark-mac", may: false, cwd: "/work/crab-game" }, { machine: "mark-mac", may: true, cwd: "/work/crab-game" }, { on: false, cwd: "/work/crab-game" }]);
  assert.equal(rowAt(p.body, "Used on Mac 4 min ago"), null, "off, no machine is listed");
});

test("an account's ⋯: made default, labelled, checked, removed once asked; a refusal says the host's own words", async () => {
  const at = `/git-accounts/${encodeURIComponent(STUDIO.id)}`;
  const p = await open({ accounts: [MAK, STUDIO] }, { on: {
    [`POST ${at}/default`]: () => ({ accounts: [{ ...MAK, first: false }, { ...STUDIO, first: true }] }),
    [`PATCH ${at}`]: ({ label }) => ({ accounts: [MAK, { ...STUDIO, label }] }),
    [`POST ${at}/check`]: () => ({ accounts: [MAK, { ...STUDIO, ended: { at: T0, why: "it was revoked" } }] }),
    [`DELETE ${at}`]: () => ({ accounts: [MAK] }),
  } });
  await press(p.body, "mak at github.com: more");
  assert.deepEqual(p.menu.map((/** @type {any} */ x) => x.label ?? "—"), ["Label…", "Check its login", "Sign in again…", "—", "Remove…"]);
  await p.more("mak-studio at github.com", "Make default");
  assert.deepEqual(accounts(p.body).map((a) => a[0]), ["mak-studio · Work", "mak · github.com"]);
  await p.more("mak-studio at github.com", "Change its label…");
  const field = every(p.d.body, (n) => n.tag === "input")[0];
  assert.equal(field.value, "Work");
  field.value = "Studio";
  p.d.actions[1].onClick();
  await settle();
  assert.equal(p.d.open, false);
  assert.equal(accounts(p.body)[1][0], "mak-studio · Studio");
  await p.more("mak-studio at github.com", "Check its login");
  assert.deepEqual(p.toasts, ["github.com takes mak-studio's login no more"]);
  await p.more("mak-studio at github.com", "Remove…");
  assert.deepEqual(p.asked, ["Remove mak-studio at github.com?"]);
  assert.deepEqual(accounts(p.body).map((a) => a[0]), ["mak · github.com"]);
  await p.more("mak at github.com", "Check its login");
  assert.deepEqual(p.toasts.at(-1), ["no route POST /git-accounts/github.com%2Fmak/check", "err"]);
});

test("signed in again, a token is to be that account's; one picked that is gone is said, and stays named", async () => {
  const p = await open({ accounts: [{ ...MAK, ended: { at: T0, why: "it was revoked" } }], project: { ...PROJECT, account: null, picked: "github.com/gone", why: "the account picked for github.com/studio/crab-game is not here any more" } }, { on: { "POST /git-accounts": () => ({ accounts: [MAK], added: MAK }) } });
  assert.match(textOf(p.body), /None: the account picked for github\.com\/studio\/crab-game is not here any more\./);
  assert.deepEqual(picker(p.body).kids.map((/** @type {any} */ o) => [textOf(o), "selected" in o.attrs]), [["By the owner", false], ["gone", true], ["mak", false]]);
  await press(p.body, "Sign in again…");
  const [token] = every(p.d.body, (n) => n.attrs?.type === "password");
  token.value = "ghp_mak_token_1";
  await press(p.d.body, "Sign in");
  assert.equal(p.moves.at(-1)[2].as, MAK.id);
  assert.deepEqual(p.toasts, ["mak at github.com is signed in again"]);
});

test("an account is added by a login this computer has, or a token, which the field gives up once it is taken", async () => {
  const p = await open({}, { found: [{ how: "gh", host: "github.com", login: "mak" }], on: {
    "POST /git-accounts/take": () => ({ accounts: [MAK], added: MAK }),
    "POST /git-accounts": ({ token }) => { if (token !== "glpat-one-two") throw Object.assign(new Error("x"), { body: { error: "git.example.com does not take this login" } }); return { accounts: [MAK, LAB], added: { ...LAB, host: "git.example.com" } }; },
  } });
  await press(p.head, "+ Add an account…");
  assert.match(textOf(p.d.body), /This computer has\|mak\|github\.com · gh's login/);
  await press(p.d.body, "Add mak at github.com");
  assert.deepEqual(p.moves.at(-1), ["POST", "/git-accounts/take", { how: "gh", host: "github.com", login: "mak", cwd: "/work/crab-game" }]);
  assert.deepEqual([p.d.open, p.toasts], [false, ["mak at github.com added"]]);

  await press(p.head, "+ Add an account…");
  const [token] = every(p.d.body, (n) => n.attrs?.type === "password");
  assert.ok(token.focused);
  assert.equal(every(p.d.body, (n) => n.tag === "a")[0].attrs.href, tokenPage("github", "github.com"));
  await press(p.d.body, "Another host");
  const other = every(p.d.body, (n) => n.attrs?.["aria-label"] === "The host")[0];
  other.value = " git.example.com ";
  const [press1] = buttonsOf(p.d.body).filter((b) => textOf(b) === "Add");
  other.dispatch("input");
  assert.equal(every(p.d.body, (n) => n.tag === "a")[0].attrs.href, tokenPage("gitlab", "git.example.com"));
  assert.ok(buttonsOf(p.d.body).includes(press1), "the host typed draws no button anew: the press that leaves its field reaches one");
  token.value = "wrong";
  token.dispatch("keydown", { key: "Enter" });
  await settle();
  assert.match(textOf(p.d.body), /git\.example\.com does not take this login/);
  assert.deepEqual([p.d.open, token.value], [true, "wrong"], "a token refused stays to be mended");
  token.value = "glpat-one-two";
  const add = buttonsOf(p.d.body).filter((b) => textOf(b) === "Add").at(-1);
  add.attrs.onclick();
  await settle();
  assert.deepEqual(p.moves.at(-1), ["POST", "/git-accounts", { host: "git.example.com", kind: "gitlab", token: "glpat-one-two", cwd: "/work/crab-game" }]);
  assert.deepEqual([p.d.open, token.value], [false, ""]);
});

test("GitHub's own page is offered where Filament is registered there: its code shown, the dialog closed once it is signed in, given up as it is shut", async () => {
  const none = await open({});
  await press(none.head, "+ Add an account…");
  assert.doesNotMatch(textOf(none.d.body), /Sign in with GitHub/);
  const signing = { id: "s1", host: "github.com", code: "ABCD-1234", url: "https://github.com/login/device", until: T0 + 900_000, state: "waiting", words: "" };
  const on = { "POST /git-accounts/sign-in": () => ({ signing }), "DELETE /git-accounts/sign-in?id=s1": () => ({ signing: null }) };
  let p = await open({ signIn: true }, { on });
  await press(p.head, "+ Add an account…");
  await press(p.d.body, "Sign in with GitHub");
  assert.match(textOf(p.d.body), /ABCD-1234/);
  assert.equal(every(p.d.body, (n) => n.tag === "a")[0].attrs.href, signing.url);
  await press(p.d.body, "Copy");
  assert.deepEqual(p.toasts, ["copied ABCD-1234"]);
  await p.moved({ accounts: [MAK], signing: { ...signing, state: "done", words: "mak at github.com added" } });
  assert.deepEqual([p.d.open, p.toasts.at(-1)], [false, "mak at github.com added"]);

  p = await open({ signIn: true }, { on });
  await press(p.head, "+ Add an account…");
  await press(p.d.body, "Sign in with GitHub");
  p.d.onClose();
  await settle();
  assert.deepEqual(p.moves.map((/** @type {any} */ m) => m[0]), ["POST", "DELETE"], "shut, the sign-in is given up");

  p = await open({ signIn: true, signing }, { on });
  await press(p.head, "+ Add an account…");
  assert.doesNotMatch(textOf(p.d.body), /ABCD-1234/, "another window's sign-in is its own");
  p.d.onClose();
  await settle();
  assert.deepEqual(p.moves, [], "and goes on");
});
