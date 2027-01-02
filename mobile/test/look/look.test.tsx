import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render } from "@testing-library/react-native";
import { AccessibilityInfo, Platform, Text, unstable_TextAncestorContext as Inside } from "react-native";
import { MARKS } from "../../../src/ui/harness/vendor/makers/marks.mjs";
import { clearer, type Colors, dark, light, soft } from "../../src/look/colors";
import { Icon } from "../../src/look/Icon";
import { LookProvider, useColors } from "../../src/look/Look";
import { makerOf, Mark, Tile } from "../../src/look/Mark";
import { iconNames, shapesOf } from "../../src/look/shapes";
import { grows, Words } from "../../src/look/Words";

const css = (file: string) => readFileSync(join(__dirname, "../../../src/ui", file), "utf8");
/** Every value a token is given, in the order the desktop's themes give it: dark first, then light. */
const given = (sheet: string, name: string) => [...sheet.matchAll(new RegExp(`^\\s*${name}:\\s*(#[0-9a-f]{6});`, "gm"))].map((m) => m[1]);

it("keeps the desktop's own hues", () => {
  const base = css("harness.css");
  const instruments = css("harness/instruments.css");
  const same = (token: keyof Colors, sheet: string, name: string, where: Colors, at: number) =>
    expect([token, where[token]]).toEqual([token, given(sheet, name)[at]]);
  for (const hue of ["blue", "purple", "green", "orange", "red"] as const) same(hue, base, `--color-sys-${hue}`, dark, 0);
  for (const hue of ["teal", "cyan", "yellow", "gray"] as const) same(hue, instruments, `--color-sys-${hue}`, dark, 0);
  for (const hue of ["indigo", "purple", "green", "orange"] as const) same(hue, base, `--color-sys-${hue}-text`, light, 0);
  for (const hue of ["teal", "cyan", "pink", "yellow", "gray"] as const) same(hue, instruments, `--color-sys-${hue}-text`, light, 0);
  const aqua = css("harness/aqua.css");
  for (const [token, name] of [["needs", "--aq-needs-text"], ["err", "--aq-error-text"], ["bubble", "--aq-bubble"], ["panel", "--aq-panel-solid"]] as const) {
    same(token, aqua, name, dark, 0);
    same(token, aqua, name, light, 1);
  }
});

it("lets letters grow with the phone's text size, a title less, and words inside others as those do", async () => {
  const sizes = [10, 12.5, 15.5, 19, 25, 31];
  for (const size of sizes) expect(grows(size)).toBeGreaterThan(1.75);
  const largest = sizes.map((size) => size * grows(size));
  expect(largest).toEqual([...largest].sort((a, b) => a - b));
  const shown = await render(<><Words size={31}>Settings</Words><Inside value={true}><Words size={12}>here</Words></Inside></>);
  expect(shown.getByText("Settings").props.maxFontSizeMultiplier).toBe(grows(31));
  expect(shown.getByText("here").props.maxFontSizeMultiplier).toBeUndefined();
  await shown.rerender(<Words maxFontSizeMultiplier={1.2}>Short</Words>);
  expect(shown.getByText("Short").props.maxFontSizeMultiplier).toBe(1.2);
});

it("weakens a color and refuses one that is weak already", () => {
  expect(soft("#ff9f0a", 0.17)).toBe("rgba(255,159,10,0.17)");
  expect(() => soft("rgba(0,0,0,0.1)", 0.5)).toThrow("Not a plain color");
});

it("reads every one of the desktop's icons whole", async () => {
  for (const name of iconNames) expect(shapesOf(name).length).toBeGreaterThan(0);
  expect(shapesOf("chevronDown")).toEqual([{ kind: "path", at: { d: "m6 9 6 6 6-6" }, filled: false }]);
  expect(shapesOf("square").every((s) => s.filled)).toBe(true);
  for (const name of iconNames) await expect(render(<Icon name={name} />)).resolves.toBeTruthy();
});

it("draws a maker by its mark, and one it does not know by its letter", async () => {
  expect(makerOf({ model: "claude-opus-5-5" })).toMatchObject({ key: "anthropic", paths: MARKS.anthropic });
  const view = await render(<><Mark maker={makerOf({ model: "zebra-1" })} running badge="needs" /><Tile icon="lock" tone="blue" /></>);
  expect(view.getByText("Z")).toBeTruthy();
});

/** How much one color stands out on another, as WCAG counts it. */
function stands(color: string, on: string) {
  const parts = (s: string) => (s[0] === "#" ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : s.slice(5, -1).split(",").map(Number));
  const ground = parts(on);
  const [r, g, b, a = 1] = parts(color);
  const light = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [light([r, g, b].map((v, i) => v * a + ground[i] * (1 - a))), light(ground)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

it("can be read on every ground, and its quiet words too where the phone is asked for more contrast", () => {
  for (const c of [dark, light]) for (const on of [c.bg, c.bar, c.panel, c.raised, c.sheet, c.bubble]) {
    expect(stands(c.l1, on)).toBeGreaterThan(7);
    for (const name of ["l2", "needs", "err"] as const) expect([name, on, stands(c[name], on) > 4.5]).toEqual([name, on, true]);
  }
  for (const c of [clearer.dark, clearer.light]) for (const on of [c.bg, c.bar, c.panel, c.raised, c.sheet, c.bubble]) {
    for (const name of ["l2", "l3", "needs", "err", "blue", "red", "green", "orange", "purple"] as const) expect([name, on, stands(c[name], on) > (name === "l2" ? 7 : 4.3)]).toEqual([name, on, true]);
  }
});

it("goes over to more contrast while the phone is asked for it", async () => {
  let tells: (on: boolean) => void = () => {};
  jest.spyOn(AccessibilityInfo, Platform.OS === "ios" ? "isDarkerSystemColorsEnabled" : "isHighTextContrastEnabled").mockResolvedValue(true);
  jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_: string, told: (on: boolean) => void) => { tells = told; return { remove: () => {} }; }) as never);
  const Quiet = () => <Text>{useColors().l3}</Text>;
  const view = await render(<LookProvider theme="dark"><Quiet /></LookProvider>);
  expect(await view.findByText(clearer.dark.l3)).toBeTruthy();
  await act(async () => tells(false));
  expect(view.getByText(dark.l3)).toBeTruthy();
});
