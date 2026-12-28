import { memo } from "react";
import Svg, { Circle } from "react-native-svg";
import { useColors } from "./Look";

/** How full something is: a context window, a week's limit. It turns orange past four fifths. */
export const Ring = memo(function Ring({ used, size = 19, width = 3.2 }: { used: number; size?: number; width?: number }) {
  const c = useColors();
  const r = 9.5;
  const round = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={{ transform: [{ rotate: "-90deg" }] }}>
      <Circle cx={12} cy={12} r={r} fill="none" stroke={c.ctl2} strokeWidth={width} />
      {used > 0 ? <Circle cx={12} cy={12} r={r} fill="none" stroke={used > 80 ? c.fill : c.blue} strokeWidth={width} strokeLinecap="round" strokeDasharray={[(Math.min(100, used) / 100) * round, round]} /> : null}
    </Svg>
  );
});
