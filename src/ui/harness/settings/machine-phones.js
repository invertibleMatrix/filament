// @ts-check
// The person's phones, on this computer's page of Settings › Machines: which of them hear of its chats while their app
// is out of sight, and the push key Apple takes that with — the file Apple gave, chosen here once, kept on the person's
// own machines and never shown again. Filament's own app needs no key: Filament's relay tells it. None of it stands
// before a phone asked to be told.
import { pill } from "../lib/parts.js";
import { card, fold, kv, press, sec } from "./machine-parts.js";

/** @typedef {import("./machines.js").Page} Page */

const APPLE = "https://developer.apple.com/account/resources/authkeys/list";
/** Names in a sentence. @param {readonly string[]} names */
const both = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");

/** @param {Page} p @param {string} it  this machine, as its page names it */
export function phonesPart(p, it) {
  const { m, live, acts } = p;
  const at = live.pushNow();
  if (!at?.phones || (!at.phones.length && !at.key)) return null;
  const { key, phones } = at;
  const names = both(phones.map((/** @type {any} */ x) => x.name));
  const without = key ? [] : phones.filter((/** @type {any} */ x) => !x.relayed);
  const relayed = phones.some((/** @type {any} */ x) => x.relayed);
  const why = key?.why || at.why || "";
  const busy = acts.keying();
  const file = m("input", { type: "file", class: "hidden", accept: ".p8", "aria-label": "Apple's push key", onchange: (/** @type {Event} */ e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const chosen = input.files?.[0];
    input.value = "";
    if (chosen) void acts.pushKey(chosen);
  } });
  const add = (/** @type {string} */ text, blue = false) => pill(m, busy ? "Asking Apple…" : text, () => file.click(), { class: blue ? "is-blue" : "is-ghost", disabled: busy });
  const sub = without.length ? `${both(without.map((/** @type {any} */ x) => x.name))} asks to hear of ${it}'s chats: Apple needs a push key of your membership for it` : why ? why : names ? `${names} hears what needs you and what finished` : "No phone asks to hear of its chats";
  const more = () => [
    ...(key ? [kv(m, "Push key", m("code", { class: "cset-code" }, key.id), { title: `Of your Apple team ${key.team}. Kept sealed, on your own machines alone.`, end: [add("Change…"), press(m, "Remove", () => void acts.pushKeyGone(), { bare: true, label: "Remove the push key" })] })]
      : !without.length ? [] : [m("p", { class: "pt-d" }, "Apple gives one to whoever its app is signed by. On ", m("a", { href: APPLE, target: "_blank", rel: "noopener noreferrer" }, "its Keys page"), " press +, name it, tick Apple Push Notifications service and, under Configure, take Sandbox & Production. Then Download: the file is named AuthKey_ and ten letters, and Apple gives it once.")]),
    relayed ? m("p", { class: "pt-d" }, "A note goes from this machine to Filament's relay, on to Apple, and to the phone. Its words are sealed for the phone: neither can read them, and the relay keeps nothing of it.") : null,
    key || without.length ? m("p", { class: "pt-d" }, "With your own push key a note goes from this machine straight to Apple, sealed the same way. Your other machines take the key from here.") : null,
  ];
  return [sec(m, "Your phones"), card(m, fold(m, { icon: "smartphone", label: "Notifications", sub, warn: !!without.length || !!why, open: p.open("phones"), toggle: () => p.toggle("phones"), end: [!without.length ? null : add("Add the key…", true)], more }), file)];
}
