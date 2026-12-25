// @ts-check
// Another machine, as Settings › Machines shows it: how it is and what it is to the person, what stands in its way, what
// it may do here — a switch each —, what this one may do there, how this window shows it, and its end: shut out,
// removed, unlinked. And one sign-in, a browser's or a command line's: what it may do, when it ends, Sign it out.
import { pill, toggle } from "../lib/parts.js";
import { stateOf, seenAt } from "./machine-cards.js";
import { banner, card, fold, foot, head, note, press, row, sec, switched } from "./machine-parts.js";
import { BROWSER_LABEL, FULL_HOLDS, GRANT_ROWS, LEFT_BAR_LABEL, MODELS_LABEL, THERE_GRANTS, THERE_LABEL, accountWords, agoWords, browserWords, expiryWords, fullWords, mayWords, modelsWords, sentence, sizeWords, thereWords } from "./machine-words.js";

/** @typedef {import("./machines.js").Page} Page */
/** @typedef {import("./machine-cards.js").Card} Card */
/** @typedef {import("./machine-cards.js").Entry} Entry */

/** What a machine is to the person, in a few words, and by which of theirs it came where not by this one. @param {Card} c */
function whatItIs(c) {
  const y = c.yours;
  if (!y) return c.row ? "Only this window opens it" : !c.app ? "Its agents' own sign-in" : c.app.revokedAt != null ? "" : "It opens this computer";
  const by = y.by?.some((/** @type {any} */ b) => b.here) ? "" : y.by?.[0]?.name;
  const kind = y.role === "rented" ? "A server you rent" : y.kind === "phone" ? "Your phone" : "One of your machines";
  return `${kind}${by ? `, added by ${by}` : ""}`;
}

/** Why a machine does not do what it should, in words, with what mends it. @param {Page} p @param {Card} c @param {any} asked @returns {any[]} */
function troubles(p, c, asked) {
  const { m, live, acts, net, app, now } = p;
  const { local, here, view } = p.at();
  const y = c.yours;
  const x = c.row;
  const missing = y && live.missing[y.mark] ? net.hush(live.missing[y.mark]) : "";
  const again = pill(m, live.checking ? "Asking…" : "Try again", p.refresh, { disabled: live.checking });
  const quiet = asked ? asked.state === "offline" : x?.away === "quiet";
  const last = y?.last && !y.last.answered ? y.last : null;
  const wake = y?.wakes && !view ? pill(m, "Wake it", () => void acts.wakeYours(y), { class: "is-blue", attrs: { "data-act": "wake" } }) : null;
  // It answers, and says what is in the way: by the key of the person's, so better told than what this window's own way in says.
  const no = y?.last?.answered && y.last.words ? net.hush(y.last.words) : "";
  return [
    y?.blocked ? banner(m, `Shut out here: it opens nothing on ${here}. Your other machines still let it in.`) : null,
    // Its bringer is one of the person's no more: whoever has a lost machine may have added one of their own on it.
    y && !y.by?.length && !view ? banner(m, "It was added on a machine that is no longer one of yours. Remove it if you do not know it.") : null,
    y?.waking && !y.waking.failed ? banner(m, "Asked to wake: that can take a minute.", null, true)
      : y?.waking ? banner(m, "It was asked to wake, and did not. Its network adapter or its system may be set not to, or its Wi-Fi may let no such call through.", [again, wake])
      : y?.asleep && asked?.state !== "online" ? banner(m, `It went to sleep ${agoWords(now() - y.asleep)}.`, [again, wake], true)
      : asked?.state === "refused" ? banner(m, no || missing || (x?.words ? String(x.words) : `${c.name} signed this computer out. Make a code there, then enter it here.`), local && !no && !missing && app?.addMachine ? pill(m, "Pair again…", () => app.addMachine(), { label: `Pair again with ${c.name}` }) : null)
      : x?.update || asked?.state === "update" ? banner(m, x?.words ? String(x.words) : `Filament there or here is too old for the other: update it.`, again)
        : quiet || (last && !x?.ready) ? banner(m, last ? `It did not answer ${agoWords(now() - last.at)}: ${net.hush(last.words)}` : `${c.name} does not answer. Check that it is on, with Filament open.`, [again, wake])
          : x?.away === "off" ? banner(m, "Disconnected in this window: connect it from the machines menu at the top.")
            : x && !x.ready && x.words ? banner(m, String(x.words), again)
              : no ? banner(m, sentence(no), again)
                : missing ? banner(m, `Not in this window yet: ${missing}`)
                  : null,
    !y && x && local && app?.chooseMachine ? banner(m, "Make it one of your machines, and every other one opens it too.", pill(m, "Add to your machines…", () => void acts.chooseYours(x.id), { class: "is-blue", attrs: { "data-act": "choose" } }), true) : null,
  ];
}

/**
 * A grant as an agents' device holds it. Full control waits for Run its chats here, and holds Act without asking and Use
 * my coding agents on while it is on; Run its chats here holds Run on.
 * @param {Page} p @param {any} a  their device @param {(typeof GRANT_ROWS)[number]} g @param {string} name
 */
function grantAt(p, a, g, name) {
  const own = a.grants?.[g.grant] === true;
  const agents = a.grants?.agents === true;
  const byFull = FULL_HOLDS.includes(g.grant) && a.grants?.full === true && agents;
  const held = byFull || (g.grant === "copies" && agents);
  const waits = g.grant === "full" && !own && !agents;
  return { on: own || held, held, sub: byFull ? "on while Full control is on" : waits ? "needs Run its chats here" : "sub" in g ? g.sub : undefined,
    title: held ? `${g.says(name)} On while ${byFull ? "Full control" : "Run its chats here"} is on.` : g.says(name), disabled: held || waits || p.acts.saving(a, g.grant) };
}
/** A switch for each thing a machine's agents may do here, each PATCHing its grant on their device. @param {Page} p @param {any} a @param {string} name @param {boolean} still  nothing may be changed from here */
const grantRows = (p, a, name, still) =>
  GRANT_ROWS.filter((g) => g.grant !== "copies" || a.grants?.agents !== true).map((g) => {
    const at = grantAt(p, a, g, name);
    return switched(p.m, { label: g.label, name: `${g.label} (${name})`, sub: at.sub, on: at.on, title: at.title, disabled: at.disabled || still, attrs: { "data-grant": g.grant }, onChange: (on) => void p.acts.setGrant(a, g.grant, on, name) });
  });
/** The copies a machine keeps here (services/copies.js `usage`), how many, their size and folder, with Clear. @param {Page} p @param {any} a  its agents' device @param {string} name @param {string} [after]  what becomes of them */
const copiesRow = (p, a, name, after = "") =>
  row(p.m, { label: `Copies from ${name}`, sub: `${a.copies.count} cop${a.copies.count === 1 ? "y" : "ies"}, ${sizeWords(a.copies.bytes)}, in ${a.copies.folder}${after}`, end: press(p.m, "Clear…", () => void p.acts.clearCopies(a, name), { bare: true, act: "clear-copies", label: `Clear ${name}'s copies` }) });
/**
 * The copies a revoked app's agents' device keeps here: its app paired again takes them (`repaired`), else they go a week
 * after last used, or with a Clear. @param {Page} p @param {any} d  the app's device
 */
const copiesLeft = (p, d) => (p.live.devices || []).find((x) => x.scope === "agent" && x.of === d.id && (x.copies?.count || x.copies?.bytes)) ?? null;
const LEFT_COPIES = ". Paired again it takes them back; else they go a week after last used";

/** Why a switch waits, on a machine that is not ready: it does not answer, which its banner says whole, or what it says stands in the way. @param {any} x */
const stops = (x) => (x.words && x.away !== "quiet" ? String(x.words) : x.update ? "once it is updated" : "once it answers");

/** What a machine may do here: its switches, or why it has none. @param {Page} p @param {Card} c */
function lets(p, c) {
  const { m, app, acts, now } = p;
  const { local, here, view } = p.at();
  const d = c.app;
  const a = c.agents;
  const y = c.yours;
  // Its agents may be let in where its app is not: one of the person's let in again, whose app has not come since.
  if (d?.revokedAt != null && !a) {
    const left = copiesLeft(p, d);
    return card(m, note(m, y?.blocked ? "Nothing, while it is shut out." : `Nothing: unlinked ${agoWords(now() - d.revokedAt)}. ${y ? "One of your machines, it comes in again by itself when it next opens this one." : "Add it again with a code to undo."}`), left ? copiesRow(p, left, c.name, LEFT_COPIES) : null);
  }
  const rows = a ? grantRows(p, a, c.name, view)
    : [note(m, !d ? (y?.role === "rented" ? "It cannot open this computer: your machines open it, never the other way round." : y ? "Everything you can, once it opens this one. It has not yet." : `Nothing: it is not paired with ${here}.`)
      : d.scope === "view" ? `Look at ${here}, and change nothing. Add it again with a full code to let its chats run here.`
        : y?.kind === "phone" ? `Everything you can on ${here}. No agent works on it, and none of its own works here.`
          : `Open ${here} in its window. Its chats can't run here yet: on ${c.name}, in Settings › Machines, switch on ${THERE_LABEL} for ${p.at().name}.`)];
  if (local && c.row && typeof app?.browserOn === "function") {
    const x = c.row;
    const on = x.browser === true;
    const waits = !on && !x.ready;
    const quiet = String(x.words || `${x.name} does not answer now.`);
    rows.push(switched(m, { label: BROWSER_LABEL, name: `${BROWSER_LABEL} (${c.name})`, on, disabled: acts.busy(x) || waits, attrs: { "data-perm": "browser", ...(on && x.browserLink ? { "data-link": x.browserLink } : {}) },
      sub: waits ? stops(x) : on && x.browserLink !== "connected" && x.browserWords ? String(x.browserWords) : undefined,
      title: waits ? quiet : [browserWords(x.name), on ? x.browserWords : null].filter(Boolean).join(" "), onChange: (v) => void acts.useBrowser(x, v) }));
  }
  if (a?.copies?.count) rows.push(copiesRow(p, a, c.name));
  const at = seenAt(c);
  const ends = expiryWords((d?.revokedAt == null && d ? d : a)?.expiresAt, now());
  if (d || a) rows.push(row(m, { label: "Last here", sub: [a?.lastSeenAt && a.lastSeenAt !== at ? `its agents ${agoWords(now() - a.lastSeenAt)}` : "", ends ? `ends ${ends}` : ""].filter(Boolean).join(" · "), end: m("span", { class: "mch-v" }, at ? agoWords(now() - at) : "Not yet") }));
  return card(m, rows);
}

/**
 * What this machine may do on another (the app's other machines), as one line that opens to its switches: its agents
 * there move where the machine answers and this app is a full device there; its models are on where that machine lends
 * them (the grant) and this Filament has added them (its upstream) — either alone shows off, and a press makes both so —,
 * off at any time; Full control on top of the first. What only that machine sets is said, and changed there.
 * @param {Page} p @param {Card} c @param {any} asked
 */
function may(p, c, asked) {
  const { m, live, acts, app } = p;
  const x = c.row;
  if (!x) return card(m, note(m, "Not in this window yet: it comes by itself once it answers"));
  const has = p.held(c);
  // One that says what stands in the way answers: with no device kept there, nothing is let there.
  const answers = !x.ready && !!x.words && !x.away && !x.update;
  const known = asked ? Array.isArray(asked.grants) : !!x.ready || (answers && !x.kept);
  const used = has.has("models");
  const on = THERE_GRANTS.filter((g) => has.has(g.grant) || (g.grant === "agents" && has.has("copies"))).map((g) => g.words);
  const line = asked?.state === "refused" ? "Nothing: it signed this computer out" : asked?.access === "view" ? "Look at it, and change nothing" : on.length ? sentence(on.join(", ")) : known ? "Nothing yet" : answers ? "Not known now" : `Not known until ${c.name} answers`;
  // What is kept here of one that lets nothing any more is still the person's to let go: its models, the agents' sign-in.
  if ((asked?.access === "view" || asked?.state === "refused") && !x.kept && !used) return card(m, note(m, line));
  const busy = acts.busy(x);
  // On there or off, unread while it does not answer, where a device is kept there.
  const waits = !x.ready ? (x.kept && !answers ? `not known until ${x.update ? "that update" : "it answers"}` : stops(x)) : "";
  /** @param {string} grant */
  const there = (grant) => THERE_GRANTS.find((g) => g.grant === grant)?.words || "";
  const rest = ["codingAgents", "unasked"].map((g) => `${there(g)}: ${has.has(g) || has.has("full") ? "yes" : "no"}`).join(" · ");
  return card(m, fold(m, { label: line, open: p.open("there"), toggle: () => p.toggle("there"), more: () => [
    switched(m, { label: THERE_LABEL, name: `${THERE_LABEL} (${c.name})`, sub: waits || (x.words ? String(x.words) : undefined), on: x.on === true, disabled: !x.ready || busy, title: thereWords(x.name), attrs: { "data-perm": "agents" }, onChange: (v) => void acts.letThere(x, v) }),
    typeof app?.agentsModels === "function" ? switched(m, { label: MODELS_LABEL, name: `${MODELS_LABEL} (${c.name})`, on: used, attrs: { "data-perm": "models" },
      sub: used ? (!x.kept ? "They answer nothing here now: switch it off to take them out of the picker" : undefined) : !x.kept ? `needs ${THERE_LABEL}` : waits || undefined,
      // Switched on once that machine answers and a device is kept there; off at any time.
      disabled: busy || live.ups === null || (!used && (!x.kept || !x.ready)), title: modelsWords(x.name), onChange: (v) => void acts.useModels(x, v) }) : null,
    typeof app?.agentsFull === "function" ? switched(m, { label: "Full control", name: `Full control there (${c.name})`, on: x.full === true, attrs: { "data-perm": "full" },
      sub: !x.ready ? waits : x.full !== true && (!x.kept || !x.on) ? `needs ${THERE_LABEL}` : "acts there as you, in any folder",
      disabled: busy || !x.ready || (x.full !== true && (!x.kept || !x.on)), title: fullWords(x.name), onChange: (v) => void acts.fullThere(x, v) }) : null,
    known && x.ready && typeof app?.openOn === "function" ? row(m, { label: `Set on ${c.name}`, sub: sentence(rest), end: pill(m, "Change there ↗", () => void p.goThere(x.id, "machines"), { class: "is-ghost", label: `Change on ${c.name}` }) }) : null,
    x.kept ? row(m, { label: "My agents' sign-in there", sub: "Kept on this computer", end: press(m, "Forget…", () => void acts.forgetThere(x), { bare: true, disabled: busy, label: `Forget this Filament's agents on ${x.name}` }) }) : null,
  ] }));
}

/** How this computer shows a machine, whatever it answers: its chats in the left bar, and who is signed in to its coding agents. @param {Page} p @param {any} x */
function shownHere(p, x) {
  const { m, acts, app, desk } = p;
  const id = String(x.id).toLowerCase();
  const listed = !desk.hidden().has(id);
  /** @type {any[]} */
  const accounts = x.ready && Array.isArray(x.agents) ? x.agents : [];
  const signsIn = accounts.some((a) => a.state === "out" || a.state === "unknown") && typeof app?.openOn === "function";
  return card(m,
    row(m, { label: LEFT_BAR_LABEL, title: listed ? "Its chats and threads are listed in this computer's left bar beside its own." : `Its chats stay out of this computer's left bar and its search: open them by going to ${x.name} in the machines menu, whose chip still counts what needs you there.`,
      end: toggle(m, { label: `${LEFT_BAR_LABEL} (${x.name})`, on: listed, disabled: acts.deskMoves(id), attrs: { "data-desk": id }, onChange: (on) => void acts.leftBar(x, on) }) }),
    accounts.length ? row(m, { label: "Coding agents there", sub: accounts.map(accountWords).join(" · "),
      end: signsIn ? pill(m, "Sign in there…", () => void p.goThere(x.id, "agents"), { class: "is-ghost", title: `Opens ${x.name}'s Settings › Coding agents here: a sign-in shows on this screen, and a code to type in this computer's browser where the agent offers one`, attrs: { "data-act": "sign-in-there" } }) : null }) : null);
}

/** @param {Page} p @param {Entry} entry */
export function machineDetail(p, entry) {
  const { m, live, acts, app, now } = p;
  const c = /** @type {Card} */ (entry.card);
  const { name, local, elsewhere, view, me } = p.at();
  const asked = p.asked(c);
  const [dot, words] = stateOf(c, asked, now());
  const x = local ? c.row : null;
  const y = c.yours;
  const d = c.app;
  const a = c.agents;
  const mine = !!d && d.id === me;
  const gone = d?.revokedAt != null;
  const opens = x && x.away !== "off" && typeof app?.openOn === "function";
  const copies = x?.ready && typeof app?.copyKeys === "function";
  return [
    head(m, { icon: entry.icon, name: entry.name, dot, words: [words, whatItIs(c)].filter(Boolean).join(" · "), end: opens ? pill(m, "Open it", () => void p.goThere(x.id)) : null }),
    ...troubles(p, c, asked),
    sec(m, `On ${name}, ${c.name} may`), lets(p, c),
    x || (y && local && y.kind !== "phone") ? [sec(m, `On ${c.name}, ${name} may`), may(p, c, asked)]
      : elsewhere && !view && y?.kind !== "phone" ? [sec(m, `On ${c.name}, ${name} may`), card(m, note(m, `Set on ${name} itself, in its own Settings › Machines.`))] : null,
    x ? [sec(m, "In this window"), shownHere(p, x)] : null,
    view ? (mine ? foot(m, press(m, "Sign out…", () => void acts.signOut(), { red: true })) : null)
      : foot(m,
        y ? [
          live.group?.strange && x && app?.chooseMachine ? press(m, "Add again…", () => void acts.chooseYours(x.id), { act: "choose" }) : null,
          press(m, y.blocked ? "Let it in again" : "Shut out here…", () => void acts.blockYours(y), { act: "block" }),
          live.group?.strange ? null : press(m, "Remove…", () => void acts.removeYours(y), { red: true, act: "remove", label: `Remove ${y.name} from your machines` }),
          gone && !a ? press(m, "Forget", () => void acts.forget(d), { title: "Its ended sign-in here leaves the list" }) : null,
        ] : gone ? press(m, "Forget", () => void acts.forget(d))
          : mine ? press(m, "Sign out…", () => void acts.signOut(), { red: true })
            : d || a ? press(m, "Unlink…", () => void acts.revoke(d || a, c.name, !!a), { red: true, label: `Unlink ${c.name}…` }) : null,
        copies ? [m("span", { class: "pt-grow" }), press(m, "Copy keys…", () => void acts.copyKeysThere(x), { bare: true, act: "copy-keys", disabled: acts.busy(x), title: `Copy chosen providers' keys from this computer to ${x.name}` })] : null),
  ];
}

/**
 * One sign-in: a browser, a command line, an agents' device revoked alone; a machine's second app device whose agents
 * came in by it shows what they may do, and its end is theirs too. @param {Page} p @param {Entry} entry
 */
export function deviceDetail(p, entry) {
  const { m, live, acts, now } = p;
  const { view, me } = p.at();
  const d = entry.device;
  const over = d.revokedAt != null;
  const a = !over && d.scope !== "agent" ? (live.devices || []).find((x) => x.scope === "agent" && x.of === d.id && x.revokedAt == null) ?? null : null;
  const left = over && d.scope !== "agent" ? copiesLeft(p, d) : null;
  const from = String((a || left)?.from || d.name);
  const ends = expiryWords(d.expiresAt, now());
  return [
    head(m, { icon: entry.icon, name: entry.name, words: over ? `Signed out ${agoWords(now() - d.revokedAt)}` : d.lastSeenAt ? `Last here ${agoWords(now() - d.lastSeenAt)}${d.lastSeenFrom ? ` from ${d.lastSeenFrom}` : ""}` : "Not used yet" }),
    sec(m, "This sign-in"),
    card(m,
      row(m, { label: "May do", end: m("span", { class: "mch-v" }, over ? "Nothing any more" : mayWords(d)) }),
      !over && ends ? row(m, { label: "Ends", end: m("span", { class: "mch-v" }, ends) }) : null,
      left ? copiesRow(p, left, from, LEFT_COPIES) : null),
    a ? [sec(m, `By it, ${from}'s agents may`), card(m, grantRows(p, a, from, view), a.copies?.count ? copiesRow(p, a, from) : null)] : null,
    foot(m, d.id === me ? press(m, "Sign out…", () => void acts.signOut(), { red: true }) : view ? null : over ? press(m, "Forget", () => void acts.forget(d))
      : press(m, "Sign it out…", () => void (a ? acts.revoke(d, from, true) : acts.revoke(d)), { red: true, label: `Sign ${d.name} out…` })),
  ];
}
