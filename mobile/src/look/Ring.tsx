import { memo } from "react";
import Svg, { Circle, Line } from "react-native-svg";
import { useColors } from "./Look";

/** How full something is: a context window, a week's limit. It turns orange past four fifths, or as `tone` says. `line`: where it counts as full, a part of the whole. */
export const Ring = memo(function Ring({ used, size = 19, width = 3.2, tone, line = null }: { used: number; size?: number; width?: number; tone?: "" | "warn" | "error"; line?: number | null }) {
  const c = useColors();
  const lit = tone === "error" ? c.red : tone === "warn" || (tone === undefined && used > 80) ? c.fill : c.blue;
  const r = 9.5;
  const round = 2 * Math.PI * r;
  const at = (far: number) => [12 + far * Math.cos((line ?? 0) * 2 * Math.PI), 12 + far * Math.sin((line ?? 0) * 2 * Math.PI)] as const;
  const [[x1, y1], [x2, y2]] = [at(r - width / 2 - 0.6), at(r + width / 2 + 0.6)];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={{ transform: [{ rotate: "-90deg" }] }}>
      <Circle cx={12} cy={12} r={r} fill="none" stroke={c.ctl2} strokeWidth={width} />
      {used > 0 ? <Circle cx={12} cy={12} r={r} fill="none" stroke={lit} strokeWidth={width} strokeLinecap="round" strokeDasharray={[(Math.min(100, used) / 100) * round, round]} /> : null}
      {line && line < 1 ? <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={c.l1} strokeWidth={1.3} strokeLinecap="round" /> : null}
    </Svg>
  );
});
