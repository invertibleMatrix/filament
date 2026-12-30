import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react-native";
import { MARKS } from "../../../src/ui/harness/vendor/makers/marks.mjs";
import { type Colors, dark, light, soft } from "../../src/look/colors";
import { Icon } from "../../src/look/Icon";
import { makerOf, Mark, Tile } from "../../src/look/Mark";
import { iconNames, shapesOf } from "../../src/look/shapes";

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
