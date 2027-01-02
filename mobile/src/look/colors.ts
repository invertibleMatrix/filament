// The colors the approved design gives the phone. A name with a twin on the desktop has its value: test/look holds them
// together, so a hue that moves there is noticed here.
export type Colors = {
  bg: string; bar: string; panel: string; raised: string; glass: string; sheet: string;
  hair: string; hair2: string; edge: string; ctl: string; ctl2: string; press: string;
  l1: string; l2: string; l3: string; bubble: string; code: string; card: string;
  blue: string; indigo: string; purple: string; pink: string; red: string; orange: string; yellow: string; green: string; teal: string; cyan: string; gray: string;
  /** Filled, under dark words: a count that waits for you. */
  fill: string;
  needs: string; err: string; unread: string; tree: string;
  askBg: string; askLine: string; stopBg: string; stopFg: string; scrim: string;
  /** One boxShadow for what floats: the dock, a held menu. */
  lift: string;
};
export type Tone = keyof Pick<Colors, "blue" | "indigo" | "purple" | "pink" | "red" | "orange" | "yellow" | "green" | "teal" | "cyan" | "gray">;

/** Under white: a tile has one hue in both looks. */
export const tiles: Record<Tone, string> = {
  blue: "#0a84ff", indigo: "#5e5ce6", purple: "#bf5af2", pink: "#ff375f", red: "#ff453a", orange: "#ff9f0a",
  yellow: "#e0b000", green: "#30b852", teal: "#30a8c0", cyan: "#4ab4ea", gray: "#8e8e93",
};

export const dark: Colors = {
  bg: "#161616", bar: "#1a1a1c", panel: "#1f1f22", raised: "#2a2a2e", glass: "rgba(43,43,47,0.94)", sheet: "#212124",
  hair: "rgba(255,255,255,0.09)", hair2: "rgba(255,255,255,0.15)", edge: "rgba(255,255,255,0.07)",
  ctl: "rgba(255,255,255,0.065)", ctl2: "rgba(255,255,255,0.11)", press: "rgba(255,255,255,0.09)",
  l1: "rgba(255,255,255,0.93)", l2: "rgba(235,235,245,0.62)", l3: "rgba(235,235,245,0.38)",
  bubble: "#2c2c2e", code: "rgba(255,255,255,0.045)", card: "rgba(255,255,255,0.045)",
  blue: "#0a84ff", indigo: "#7d7aff", purple: "#bf5af2", pink: "#ff5c7c", red: "#ff453a", orange: "#ff9f0a",
  yellow: "#ffd60a", green: "#30d158", teal: "#40c8e0", cyan: "#64d2ff", gray: "#98989d",
  fill: "#ff9f0a", needs: "#ffb340", err: "#ff6d63", unread: "#38bdf8", tree: "rgba(255,255,255,0.15)",
  askBg: "#2b2620", askLine: "rgba(255,159,10,0.42)",
  stopBg: "rgba(255,255,255,0.93)", stopFg: "#1c1c1e", scrim: "rgba(0,0,0,0.5)",
  lift: "0 18px 40px -16px rgba(0,0,0,0.8), 0 4px 14px -6px rgba(0,0,0,0.5)",
};

export const light: Colors = {
  bg: "#f3f3f6", bar: "#ececf0", panel: "#ffffff", raised: "#ffffff", glass: "rgba(255,255,255,0.96)", sheet: "#fbfbfd",
  hair: "rgba(0,0,0,0.11)", hair2: "rgba(0,0,0,0.2)", edge: "rgba(255,255,255,0.9)",
  ctl: "rgba(0,0,0,0.055)", ctl2: "rgba(0,0,0,0.095)", press: "rgba(0,0,0,0.08)",
  l1: "rgba(0,0,0,0.88)", l2: "rgba(60,60,67,0.86)", l3: "rgba(60,60,67,0.7)",
  bubble: "#e0e0e7", code: "rgba(0,0,0,0.04)", card: "#ffffff",
  blue: "#0060df", indigo: "#4744c4", purple: "#7f3cc4", pink: "#b8143a", red: "#c0261c", orange: "#a04f00",
  yellow: "#805c00", green: "#0b7531", teal: "#0a6f80", cyan: "#036c95", gray: "#636368",
  fill: "#f28a00", needs: "#9a4a00", err: "#c21d12", unread: "#0ea5e9", tree: "rgba(0,0,0,0.18)",
  askBg: "#fff8ec", askLine: "rgba(160,79,0,0.38)",
  stopBg: "#1c1c1e", stopFg: "#ffffff", scrim: "rgba(20,20,30,0.28)",
  lift: "0 1px 3px rgba(0,0,0,0.1), 0 16px 36px -16px rgba(0,0,0,0.32)",
};

/** For a phone that is asked for more contrast: the quiet words and the lines stand out as much as what is read needs. */
export const clearer: { dark: Colors; light: Colors } = {
  dark: { ...dark, l1: "#ffffff", l2: "rgba(235,235,245,0.84)", l3: "rgba(235,235,245,0.7)", hair: "rgba(255,255,255,0.3)", hair2: "rgba(255,255,255,0.42)", tree: "rgba(255,255,255,0.42)", blue: "#409cff", red: "#ff6961", purple: "#da8fff" },
  light: { ...light, l1: "#000000", l2: "rgba(40,40,46,0.95)", l3: "rgba(50,50,56,0.9)", hair: "rgba(0,0,0,0.34)", hair2: "rgba(0,0,0,0.48)", tree: "rgba(0,0,0,0.48)", blue: "#004bb0", unread: "#0369a1" },
};

/** A color made weaker, as the design's color-mix with transparent does: `soft("#ff9f0a", 0.17)`. */
export function soft(color: string, part: number) {
  "worklet";
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) throw new Error("Not a plain color: " + color);
  const n = parseInt(hex, 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${part})`;
}
