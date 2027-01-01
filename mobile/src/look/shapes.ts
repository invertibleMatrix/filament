// The desktop's icons are SVG in strings (src/ui/harness/lib/icons.js). Each is read once into its shapes.
import { ICONS } from "../../../src/ui/harness/lib/icons.js";

/** What a phone needs and the desktop's set has not. The same Lucide geometry. */
const HERE = {
  clipboardPaste: '<path d="M11 14h10" /><path d="M16 4h2a2 2 0 0 1 2 2v1.344" /><path d="m17 18 4-4-4-4" /><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113" /><rect x="8" y="2" width="8" height="4" rx="1" />',
  textSelect: '<path d="M14 21h1" /><path d="M14 3h1" /><path d="M19 3a2 2 0 0 1 2 2" /><path d="M21 14v1" /><path d="M21 19a2 2 0 0 1-2 2" /><path d="M21 9v1" /><path d="M3 14v1" /><path d="M3 9v1" /><path d="M5 21a2 2 0 0 1-2-2" /><path d="M5 3a2 2 0 0 0-2 2" /><path d="M7 12h10" /><path d="M7 16h6" /><path d="M7 8h8" /><path d="M9 21h1" /><path d="M9 3h1" />',
  anchor: '<path d="M12 22V8" /><path d="M5 12H2a10 10 0 0 0 20 0h-3" /><circle cx="12" cy="5" r="3" />',
  cornerDownRight: '<path d="m15 10 5 5-5 5" /><path d="M4 4v7a4 4 0 0 0 4 4h12" />',
  scissors: '<circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 12 12" /><path d="M20 4 8.12 15.88" /><circle cx="6" cy="18" r="3" /><path d="M14.8 14.8 20 20" />',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3" />',
  bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0" /><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />',
  share: '<path d="M12 2v13" /><path d="m16 6-4-4-4 4" /><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />',
  keyboard: '<path d="M10 8h.01" /><path d="M12 12h.01" /><path d="M14 8h.01" /><path d="M16 12h.01" /><path d="M18 8h.01" /><path d="M6 8h.01" /><path d="M7 16h10" /><path d="M8 12h.01" /><rect width="20" height="16" x="2" y="4" rx="2" />',
  mic: '<path d="M12 19v3" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><rect x="9" y="2" width="6" height="13" rx="3" />',
};

export type IconName = keyof typeof ICONS | keyof typeof HERE;
export type Shape = { kind: "path" | "circle" | "line" | "rect" | "polyline"; at: Record<string, string>; filled: boolean };

const SHAPE = /<(path|circle|line|rect|polyline)((?:\s+[\w-]+="[^"]*")*)\s*\/?>/g;
const read = new Map<string, Shape[]>();

export function shapesOf(name: IconName): Shape[] {
  const known = read.get(name);
  if (known) return known;
  const source = (HERE as Record<string, string>)[name] ?? (ICONS as Record<string, string>)[name];
  if (!source) throw new Error("No icon called " + name);
  const filled = /<svg[^>]*\sfill="currentColor"/.test(source);
  const shapes = [...source.matchAll(SHAPE)].map(([, kind, words]) => {
    const at = Object.fromEntries([...words.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    return { kind: kind as Shape["kind"], at, filled: filled || at.fill === "currentColor" };
  });
  read.set(name, shapes);
  return shapes;
}
export const iconNames = [...Object.keys(ICONS), ...Object.keys(HERE)] as IconName[];
