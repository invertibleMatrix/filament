import { memo } from "react";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";
import { useColors } from "./Look";
import { type IconName, type Shape, shapesOf } from "./shapes";

const KINDS = { path: Path, circle: Circle, line: Line, rect: Rect, polyline: Polyline };

function draw({ kind, at: { fill: _, ...at }, filled }: Shape, i: number, color: string) {
  const Kind = KINDS[kind] as typeof Path;
  return <Kind key={i} {...at} {...(filled ? { fill: color } : null)} />;
}

/** One of Filament's icons. It says nothing by itself: what holds it carries the words. */
export const Icon = memo(function Icon({ name, size = 18, color, stroke = 2 }: { name: IconName; size?: number; color?: string; stroke?: number }) {
  const c = useColors();
  const tint = color ?? c.l2;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {shapesOf(name).map((shape, i) => draw(shape, i, tint))}
    </Svg>
  );
});
