// @ts-check
// The small parts the design's sheets and cards are made of (parts.css): a grouped list's rows, a segmented choice, a
// switch, a chip, a tile. The same parts in the Fallback order, Machines and the cards over the message box.

/** @typedef {typeof import("../../lib/dom.js").h} H */

/**
 * A choice among a few, its options side by side. A press on the one chosen changes nothing.
 * @param {H} m
 * @param {{ label: string, value: string, options: { id: string, label: string, title?: string, disabled?: boolean }[], onChange: (id: string) => void, class?: string }} o
 */
export function segments(m, o) {
  const at = o.options.findIndex((x) => x.id === o.value);
  /** @type {HTMLElement[]} */
  const buttons = o.options.map((x, i) => m("button", {
    type: "button", role: "radio", class: "pt-seg-b", "aria-checked": String(i === at), tabindex: i === Math.max(0, at) ? "0" : "-1",
    ...(x.title && { title: x.title }), ...(x.disabled && { disabled: "" }),
    onclick: () => { if (x.id !== o.value) o.onChange(x.id); },
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      for (let n = 1; n < buttons.length; n++) {
        const next = (i + by * n + buttons.length) % buttons.length;
        if (!o.options[next].disabled) return buttons[next].focus();
      }
    },
  }, x.label));
  return m("span", { class: ["pt-seg", o.class].filter(Boolean).join(" "), role: "radiogroup", "aria-label": o.label }, ...buttons);
}

/** A switch. @param {H} m @param {{ label: string, on: boolean, onChange: (on: boolean) => void, disabled?: boolean, class?: string, title?: string, attrs?: any }} o */
export const toggle = (m, o) => m("button", {
  type: "button", role: "switch", class: ["pt-sw", o.class].filter(Boolean).join(" "), "aria-checked": String(o.on), "aria-label": o.label,
  ...(o.title && { title: o.title }), ...(o.disabled && { disabled: "" }), ...o.attrs, onclick: () => o.onChange(!o.on),
});

/** A grouped list's row that switches one thing: its words, a quiet line under them, and the switch, said by `name` where the words alone are not enough. @param {H} m @param {{ label: any, name?: string, sub?: string, on: boolean, onChange: (on: boolean) => void, disabled?: boolean, class?: string, title?: string, attrs?: any }} o */
export const switchRow = (m, o) => m("div", { class: "pt-r", ...(o.title && { title: o.title }) }, words(m, o.label, o.sub), toggle(m, { ...o, label: o.name || o.label }));

/** What a row says: its words and a quiet line under them. @param {H} m @param {any} label @param {any} [sub] */
export const words = (m, label, sub) => m("div", { class: "pt-grow" }, label, sub ? m("div", { class: "pt-d" }, ...[sub].flat()) : null);

/** @param {H} m @param {any} text @param {() => void} press @param {{ class?: string, label?: string, title?: string, disabled?: boolean, attrs?: any }} [o] */
export const pill = (m, text, press, o = {}) => m("button", {
  type: "button", class: ["pt-btn", o.class].filter(Boolean).join(" "), onclick: press,
  ...(o.label && { "aria-label": o.label }), ...(o.title && { title: o.title }), ...(o.disabled && { disabled: "" }), ...o.attrs,
}, text);

/** @param {H} m @param {string} key */
export const kbd = (m, key) => m("kbd", { class: "pt-kbd" }, key);

/** A maker's mark in a tile (makers.js `makerOf`). @param {H} m @param {import("./makers.js").Maker} maker @param {(m: any, mk: any, attrs: any) => HTMLElement} draw @param {boolean} [small] */
export const tile = (m, maker, draw, small = false) => draw(m, maker, { class: `pt-tile${small ? " is-sm" : ""}`, style: `--tile:${maker.hue}`, "aria-hidden": "true" });
